/** @jest-environment node */
/// <reference types="node" />
/**
 * The forward-only migration runner (Phase 7 Task 13; doc 27 §3 and §5, PL7-15, T-118, T-122). The registry ships
 * empty, so every chain here is test-only. Oracles are plain SQL and the D-02 manifest, never the runner.
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Snapshot } from '../../../domain/portability/types';
import { ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { buildD02 } from '../../../testfixtures/d02';
import { seededIdGenerator } from '../../../testfixtures/ids';
import { loadDataset } from '../../../testfixtures/load';
import { initializeDatabase, seedSystemState } from '../../bootstrap';
import { canonicalDump } from '../../dump';
import { loadSnapshot, openStaging, readSnapshot, STAGING_NAME, tableSpecs } from '../../portability/snapshot';
import { SCHEMA_V1_STATEMENTS, SCHEMA_VERSION } from '../../schema/v1';
import { createNodeDatabaseFiles } from '../../sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase } from '../../sqlite/sqlDatabase';
import { runStartupChecks } from '../../startupChecks';
import { ddlFor, latestVersion, MIGRATIONS, type Migration } from '../registry';
import { migrate, pruneSafetyCopies, safetyCopyName } from '../runner';

jest.setTimeout(180000);

const clock = testClock(ANCHOR_TIMESTAMP);
const INSTALL_ID = '00000000-0000-4000-8000-000000000001';

const step = (from: number, ...sql: string[]): Migration => ({
  from,
  to: from + 1,
  async up(ex) {
    for (const statement of sql) await ex.exec(statement);
  },
});

const ADD_COLUMN = step(1, 'ALTER TABLE transactions ADD COLUMN test_tag TEXT');
const ADD_INDEX = step(2, 'CREATE INDEX idx_test_payee_seen ON payees (last_seen)');
const CHAIN: readonly Migration[] = [ADD_COLUMN, ADD_INDEX];

/** Rows with no money back and no bill: changing one breaks no invariant, so only the fingerprint can see it. */
const PLAIN_OUT =
  `(SELECT id FROM transactions t WHERE kind = 'out' AND commitment_id IS NULL ` +
  `AND NOT EXISTS (SELECT 1 FROM transactions b WHERE b.back_of_id = t.id) ORDER BY id LIMIT 1)`;
const PLAIN_IN = `(SELECT id FROM transactions WHERE kind = 'in' ORDER BY id LIMIT 1)`;

let snapshot: Snapshot;
let balancesByName: Readonly<Record<string, number>>;

beforeAll(async () => {
  const spec = buildD02();
  balancesByName = spec.manifest.balancesByAccount;
  const loaded = await loadDataset(spec);
  const read = await readSnapshot(loaded.db);
  if (!read.ok) throw new Error(read.error.rule);
  snapshot = read.value;
  await loaded.db.close();
});

let folder = '';
let files: DatabaseFiles;
const opened: SqlDatabase[] = [];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'pf-migrate-'));
  files = createNodeDatabaseFiles(folder, 'live.db');
  clock.set(ANCHOR_TIMESTAMP);
});

afterEach(async () => {
  await files.remove(STAGING_NAME);
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(folder, { recursive: true, force: true });
});

const open = async (name: string): Promise<SqlDatabase> => {
  const db = await files.open(name);
  opened.push(db);
  return db;
};

/** The live file at `version` of `registry`, holding D-02. */
async function liveD02(version = 1, registry: readonly Migration[] = CHAIN, name = 'live.db'): Promise<SqlDatabase> {
  const db = await open(name);
  await db.transaction(async (tx) => {
    await ddlFor(version, registry)(tx);
    await seedSystemState(tx, { at: ANCHOR_TIMESTAMP, schemaVersion: version, installId: INSTALL_ID });
  });
  await loadSnapshot(db, snapshot, await tableSpecs(db));
  return db;
}

const version = async (db: SqlDatabase) =>
  (await db.get<{ v: number }>('SELECT schema_version AS v FROM app_meta WHERE id = 1'))!.v;

