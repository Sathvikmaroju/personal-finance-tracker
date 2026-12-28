/** @jest-environment node */
/// <reference types="node" />
/**
 * D-08 Cash-heavy user, 12 months (doc 23): the correction mechanism at realistic frequency. T-84 (EX-05), the
 * `Not recorded` treatment (D-19a) and the T-86 form.
 */
import { canonicalDump } from '../../data/dump';
import { accountRepository } from '../../data/repositories/accountRepository';
import { balanceCheckRepository } from '../../data/repositories/balanceCheckRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { runStartupChecks } from '../../data/startupChecks';
import { checkBalanceCheckLinks } from '../../domain/balanceCheck';
import { SYSTEM_IDS, type Transaction, type TransactionId } from '../../domain/entities';
import { checkLedger } from '../../domain/invariants';
import { addDays, isPickableCategory } from '../../domain/listing';
import { paise } from '../../domain/money';
import { ANCHOR_TIMESTAMP, testClock } from '../clock';
import { buildD08 } from '../d08';
import type { GeneratedTransaction } from '../dataset';
import { sha256Hex } from '../hash';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

const MONTHS = [
  '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01',
  '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07',
];

/**
 * Pinned at the first green load (Phase 3 T17): 12 months, Bank and Cash, 16 balance checks.
 * Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only.
 */
const D08_DUMP_SHA256 = 'cebba9ee97037a28595510acaf66a29d7a5e12ef0202ac638acf8bc382cfe0d0';

const spec = buildD08();
const monthOf = (t: GeneratedTransaction) => t.date.slice(0, 7);
const checksOn = (account: string) => spec.transactions.filter((t) => t.kind === 'check' && t.from === account);

/** The balance of both accounts before and after every row, by plain integer sums over the spec. */
function walk(): { row: GeneratedTransaction; before: number; after: Record<string, number> }[] {
  const balances: Record<string, number> = {};
  for (const a of spec.accounts) balances[a.name] = a.opening;
  return spec.transactions.map((row) => {
    const before = row.from === null ? 0 : balances[row.from];
    if (row.kind === 'check') balances[row.from!] = row.reported!;
    else {
      if (row.from !== null) balances[row.from] -= row.amount;
      if (row.to !== null) balances[row.to] += row.amount;
    }
    return { row, before, after: { ...balances } };
  });
}

