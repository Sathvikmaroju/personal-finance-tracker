/** @jest-environment node */
/// <reference types="node" />
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServices, startServices, type AppStartup, type SessionServices } from '../../application/createServices';
import { buildCorrection } from '../../domain/balanceCheck';
import type { Transaction } from '../../domain/entities';
import { ERROR_MESSAGES } from '../../domain/errors';
import { paise } from '../../domain/money';
import type { Clock, IdGenerator } from '../../domain/time';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import { nodeHasher } from '../../testfixtures/hash';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { createNodeFilePort, type NodeFilePortOptions, type NodeFilePort } from '../../testfixtures/nodeFilePort';
import type { RecoveryService } from '../../application/recoveryService';
import type { Migration } from '../migrations/registry';
import { safetyCopyName } from '../migrations/runner';
import { DAMAGED_NAME, STAGING_NAME } from '../portability/snapshot';
import { transactionRepository } from '../repositories/transactionRepository';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase } from '../sqlite/sqlDatabase';
import { checkAtStartup, checkDatabase, runStartupChecks } from '../startupChecks';

jest.setTimeout(120000);

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

interface Small {
  db: SqlDatabase;
  cashId: string;
  /** Every account and transaction ID: the only IDs a diagnostics row may hold. */
  knownIds: Set<string>;
  spentId: string;
  backId: string;
  receivedId: string;
}

/** A small ledger: two accounts, one spend of 1000.00, one refund of 400.00 against it, one income. */
async function smallDb(): Promise<Small> {
  const db = openNodeSqliteDatabase(':memory:');
  const created = await createServices({ db, clock, newId: counterIds() });
  if (!created.ok) throw new Error('createServices failed');
  const { accounts, transactions, categories } = created.value;
  const bank = await accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(500000) });
  const cash = await accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(20000) });
  if (!bank.ok || !cash.ok) throw new Error('account create failed');
  const cats = await categories.list();
  const out = cats.find((c) => c.kind === 'out')!;
  const inc = cats.find((c) => c.kind === 'in')!;
  const spent = await transactions.record({
    chip: 'Spent',
    amount: paise(100000),
    date: '2026-08-16',
    accountId: bank.value,
    categoryId: out.id,
  });
  const received = await transactions.record({
    chip: 'Received',
    amount: paise(30000),
    date: '2026-08-16',
    accountId: cash.value,
    categoryId: inc.id,
  });
  if (!spent.ok || !received.ok) throw new Error('record failed');
  const back: Transaction = {
    id: idFor(9001),
    kind: 'back',
    amount: paise(40000),
    date: '2026-08-16',
    time: null,
    fromAccountId: null,
    toAccountId: bank.value,
    categoryId: null,
    payeeId: null,
    note: null,
    essential: null,
    repeating: null,
    backOfId: spent.value,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: AT,
    updatedAt: AT,
  };
  await transactionRepository(db).insert(back); // the fixture is built clean; the corruption comes later
  const knownIds = new Set<string>(['starting_balance', 'outside', bank.value, cash.value]);
  for (const r of await db.all<{ id: string }>('SELECT id FROM transactions')) knownIds.add(r.id);
  return { db, cashId: cash.value, knownIds, spentId: spent.value, backId: back.id, receivedId: received.value };
}

/** A database that delegates everything, except that `intercept` may answer a read first. */
function wrapped(db: SqlDatabase, intercept: (sql: string) => unknown[] | undefined): SqlDatabase {
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, params) => db.run(sql, params),
    get: async (sql, params) => (intercept(sql) ?? [await db.get(sql, params)])[0] as never,
    all: async (sql, params) => (intercept(sql) ?? (await db.all(sql, params))) as never,
    transaction: (fn) => db.transaction(fn),
    close: () => db.close(),
  };
}

const checks = (r: { failures: { check: string }[] }): string[] => r.failures.map((f) => f.check);

describe('startup checks on a clean database', () => {
  test('a clean D-02 passes the startup checks', async () => {
    const { db } = await loadDataset(buildD02());
    try {
      expect(await runStartupChecks(db, { clock })).toEqual({ ok: true, failures: [] });
      expect(await db.get('SELECT COUNT(*) AS n FROM diagnostics_log')).toEqual({ n: 0 });
    } finally {
      await db.close();
    }
  });

  test('a clean small ledger and an empty fresh database both pass', async () => {
    const s = await smallDb();
    expect(await runStartupChecks(s.db, { clock })).toEqual({ ok: true, failures: [] });
    await s.db.close();
    const fresh = openNodeSqliteDatabase(':memory:');
    expect((await createServices({ db: fresh, clock, newId: counterIds() })).ok).toBe(true);
    expect(await runStartupChecks(fresh, { clock })).toEqual({ ok: true, failures: [] });
    await fresh.close();
  });
});