const columnNames = async (db: SqlDatabase, table: string) =>
  (await db.all<{ name: string }>('SELECT name FROM pragma_table_info(?)', [table])).map((c) => c.name);

const logRows = (db: SqlDatabase) =>
  db.all('SELECT event, rule, table_name, record_id, logged_at FROM diagnostics_log ORDER BY id');

const marker = (target: number) => ({
  event: 'startup_check_failure',
  rule: `migration_failed_v${target}`,
  table_name: null,
  record_id: null,
  logged_at: ANCHOR_TIMESTAMP,
});

async function balances(db: SqlDatabase): Promise<Record<string, number>> {
  const rows = await db.all<{ name: string; balance: number }>(
    `SELECT a.name AS name,
       (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions WHERE to_account_id = a.id) -
       (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions WHERE from_account_id = a.id) AS balance
     FROM accounts a WHERE a.is_system = 0`,
  );
  return Object.fromEntries(rows.map((r) => [r.name, r.balance]));
}

const onDisk = () => readdirSync(folder).filter((name) => !/-(wal|shm|journal)$/.test(name)).sort();

/** A migration that records whether it ran. */
function spied(inner: Migration): Migration & { up: jest.Mock } {
  return { from: inner.from, to: inner.to, up: jest.fn(inner.up) };
}

describe('with nothing to migrate', () => {
  test('the registry ships empty, and its latest version is the schema version', () => {
    expect(MIGRATIONS).toEqual([]);
    expect(latestVersion(MIGRATIONS)).toBe(SCHEMA_VERSION);
    expect(latestVersion(CHAIN)).toBe(3);
  });

  test('a v1 database opens with no file created and no row changed', async () => {
    const db = await liveD02();
    const before = await canonicalDump(db);

    expect(await migrate(db, files, clock)).toEqual({ ok: true, value: { from: 1, to: 1 } });

    expect(await canonicalDump(db)).toBe(before);
    expect(onDisk()).toEqual(['live.db']);
    expect(await files.exists(safetyCopyName(2))).toBe(false);
    expect(await logRows(db)).toEqual([]);
  });

  test('T-118: a stored version above the build is refused and nothing is written', async () => {
    const db = await liveD02();
    await db.run('UPDATE app_meta SET schema_version = 9');
    const before = await canonicalDump(db);

    const result = await migrate(db, files, clock, { registry: CHAIN });

    expect(result).toMatchObject({ ok: false, error: { rule: 'newer_schema' } });
    expect(await canonicalDump(db)).toBe(before);
    expect(onDisk()).toEqual(['live.db']);
    expect(await logRows(db)).toEqual([]);
  });

  test('a chain with a missing step is refused before anything is written', async () => {
    const db = await liveD02();
    const before = await canonicalDump(db);

    const result = await migrate(db, files, clock, { registry: [ADD_INDEX] });

    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed', cause: 'migration_chain_broken' } });
    expect(await canonicalDump(db)).toBe(before);
    expect(onDisk()).toEqual(['live.db']);
  });
});