describe('D-08 shape', () => {
  test('Bank and Cash, rows in date order over 2025-08 to 2026-07', () => {
    expect(spec.id).toBe('D-08');
    expect(spec.accounts.map((a) => [a.name, a.subtype])).toEqual([
      ['Bank', 'bank'],
      ['Cash', 'cash'],
    ]);
    const dates = spec.transactions.map((t) => t.date);
    expect(dates).toEqual([...dates].sort());
    expect([...new Set(spec.transactions.map(monthOf))]).toEqual(MONTHS);
    expect(new Set(spec.transactions.map((t) => t.ref)).size).toBe(spec.transactions.length);
  });

  test('one salary a month and a weekly ATM withdrawal', () => {
    const salaries = spec.transactions.filter((t) => t.kind === 'in');
    expect(salaries.map((t) => [monthOf(t), t.to, t.category])).toEqual(MONTHS.map((m) => [m, 'Bank', 'Salary']));
    const moves = spec.transactions.filter((t) => t.kind === 'move');
    expect(moves).toHaveLength(53);
    expect(moves.every((t) => t.from === 'Bank' && t.to === 'Cash' && t.amount > 0)).toBe(true);
    expect(moves.slice(1).map((t) => t.date)).toEqual(moves.slice(0, -1).map((t) => addDays(t.date, 7)));
  });

  test('about 60 % of each month’s entered spending is from Cash', () => {
    for (const month of MONTHS) {
      const outs = spec.transactions.filter((t) => t.kind === 'out' && monthOf(t) === month);
      const total = outs.reduce((s, t) => s + t.amount, 0);
      const cash = outs.filter((t) => t.from === 'Cash').reduce((s, t) => s + t.amount, 0);
      expect(cash / total).toBeGreaterThan(0.57);
      expect(cash / total).toBeLessThan(0.63);
    }
  });

  test('12 Cash checks, one on the last day of each month, each ₹200 to ₹1,400 short', () => {
    const lastDays = MONTHS.map((m) => addDays(`${addDays(`${m}-28`, 4).slice(0, 7)}-01`, -1));
    expect(checksOn('Cash').map((t) => t.date)).toEqual(lastDays);
    const drifts = walk()
      .filter((s) => s.row.kind === 'check' && s.row.from === 'Cash')
      .map((s) => s.row.reported! - s.before);
    expect(drifts).toHaveLength(12);
    for (const d of drifts) {
      expect(d).toBeGreaterThanOrEqual(-140000);
      expect(d).toBeLessThanOrEqual(-20000);
    }
    expect(new Set(drifts).size).toBeGreaterThan(1);
  });

  test('4 Bank checks, every third month, all matched', () => {
    expect(checksOn('Bank').map((t) => t.date)).toEqual(['2025-10-31', '2026-01-31', '2026-04-30', '2026-07-31']);
    for (const s of walk().filter((x) => x.row.kind === 'check' && x.row.from === 'Bank')) {
      expect(s.row.reported).toBe(s.before);
    }
  });

  test('neither account goes below zero', () => {
    for (const s of walk()) {
      expect(s.after.Bank).toBeGreaterThanOrEqual(0);
      expect(s.after.Cash).toBeGreaterThanOrEqual(0);
    }
  });

  test('two builds give the same spec', () => {
    expect(buildD08()).toEqual(spec);
  });
});

