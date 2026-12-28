/** @jest-environment node */
/// <reference types="node" />
/**
 * Snapshot read, staging load and the portable dump (Phase 7 Task 10; PL7-4, PL7-5, PL7-17, PL7-18, PL7-28, D-V1, D-C4).
 * The oracle for a round trip is plain SQL over both databases, not the dump under test.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SYSTEM_IDS } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import { decodeBackup, encodeBackup } from '../../../domain/portability/backupFormat';
import type { Snapshot } from '../../../domain/portability/types';
import { ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { buildD02 } from '../../../testfixtures/d02';
import { buildD02Bills } from '../../../testfixtures/d02bills';
import { buildD06 } from '../../../testfixtures/d06';
import { buildD08 } from '../../../testfixtures/d08';
import { nodeHasher } from '../../../testfixtures/hash';
import { seededIdGenerator } from '../../../testfixtures/ids';
import { loadDataset } from '../../../testfixtures/load';
import { initializeDatabase } from '../../bootstrap';
import { SCHEMA_V1_STATEMENTS, systemSeedStatements } from '../../schema/v1';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase, SqlExecutor, SqlValue } from '../../sqlite/sqlDatabase';
import {
  BACKUP_TABLES,
  LOAD_ORDER,
  STAGING_NAME,
  loadSnapshot,
  openStaging,
  portableDump,
  readSnapshot,
  tableSpecs,
} from '../snapshot';

jest.setTimeout(120000);

/** The restoring install's first launch: not the source's. */
const LATER = '2026-12-28T09:30:00+05:30';

/** Written out, so a change to the constants is seen. */
const TABLES = [
  'accounts',
  'categories',
  'payees',
  'transactions',
  'commitments',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
  'preferences',
];
const PARENTS_FIRST = [
  'preferences',
  'accounts',
  'categories',
  'payees',
  'commitments',
  'transactions',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
];
const SYSTEM = new Set<unknown>(['starting_balance', 'outside', 'interest', 'not_recorded']);

const v1Schema = async (ex: SqlExecutor) => {
  for (const statement of SCHEMA_V1_STATEMENTS) await ex.exec(statement);
};

let folder = '';
let files: DatabaseFiles;
const opened: SqlDatabase[] = [];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'pf-snapshot-'));
  files = createNodeDatabaseFiles(folder, 'live.db');
});

afterEach(async () => {
  await files.remove(STAGING_NAME);
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(folder, { recursive: true, force: true });
});

const keep = (db: SqlDatabase): SqlDatabase => {
  opened.push(db);
  return db;
};

/** A bare v1 schema, seeded only with the system rows. */
async function seededTarget(at: string = LATER): Promise<SqlDatabase> {
  const db = keep(openNodeSqliteDatabase(':memory:'));
  await v1Schema(db);
  for (const seed of systemSeedStatements(at)) await db.run(seed.sql, seed.params);
  return db;
}

const BANK = '00000000-0000-4000-8000-000000000101';
// Inserted START, OUT, BACK with descending IDs, so rowid order is not ID order.
const START = '00000000-0000-4000-8000-000000000203';
const OUT = '00000000-0000-4000-8000-000000000202';
const BACK = '00000000-0000-4000-8000-000000000201';

/** A small install: one account, its start row, a spend and money back on it. */
async function smallSource(): Promise<SqlDatabase> {
  const db = keep(openNodeSqliteDatabase(':memory:'));
  const made = await initializeDatabase(db, { clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('snapshot') });
  expect(made.ok).toBe(true);
  const at = ANCHOR_TIMESTAMP;
  await db.run(
    'INSERT INTO accounts (id, name, class, subtype, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [BANK, 'Secret Bank Name', 'asset', 'bank', at, at],
  );
  const tx =
    'INSERT INTO transactions (id, kind, amount_paise, date, from_account_id, to_account_id, category_id, ' +
    'essential, repeating, back_of_id, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  const food = (await db.get<{ id: string }>(`SELECT id FROM categories WHERE name = 'Food & Groceries'`))!.id;
  await db.run(tx, [START, 'start', 500000, '2026-08-01', 'starting_balance', BANK, null, null, null, null, null, at, at]);
  await db.run(tx, [OUT, 'out', 1234, '2026-08-02', BANK, null, food, 1, 0, null, 'private note', at, at]);
  await db.run(tx, [BACK, 'back', 234, '2026-08-03', null, BANK, null, null, null, OUT, null, at, at]);
  return db;
}

