/** @jest-environment node */
/// <reference types="node" />
import { canonicalDump } from '../../data/dump';
import { accountRepository } from '../../data/repositories/accountRepository';
import { categoryRepository } from '../../data/repositories/categoryRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { runStartupChecks } from '../../data/startupChecks';
import { SYSTEM_IDS } from '../../domain/entities';
import { checkLedger } from '../../domain/invariants';
import { periodFigures } from '../../domain/metrics/periodMetrics';
import { categoryShares, topThree } from '../../domain/metrics/shares';
import { ANCHOR_TIMESTAMP, testClock } from '../clock';
import { buildD02 } from '../d02';
import { buildD09 } from '../d09';
import type { DatasetSpec, GeneratedTransaction, Manifest } from '../dataset';
import { sha256Hex } from '../hash';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

const JULY = '2026-07';
/** The D-02 pin of t93.test.ts: building D-09 must not move it. Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only. */
const D02_DUMP_SHA256 = '48f3a1edb03b085e29053a46dc5db5c181e65bbb439eb258951ada51795b1617';
/**
 * Pinned after reading the dump (phase-4 Task 13): 6 accounts (4 + 2 system), 16 categories, 25 payees, 1188
 * transactions (1070 out, 14 in, 67 move, 34 back, 3 start), no balance check or correction.
 * July: salary and 6 moves kept from D-02; new purchases Rs 38,000 from Card and Bank; money back Rs 42,000, of which
 * Rs 6,000 is on Shopping bought 2026-04-17, 05-19, 05-31 and 06-19 (into Bank). Category nets: Shopping -6,000,
 * Transport 1,970, Food & Groceries 30, the other three 0.
 * Balances in paise (equal to the manifest): Bank 68690100, Card 101500 (in credit), Cash 1482100, UPI wallet 1205900.
 * Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only.
 */
const D09_DUMP_SHA256 = '1dfe8d4f8887a26c7c16dd54ea8328eb6d3b8304d23c4ccdad599df379205ab2';

const d02: DatasetSpec = buildD02();
const spec: DatasetSpec = buildD09();
let loaded: LoadedDataset;

beforeAll(async () => {
  loaded = await loadDataset(spec);
});
afterAll(async () => {
  await loaded?.db.close();
});

const isJuly = (t: GeneratedTransaction) => t.date.startsWith(JULY);
const sum = (rows: readonly GeneratedTransaction[]) => rows.reduce((s, t) => s + t.amount, 0);
const byRef = new Map(spec.transactions.map((t) => [t.ref, t]));
const julyBacks = spec.transactions.filter((t) => isJuly(t) && t.kind === 'back');

test('July has 38,000 of purchases and 42,000 of money back, at least 4,000 of it on earlier purchases', () => {
  expect(sum(spec.transactions.filter((t) => isJuly(t) && t.kind === 'out'))).toBe(3800000);
  expect(sum(julyBacks)).toBe(4200000);
  expect(sum(julyBacks.filter((t) => byRef.get(t.backOfRef!)!.date < '2026-07-01'))).toBeGreaterThanOrEqual(400000);
});

test('every refund names an earlier purchase, is dated on or after it and stays within it (INV-11)', () => {
  const refunded = new Map<string, number>();
  const seen = new Set<string>();
  for (const t of spec.transactions) {
    if (t.kind === 'back') {
      expect(seen.has(t.backOfRef!)).toBe(true);
      const parent = byRef.get(t.backOfRef!)!;
      expect(parent.kind).toBe('out');
      expect(t.date >= parent.date).toBe(true);
      const total = (refunded.get(parent.ref) ?? 0) + t.amount;
      expect(total).toBeLessThanOrEqual(parent.amount);
      refunded.set(parent.ref, total);
    }
    seen.add(t.ref);
  }
  expect(byRef.size).toBe(spec.transactions.length);
});

test('only July differs from D-02: its income and moves stay, with no correction', () => {
  const others = (s: DatasetSpec) => s.transactions.filter((t) => !isJuly(t));
  expect(others(spec)).toEqual(others(d02));
  const kept = (s: DatasetSpec) => s.transactions.filter((t) => isJuly(t) && (t.kind === 'in' || t.kind === 'move'));
  expect(kept(spec)).toEqual(kept(d02));
  expect(spec.transactions.filter((t) => t.kind === 'check')).toEqual([]);
  expect(spec.accounts).toEqual(d02.accounts);
});