describe('D-08 loaded', () => {
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded.db.close();
  });

  async function linkFailures(): Promise<string[]> {
    const txById = new Map<TransactionId, Transaction>(
      (await transactionRepository(loaded.db).listAll()).map((t) => [t.id, t]),
    );
    return checkBalanceCheckLinks(await balanceCheckRepository(loaded.db).listAll(), txById);
  }
  const startupFailures = async () =>
    (await runStartupChecks(loaded.db, { clock: testClock(ANCHOR_TIMESTAMP) })).failures;

  test('two builds give byte-identical dumps', async () => {
    const other = await loadDataset(buildD08());
    try {
      const dump = await canonicalDump(loaded.db);
      expect(await canonicalDump(other.db)).toBe(dump);
      expect(sha256Hex(dump)).toBe(D08_DUMP_SHA256);
    } finally {
      await other.db.close();
    }
  });

  test('balances equal the manifest', async () => {
    expect(Object.keys(spec.manifest.balancesByAccount)).toEqual(['Bank', 'Cash']);
    for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
      expect(await loaded.services.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
    }
  });

  test('12 corrections and 4 matched checks, every link correct', async () => {
    const checks = await balanceCheckRepository(loaded.db).listAll();
    const fixes = checks.filter((c) => c.accountId === loaded.accountIds.Cash);
    const matched = checks.filter((c) => c.accountId === loaded.accountIds.Bank);
    expect(fixes).toHaveLength(12);
    expect(fixes.every((c) => c.outcome === 'corrected' && c.resultingTransactionId !== null)).toBe(true);
    expect(matched).toHaveLength(4);
    expect(matched.every((c) => c.difference === 0 && c.resultingTransactionId === null)).toBe(true);
    expect(spec.manifest.kindCounts.correction).toBe(12);
    const rows = await transactionRepository(loaded.db).listAll();
    expect(rows.filter((t) => t.kind !== 'start')).toHaveLength(spec.manifest.transactionCount);
    expect(await linkFailures()).toEqual([]);
  });

  test('every month, Spent matches the manifest and Not recorded is its own visible line', async () => {
    const query = loaded.services.transactionQuery;
    expect(Object.keys(spec.manifest.spentByMonth)).toEqual(MONTHS);
    expect(Object.keys(spec.manifest.notRecordedByMonth)).toEqual(MONTHS);
    for (const month of MONTHS) {
      const period = { month };
      expect((await query.summary({ period })).spent).toBe(spec.manifest.spentByMonth[month]);
      expect(await query.summary({ period, kind: 'correction' })).toMatchObject({
        count: 1,
        spent: spec.manifest.notRecordedByMonth[month],
      });
      const page = await query.list({ period, kind: 'correction' });
      expect(page.rows.map((t) => [t.kind, t.categoryId, t.fromAccountId])).toEqual([
        ['correction', SYSTEM_IDS.notRecorded, loaded.accountIds.Cash],
      ]);
    }
  });

  test('no category holds a correction: the category totals plus Not recorded make up Spent', async () => {
    const query = loaded.services.transactionQuery;
    const categories = (await loaded.services.categories.list({ kind: 'out', includeSystem: true })).filter((c) =>
      isPickableCategory(c, 'out'),
    );
    for (const month of MONTHS) {
      const period = { month };
      let inCategories = 0;
      for (const c of categories) inCategories += (await query.summary({ period, categoryId: c.id })).spent;
      expect(inCategories).toBe(spec.manifest.spentByMonth[month] - spec.manifest.notRecordedByMonth[month]);
      // Not recorded, filtered as a category, holds exactly the month's from-side corrections.
      expect((await query.summary({ period, categoryId: SYSTEM_IDS.notRecorded })).spent).toBe(spec.manifest.notRecordedByMonth[month]);
    }
  });

  test('T-86 form: every write asserted INV-01 for exactly its touched accounts and the ledger is valid', async () => {
    const { outcomes, accountIds } = loaded;
    expect(outcomes).toHaveLength(spec.accounts.length + spec.transactions.length);
    outcomes.forEach((o, i) => {
      expect(o.ok).toBe(true);
      if (!o.ok) return;
      let touched: string[];
      if (i < spec.accounts.length) touched = [accountIds[spec.accounts[i].name], 'starting_balance'];
      else {
        const t = spec.transactions[i - spec.accounts.length];
        touched = [t.from, t.to].filter((n): n is string => n !== null).map((n) => accountIds[n]);
      }
      expect([...o.value.assertedAccountIds].sort()).toEqual(touched.sort());
      expect(o.value.canonicalVersion).toBe(i + 1);
    });
    const accounts = await accountRepository(loaded.db).listAll();
    expect(checkLedger(accounts, await transactionRepository(loaded.db).listAll())).toEqual([]);
    expect(await loaded.db.get("SELECT COUNT(*) AS n FROM diagnostics_log WHERE event = 'invariant_failure'")).toEqual({ n: 0 });
    expect(await startupFailures()).toEqual([]); // flag-only failures too
  });

  // Last: it changes the loaded database.
  test('T-84: editing a correction’s amount updates its check’s difference in the same write', async () => {
    const checks = balanceCheckRepository(loaded.db);
    const before = (await checks.listAll()).find((c) => c.accountId === loaded.accountIds.Cash)!;
    const id = before.resultingTransactionId!;
    const correction = (await transactionRepository(loaded.db).getById(id))!;
    const version = await metaRepository(loaded.db).canonicalVersion();
    const cashBefore = spec.manifest.balancesByAccount.Cash;

    const amount = paise(correction.amount + 5000);
    expect((await loaded.services.transactions.edit(id, { amount, expectedUpdatedAt: correction.updatedAt })).ok).toBe(true);

    expect(await checks.getById(before.id)).toEqual({ ...before, difference: -amount });
    expect(await metaRepository(loaded.db).canonicalVersion()).toBe(version + 1);
    expect(await loaded.services.accounts.balance(loaded.accountIds.Cash)).toEqual({ ok: true, value: cashBefore - 5000 });
    expect(await linkFailures()).toEqual([]);
    expect(await startupFailures()).toEqual([]);
  });
});