async function snapshotOf(db: SqlDatabase): Promise<Snapshot> {
  const read = await db.transaction((tx) => readSnapshot(tx));
  if (!read.ok) throw new Error(`readSnapshot refused with ${read.error.rule}`);
  return read.value;
}

async function allRows(db: SqlExecutor): Promise<number[]> {
  const counts: number[] = [];
  for (const table of TABLES) counts.push((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n);
  return counts;
}

/** Every stored value in rowid order; only the system rows' first-launch times are left out. */
async function stored(db: SqlExecutor): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    const rows = await db.all<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY rowid`);
    out[table] = rows.map((row) => (SYSTEM.has(row.id) ? { ...row, created_at: null, updated_at: null } : row));
  }
  return out;
}

function recording(db: SqlDatabase, log: string[]): SqlDatabase {
  const wrap = (ex: SqlExecutor): SqlExecutor => ({
    exec: (sql) => (log.push(sql), ex.exec(sql)),
    run: (sql, params) => (log.push(sql), ex.run(sql, params)),
    get: (sql, params) => (log.push(sql), ex.get(sql, params)),
    all: (sql, params) => (log.push(sql), ex.all(sql, params)),
  });
  return { ...wrap(db), transaction: (fn) => db.transaction((tx) => fn(wrap(tx))), close: () => db.close() };
}

const inserts = (log: string[]) => log.filter((sql) => /^\s*INSERT/i.test(sql));

/** `snapshot` with one table's rows or columns changed. */
function changed(
  snapshot: Snapshot,
  table: string,
  change: (columns: string[], rows: (string | number | null)[][]) => void,
): Snapshot {
  const columns = [...snapshot[table].columns];
  const rows = snapshot[table].rows.map((row) => [...row]);
  change(columns, rows);
  return { ...snapshot, [table]: { columns, rows } };
}

function setCell(snapshot: Snapshot, table: string, id: string, column: string, value: string | number): Snapshot {
  return changed(snapshot, table, (columns, rows) => {
    rows.find((row) => row[columns.indexOf('id')] === id)![columns.indexOf(column)] = value;
  });
}

const without = (snapshot: Snapshot, table: string): Snapshot =>
  Object.fromEntries(Object.entries(snapshot).filter(([name]) => name !== table));

/** Marks the first row of `table` that is not a system row as one. */
const markSystem = (snapshot: Snapshot, table: string, value: string | number): Snapshot =>
  changed(snapshot, table, (columns, rows) => {
    rows.find((row) => !SYSTEM.has(row[columns.indexOf('id')]))![columns.indexOf('is_system')] = value;
  });

describe('the table lists', () => {
  test('BACKUP_TABLES is every canonical table but app_meta; LOAD_ORDER is the same tables, parents first', () => {
    expect(BACKUP_TABLES).toEqual(TABLES);
    expect(LOAD_ORDER).toEqual(PARENTS_FIRST);
    expect(STAGING_NAME).toBe('restore-staging.db');
  });

  test('tableSpecs reads the columns of each backup table from the schema', async () => {
    const specs = await tableSpecs(await seededTarget());
    expect(specs.map((s) => s.name)).toEqual(TABLES);
    expect(specs.find((s) => s.name === 'spending_limits')!.columns).toEqual([
      'id',
      'category_id',
      'amount_paise',
      'is_active',
      'created_at',
      'updated_at',
    ]);
  });
});

describe('a backup from an install with another first-launch time, through the staging path (T-75, D-V1)', () => {
  test.each([
    ['D-02', buildD02],
    ['D-02B', buildD02Bills],
    ['D-06', buildD06],
    ['D-08', buildD08],
  ])('%s restores and compares equal, rowid order kept', async (_name, build) => {
    const { db: source, services, accountIds } = await loadDataset(build());
    keep(source);
    // Rows that need the system rows: an outside move and a balance correction, beside the start rows.
    const account = Object.values(accountIds)[0];
    const moved = await services.transactions.record({
      chip: 'Moved',
      amount: paise(100),
      date: '2026-08-16',
      accountId: account,
      destinationAccountId: SYSTEM_IDS.outside,
    });
    expect(moved.ok).toBe(true);
    const prompt = await services.balanceChecks.prepare(account);
    if (!prompt.ok) throw new Error(prompt.error.rule);
    const checked = await services.balanceChecks.submit(account, paise(prompt.value.appBalance + 100), prompt.value.appBalance);
    expect(checked.ok).toBe(true);
    await source.run(
      `UPDATE preferences SET palette = 'berry', month_start_day = 5, last_backup_at = '2026-08-15T10:00:00+05:30'`,
    );

    const text = await encodeBackup(
      { format: 'personal-finance-tracker-backup', formatVersion: 1, schemaVersion: 1, appVersion: '1.0.0', createdAt: ANCHOR_TIMESTAMP },
      await snapshotOf(source),
      nodeHasher,
    );
    const specs = await tableSpecs(source);
    const decoded = await decodeBackup(text, 1, () => specs, nodeHasher);
    if (!decoded.ok) throw new Error(decoded.error.rule);

    const staging = await openStaging(files, v1Schema, { schemaVersion: decoded.value.header.schemaVersion, at: LATER });
    await loadSnapshot(staging, decoded.value.snapshot, await tableSpecs(staging));

    expect(await stored(staging)).toEqual(await stored(source));
    expect(await portableDump(staging)).toBe(await portableDump(source));
    // The device keeps its own system rows.
    for (const table of ['accounts', 'categories']) {
      const at = await staging.all<{ id: string; created_at: string }>(`SELECT id, created_at FROM ${table}`);
      expect(at.filter((row) => SYSTEM.has(row.id)).map((row) => row.created_at)).toEqual([LATER, LATER]);
    }
    const starts = await staging.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE from_account_id = 'starting_balance' OR to_account_id = 'starting_balance'`,
    );
    expect(starts!.n).toBeGreaterThan(0);
  });
});

