/** @jest-environment node */
/// <reference types="node" />
import { createServices } from '../../application/createServices';
import { buildCorrection } from '../../domain/balanceCheck';
import type { Transaction } from '../../domain/entities';
import { ERROR_MESSAGES } from '../../domain/errors';
import { paise } from '../../domain/money';
import type { Clock, IdGenerator } from '../../domain/time';
import { buildD02 } from '../../testfixtures/d02';
import { loadDataset } from '../../testfixtures/load';
import { transactionRepository } from '../repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../sqlite/sqlDatabase';
import { checkDatabase, runStartupChecks } from '../startupChecks';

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
    expect((await diagnostics()).map((r) => r.event)).toContain('startup_check_failure');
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
