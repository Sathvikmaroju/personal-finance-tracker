/** @jest-environment node */
/// <reference types="node" />
/**
 * The Writer's bulk path (Phase 7 Task 12; PL7-4, PL7-5, PL7-14, PL7-19, PL7-23, T-120, FX-10).
 * Oracles are plain SQL counts and reads over the databases, or the source dataset itself; never the bulk path.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { paise } from '../../../domain/money';
import type { DatasetSpec } from '../../../testfixtures/dataset';
import { ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { buildD01 } from '../../../testfixtures/d01';
import { buildD02 } from '../../../testfixtures/d02';
import { buildD02Bills } from '../../../testfixtures/d02bills';
import { buildD06 } from '../../../testfixtures/d06';
import { loadDataset, type LoadedDataset } from '../../../testfixtures/load';
import { canonicalDump } from '../../dump';
import { SCHEMA_V1_STATEMENTS } from '../../schema/v1';
import { createNodeDatabaseFiles } from '../../sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase, SqlExecutor } from '../../sqlite/sqlDatabase';
import { createWriter, type Writer } from '../../writer';
import { BULK_STEPS, type BulkSeams, type BulkStep } from '../bulkWrite';
import { loadSnapshot, openStaging, portableDump, readSnapshot, STAGING_NAME, tableSpecs } from '../snapshot';

jest.setTimeout(180000);

/** The restoring install's first launch: not the source's. */
const LATER = '2026-12-28T09:30:00+05:30';
const LIVE_BACKUP_AT = '2026-12-01T08:00:00+05:30';
const STAGING_BACKUP_AT = '2026-08-15T10:00:00+05:30';
const SYSTEM_IDS = ['starting_balance', 'outside', 'interest', 'not_recorded'];
const USER_TABLES = [
  'accounts',
  'categories',
  'payees',
  'transactions',
  'commitments',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
];

const v1Schema = async (ex: SqlExecutor) => {
  for (const statement of SCHEMA_V1_STATEMENTS) await ex.exec(statement);
};

let folder = '';
let files: DatabaseFiles;
const opened: SqlDatabase[] = [];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'pf-bulk-'));
  files = createNodeDatabaseFiles(folder, 'live.db');
});

afterEach(async () => {
  await files.remove(STAGING_NAME);
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(folder, { recursive: true, force: true });
});

/** `track: false` keeps the handle out of `opened`, so a hung write cannot also hang `afterEach`. */
async function live(build: () => DatasetSpec, track = true): Promise<LoadedDataset> {
  const loaded = await loadDataset(build());
  if (track) opened.push(loaded.db);
  await loaded.db.run('UPDATE preferences SET last_backup_at = ? WHERE id = 1', [LIVE_BACKUP_AT]);
  return loaded;
}

/** A correction and its balance check on the first account (a stored `resulting_transaction_id`). */
async function addCorrectedCheck(loaded: LoadedDataset): Promise<void> {
  const account = Object.values(loaded.accountIds)[0];
  const prompt = await loaded.services.balanceChecks.prepare(account);
  if (!prompt.ok) throw new Error(prompt.error.rule);
  const checked = await loaded.services.balanceChecks.submit(account, paise(prompt.value.appBalance + 100), prompt.value.appBalance);
  expect(checked.ok).toBe(true);
}

/** One manual link and one skip, so bill rows are stored, one of them holding a transaction (`matched_transaction_id`). */
async function addStoredBillRows(loaded: LoadedDataset): Promise<void> {
  let linked = false;
  let skipped = false;
  for (const { commitment, overdue } of await loaded.services.commitments.list()) {
    for (const due of overdue) {
      if (!linked) {
        const [candidate] = await loaded.services.commitments.linkCandidates(commitment.id, due.dueDate);
        if (candidate !== undefined) {
          expect((await loaded.services.commitments.link(commitment.id, due.dueDate, candidate.id)).ok).toBe(true);
          linked = true;
          continue;
        }
      }
      if (!skipped) {
        expect((await loaded.services.commitments.skip(commitment.id, due.dueDate)).ok).toBe(true);
        skipped = true;
      }
    }
  }
  expect([linked, skipped]).toEqual([true, true]);
}