describe('T-122: a chain v1 to v2 to v3 on D-02', () => {
  test('keeps every balance, records the time, and keeps a v1 safety copy', async () => {
    const db = await liveD02();
    expect(await balances(db)).toMatchObject(balancesByName);
    const rows = await db.get('SELECT COUNT(*) AS n FROM transactions');
    await db.run(
      `INSERT INTO monthly_rollups (canonical_version, period_start, scope) VALUES (0, '2026-08-01', 'all')`,
    );

    expect(await migrate(db, files, clock, { registry: CHAIN })).toEqual({ ok: true, value: { from: 1, to: 3 } });

    expect(await balances(db)).toMatchObject(balancesByName);
    expect(await db.get('SELECT COUNT(*) AS n FROM transactions')).toEqual(rows);
    expect(await db.get('SELECT schema_version, last_migration_at FROM app_meta')).toEqual({
      schema_version: 3,
      last_migration_at: ANCHOR_TIMESTAMP,
    });
    expect(await columnNames(db, 'transactions')).toContain('test_tag');
    expect(await db.get(`SELECT name FROM sqlite_master WHERE name = 'idx_test_payee_seen'`)).toBeDefined();
    // Doc 27 §3 step 7: the rollup cache is discarded.
    expect(await db.all('SELECT * FROM monthly_rollups')).toEqual([]);
    expect(await logRows(db)).toEqual([]);

    expect(onDisk()).toEqual(['live.db', 'pre-migration-v3.db']);
    const copy = await open(safetyCopyName(3));
    expect(await version(copy)).toBe(1);
    expect(await columnNames(copy, 'transactions')).not.toContain('test_tag');
    expect(await balances(copy)).toMatchObject(balancesByName);
  });

  test('safetyCopy: false writes no copy, as restore staging runs it', async () => {
    const db = await liveD02();

    expect(await migrate(db, files, clock, { registry: CHAIN, safetyCopy: false })).toMatchObject({ ok: true });

    expect(await version(db)).toBe(3);
    expect(onDisk()).toEqual(['live.db']);
  });

  test('a version 2 backup loaded into ddlFor(2) and migrated equals v1 loaded and taken through the whole chain', async () => {
    const early = await liveD02(1, CHAIN, 'live.db');
    const staged = { registry: [ADD_COLUMN], safetyCopy: false };
    expect(await migrate(early, files, clock, staged)).toMatchObject({ ok: true });
    const atTwo = await readSnapshot(early);
    if (!atTwo.ok) throw new Error(atTwo.error.rule);
    const late = await open('late.db');
    await late.transaction(async (tx) => {
      await ddlFor(2, CHAIN)(tx);
      await seedSystemState(tx, { at: ANCHOR_TIMESTAMP, schemaVersion: 2, installId: INSTALL_ID });
    });
    await loadSnapshot(late, atTwo.value, await tableSpecs(late));

    for (const db of [early, late]) {
      expect(await migrate(db, files, clock, { registry: CHAIN, safetyCopy: false })).toMatchObject({ ok: true });
    }

    const schema = (db: SqlDatabase) => db.all('SELECT type, name, sql FROM sqlite_master ORDER BY type, name');
    expect(await schema(late)).toEqual(await schema(early));
    expect(await canonicalDump(late)).toBe(await canonicalDump(early));
    expect(await version(late)).toBe(3);
  });
});

