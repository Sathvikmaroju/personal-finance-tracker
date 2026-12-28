/** @jest-environment node */
/// <reference types="node" />
/**
 * D-05 Irregular income (freelancer), 18 months (doc 23): 1-3 payments a month, two months with none, CV > 0.5,
 * steady spending. Reconciled per month through the report read and `periodFigures` (ReportService does the same).
 */
import { canonicalDump } from '../../data/dump';
import { accountRepository } from '../../data/repositories/accountRepository';
import { categoryRepository } from '../../data/repositories/categoryRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { runStartupChecks } from '../../data/startupChecks';
import { SYSTEM_IDS } from '../../domain/entities';
import { checkLedger } from '../../domain/invariants';
import { periodFigures } from '../../domain/metrics/periodMetrics';
import { addDays } from '../../domain/listing';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, testClock } from '../clock';
import { buildD05 } from '../d05';
import { sha256Hex } from '../hash';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

const MONTHS = [
  '2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10',
  '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07',
];

/**
 * Pinned after reading the dump (Phase 4 T12): accounts 4 (Bank, Cash, Outside, starting balance), categories 16,
 * payees 6, transactions 842 (2 start, 30 in, 36 move, 774 out), preferences 1, app_meta 1, no other rows.
 * Balances: Bank ₹9,58,269 and Cash ₹279, as in the manifest.
 * Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only.
 */
const D05_DUMP_SHA256 = 'c888f9f2282a6791577e776fd3d37d3e236805ac078f787d8c8850cfbd865035';

const spec = buildD05();
const monthOf = (date: string) => date.slice(0, 7);
const incomeOf = (month: string) => spec.manifest.receivedByMonth[month] ?? 0;
const zeroMonths = MONTHS.filter((m) => incomeOf(m) === 0);

describe('D-05 shape', () => {
  test('Bank and Cash, 18 months to 2026-07, rows in date order, nothing after the anchor', () => {
    expect(spec.id).toBe('D-05');
    expect(spec.accounts.map((a) => [a.name, a.subtype])).toEqual([
      ['Bank', 'bank'],
      ['Cash', 'cash'],
    ]);
    const dates = spec.transactions.map((t) => t.date);
    expect(dates).toEqual([...dates].sort());
    expect(dates.every((d) => d <= ANCHOR_DATE)).toBe(true);
    expect([...new Set(dates.map(monthOf))]).toEqual(MONTHS);
    expect(new Set(spec.transactions.map((t) => t.ref)).size).toBe(spec.transactions.length);
  });

  test('1-3 payments a month, two months with none, each month at most ₹2,40,000', () => {
    expect(zeroMonths).toHaveLength(2);
    for (const month of MONTHS) {
      const ins = spec.transactions.filter((t) => t.kind === 'in' && monthOf(t.date) === month);
      if (zeroMonths.includes(month)) expect(ins).toEqual([]);
      else {
        expect(ins.length).toBeGreaterThanOrEqual(1);
        expect(ins.length).toBeLessThanOrEqual(3);
      }
      expect(incomeOf(month)).toBeLessThanOrEqual(24000000);
    }
    const counts = MONTHS.map((m) => spec.transactions.filter((t) => t.kind === 'in' && monthOf(t.date) === m).length);
    expect(new Set(counts)).toEqual(new Set([0, 1, 2, 3]));
  });

  test('the monthly income has a coefficient of variation above 0.5', () => {
    const incomes = MONTHS.map(incomeOf);
    const mean = incomes.reduce((s, v) => s + v, 0) / incomes.length;
    const variance = incomes.reduce((s, v) => s + (v - mean) * (v - mean), 0) / incomes.length;
    expect(Math.sqrt(variance) / mean).toBeGreaterThan(0.5);
  });

  test('spending is steady', () => {
    const spent = MONTHS.map((m) => spec.manifest.spentByMonth[m]);
    expect(Math.min(...spent)).toBeGreaterThan(0);
    expect(Math.max(...spent) / Math.min(...spent)).toBeLessThan(1.3);
  });

  test('neither account goes below zero', () => {
    const balances: Record<string, number> = {};
    for (const a of spec.accounts) balances[a.name] = a.opening;
    for (const t of spec.transactions) {
      if (t.from !== null) balances[t.from] -= t.amount;
      if (t.to !== null) balances[t.to] += t.amount;
      expect(balances.Bank).toBeGreaterThanOrEqual(0);
      expect(balances.Cash).toBeGreaterThanOrEqual(0);
    }
    expect(spec.manifest.balancesByAccount).toEqual(balances);
  });

  test('two builds give the same spec, another seed differs', () => {
    expect(buildD05()).toEqual(spec);
    expect(buildD05('pf-tracker-v2').transactions).not.toEqual(spec.transactions);
  });
});