describe('loadSnapshot', () => {
  test('tables in any order and a back before its parent load, because tables go parents first in one transaction', async () => {
    const source = await smallSource();
    const snapshot = await snapshotOf(source);
    const reversed: Snapshot = Object.fromEntries(Object.entries(snapshot).reverse());
    const backFirst = changed(reversed, 'transactions', (_columns, rows) => void rows.reverse());
    const target = await seededTarget();
    const log: string[] = [];

    await loadSnapshot(recording(target, log), backFirst, await tableSpecs(target));

    const tables = inserts(log).map((sql) => /INTO (\w+)/.exec(sql)![1]);
    expect([...new Set(tables)]).toEqual(['preferences', 'accounts', 'categories', 'transactions']);
    expect((await target.all<{ id: string }>('SELECT id FROM transactions ORDER BY rowid')).map((r) => r.id)).toEqual([
      BACK,
      OUT,
      START,
    ]);
    expect(log.some((sql) => /defer_foreign_keys\s*=\s*ON/i.test(sql))).toBe(true);
  });

  test('no statement holds a value from the file', async () => {
    const snapshot = await snapshotOf(await smallSource());
    const target = await seededTarget();
    const log: string[] = [];
    await loadSnapshot(recording(target, log), snapshot, await tableSpecs(target));
    const sql = log.join('\n');
    for (const value of ['Secret Bank Name', 'private note', BANK, OUT, '1234']) expect(sql).not.toContain(value);
  });

  const HOSTILE = 'x); DROP TABLE accounts;--';

  test.each<[string, (s: Snapshot) => Snapshot, string]>([
    ['an unknown column', (s) => changed(s, 'balance_checks', (columns) => void columns.push('colour')), 'backup_unknown_table'],
    ['a column name with SQL in it', (s) => changed(s, 'transactions', (columns) => void (columns[1] = HOSTILE)), 'backup_unknown_table'],
    ['an unknown table', (s) => ({ ...s, app_meta: { columns: ['id'], rows: [[1]] } }), 'backup_unknown_table'],
    ['a table name with SQL in it', (s) => ({ ...s, [HOSTILE]: { columns: ['id'], rows: [] } }), 'backup_unknown_table'],
    ['a missing column', (s) => changed(s, 'transactions', (columns, rows) => {
      columns.pop();
      rows.forEach((row) => row.pop());
    }), 'backup_corrupt'],
    ['a repeated column', (s) => changed(s, 'transactions', (columns) => void (columns[1] = columns[0])), 'backup_corrupt'],
    ['a short row', (s) => changed(s, 'transactions', (_columns, rows) => void rows[2].pop()), 'backup_corrupt'],
    ['a system account with another subtype', (s) => setCell(s, 'accounts', 'outside', 'subtype', 'bank'), 'backup_corrupt'],
    ['a system account with another class', (s) => setCell(s, 'accounts', 'starting_balance', 'class', 'asset'), 'backup_corrupt'],
    ['a system account that is not a system row', (s) => setCell(s, 'accounts', 'outside', 'is_system', 0), 'backup_corrupt'],
    ['a system category with another kind', (s) => setCell(s, 'categories', 'not_recorded', 'kind', 'in'), 'backup_corrupt'],
    ['a system category that is not a system row', (s) => setCell(s, 'categories', 'interest', 'is_system', 0), 'backup_corrupt'],
    ['an account of its own marked as a system row', (s) => markSystem(s, 'accounts', 1), 'backup_corrupt'],
    ['a category of its own marked as a system row', (s) => markSystem(s, 'categories', 1), 'backup_corrupt'],
    ['a system mark written as text', (s) => markSystem(s, 'categories', '1'), 'backup_corrupt'],
    ['a missing table', (s) => without(s, 'balance_checks'), 'backup_corrupt'],
  ])('%s is refused before any INSERT', async (_name, spoil, rule) => {
    const snapshot = spoil(await snapshotOf(await smallSource()));
    const target = await seededTarget();
    const before = await allRows(target);
    const log: string[] = [];

    await expect(loadSnapshot(recording(target, log), snapshot, await tableSpecs(target))).rejects.toMatchObject({ rule });

    expect(inserts(log)).toEqual([]);
    expect(await allRows(target)).toEqual(before);
  });

  test.each<[string, (s: Snapshot) => Snapshot]>([
    ['a duplicated row id', (s) => changed(s, 'transactions', (_columns, rows) => void rows.push([...rows[0]]))],
    ['a reference to a row that is not there (checked at COMMIT)', (s) => setCell(s, 'transactions', OUT, 'from_account_id', 'gone')],
  ])('a load that fails on %s leaves the target as it was', async (_name, spoil) => {
    const snapshot = spoil(await snapshotOf(await smallSource()));
    const target = await seededTarget();
    const before = await allRows(target);

    await expect(loadSnapshot(target, snapshot, await tableSpecs(target))).rejects.toThrow();

    expect(await allRows(target)).toEqual(before);
  });

  test('a target without the system rows refuses the load', async () => {
    const snapshot = await snapshotOf(await smallSource());
    const target = keep(openNodeSqliteDatabase(':memory:'));
    await v1Schema(target);

    await expect(loadSnapshot(target, snapshot, await tableSpecs(target))).rejects.toThrow('snapshot_target_unseeded');

    expect(await allRows(target)).toEqual(TABLES.map(() => 0));
  });
});