describe('startup checks detect corruption', () => {
  let s: Small;
  beforeEach(async () => {
    s = await smallDb();
  });
  afterEach(async () => {
    await s.db.close();
  });

  const diagnostics = (): Promise<{ event: string; rule: string; table_name: string | null; record_id: string | null }[]> =>
    s.db.all('SELECT event, rule, table_name, record_id FROM diagnostics_log ORDER BY id');

  test('T-125: an FK violation written with foreign_keys off is detected', async () => {
    await s.db.exec('PRAGMA foreign_keys = OFF');
    await s.db.run("UPDATE transactions SET to_account_id = 'ghost' WHERE kind = 'in'");
    const report = await runStartupChecks(s.db, { clock });
    expect(report.ok).toBe(false);
    expect(checks(report)).toContain('foreign_key_check');
    expect(report.failures.find((f) => f.check === 'foreign_key_check')!.recordIds).toEqual([s.receivedId]);
  });

  test('an over-refund written out of band is detected (INV-06)', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run('UPDATE transactions SET amount_paise = 150000 WHERE id = ?', [s.backId]);
    const report = await runStartupChecks(s.db, { clock });
    expect(checks(report)).toContain('INV-06');
    expect(report.failures.find((f) => f.check === 'INV-06')!.recordIds).toEqual(
      expect.arrayContaining([s.spentId, s.backId]),
    );
  });

  test('a REAL amount written out of band is reported as INV-15, not thrown', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run('UPDATE transactions SET amount_paise = 1.5 WHERE id = ?', [s.spentId]);
    expect(await runStartupChecks(s.db, { clock })).toEqual({
      ok: false,
      failures: [{ check: 'INV-15', recordIds: [s.spentId] }],
    });
  });

  test('a zero amount written out of band is reported as INV-15', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run('UPDATE transactions SET amount_paise = 0 WHERE id = ?', [s.receivedId]);
    expect(await runStartupChecks(s.db, { clock })).toEqual({
      ok: false,
      failures: [{ check: 'INV-15', recordIds: [s.receivedId] }],
    });
  });

  test('a spend that touches StartingBalance is detected (INV-10)', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run("UPDATE transactions SET to_account_id = 'starting_balance' WHERE id = ?", [s.spentId]);
    const report = await runStartupChecks(s.db, { clock });
    expect(report.failures).toContainEqual({ check: 'INV-10', recordIds: [s.spentId] });
  });

  test('a back whose parent is missing is detected (INV-11)', async () => {
    await s.db.exec('PRAGMA foreign_keys = OFF');
    await s.db.run("UPDATE transactions SET back_of_id = 'ghost' WHERE id = ?", [s.backId]);
    const report = await runStartupChecks(s.db, { clock });
    expect(report.failures).toContainEqual({ check: 'INV-11', recordIds: [s.backId] });
    expect(checks(report)).toContain('foreign_key_check');
    expect(report.ok).toBe(false); // a flag-only failure never hides a blocking one
  });

  test('a spend with no must-pay flag is detected (INV-12)', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run('UPDATE transactions SET essential = NULL WHERE id = ?', [s.spentId]);
    const report = await runStartupChecks(s.db, { clock });
    expect(report.failures).toContainEqual({ check: 'INV-12', recordIds: [s.spentId] });
  });

  test('one integrity check per start, also with a flag-only finding, which is still logged', async () => {
    const c = await correctedCheck();
    await s.db.run('DELETE FROM transactions WHERE id = ?', [c.correctionId]);
    let integrityChecks = 0;
    const counting = wrapped(s.db, (sql) => {
      if (sql === 'PRAGMA integrity_check') integrityChecks += 1;
      return undefined;
    });

    expect(await checkAtStartup(counting, { clock })).toEqual([]);

    expect(integrityChecks).toBe(1);
    expect(await diagnostics()).toEqual([
      { event: 'startup_check_failure', rule: 'balance_check_link', table_name: 'balance_checks', record_id: c.checkId },
    ]);
  });

  /** A spend-side correction of 5.00 on Cash and the check that names it, stored directly (the service is Task 7). */
  async function correctedCheck(): Promise<{ checkId: string; correctionId: string }> {
    const correctionId = idFor(9201);
    const checkId = idFor(9202);
    await transactionRepository(s.db).insert(
      buildCorrection({ id: correctionId, accountId: s.cashId, side: 'from', amount: paise(500), date: '2026-08-16', time: '12:00', at: AT }),
    );
    await s.db.run(
      `INSERT INTO balance_checks (id, account_id, checked_at, user_reported_paise, app_balance_paise, difference_paise,
                                   outcome, resulting_transaction_id)
       VALUES (?, ?, ?, 49500, 50000, -500, 'corrected', ?)`,
      [checkId, s.cashId, AT, correctionId],
    );
    return { checkId, correctionId };
  }

  test('a check that agrees with its correction passes, and so does an ignored check', async () => {
    await correctedCheck();
    await s.db.run(
      `INSERT INTO balance_checks (id, account_id, checked_at, user_reported_paise, app_balance_paise, difference_paise, outcome)
       VALUES (?, ?, ?, 49500, 49500, 0, 'ignored')`,
      [idFor(9203), s.cashId, AT],
    );
    expect(await runStartupChecks(s.db, { clock })).toEqual({ ok: true, failures: [] });
  });

  test('a corrected check whose correction is deleted (link set to null) is balance_check_link, logged by check ID; it does not block opening (EX-05 flags)', async () => {
    const c = await correctedCheck();
    await transactionRepository(s.db).deleteById(c.correctionId); // ON DELETE SET NULL; the outcome stays 'corrected'
    expect(await runStartupChecks(s.db, { clock })).toEqual({
      ok: true,
      failures: [{ check: 'balance_check_link', recordIds: [c.checkId] }],
    });
    expect(await diagnostics()).toEqual([
      { event: 'startup_check_failure', rule: 'balance_check_link', table_name: 'balance_checks', record_id: c.checkId },
    ]);
  });

  test('a corrected check whose correction was deleted with foreign keys off is balance_check_link', async () => {
    const c = await correctedCheck();
    await s.db.exec('PRAGMA foreign_keys = OFF');
    await s.db.run('DELETE FROM transactions WHERE id = ?', [c.correctionId]);
    const report = await runStartupChecks(s.db, { clock });
    expect(report.failures).toContainEqual({ check: 'balance_check_link', recordIds: [c.checkId] });
    expect(checks(report)).toContain('foreign_key_check');
  });

  test('a stored check outcome that cannot be decoded is reported as integrity_check, not thrown', async () => {
    const c = await correctedCheck();
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run("UPDATE balance_checks SET outcome = 'maybe' WHERE id = ?", [c.checkId]);
    expect(await runStartupChecks(s.db, { clock })).toEqual({
      ok: false,
      failures: [{ check: 'integrity_check', recordIds: [] }],
    });
  });

  test('every failure is logged with IDs and codes only', async () => {
    await s.db.exec('PRAGMA foreign_keys = OFF');
    await s.db.run("UPDATE transactions SET to_account_id = 'ghost' WHERE kind = 'in'");
    await runStartupChecks(s.db, { clock });
    const rows = await diagnostics();
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.event).toBe('startup_check_failure');
      expect(r.rule).toMatch(/^(integrity_check|foreign_key_check|INV-\d\d)$/);
      expect(r.record_id === null || s.knownIds.has(r.record_id)).toBe(true);
      expect(['transactions', 'accounts', 'payees', null]).toContain(r.table_name);
    }
    expect(rows.map((r) => r.rule)).toContain('foreign_key_check');
  });

  test('createServices refuses a corrupted database with a plain message', async () => {
    await s.db.exec('PRAGMA foreign_keys = OFF');
    await s.db.run("UPDATE transactions SET to_account_id = 'ghost' WHERE kind = 'in'");
    const result = await createServices({ db: s.db, clock, newId: counterIds() });
    expect(result).toMatchObject({ ok: false, error: { type: 'StorageError', rule: 'startup_check_failed' } });
    if (!result.ok) {
      expect(result.error.message).toBe(ERROR_MESSAGES.startup_check_failed);
      expect(result.error.message).not.toMatch(/\d/); // no amount, ID or code
    }
    expect(await diagnostics()).toEqual([]); // D-C13: nothing is written into a damaged database
  });
  test('two MAX_SAFE_INTEGER inflows overflow the balance and are reported as INV-01', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run('UPDATE transactions SET amount_paise = ? WHERE id = ?', [Number.MAX_SAFE_INTEGER, s.receivedId]);
    const second = (await transactionRepository(s.db).getById(s.receivedId))!;
    await transactionRepository(s.db).insert({ ...second, id: idFor(9002) });
    const report = await runStartupChecks(s.db, { clock });
    expect(report.failures).toContainEqual({ check: 'INV-01', recordIds: [s.cashId] });
  });

  test('a failed file-level integrity_check is reported with no IDs and logged with null table and ID', async () => {
    const damaged = wrapped(s.db, (sql) =>
      sql === 'PRAGMA integrity_check' ? [{ integrity_check: 'row 3 missing from index' }] : undefined,
    );
    expect(await runStartupChecks(damaged, { clock })).toEqual({
      ok: false,
      failures: [{ check: 'integrity_check', recordIds: [] }],
    });
    expect(await diagnostics()).toEqual([
      { event: 'startup_check_failure', rule: 'integrity_check', table_name: null, record_id: null },
    ]);
  });

  test('a stored flag that cannot be decoded is reported as integrity_check', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run('UPDATE accounts SET is_archived = 2 WHERE id = ?', [s.cashId]);
    expect(await runStartupChecks(s.db, { clock })).toEqual({
      ok: false,
      failures: [{ check: 'integrity_check', recordIds: [] }],
    });
  });

  test('a stored transaction kind that cannot be decoded is reported as integrity_check, not thrown', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run("UPDATE transactions SET kind = 'refund' WHERE kind = 'in'");
    expect(await runStartupChecks(s.db, { clock })).toEqual({
      ok: false,
      failures: [{ check: 'integrity_check', recordIds: [] }],
    });
  });

  test('a foreign-key violation in each of two tables is logged with its own table and no extra queries per row', async () => {
    await s.db.exec('PRAGMA foreign_keys = OFF');
    await s.db.run("UPDATE transactions SET to_account_id = 'ghost' WHERE kind = 'in'");
    await s.db.run(
      `INSERT INTO payees (id, name, normalized_name, usual_category_id, times_used, first_seen, last_seen)
       VALUES (?, 'P', 'p', 'ghost', 0, ?, ?)`,
      [idFor(9100), AT, AT],
    );
    const report = await runStartupChecks(s.db, { clock });
    expect(report.failures.find((f) => f.check === 'foreign_key_check')!.recordIds.sort()).toEqual(
      [s.receivedId, idFor(9100)].sort(),
    );
    const rows = (await diagnostics()).filter((r) => r.rule === 'foreign_key_check');
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ record_id: s.receivedId, table_name: 'transactions' }),
        expect.objectContaining({ record_id: idFor(9100), table_name: 'payees' }),
      ]),
    );
  });

  test('an unexpected error while loading the ledger is not hidden as integrity_check', async () => {
    const broken = wrapped(s.db, (sql) => {
      if (sql.includes('FROM accounts')) throw new Error('boom 123');
      return undefined;
    });
    await expect(runStartupChecks(broken, { clock })).rejects.toThrow('boom 123');
  });

  test('createServices maps an unexpected check error to startup_check_failed without leaking its message', async () => {
    const broken = wrapped(s.db, (sql) => {
      if (sql.includes('FROM accounts')) throw new Error('secret payee Asha 123');
      return undefined;
    });
    const result = await createServices({ db: broken, clock, newId: counterIds() });
    expect(result).toMatchObject({ ok: false, error: { rule: 'startup_check_failed' } });
    if (!result.ok) {
      expect(result.error.message).toBe(ERROR_MESSAGES.startup_check_failed);
      expect(JSON.stringify(result.error)).not.toContain('Asha');
    }
  });
});

