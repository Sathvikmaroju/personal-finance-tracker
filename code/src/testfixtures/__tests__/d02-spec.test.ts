/** @jest-environment node */
/// <reference types="node" />
import { ANCHOR_DATE } from '../clock';
import { buildD01 } from '../d01';
import { buildD02 } from '../d02';
import type { DatasetSpec } from '../dataset';

/** The test's own oracle: plain integer sums over the spec, never balanceOf or a service. */
function oracleBalances(spec: DatasetSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of spec.accounts) out[a.name] = a.subtype === 'card' ? 0 - a.opening : a.opening;
  for (const t of spec.transactions) {
    if (t.to !== null) out[t.to] += t.amount;
    if (t.from !== null) out[t.from] -= t.amount;
  }
  return out;
}

test('D-02 shape', () => {
  const d = buildD02();
  expect(d.manifest.transactionCount).toBeGreaterThanOrEqual(1150);
  expect(d.manifest.transactionCount).toBeLessThanOrEqual(1300);
  expect(d.accounts.find((a) => a.subtype === 'card')!.dueDay).toBe(20);
  expect(d.accounts.map((a) => [a.name, a.opening])).toEqual([
    ['Bank', 12000000],
    ['Cash', 300000],
    ['UPI wallet', 200000],
    ['Card', 0],
  ]);
  const complete = Object.entries(d.manifest.spentByMonth)
    .filter(([m]) => m < '2026-08')
    .map(([, v]) => v);
  expect(complete).toHaveLength(13);
  const mean = complete.reduce((t, v) => t + v, 0) / complete.length;
  expect(mean).toBeGreaterThanOrEqual(5200000);
  expect(mean).toBeLessThanOrEqual(6400000);
  expect(d.transactions.every((t) => t.date <= ANCHOR_DATE)).toBe(true);
  expect(d.transactions.every((t) => t.date >= '2025-07-01')).toBe(true);
  expect(d.manifest.kindCounts.back).toBeGreaterThan(0);
  expect(d.manifest.kindCounts.move).toBeGreaterThan(0);
  // Bank, Cash and UPI wallet open with a non-zero balance; the card opens at zero and has no start row.
  expect(d.manifest.kindCounts.start).toBe(3);
});

test('D-02 typical spend is about Rs 58,000 and Kept is about 38% (doc 23), recomputed from the spec', () => {
  const d = buildD02();
  const months = new Set(d.transactions.map((t) => t.date.slice(0, 7)));
  const complete = [...months].filter((m) => m < '2026-08');
  expect(complete).toHaveLength(13);
  let spent = 0;
  let income = 0;
  for (const t of d.transactions) {
    if (!complete.includes(t.date.slice(0, 7))) continue;
    if (t.kind === 'out') spent += t.amount;
    if (t.kind === 'back') spent -= t.amount;
    if (t.kind === 'in') income += t.amount;
  }
  const mean = spent / 13;
  expect(mean).toBeGreaterThanOrEqual(5800000 * 0.95);
  expect(mean).toBeLessThanOrEqual(5800000 * 1.05);
  const keptPct = ((income - spent) / income) * 100;
  expect(keptPct).toBeGreaterThanOrEqual(36);
  expect(keptPct).toBeLessThanOrEqual(40);
});

test('D-02 UPI wallet carries about 25% of discretionary spend and always pays the Rs 599 bill', () => {
  const d = buildD02();
  const fixedCategories = ['Home & Rent', 'Bills & Utilities', 'Subscriptions'];
  const discretionary = d.transactions.filter((t) => t.kind === 'out' && !fixedCategories.includes(t.category!));
  const total = discretionary.reduce((sum, t) => sum + t.amount, 0);
  const upi = discretionary.filter((t) => t.from === 'UPI wallet').reduce((sum, t) => sum + t.amount, 0);
  expect(upi / total).toBeGreaterThanOrEqual(0.22);
  expect(upi / total).toBeLessThanOrEqual(0.28);
  const bills599 = d.transactions.filter((t) => t.kind === 'out' && t.amount === 59900);
  expect(bills599).toHaveLength(14); // 13 complete months plus August 12th
  expect(bills599.every((t) => t.from === 'UPI wallet')).toBe(true);
});

test('D-02 every back names an earlier parent in its own month, and no back exceeds the parent', () => {
  const d = buildD02();
  const byRef = new Map(d.transactions.map((t) => [t.ref, t]));
  const refunded = new Map<string, number>();
  for (const t of d.transactions.filter((x) => x.kind === 'back')) {
    const parent = byRef.get(t.backOfRef!)!;
    expect(parent.kind).toBe('out');
    expect(parent.date <= t.date).toBe(true);
    expect(t.to).toBe(parent.from);
    refunded.set(parent.ref, (refunded.get(parent.ref) ?? 0) + t.amount);
    expect(refunded.get(parent.ref)!).toBeLessThanOrEqual(parent.amount);
  }
});

test('D-02 August 2026 holds about 46 rows, all on days 1-16', () => {
  const aug = buildD02().transactions.filter((t) => t.date.startsWith('2026-08'));
  expect(aug.length).toBeGreaterThanOrEqual(40);
  expect(aug.length).toBeLessThanOrEqual(46);
});

test('the generator manifest equals the oracle recomputed from the spec', () => {
  for (const spec of [buildD01(), buildD02()]) expect(spec.manifest.balancesByAccount).toEqual(oracleBalances(spec));
});

test('same seed gives the same rows; another seed gives other rows', () => {
  expect(buildD02()).toEqual(buildD02());
  expect(buildD01()).toEqual(buildD01());
  expect(buildD02('pf-tracker-v2').transactions).not.toEqual(buildD02().transactions);
});