describe('readSnapshot', () => {
  test('rows come in rowid order, with the columns named', async () => {
    const snapshot = await snapshotOf(await smallSource());
    expect(Object.keys(snapshot)).toEqual(TABLES);
    expect(snapshot.transactions.columns[0]).toBe('id');
    expect(snapshot.transactions.rows.map((row) => row[0])).toEqual([START, OUT, BACK]);
    expect(snapshot.commitments.rows).toEqual([]);
    expect(snapshot.commitments.columns).toContain('next_due');
  });

  const refusal = (table: string, id: string) => ({
    ok: false,
    error: { type: 'StorageError', rule: 'snapshot_invalid', cause: `${table} ${id}` },
  });

  test.each([
    ['a REAL amount', '1.5'],
    ['an Infinity amount', '9e999'],
    ['a blob amount', `x'01'`],
  ])('%s written out of band is refused, naming the table and row only', async (_name, literal) => {
    const source = await smallSource();
    await source.exec('PRAGMA ignore_check_constraints = ON');
    await source.exec(`UPDATE transactions SET amount_paise = ${literal} WHERE id = '${OUT}'`);
    expect(await readSnapshot(source)).toMatchObject(refusal('transactions', OUT));
  });

  // SQLite stores NaN as NULL, so only a driver could hand one over: this one does.
  test.each([
    ['NaN', Number.NaN],
    ['an integer past the safe range', 2 ** 53],
  ])('%s from the driver is refused', async (_name, value) => {
    const source = await smallSource();
    const driver: SqlExecutor = {
      ...source,
      all: async <R>(sql: string, params?: readonly SqlValue[]) => {
        const rows = await source.all<Record<string, unknown>>(sql, params);
        if (/FROM transactions\b/.test(sql)) rows[1].amount_paise = value;
        return rows as R[];
      },
    };
    expect(await readSnapshot(driver)).toMatchObject(refusal('transactions', OUT));
  });
});