describe('checkDatabase: the read-only check (PL7-29)', () => {
  let s: Small;
  beforeEach(async () => {
    s = await smallDb();
  });
  afterEach(async () => {
    await s.db.close();
  });

  const logged = async (): Promise<number> => (await s.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM diagnostics_log'))!.n;

  test('inside an open transaction it neither deadlocks nor writes, and it reports what the startup checks report', async () => {
    await s.db.exec('PRAGMA ignore_check_constraints = ON');
    await s.db.run('UPDATE transactions SET amount_paise = 150000 WHERE id = ?', [s.backId]);
    const before = await logged();

    const inside = await s.db.transaction(async (tx) => {
      const changes = (await tx.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
      const findings = await checkDatabase(tx, { integrity: false });
      expect((await tx.get<{ n: number }>('SELECT total_changes() AS n'))!.n).toBe(changes);
      return findings;
    });

    expect(inside.map((f) => f.check)).toEqual(['INV-06']);
    expect(inside[0].recordIds).toEqual(expect.arrayContaining([s.spentId, s.backId]));
    expect(await logged()).toBe(before);
    // The logging wrapper still logs, through the same checks.
    expect(checks(await runStartupChecks(s.db, { clock }))).toEqual(['INV-06']);
    expect(await logged()).toBeGreaterThan(before);
  });

  test('integrity: false skips PRAGMA integrity_check; integrity: true runs it', async () => {
    const seen: string[] = [];
    const watching = wrapped(s.db, (sql) => {
      seen.push(sql);
      return undefined;
    });
    expect(await checkDatabase(watching, { integrity: false })).toEqual([]);
    expect(seen.some((sql) => /integrity_check/.test(sql))).toBe(false);
    expect(await checkDatabase(watching, { integrity: true })).toEqual([]);
    expect(seen.some((sql) => /integrity_check/.test(sql))).toBe(true);
  });

  test('a foreign-key finding carries the table of each record, for the log', async () => {
    await s.db.exec('PRAGMA foreign_keys = OFF');
    await s.db.run("UPDATE transactions SET to_account_id = 'ghost' WHERE kind = 'in'");
    const findings = await checkDatabase(s.db, { integrity: true });
    const fk = findings.find((f) => f.check === 'foreign_key_check')!;
    expect(fk.recordIds).toEqual([s.receivedId]);
    expect(fk.tableById?.get(s.receivedId)).toBe('transactions');
    expect(await logged()).toBe(0);
  });
});

describe('startServices: the app startup (Phase 7 Task 19)', () => {
  const LIVE = 'live.db';
  let root = '';
  let dbDir = '';
  let userDir = '';
  const started: AppStartup[] = [];

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'pf-startup-'));
    dbDir = join(root, 'db');
    userDir = join(root, 'user');
    mkdirSync(dbDir);
    mkdirSync(userDir);
  });
  afterEach(async () => {
    for (const s of started.splice(0)) await s.close().catch(() => undefined);
    rmSync(root, { recursive: true, force: true });
  });

  const path = (name: string) => join(dbDir, name);
  /** A new `DatabaseFiles` each time, as after an app restart. */
  const freshFiles = () => createNodeDatabaseFiles(dbDir, LIVE);

  async function start(
    over: {
      files?: DatabaseFiles;
      registry?: readonly Migration[];
      at?: string;
      port?: Partial<NodeFilePortOptions>;
      /** A port the test holds, to script its picker. */
      filePort?: NodeFilePort;
    } = {},
  ): Promise<AppStartup> {
    const filePort = over.filePort ?? createNodeFilePort({ root: userDir, ...over.port });
    const startup = await startServices({
      files: over.files ?? freshFiles(),
      liveName: LIVE,
      filePort,
      hasher: nodeHasher,
      clock: testClock(over.at ?? ANCHOR_TIMESTAMP),
      newId: seededIdGenerator(`startup-${started.length}`),
      registry: over.registry,
    });
    started.push(startup);
    return startup;
  }

  function session(startup: AppStartup): SessionServices {
    if (startup.services === null) throw new Error(`no services: ${JSON.stringify(startup.outcome)}`);
    return startup.services;
  }

  /** The full recovery actions of a start that gave no services. */
  function recoveryOf(startup: AppStartup): RecoveryService {
    if (startup.recovery === null) throw new Error(`a session: ${JSON.stringify(startup.outcome)}`);
    return startup.recovery;
  }

  /** Plain SQL on the file, outside the app. */
  function sql<R>(name: string, query: string): R[] {
    const db = new DatabaseSync(path(name));
    try {
      return db.prepare(query).all().map((row) => ({ ...(row as object) }) as R);
    } finally {
      db.close();
    }
  }
  function change(name: string, statement: string): void {
    const db = new DatabaseSync(path(name));
    try {
      db.exec('PRAGMA foreign_keys = OFF');
      db.exec(statement);
    } finally {
      db.close();
    }
  }
  const accountCount = () => sql<{ n: number }>(LIVE, 'SELECT COUNT(*) AS n FROM accounts WHERE is_system = 0')[0]!.n;
  const storedVersion = () => sql<{ v: number }>(LIVE, 'SELECT schema_version AS v FROM app_meta')[0]!.v;
  const logRules = () => sql<{ rule: string }>(LIVE, 'SELECT rule FROM diagnostics_log ORDER BY id').map((r) => r.rule);

  /** One launch, one account with one spending dated last month, then the app is closed. */
  async function seeded(): Promise<void> {
    const startup = await start();
    const s = session(startup);
    const bank = await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(500000) });
    if (!bank.ok) throw new Error(bank.error.rule);
    const category = (await s.categories.list()).find((c) => c.kind === 'out')!;
    const spent = await s.transactions.record({
      chip: 'Spent',
      amount: paise(100000),
      date: '2026-07-10',
      accountId: bank.value,
      categoryId: category.id,
    });
    if (!spent.ok) throw new Error(spent.error.rule);
    await startup.close();
  }
  const damageForeignKey = () => change(LIVE, "UPDATE transactions SET from_account_id = 'ghost' WHERE kind = 'out'");

  test('a clean database gives ok, with the portability and recovery services wired to it', async () => {
    const startup = await start();
    expect(startup.outcome).toEqual({ kind: 'ok' });
    const s = session(startup);
    expect((await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(500000) })).ok).toBe(true);

    const made = await s.portability.backup.backup({ uri: userDir });

    expect(made).toMatchObject({ ok: true });
    expect(readdirSync(userDir)).toEqual([expect.stringMatching(/^pf-backup-2026-08-16-\d{4}\.json$/)]);
    expect((await s.preferences.get()).lastBackupAt).toBe(ANCHOR_TIMESTAMP);
    expect(await s.portability.erase.erase('erase everything')).toEqual({ ok: true, value: undefined });
    expect(accountCount()).toBe(0);
    expect(typeof s.portability.csv.importCsv).toBe('function');
    expect(typeof s.recovery.canRestore).toBe('function');
  });

  test('a corrupted database gives recovery with the check codes, and nothing is written into it', async () => {
    await seeded();
    damageForeignKey();

    const startup = await start();

    expect(startup.outcome).toEqual({ kind: 'recovery', checks: expect.arrayContaining(['foreign_key_check']) });
    expect(startup.services).toBeNull();
    expect(logRules()).toEqual([]);
    expect(await recoveryOf(startup).canRestore()).toBe(true);
  });

  test('a damaged schema page over data pages gives recovery, and nothing is created in the file', async () => {
    await seeded();
    const damaged = readFileSync(path(LIVE));
    damaged[100] = 0x0d; // the schema page as a leaf ...
    damaged.writeUInt16BE(0, 103); // ... with no cells
    writeFileSync(path(LIVE), damaged);
    expect(sql(LIVE, 'SELECT COUNT(*) AS n FROM sqlite_master')).toEqual([{ n: 0 }]);
    expect(sql<{ page_count: number }>(LIVE, 'PRAGMA page_count')[0]!.page_count).toBeGreaterThan(1);
    const before = readFileSync(path(LIVE));

    const startup = await start();

    expect(startup.outcome).toEqual({ kind: 'recovery', checks: ['schema_unreadable'] });
    expect(startup.services).toBeNull();
    expect(readFileSync(path(LIVE)).equals(before)).toBe(true);
  });

  test('a file of random bytes gives recovery', async () => {
    writeFileSync(path(LIVE), Buffer.alloc(8192, 7));
    const startup = await start();
    expect(startup.outcome).toEqual({ kind: 'recovery', checks: ['open_failed'] });
    expect(startup.services).toBeNull();
    expect(readFileSync(path(LIVE)).equals(Buffer.alloc(8192, 7))).toBe(true);
  });

  test('a database of a newer build gives newer', async () => {
    await seeded();
    change(LIVE, 'UPDATE app_meta SET schema_version = 2');
    const startup = await start();
    expect(startup.outcome).toEqual({ kind: 'newer' });
    expect(startup.services).toBeNull();
    expect(storedVersion()).toBe(2);
  });

  test('a leftover restore staging file is removed, whatever the outcome', async () => {
    writeFileSync(path(STAGING_NAME), 'left by a killed restore');
    expect((await start()).outcome).toEqual({ kind: 'ok' });
    expect(existsSync(path(STAGING_NAME))).toBe(false);
    await started[0]!.close();

    writeFileSync(path(LIVE), Buffer.alloc(8192, 7));
    writeFileSync(path(STAGING_NAME), 'left by a killed restore');
    expect((await start()).outcome.kind).toBe('recovery');
    expect(existsSync(path(STAGING_NAME))).toBe(false);
  });

  test('a split move is finished before the live name is opened: an aside database with no live one is recovery', async () => {
    writeFileSync(path(DAMAGED_NAME), Buffer.alloc(8192, 7));
    const startup = await start();
    expect(startup.outcome).toEqual({ kind: 'recovery', checks: ['aside_complete'] });
    expect(existsSync(path(LIVE))).toBe(false); // never a fresh install
  });

  test('a staging file that cannot be removed does not stop startup, and a code is logged', async () => {
    const real = freshFiles();
    const files: DatabaseFiles = {
      ...real,
      remove: (name) =>
        name === STAGING_NAME ? Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' })) : real.remove(name),
    };
    expect((await start({ files })).outcome).toEqual({ kind: 'ok' });
    expect(logRules()).toEqual(['staging_remove_failed:EBUSY']);
  });

  test('without the move primitives (the device before gate P7) a restore is refused and canRestore is false', async () => {
    writeFileSync(path(LIVE), Buffer.alloc(8192, 7));
    const files: DatabaseFiles = {
      ...freshFiles(),
      moveAside: undefined,
      asideState: undefined,
      undoMoveAside: undefined,
      removeSidecars: undefined,
    };
    const recovery = recoveryOf(await start({ files }));
    expect(await recovery.canRestore()).toBe(false);
    expect(await recovery.restoreFromBackup({ uri: 'x', name: 'x' }, { checksum: 'x' })).toMatchObject({
      ok: false,
      error: { rule: 'recovery_restore_unavailable' },
    });
    expect(readdirSync(dbDir)).toEqual([LIVE]);
  });

  test('a running session offers only the recovery actions that leave its database in place', async () => {
    const startup = await start();
    expect(Object.keys(session(startup).recovery).sort()).toEqual([
      'canRestore',
      'inspect',
      'pickBackup',
      'pickFolder',
      'salvageCsv',
    ]);
    expect(startup.recovery).toBeNull();
  });

  test('the recovery reads of a running session leave its database open', async () => {
    await seeded();
    const s = session(await start());
    expect(await s.recovery.canRestore()).toBe(true);
    expect(await s.recovery.salvageCsv({ uri: userDir })).toMatchObject({ ok: true, value: { unreadTables: [] } });
    expect((await s.accounts.listActive()).length).toBeGreaterThan(0);
  });

  test('close releases the live handle, also one that recovery left open', async () => {
    const files = freshFiles();
    const ok = await start({ files });
    expect(files.isOpen(LIVE)).toBe(true);
    await ok.close();
    expect(files.isOpen(LIVE)).toBe(false);

    writeFileSync(path(LIVE), Buffer.alloc(8192, 7));
    const after = freshFiles();
    const broken = await start({ files: after });
    expect(after.isOpen(LIVE)).toBe(false);
    expect(await recoveryOf(broken).reset('start again')).toEqual({ ok: true, value: undefined });
    expect(after.isOpen(LIVE)).toBe(true);
    await broken.close();
    expect(after.isOpen(LIVE)).toBe(false);
  });

  /** A step the test holds: `reached` resolves when the code under test gets there. */
  function held() {
    let release!: () => void;
    let arrive!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (arrive = resolve));
    return {
      release,
      reached,
      wait: async () => {
        arrive();
        await gate;
      },
    };
  }

  // Retry reloads while canRestore may still run: the next start moves files, so no old handle may be left.
  test('close waits for the recovery action that runs, and leaves no handle open', async () => {
    await seeded();
    change(LIVE, 'DELETE FROM app_meta');
    const files = freshFiles();
    const startup = await start({ files });
    const recovery = recoveryOf(startup);
    const step = held();
    const asideState = files.asideState!;
    files.asideState = async (name, toName) => {
      await step.wait();
      return asideState(name, toName);
    };
    const order: string[] = [];
    const answer = recovery.canRestore().then((can) => order.push(`canRestore ${can}`));
    await step.reached;

    const closed = startup.close().then(() => order.push('closed'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order).toEqual([]);

    step.release();
    await Promise.all([answer, closed]);
    expect(order).toEqual(['canRestore true', 'closed']);
    expect(files.isOpen(LIVE)).toBe(false);
  });

  test('close waits for the session actions that run or are queued, and leaves no handle open', async () => {
    await seeded();
    const step = held();
    const files = freshFiles();
    const startup = await start({ files, port: { pause: step.wait } });
    const s = session(startup);
    const order: string[] = [];
    const backup = s.portability.backup.backup({ uri: userDir }).then((r) => order.push(`backup ${r.ok}`));
    await step.reached;
    const answer = s.recovery.canRestore().then((can) => order.push(`canRestore ${can}`));

    const closed = startup.close().then(() => order.push('closed'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order).toEqual([]);

    step.release();
    await Promise.all([backup, answer, closed]);
    expect(order).toEqual(['backup true', 'canRestore true', 'closed']);
    expect(files.isOpen(LIVE)).toBe(false);
  });

  test('portability actions run one at a time: an erase waits for the backup that is writing', async () => {
    await seeded();
    let release!: () => void;
    let halfWritten!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (halfWritten = resolve));
    const s = session(
      await start({
        port: {
          pause: async () => {
            halfWritten();
            await held;
          },
        },
      }),
    );

    const backup = s.portability.backup.backup({ uri: userDir });
    await reached;
    let erased = false;
    const erase = s.portability.erase.erase('erase everything').then((r) => {
      erased = true;
      return r;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(erased).toBe(false);
    expect(accountCount()).toBe(1);

    release();
    expect(await backup).toMatchObject({ ok: true });
    expect(await erase).toEqual({ ok: true, value: undefined });
    expect(accountCount()).toBe(0);
  });

  test('the CSV file picker is not queued: it answers while a backup is writing', async () => {
    await seeded();
    let release!: () => void;
    let halfWritten!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (halfWritten = resolve));
    const filePort = createNodeFilePort({
      root: userDir,
      pause: async () => {
        halfWritten();
        await held;
      },
    });
    const s = session(await start({ filePort }));

    const backup = s.portability.backup.backup({ uri: userDir });
    await reached;
    filePort.queuePick(null);
    const first = await Promise.race([
      s.portability.csv.pickFiles().then(() => 'picked'),
      new Promise((resolve) => setTimeout(() => resolve('still waiting'), 500)),
    ]);
    release();
    expect(await backup).toMatchObject({ ok: true });
    expect(first).toBe('picked');
  });

  const nothing = { uri: 'nothing', name: 'nothing' };
  // Each call ends at once when it does not wait. Erase has the wrong word, so it would change nothing.
  const queuedActions: [string, (s: SessionServices) => Promise<unknown>][] = [
    ['backup', (s) => s.portability.backup.backup({ uri: userDir })],
    ['inspect', (s) => s.portability.backup.inspect(nothing)],
    ['restore', (s) => s.portability.backup.restore(nothing, { checksum: 'x' })],
    ['stage', (s) => s.portability.backup.stage('not a backup')],
    ['exportCsv', (s) => s.portability.csv.exportCsv({ kind: 'all' }, { uri: userDir })],
    ['validate', (s) => s.portability.csv.validate([nothing])],
    ['importCsv', (s) => s.portability.csv.importCsv('no-token')],
    ['failuresCsv', (s) => s.portability.csv.failuresCsv('no-token', { uri: userDir })],
    ['erase', (s) => s.portability.erase.erase('not the word')],
    ['recovery.inspect', (s) => s.recovery.inspect(nothing)],
    ['recovery.salvageCsv', (s) => s.recovery.salvageCsv({ uri: userDir })],
    ['recovery.canRestore', (s) => s.recovery.canRestore()],
  ];

  test.each(queuedActions)('%s waits for the action that runs', async (name, action) => {
    await seeded();
    let release!: () => void;
    let halfWritten!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (halfWritten = resolve));
    let holds = true;
    const s = session(
      await start({
        port: {
          pause: async () => {
            if (!holds) return; // only the first write is held
            holds = false;
            halfWritten();
            await held;
          },
        },
      }),
    );
    // The action that holds the queue: an export for the backup row, a backup for the others.
    const running =
      name === 'backup'
        ? s.portability.csv.exportCsv({ kind: 'all' }, { uri: userDir })
        : s.portability.backup.backup({ uri: userDir });
    await reached;

    let settled = false;
    const waiting = action(s).finally(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settled).toBe(false);

    release();
    await running;
    await waiting;
    expect(settled).toBe(true);
  });

  test('the import writes through the session Writer, so a closed period is marked revised', async () => {
    await seeded();
    const s = session(await start());
    const exported = await s.portability.csv.exportCsv({ kind: 'all' }, { uri: userDir });
    if (!exported.ok) throw new Error(exported.error.rule);
    const file = exported.value.files.find((f) => f.name.endsWith('-transactions.csv'))!;
    const id = sql<{ id: string }>(LIVE, "SELECT id FROM transactions WHERE kind = 'out'")[0]!.id;
    // The same row under a new ID is a new transaction.
    writeFileSync(file.uri, readFileSync(file.uri, 'utf8').replaceAll(id, '11111111-1111-4111-8111-111111111111'));
    expect((await s.reports.overview({ month: '2026-07' })).revised).toBe(false);

    const preview = await s.portability.csv.validate([file]);
    if (!preview.ok) throw new Error(preview.error.rule);
    expect(await s.portability.csv.importCsv(preview.value.token)).toMatchObject({ ok: true, value: { added: 1 } });

    expect((await s.reports.overview({ month: '2026-07' })).revised).toBe(true);
  });

  describe('a migrating build (D-C11)', () => {
    const step = (sqlText: string): Migration => ({ from: 1, to: 2, up: (ex) => ex.exec(sqlText) });
    const CHAIN = [step('ALTER TABLE transactions ADD COLUMN test_tag TEXT')];
    const WEEK_LATER = '2026-08-24T12:00:00+05:30';

    test('an older database migrates and gives ok; the safety copy goes after seven days', async () => {
      await seeded();
      const first = await start({ registry: CHAIN });
      expect(first.outcome).toEqual({ kind: 'ok' });
      expect(storedVersion()).toBe(2);
      expect(existsSync(path(safetyCopyName(2)))).toBe(true);
      await first.close();

      expect((await start({ registry: CHAIN, at: WEEK_LATER })).outcome).toEqual({ kind: 'ok' });
      expect(existsSync(path(safetyCopyName(2)))).toBe(false);
    });

    test('the safety copy stays while the startup checks fail', async () => {
      await seeded();
      await (await start({ registry: CHAIN })).close();
      damageForeignKey();

      expect((await start({ registry: CHAIN, at: WEEK_LATER })).outcome.kind).toBe('recovery');
      expect(existsSync(path(safetyCopyName(2)))).toBe(true);
    });

    test('a prune that throws leaves the outcome ok and logs a code', async () => {
      await seeded();
      await (await start({ registry: CHAIN })).close();
      const real = freshFiles();
      const files: DatabaseFiles = {
        ...real,
        remove: (name) =>
          name === safetyCopyName(2)
            ? Promise.reject(Object.assign(new Error('no'), { code: 'EACCES' }))
            : real.remove(name),
      };

      const startup = await start({ files, registry: CHAIN, at: WEEK_LATER });

      expect(startup.outcome).toEqual({ kind: 'ok' });
      expect((await session(startup).accounts.listActive()).length).toBeGreaterThan(0);
      expect(logRules()).toEqual(['safety_prune_failed:EACCES']);
    });

    test('a failing step gives recovery, and a second start still gives recovery', async () => {
      await seeded();
      const failing = [step('SELECT no_such_column')];
      for (let launch = 0; launch < 2; launch += 1) {
        const startup = await start({ registry: failing });
        expect(startup.outcome).toEqual({
          kind: 'recovery',
          checks: [expect.stringMatching(/^migration_failed_v2/)],
        });
        expect(startup.services).toBeNull();
      }
      expect(storedVersion()).toBe(1);
      expect(accountCount()).toBe(1);
    });

    test('a database that fails its checks before a migration gives recovery with the preflight cause', async () => {
      await seeded();
      damageForeignKey();

      const startup = await start({ registry: CHAIN });

      expect(startup.outcome).toEqual({
        kind: 'recovery',
        checks: [expect.stringMatching(/^preflight:.*foreign_key_check/)],
      });
      expect(startup.services).toBeNull();
      expect(storedVersion()).toBe(1);
      expect(existsSync(path(safetyCopyName(2)))).toBe(false);
      expect(logRules()).toEqual([]);
    });

    test.each([
      // A full device keeps its code as a second entry: the first says what refused.
      ['a full device', Object.assign(new Error('disk full'), { code: 'ENOSPC' }), ['database_copy_unverified', 'ENOSPC']],
      ['a copy that reads differently', new Error('database_copy_unverified'), ['database_copy_unverified']],
    ])('no verified safety copy (%s) gives recovery, never ok and never a fresh install', async (_name, fault, checks) => {
      await seeded();
      const files: DatabaseFiles = { ...freshFiles(), copyToName: () => Promise.reject(fault) };

      const startup = await start({ files, registry: CHAIN });

      expect(startup.outcome).toEqual({ kind: 'recovery', checks });
      expect(startup.services).toBeNull();
      expect(storedVersion()).toBe(1);
      expect(accountCount()).toBe(1);
    });
  });
});