describe('D-05 loaded', () => {
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded?.db.close();
  });

  test('two builds give byte-identical dumps, and the hash is pinned', async () => {
    const other = await loadDataset(buildD05());
    try {
      const dump = await canonicalDump(loaded.db);
      expect(await canonicalDump(other.db)).toBe(dump);
      expect(sha256Hex(dump)).toBe(D05_DUMP_SHA256);
    } finally {
      await other.db.close();
    }
  });

  test('every month, Spent and Received reconcile with the manifest', async () => {
    const accounts = await accountRepository(loaded.db).listAll();
    const categories = await categoryRepository(loaded.db).list({ includeSystem: true });
    for (const month of MONTHS) {
      const end = addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1);
      const rows = await transactionRepository(loaded.db).reportRows(`${month}-01`, end, []);
      const figures = periodFigures(rows, accounts, categories);
      expect(figures.spent).toBe(spec.manifest.spentByMonth[month]);
      expect(figures.received).toBe(incomeOf(month));
      // T-45 / T-58: a month with no income has no Kept %, and its spending is unaffected.
      expect(figures.keptPct === null).toBe(zeroMonths.includes(month));
      const summary = await loaded.services.transactionQuery.summary({ period: { month } });
      expect([summary.spent, summary.received]).toEqual([spec.manifest.spentByMonth[month], incomeOf(month)]);
    }
  });

  test("every month's overview Spent equals the manifest", async () => {
    for (const month of MONTHS) {
      const report = await loaded.services.reports.overview({ month });
      expect([month, report.spent.value]).toEqual([month, spec.manifest.spentByMonth[month]]);
    }
  });

  test('balances equal the manifest', async () => {
    for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
      expect(await loaded.services.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
    }
  });

  test('T-86 form: every write asserted INV-01 for exactly its touched accounts and the ledger is valid', async () => {
    const { outcomes, accountIds } = loaded;
    expect(outcomes).toHaveLength(spec.accounts.length + spec.transactions.length);
    outcomes.forEach((o, i) => {
      expect(o.ok).toBe(true);
      if (!o.ok) return;
      let touched: string[];
      if (i < spec.accounts.length) touched = [accountIds[spec.accounts[i].name], SYSTEM_IDS.startingBalance];
      else {
        const t = spec.transactions[i - spec.accounts.length];
        touched = [t.from, t.to].filter((n): n is string => n !== null).map((n) => accountIds[n]);
      }
      expect([...o.value.assertedAccountIds].sort()).toEqual(touched.sort());
      expect(o.value.canonicalVersion).toBe(i + 1);
    });
    const txs = await transactionRepository(loaded.db).listAll();
    expect(checkLedger(await accountRepository(loaded.db).listAll(), txs)).toEqual([]);
    expect(txs.filter((t) => t.kind !== 'start')).toHaveLength(spec.manifest.transactionCount);
    expect(await runStartupChecks(loaded.db, { clock: testClock(ANCHOR_TIMESTAMP) })).toEqual({ ok: true, failures: [] });
  });
});