/** A staging database holding `build`'s data, loaded as a restore loads it, from an install with another first launch. */
async function staging(build: () => DatasetSpec, tweak?: (source: LoadedDataset) => Promise<void>): Promise<{ db: SqlDatabase; source: SqlDatabase }> {
  const source = await loadDataset(build());
  opened.push(source.db);
  await source.db.run(`UPDATE preferences SET palette = 'berry', month_start_day = 5, last_backup_at = ?`, [STAGING_BACKUP_AT]);
  if (tweak) await tweak(source);
  const read = await source.db.transaction((tx) => readSnapshot(tx));
  if (!read.ok) throw new Error(read.error.rule);
  const db = await openStaging(files, v1Schema, { schemaVersion: 1, at: LATER });
  await loadSnapshot(db, read.value, await tableSpecs(db));
  return { db, source: source.db };
}

interface DeviceFacts {
  install_id: string;
  last_migration_at: string | null;
  canonical_version: number;
  schema_version: number;
  last_backup_at: string | null;
}

async function facts(db: SqlExecutor): Promise<DeviceFacts> {
  const meta = (await db.get<Omit<DeviceFacts, 'last_backup_at'>>(
    'SELECT install_id, last_migration_at, canonical_version, schema_version FROM app_meta WHERE id = 1',
  ))!;
  const prefs = (await db.get<{ last_backup_at: string | null }>('SELECT last_backup_at FROM preferences WHERE id = 1'))!;
  return { ...meta, last_backup_at: prefs.last_backup_at };
}

const keepOf = (f: DeviceFacts) => ({ installId: f.install_id, lastMigrationAt: f.last_migration_at, lastBackupAt: f.last_backup_at });