describe('openStaging (PL7-5, PL7-28)', () => {
  test('holds the schema, the four system rows at the given time and one app_meta row at the given version', async () => {
    const staging = await openStaging(files, v1Schema, { schemaVersion: 7, at: LATER });

    expect(await staging.all('SELECT * FROM app_meta')).toEqual([
      {
        id: 1,
        schema_version: 7,
        install_id: '00000000-0000-0000-0000-000000000000',
        last_migration_at: null,
        canonical_version: 0,
      },
    ]);
    expect(await staging.all('SELECT id, created_at FROM accounts ORDER BY rowid')).toEqual([
      { id: 'starting_balance', created_at: LATER },
      { id: 'outside', created_at: LATER },
    ]);
    expect(await allRows(staging)).toEqual([2, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(await files.exists(STAGING_NAME)).toBe(true);
  });

  test('a leftover staging file is removed first, so no stale row reaches the next restore', async () => {
    const leftover = openNodeSqliteDatabase(join(folder, STAGING_NAME));
    await v1Schema(leftover);
    await leftover.run(
      `INSERT INTO accounts (id, name, class, subtype, created_at, updated_at) VALUES (?, 'Stale', 'asset', 'bank', ?, ?)`,
      [BANK, LATER, LATER],
    );
    await leftover.close();

    const staging = await openStaging(files, v1Schema, { schemaVersion: 1, at: LATER });

    expect(await allRows(staging)).toEqual([2, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  test('a schema step that fails removes the staging file', async () => {
    const failing = async (ex: SqlExecutor) => {
      await v1Schema(ex);
      throw new Error('boom');
    };
    await expect(openStaging(files, failing, { schemaVersion: 1, at: LATER })).rejects.toThrow('boom');
    // The disk itself: `files.exists` would also remove a zero-byte file.
    expect(existsSync(join(folder, STAGING_NAME))).toBe(false);
    const again = await files.open(STAGING_NAME);
    expect(await again.all('SELECT name FROM sqlite_master')).toEqual([]);
  });
});

describe('an older schema that lacks a table of today (Task 10 review, fixed in Task 13)', () => {
  // As a v1 staging looks once a later version has added `spending_limits`.
  const olderSchema = async (ex: SqlExecutor) => {
    for (const statement of SCHEMA_V1_STATEMENTS) {
      if (!statement.includes('spending_limits') && !statement.includes('uq_limit_active')) await ex.exec(statement);
    }
  };

  test('tableSpecs leaves the table out, and a snapshot of that age loads and reads back', async () => {
    const source = await snapshotOf(await smallSource());
    const older = Object.fromEntries(Object.entries(source).filter(([name]) => name !== 'spending_limits'));
    const staging = await openStaging(files, olderSchema, { schemaVersion: 1, at: LATER });

    const specs = await tableSpecs(staging);
    expect(specs.map((s) => s.name)).toEqual(TABLES.filter((name) => name !== 'spending_limits'));

    await loadSnapshot(staging, older, specs);
    expect(await staging.get('SELECT COUNT(*) AS n FROM transactions')).toEqual({ n: 3 });
    const read = await snapshotOf(staging);
    expect(Object.keys(read)).toEqual(specs.map((s) => s.name));
  });
});