test('Cash and the UPI wallet never go below zero', () => {
  const balances = new Map<string, number>(spec.accounts.map((a) => [a.name, a.opening]));
  for (const t of spec.transactions) {
    if (t.to !== null) balances.set(t.to, (balances.get(t.to) ?? 0) + t.amount);
    if (t.from !== null) balances.set(t.from, balances.get(t.from)! - t.amount);
    expect(balances.get('Cash')).toBeGreaterThanOrEqual(0);
    expect(balances.get('UPI wallet')).toBeGreaterThanOrEqual(0);
  }
});

test('manifest: July Spent is -4,000, Kept % is above 100 and every other month equals D-02', () => {
  const m = spec.manifest;
  expect(m.datasetId).toBe('D-09');
  expect(m.spentByMonth[JULY]).toBe(-400000);
  expect(m.refundsByMonth[JULY]).toBe(4200000);
  const { kept, received } = m.keptPctPartsByMonth[JULY];
  expect(kept).toBeGreaterThan(received);
  expect(m.topThreeByMonth[JULY]).toBeNull();
  const monthly = Object.keys(m).filter((k) => k.endsWith('ByMonth')) as (keyof Manifest)[];
  for (const key of monthly) {
    const without = (x: Manifest) => {
      const { [JULY]: _july, ...rest } = x[key] as Record<string, unknown>;
      return rest;
    };
    expect(without(m)).toEqual(without(d02.manifest));
  }
});

test('the July figures from the app: Spent -4,000, Kept % above 100, no shares (T-46, PL4-8)', async () => {
  const summary = await loaded.services.transactionQuery.summary({ period: { month: JULY } });
  expect(summary.spent).toBe(-400000);
  const figures = periodFigures(
    await transactionRepository(loaded.db).reportRows('2026-07-01', '2026-07-31', []),
    await accountRepository(loaded.db).listAll(),
    await categoryRepository(loaded.db).list({ includeSystem: true }),
  );
  expect(figures.spent).toBe(-400000);
  expect(figures.keptPct!.percent).toBeGreaterThan(100);
  expect(categoryShares(figures.categories)).toBeNull();
  expect(topThree(figures.categories)).toBeNull();
});

test('T-86 form: every write is Ok, asserts its touched accounts and bumps canonical_version', () => {
  expect(loaded.outcomes).toHaveLength(spec.accounts.length + spec.manifest.transactionCount);
  loaded.outcomes.forEach((o, i) => {
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    expect(o.value.canonicalVersion).toBe(i + 1);
    const t = spec.transactions[i - spec.accounts.length];
    const touched =
      t === undefined
        ? [loaded.accountIds[spec.accounts[i].name], SYSTEM_IDS.startingBalance]
        : [t.from, t.to].filter((n): n is string => n !== null).map((n) => loaded.accountIds[n]);
    expect([...o.value.assertedAccountIds].sort()).toEqual(touched.sort());
  });
});

test('balances equal the manifest, the ledger is valid and the startup checks pass', async () => {
  for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
    expect(await loaded.services.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
  }
  const txs = await transactionRepository(loaded.db).listAll();
  expect(checkLedger(await accountRepository(loaded.db).listAll(), txs)).toEqual([]);
  expect(txs.filter((t) => t.kind !== 'start')).toHaveLength(spec.manifest.transactionCount);
  expect(await runStartupChecks(loaded.db, { clock: testClock(ANCHOR_TIMESTAMP) })).toEqual({ ok: true, failures: [] });
});

test('two builds are byte-identical at the pinned hash, and D-02 keeps its own', async () => {
  const again = await loadDataset(buildD09());
  const base = await loadDataset(buildD02());
  try {
    const dump = await canonicalDump(loaded.db);
    expect(await canonicalDump(again.db)).toBe(dump);
    expect(sha256Hex(dump)).toBe(D09_DUMP_SHA256);
    expect(sha256Hex(await canonicalDump(base.db))).toBe(D02_DUMP_SHA256);
    expect(buildD09('pf-tracker-v2').transactions).not.toEqual(spec.transactions);
  } finally {
    await again.db.close();
    await base.db.close();
  }
});

test('the July overview report: Spent is -4,000 with no shares (PL4-8)', async () => {
  const report = await loaded.services.reports.overview({ month: JULY });
  expect(report.spent.value).toBe(-400000);
  expect(report.sharesState).toEqual({ kind: 'insufficient', reason: 'noCategorised' });
});