describe('a failed migration (doc 27 §3 step 8, §5)', () => {
  /** v1 to v2 commits; v2 to v3 fails. So only the safety copy can bring v1 back. */
  const failing = (...sql: string[]): readonly Migration[] => [ADD_COLUMN, step(2, ...sql)];

  async function expectRolledBack(registry: readonly Migration[], reason: RegExp) {
    const db = await liveD02();
    const before = await canonicalDump(db);

    const result = await migrate(db, files, clock, { registry });

    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed' } });
    expect(!result.ok && (result.error as { cause?: string }).cause).toMatch(reason);
    expect(await canonicalDump(db)).toBe(before);
    expect(await columnNames(db, 'transactions')).not.toContain('test_tag');
    expect(await logRows(db)).toEqual([marker(3)]);
    expect(onDisk()).toEqual(['live.db', 'pre-migration-v3.db']);
    return db;
  }

  test.each([
    ['one paisa on one row', `UPDATE transactions SET amount_paise = amount_paise + 1 WHERE id = ${PLAIN_OUT}`],
    ['spending moved to another month', `UPDATE transactions SET date = '2019-01-15' WHERE id = ${PLAIN_OUT}`],
    ['income moved to another month', `UPDATE transactions SET date = '2019-01-15' WHERE id = ${PLAIN_IN}`],
  ])('%s aborts and puts v1 back', async (_label, sql) => {
    await expectRolledBack(failing(sql), /^migration_failed_v3:fingerprint$/);
  });

  test('a lost row that moves no balance aborts', async () => {
    await expectRolledBack(
      failing('DELETE FROM payees WHERE id = (SELECT id FROM payees ORDER BY id LIMIT 1)'),
      /^migration_failed_v3:row_count$/,
    );
  });

  test('a row that breaks a CHECK aborts', async () => {
    await expectRolledBack(
      failing(
        'PRAGMA ignore_check_constraints = ON',
        `UPDATE transactions SET note = printf('%.300c', 'x') WHERE id = ${PLAIN_OUT}`,
        'PRAGMA ignore_check_constraints = OFF',
      ),
      /^migration_failed_v3:check:integrity_check$/,
    );
  });

  test('a step that throws aborts, and the cause holds no message', async () => {
    const throwing: Migration = {
      from: 2,
      to: 3,
      up: async () => {
        throw new TypeError('a private payee name');
      },
    };
    await expectRolledBack([ADD_COLUMN, throwing], /^migration_failed_v3:TypeError$/);
  });

  test('the same build never tries again: recovery is asked for and nothing is written', async () => {
    const db = await expectRolledBack(failing('SELECT nothing FROM nowhere'), /^migration_failed_v3:/);
    const second = spied(ADD_COLUMN);
    const dump = await canonicalDump(db);

    const result = await migrate(db, files, clock, { registry: [second, ADD_INDEX] });

    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed', cause: 'migration_failed_v3' } });
    expect(second.up).not.toHaveBeenCalled();
    expect(await canonicalDump(db)).toBe(dump);
    expect(await logRows(db)).toEqual([marker(3)]);
  });

  test('a build with another target version does try again', async () => {
    const db = await expectRolledBack(failing('SELECT nothing FROM nowhere'), /^migration_failed_v3:/);
    const next = [ADD_COLUMN, ADD_INDEX, step(3, 'CREATE INDEX idx_test_more ON payees (first_seen)')];

    expect(await migrate(db, files, clock, { registry: next })).toEqual({ ok: true, value: { from: 1, to: 4 } });
  });

  test('a database that is already broken is not migrated, copied or marked', async () => {
    const db = await liveD02();
    await db.exec('PRAGMA foreign_keys = OFF');
    await db.run(`UPDATE transactions SET payee_id = 'gone' WHERE id = ${PLAIN_OUT}`);
    await db.exec('PRAGMA foreign_keys = ON');
    const before = await canonicalDump(db);
    const first = spied(ADD_COLUMN);

    const result = await migrate(db, files, clock, { registry: [first, ADD_INDEX] });

    expect(result).toMatchObject({
      ok: false,
      error: { rule: 'startup_check_failed', cause: 'preflight:foreign_key_check' },
    });
    expect(first.up).not.toHaveBeenCalled();
    expect(await canonicalDump(db)).toBe(before);
    expect(onDisk()).toEqual(['live.db']);
    expect(await logRows(db)).toEqual([]);
  });

  test('a safety copy that cannot be verified stops before any step', async () => {
    const db = await liveD02();
    const before = await canonicalDump(db);
    const first = spied(ADD_COLUMN);
    const unverified: DatabaseFiles = {
      ...files,
      copyToName: async () => {
        throw new Error('database_copy_unverified');
      },
    };

    const result = await migrate(db, unverified, clock, { registry: [first, ADD_INDEX] });

    expect(result).toMatchObject({ ok: false, error: { rule: 'database_copy_unverified' } });
    expect(first.up).not.toHaveBeenCalled();
    expect(await canonicalDump(db)).toBe(before);
    expect(await logRows(db)).toEqual([]);
  });

  test('a copy back that cannot be verified keeps the safety copy and still marks the failure', async () => {
    const db = await liveD02();
    const unverified: DatabaseFiles = {
      ...files,
      copy: async () => {
        throw new Error('database_copy_unverified');
      },
    };

    const result = await migrate(db, unverified, clock, { registry: failing('SELECT nothing FROM nowhere') });

    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed' } });
    expect(!result.ok && (result.error as { cause?: string }).cause).toMatch(/:database_copy_unverified$/);
    // Nothing was put back: the committed first step is still there.
    expect(await version(db)).toBe(2);
    expect(await logRows(db)).toEqual([marker(3)]);
    expect(await version(await open(safetyCopyName(3)))).toBe(1);
  });

  test('a failure marker that cannot be written is named in the cause, and v1 is still put back', async () => {
    const db = await liveD02();
    await db.exec(`CREATE TRIGGER no_log BEFORE INSERT ON diagnostics_log BEGIN SELECT RAISE(ABORT, 'no'); END`);

    const result = await migrate(db, files, clock, { registry: failing('SELECT nothing FROM nowhere') });

    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed' } });
    expect(!result.ok && (result.error as { cause?: string }).cause).toMatch(
      /^migration_failed_v3:\w+:marker_not_written:\w+$/,
    );
    expect(await version(db)).toBe(1);
    expect(await logRows(db)).toEqual([]);
  });

  test('safetyCopy: false rolls back the failing step and writes no file', async () => {
    const db = await liveD02();

    const result = await migrate(db, files, clock, {
      registry: failing(`UPDATE transactions SET amount_paise = amount_paise + 1 WHERE id = ${PLAIN_OUT}`),
      safetyCopy: false,
    });

    expect(result).toMatchObject({ ok: false });
    expect(await version(db)).toBe(2);
    expect(await balances(db)).toMatchObject(balancesByName);
    expect(onDisk()).toEqual(['live.db']);
  });
});