async function count(db: SqlExecutor, sql: string): Promise<number> {
  return (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`))!.n;
}

/** Each table's IDs in rowid order. */
async function rowidOrder(db: SqlExecutor): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const table of USER_TABLES) out[table] = (await db.all<{ id: unknown }>(`SELECT id FROM ${table} ORDER BY rowid`)).map((r) => r.id);
  return out;
}

const writerOn = (db: SqlDatabase, bulkSeams?: BulkSeams): Writer => createWriter(db, { clock: testClock(LATER), bulkSeams });

describe('replaceAll (PL7-5)', () => {
  test('replacing D-02 with D-06 gives D-06, in rowid order, and keeps the device facts', async () => {
    const { db } = await live(buildD02);
    const before = await facts(db);
    const { db: stage, source } = await staging(buildD06);

    expect(await writerOn(db).replaceAll(stage, keepOf(before))).toEqual({ ok: true, value: undefined });

    expect(await portableDump(db)).toBe(await portableDump(source));
    expect(await rowidOrder(db)).toEqual(await rowidOrder(source));
    for (const table of USER_TABLES) expect(await count(db, table)).toBe(await count(source, table));
    const after = await facts(db);
    expect(after).toEqual({ ...before, canonical_version: before.canonical_version + 1 });
    expect(after.last_backup_at).toBe(LIVE_BACKUP_AT);
    // Every other preference comes from the backup (PL7-4, OQ7-6).
    expect(await db.get('SELECT palette, month_start_day FROM preferences')).toEqual({ palette: 'berry', month_start_day: 5 });
    // The device keeps its own system rows.
    const systemTimes = await db.all<{ created_at: string }>(
      `SELECT created_at FROM accounts WHERE id IN ('starting_balance', 'outside')
       UNION ALL SELECT created_at FROM categories WHERE id IN ('interest', 'not_recorded')`,
    );
    expect(systemTimes.map((r) => r.created_at)).not.toContain(LATER);
  });

  test.each(BULK_STEPS.map((step) => [step]))('T-120: a fault at %s leaves the live data byte-identical', async (step) => {
    const { db } = await live(buildD02Bills);
    const before = await canonicalDump(db);
    const { db: stage } = await staging(buildD06);

    const result = await writerOn(db, { failAt: step }).replaceAll(stage, keepOf(await facts(db)));

    expect(result).toMatchObject({ ok: false, error: { type: 'StorageError', rule: 'write_failed', cause: 'InjectedFault' } });
    expect(await canonicalDump(db)).toBe(before);
  });

  test('the pause hook sees every step in order', async () => {
    const { db } = await live(buildD01);
    const { db: stage } = await staging(buildD01);
    const seen: BulkStep[] = [];
    const result = await writerOn(db, { pause: async (step) => void seen.push(step) }).replaceAll(stage, keepOf(await facts(db)));
    expect(result.ok).toBe(true);
    expect(seen).toEqual(['after_deletes', 'after_inserts', 'check', 'dump_compare']);
  });

  test('D-02B with matched bill rows and a corrected balance check: replace fires no SET NULL or cascade', async () => {
    const loaded = await live(buildD02Bills);
    await addCorrectedCheck(loaded);
    await addStoredBillRows(loaded);
    const { db } = loaded;
    expect(await count(db, 'commitment_occurrences WHERE matched_transaction_id IS NOT NULL')).toBeGreaterThan(0);
    expect(await count(db, 'balance_checks WHERE resulting_transaction_id IS NOT NULL')).toBeGreaterThan(0);
    expect(await count(db, 'payees WHERE usual_category_id IS NOT NULL')).toBeGreaterThan(0);
    const { db: stage, source } = await staging(buildD02Bills);

    expect(await writerOn(db).replaceAll(stage, keepOf(await facts(db)))).toEqual({ ok: true, value: undefined });
    expect(await portableDump(db)).toBe(await portableDump(source));
  });

  test('a D-06 back stored after its parent does not trip RESTRICT', async () => {
    const { db } = await live(buildD06);
    expect(await count(db, `transactions WHERE kind = 'back'`)).toBeGreaterThan(0);
    const { db: stage, source } = await staging(buildD01);

    expect(await writerOn(db).replaceAll(stage, keepOf(await facts(db)))).toEqual({ ok: true, value: undefined });
    expect(await portableDump(db)).toBe(await portableDump(source));
  });

  test('a staging copy with an INV-01 overflow is refused, the live data untouched, and the log holds codes only', async () => {
    const { db } = await live(buildD02);
    const before = await canonicalDump(db);
    const { db: stage } = await staging(buildD01, async ({ db: source }) => {
      const bank = (await source.get<{ id: string }>(`SELECT id FROM accounts WHERE name = 'Bank'`))!.id;
      const salary = (await source.get<{ id: string }>(`SELECT id FROM categories WHERE kind = 'in' ORDER BY rowid LIMIT 1`))!.id;
      for (const id of ['00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f002']) {
        await source.run(
          `INSERT INTO transactions (id, kind, amount_paise, date, to_account_id, category_id, created_at, updated_at)
           VALUES (?, 'in', ?, '2026-08-16', ?, ?, ?, ?)`,
          [id, 2 ** 52, bank, salary, ANCHOR_TIMESTAMP, ANCHOR_TIMESTAMP],
        );
      }
    });
    const logsBefore = await count(db, 'diagnostics_log');

    const result = await writerOn(db).replaceAll(stage, keepOf(await facts(db)));

    expect(result).toMatchObject({ ok: false, error: { type: 'StorageError', rule: 'restore_check_failed', cause: 'INV-01' } });
    expect(await canonicalDump(db)).toBe(before);
    const rows = await db.all<Record<string, unknown>>('SELECT event, rule, table_name, record_id FROM diagnostics_log ORDER BY id');
    expect(rows.length).toBe(logsBefore + 1);
    expect(rows[rows.length - 1]).toMatchObject({ event: 'invariant_failure', rule: 'INV-01', table_name: 'accounts' });
    expect(JSON.stringify(rows)).not.toContain(String(2 ** 52));
  });

  test('a staging system row that differs from the device is refused by the dump compare', async () => {
    const { db } = await live(buildD01);
    const before = await canonicalDump(db);
    const { db: stage } = await staging(buildD01);
    await stage.run(`UPDATE categories SET name = 'Fees' WHERE id = 'interest'`);

    const result = await writerOn(db).replaceAll(stage, keepOf(await facts(db)));

    expect(result).toMatchObject({ ok: false, error: { rule: 'restore_check_failed', cause: 'portable_dump_mismatch' } });
    expect(await canonicalDump(db)).toBe(before);
  });

  test('a live row marked as a system row under its own ID is still removed: deletes go by the four system IDs', async () => {
    const { db } = await live(buildD01);
    await db.run(
      `INSERT INTO categories (id, name, icon, kind, is_system, created_at, updated_at)
       VALUES ('00000000-0000-4000-8000-00000000e001', 'Rogue', 'tag', 'out', 1, ?, ?)`,
      [ANCHOR_TIMESTAMP, ANCHOR_TIMESTAMP],
    );
    const { db: stage, source } = await staging(buildD01);

    expect(await writerOn(db).replaceAll(stage, keepOf(await facts(db)))).toEqual({ ok: true, value: undefined });
    expect(await count(db, `categories WHERE name = 'Rogue'`)).toBe(0);
    expect(await portableDump(db)).toBe(await portableDump(source));
  });

  test('a staging database at another schema version is refused', async () => {
    const { db } = await live(buildD01);
    const before = await canonicalDump(db);
    const { db: stage } = await staging(buildD01);
    await stage.run('UPDATE app_meta SET schema_version = 2');

    const result = await writerOn(db).replaceAll(stage, keepOf(await facts(db)));

    expect(result).toMatchObject({ ok: false, error: { rule: 'restore_check_failed', cause: 'staging_schema_version' } });
    expect(await canonicalDump(db)).toBe(before);
  });

  test('the live database cannot be its own staging copy (it would wait for its own lock)', async () => {
    const { db } = await live(buildD01, false);
    expect(await writerOn(db).replaceAll(db, keepOf(await facts(db)))).toMatchObject({
      ok: false,
      error: { rule: 'write_failed', cause: 'staging_is_live' },
    });
    opened.push(db); // only once the call has returned: a regression times out here instead of hanging afterEach
  }, 10000);

  test('replaceAll holds the write queue: a write queued during it does not start its transaction until it ends', async () => {
    const { db } = await live(buildD01);
    const { db: stage } = await staging(buildD01);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    // The connection serialises its own transactions, so the queue is seen by when `transaction` is called, not by
    // the order in which the writes finish.
    const events: string[] = [];
    const watched: SqlDatabase = {
      ...db,
      transaction: (fn) => {
        events.push('begin');
        return db.transaction(fn).finally(() => events.push('end'));
      },
    };
    const writer = writerOn(watched, {
      pause: async (step) => {
        if (step === 'after_deletes') await gate;
      },
    });
    const replacing = writer.replaceAll(stage, keepOf(await facts(db)));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const noting = writer.recordBackupTime('2026-12-28T10:00:00+05:30');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events).toEqual(['begin']);
    release();
    expect((await replacing).ok).toBe(true);
    expect((await noting).ok).toBe(true);
    expect(events).toEqual(['begin', 'end', 'begin', 'end']);
  });

  test('a staging read that fails for another reason is not reported as a schema-version refusal', async () => {
    const { db } = await live(buildD01);
    const before = await canonicalDump(db);
    const { db: stage } = await staging(buildD01);
    const failing: SqlExecutor = {
      ...stage,
      get: async (sql, params) => {
        if (/app_meta/.test(sql)) throw new TypeError('disk I/O');
        return stage.get(sql, params);
      },
    };

    const result = await writerOn(db).replaceAll(failing, keepOf(await facts(db)));

    expect(result).toMatchObject({ ok: false, error: { rule: 'write_failed', cause: 'TypeError' } });
    expect(await canonicalDump(db)).toBe(before);
  });

  test('a staging database with no app_meta row is refused as staging_schema_version', async () => {
    const { db } = await live(buildD01);
    const { db: stage } = await staging(buildD01);
    await stage.run('DELETE FROM app_meta');
    expect(await writerOn(db).replaceAll(stage, keepOf(await facts(db)))).toMatchObject({
      ok: false,
      error: { rule: 'restore_check_failed', cause: 'staging_schema_version' },
    });
  });

  test('a staging bill row marked matched with no transaction is refused by INV-08, the live data untouched', async () => {
    const { db } = await live(buildD02);
    const before = await canonicalDump(db);
    const { db: stage } = await staging(buildD02Bills, async (source) => {
      await addStoredBillRows(source);
      await source.db.run(`UPDATE commitment_occurrences SET matched_transaction_id = NULL WHERE status = 'matched'`);
    });

    const result = await writerOn(db).replaceAll(stage, keepOf(await facts(db)));

    expect(result).toMatchObject({ ok: false, error: { rule: 'restore_check_failed', cause: 'INV-08' } });
    expect(await canonicalDump(db)).toBe(before);
  });

  test('a flag-only finding (balance_check_link) does not refuse the restore, as it does not stop the app opening', async () => {
    const { db } = await live(buildD01);
    const { db: stage, source } = await staging(buildD01, async (loaded) => {
      await addCorrectedCheck(loaded);
      await loaded.db.run(`UPDATE balance_checks SET resulting_transaction_id = NULL WHERE outcome = 'corrected'`);
    });
    expect(await count(stage, `balance_checks WHERE outcome = 'corrected' AND resulting_transaction_id IS NULL`)).toBe(1);

    expect(await writerOn(db).replaceAll(stage, keepOf(await facts(db)))).toEqual({ ok: true, value: undefined });
    expect(await portableDump(db)).toBe(await portableDump(source));
  });

  test.each<[string, (stage: SqlDatabase) => Promise<void>, Record<string, string>]>([
    [
      'a cell that is not a safe integer or text',
      async (stage) => {
        await stage.exec('PRAGMA ignore_check_constraints = ON');
        await stage.exec(`UPDATE transactions SET amount_paise = 1.5 WHERE rowid = (SELECT MIN(rowid) FROM transactions)`);
      },
      { type: 'StorageError', rule: 'snapshot_invalid' },
    ],
    ['a column the live database does not have', (stage) => stage.exec('ALTER TABLE payees ADD COLUMN colour TEXT'), { rule: 'backup_unknown_table' }],
    ['no preferences row', async (stage) => void (await stage.run('DELETE FROM preferences')), { rule: 'backup_corrupt' }],
  ])('a staging database with %s returns its refusal and leaves the live data untouched', async (_name, spoil, error) => {
    const { db } = await live(buildD01);
    const before = await canonicalDump(db);
    const { db: stage } = await staging(buildD01);
    await spoil(stage);

    expect(await writerOn(db).replaceAll(stage, keepOf(await facts(db)))).toMatchObject({ ok: false, error });
    expect(await canonicalDump(db)).toBe(before);
  });
});

describe('eraseUserData (PL7-14, FX-10)', () => {
  async function erasable(): Promise<SqlDatabase> {
    const loaded = await live(buildD02Bills);
    await addCorrectedCheck(loaded);
    await addStoredBillRows(loaded);
    return loaded.db;
  }

  test('erase on D-02B removes every user row but categories, payees and preferences, and fires no SET NULL', async () => {
    const db = await erasable();
    const categories = await db.all('SELECT * FROM categories ORDER BY rowid');
    const payees = await db.all('SELECT * FROM payees ORDER BY rowid');
    const preferences = await db.all('SELECT * FROM preferences');
    const systemAccounts = await db.all(`SELECT * FROM accounts WHERE id IN ('starting_balance', 'outside') ORDER BY rowid`);
    const expected = {
      commitment_occurrences: await count(db, 'commitment_occurrences'),
      commitment_amount_history: await count(db, 'commitment_amount_history'),
      balance_checks: await count(db, 'balance_checks'),
      spending_limits: await count(db, 'spending_limits'),
      transactions: await count(db, 'transactions'),
      commitments: await count(db, 'commitments'),
      accounts: (await count(db, 'accounts')) - 2,
    };
    for (const n of Object.values(expected)) expect(n).toBeGreaterThan(0);
    const before = await facts(db);

    const result = await writerOn(db).eraseUserData({ removePayees: false });

    expect(result).toEqual({ ok: true, value: { removed: expected } });
    for (const table of ['transactions', 'commitments', 'commitment_amount_history', 'commitment_occurrences', 'spending_limits', 'balance_checks']) {
      expect(await count(db, table)).toBe(0);
    }
    expect(await db.all('SELECT * FROM accounts ORDER BY rowid')).toEqual(systemAccounts);
    expect(await db.all('SELECT * FROM categories ORDER BY rowid')).toEqual(categories);
    expect(await db.all('SELECT * FROM payees ORDER BY rowid')).toEqual(payees);
    expect(await db.all('SELECT * FROM preferences')).toEqual(preferences);
    expect(await facts(db)).toEqual({ ...before, canonical_version: before.canonical_version + 1 });
  });

  test('removePayees: true removes the payees too', async () => {
    const db = await erasable();
    const payees = await count(db, 'payees');
    expect(payees).toBeGreaterThan(0);
    const result = await writerOn(db).eraseUserData({ removePayees: true });
    expect(result.ok && result.value.removed.payees).toBe(payees);
    expect(await count(db, 'payees')).toBe(0);
    expect(await count(db, 'categories')).toBeGreaterThan(SYSTEM_IDS.length - 2);
  });

  test('erase on D-06 does not trip RESTRICT on a back', async () => {
    const { db } = await live(buildD06);
    expect((await writerOn(db).eraseUserData({ removePayees: false })).ok).toBe(true);
    expect(await count(db, 'transactions')).toBe(0);
  });

  test.each([['after_deletes' as const], ['check' as const]])('T-120: a fault at %s leaves the live data byte-identical', async (step) => {
    const db = await erasable();
    const before = await canonicalDump(db);
    const seen: BulkStep[] = [];
    const result = await writerOn(db, { failAt: step, pause: async (s) => void seen.push(s) }).eraseUserData({ removePayees: true });
    expect(result).toMatchObject({ ok: false, error: { rule: 'write_failed', cause: 'InjectedFault' } });
    expect(await canonicalDump(db)).toBe(before);
    expect(seen).toEqual(step === 'check' ? ['after_deletes', 'check'] : ['after_deletes']);
  });
});

describe('recordBackupTime (PL7-23)', () => {
  test('writes the time with no canonical_version bump, so a pending Undo still applies', async () => {
    const { db, services, accountIds } = await live(buildD01);
    const category = (await services.categories.list()).find((c) => c.kind === 'out')!;
    const recorded = await services.transactions.record({
      chip: 'Spent',
      amount: paise(1234),
      date: '2026-08-16',
      accountId: accountIds.Bank,
      categoryId: category.id,
    });
    if (!recorded.ok) throw new Error(recorded.error.rule);
    const before = await facts(db);
    const dump = await portableDump(db);

    expect(await writerOn(db).recordBackupTime('2026-12-28T10:00:00+05:30')).toEqual({ ok: true, value: undefined });

    expect(await facts(db)).toEqual({ ...before, last_backup_at: '2026-12-28T10:00:00+05:30' });
    expect(await portableDump(db)).toBe(dump);
    expect(await services.undo.apply()).toEqual({ ok: true, value: undefined });
    expect(await db.get('SELECT id FROM transactions WHERE id = ?', [recorded.value])).toBeUndefined();
  });

  test('a time that is not a timestamp is refused and nothing changes', async () => {
    const { db } = await live(buildD01);
    const before = await canonicalDump(db);
    const result = await writerOn(db).recordBackupTime('yesterday');
    expect(result).toMatchObject({ ok: false, error: { rule: 'write_failed', cause: 'invalid_timestamp' } });
    expect(await canonicalDump(db)).toBe(before);
  });
});

describe('the delete order (PL7-19)', () => {
  /** The DELETE statements the bulk path runs, in order. */
  function deletesOn(db: SqlDatabase): { db: SqlDatabase; deletes: string[] } {
    const deletes: string[] = [];
    const wrap = (ex: SqlExecutor): SqlExecutor => ({
      ...ex,
      run: (sql, params) => {
        if (/^\s*DELETE/i.test(sql)) deletes.push(sql.replace(/\s+/g, ' ').trim());
        return ex.run(sql, params);
      },
    });
    return { db: { ...db, transaction: (fn) => db.transaction((tx) => fn(wrap(tx))) }, deletes };
  }

  const FIRST = [
    'DELETE FROM commitment_occurrences WHERE 1 = 1',
    'DELETE FROM commitment_amount_history WHERE 1 = 1',
    'DELETE FROM balance_checks WHERE 1 = 1',
    'DELETE FROM spending_limits WHERE 1 = 1',
    "DELETE FROM transactions WHERE kind = 'back'",
    'DELETE FROM transactions WHERE 1 = 1',
    'DELETE FROM commitments WHERE 1 = 1',
  ];

  test('replace: children before parents, backs before the rows they came back from, system rows kept by ID', async () => {
    const { db } = await live(buildD01);
    const { db: stage } = await staging(buildD01);
    const watched = deletesOn(db);
    expect((await writerOn(watched.db).replaceAll(stage, keepOf(await facts(db)))).ok).toBe(true);
    expect(watched.deletes).toEqual([
      ...FIRST,
      'DELETE FROM payees WHERE 1 = 1',
      'DELETE FROM accounts WHERE id NOT IN (?, ?)',
      'DELETE FROM categories WHERE id NOT IN (?, ?)',
    ]);
  });

  test.each([
    [false, ['DELETE FROM accounts WHERE id NOT IN (?, ?)']],
    [true, ['DELETE FROM payees WHERE 1 = 1', 'DELETE FROM accounts WHERE id NOT IN (?, ?)']],
  ])('erase (removePayees %s): the same order, stopping after accounts', async (removePayees, tail) => {
    const { db } = await live(buildD01);
    const watched = deletesOn(db);
    expect((await writerOn(watched.db).eraseUserData({ removePayees })).ok).toBe(true);
    expect(watched.deletes).toEqual([...FIRST, ...tail]);
  });
});