describe('a run that was killed between two steps (doc 27 §8)', () => {
  /** What the killed run left: the v1 safety copy, and the live file at v2. */
  async function killedAfterFirstStep(): Promise<SqlDatabase> {
    const db = await liveD02();
    await files.copyToName(db, safetyCopyName(3));
    await db.transaction(async (tx) => {
      await ADD_COLUMN.up(tx);
      await tx.run('UPDATE app_meta SET schema_version = 2');
    });
    return db;
  }

  test('the next open finishes the chain and keeps the v1 copy', async () => {
    const db = await killedAfterFirstStep();

    expect(await migrate(db, files, clock, { registry: CHAIN })).toEqual({ ok: true, value: { from: 2, to: 3 } });

    expect(await version(await open(safetyCopyName(3)))).toBe(1);
  });

  test('a failure after the resume goes back to v1, not to the state between the steps', async () => {
    const db = await killedAfterFirstStep();

    const result = await migrate(db, files, clock, { registry: [ADD_COLUMN, step(2, 'SELECT nothing FROM nowhere')] });

    expect(result).toMatchObject({ ok: false });
    expect(await version(db)).toBe(1);
    expect(await columnNames(db, 'transactions')).not.toContain('test_tag');
  });

  test('a safety copy that cannot be read is replaced', async () => {
    const db = await liveD02();
    writeFileSync(join(folder, safetyCopyName(3)), 'not a database, and long enough to be refused'.repeat(40));

    expect(await migrate(db, files, clock, { registry: CHAIN })).toMatchObject({ ok: true });

    expect(await version(await open(safetyCopyName(3)))).toBe(1);
  });
});

describe('pruneSafetyCopies (doc 27 §3: kept seven days)', () => {
  async function migrated(): Promise<SqlDatabase> {
    const db = await liveD02();
    expect(await migrate(db, files, clock, { registry: CHAIN })).toMatchObject({ ok: true });
    return db;
  }

  test('keeps the copy 6 days after the migration and removes it 8 days after', async () => {
    const db = await migrated();

    clock.set('2026-08-22T12:00:00+05:30');
    await pruneSafetyCopies(db, files, clock);
    expect(onDisk()).toEqual(['live.db', 'pre-migration-v3.db']);

    clock.set('2026-08-24T12:00:00+05:30');
    await pruneSafetyCopies(db, files, clock);
    expect(onDisk()).toEqual(['live.db']);
  });

  test.each([
    ['one minute short of seven days', '2026-08-23T11:59:00+05:30', ['live.db', 'pre-migration-v3.db']],
    ['at seven days exactly', '2026-08-23T12:00:00+05:30', ['live.db']],
  ])('%s', async (_label, at, left) => {
    const db = await migrated();
    clock.set(at);
    await pruneSafetyCopies(db, files, clock);
    expect(onDisk()).toEqual(left);
  });

  test('removes nothing when no migration has happened, and never a copy above the stored version', async () => {
    const db = await liveD02();
    await files.copyToName(db, safetyCopyName(2));
    clock.set('2027-01-01T12:00:00+05:30');
    await pruneSafetyCopies(db, files, clock);
    expect(onDisk()).toEqual(['live.db', 'pre-migration-v2.db']);

    // A failed upgrade to v2 after an old success: the stored version is 1, so its copy stays for support.
    await db.run('UPDATE app_meta SET last_migration_at = ?', [ANCHOR_TIMESTAMP]);
    await pruneSafetyCopies(db, files, clock);
    expect(onDisk()).toEqual(['live.db', 'pre-migration-v2.db']);
  });
});

describe('the startup hook (initializeDatabase)', () => {
  const deps = () => ({ clock, newId: seededIdGenerator('migrate') });

  test('migrates an older database on open', async () => {
    const db = await liveD02();

    expect(await initializeDatabase(db, { ...deps(), files, registry: CHAIN })).toEqual({
      ok: true,
      value: { created: false },
    });

    expect(await version(db)).toBe(3);
    expect(onDisk()).toEqual(['live.db', 'pre-migration-v3.db']);
  });

  test('passes a failed migration to the caller', async () => {
    const db = await liveD02();

    const result = await initializeDatabase(db, {
      ...deps(),
      files,
      registry: [ADD_COLUMN, step(2, 'SELECT nothing FROM nowhere')],
    });

    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed' } });
    expect(await version(db)).toBe(1);
  });

  test('without the file operations an older database is refused and left as it is', async () => {
    const db = await liveD02();
    const before = await canonicalDump(db);

    const result = await initializeDatabase(db, { ...deps(), registry: CHAIN });

    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed', cause: 'migration_files_missing' } });
    expect(await canonicalDump(db)).toBe(before);
  });

  test('a fresh install is created at the latest version through the same schema path, with no copy', async () => {
    const db = await open('live.db');

    expect(await initializeDatabase(db, { ...deps(), files, registry: CHAIN })).toEqual({
      ok: true,
      value: { created: true },
    });

    expect(await version(db)).toBe(3);
    expect(await columnNames(db, 'transactions')).toContain('test_tag');
    expect(onDisk()).toEqual(['live.db']);
  });
});

/**
 * The shipped registry against a database written as version 1 wrote it, in SQL that never changes. Empty today.
 * With a later version, this fails if the pre-flight, the fingerprint or the staging seed cannot use a v1 schema.
 */
describe('every released version reaches the current one', () => {
  test('a v1 database with entries', async () => {
    const db = await open('live.db');
    const bank = '00000000-0000-4000-8000-000000000101';
    await db.transaction(async (tx) => {
      for (const statement of SCHEMA_V1_STATEMENTS) await tx.exec(statement);
      await seedSystemState(tx, { at: ANCHOR_TIMESTAMP, schemaVersion: 1, installId: INSTALL_ID });
      await tx.run('INSERT INTO preferences (id) VALUES (1)');
      await tx.run(
        `INSERT INTO accounts (id, name, class, subtype, created_at, updated_at) VALUES (?, 'Bank', 'asset', 'bank', ?, ?)`,
        [bank, ANCHOR_TIMESTAMP, ANCHOR_TIMESTAMP],
      );
      await tx.run(
        `INSERT INTO transactions (id, kind, amount_paise, date, from_account_id, to_account_id, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-000000000201', 'start', 500000, '2026-08-01', 'starting_balance', ?, ?, ?)`,
        [bank, ANCHOR_TIMESTAMP, ANCHOR_TIMESTAMP],
      );
    });

    expect(await migrate(db, files, clock)).toEqual({ ok: true, value: { from: 1, to: SCHEMA_VERSION } });
    expect((await runStartupChecks(db, { clock })).ok).toBe(true);
    expect(await balances(db)).toEqual({ Bank: 500000 });
  });

  test('restore staging opens at version 1', async () => {
    const staging = await openStaging(files, ddlFor(1), { schemaVersion: 1, at: ANCHOR_TIMESTAMP });
    expect(await version(staging)).toBe(1);
  });
});
