/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { canonicalDump } from '../../data/dump';
import { SYSTEM_IDS } from '../../domain/entities';
import { checkLedger } from '../../domain/invariants';
import { runStartupChecks } from '../../data/startupChecks';
import { ANCHOR_TIMESTAMP, testClock } from '../clock';
import { OUTSIDE, type DatasetSpec, type GeneratedTransaction } from '../dataset';
import { buildD10 } from '../d10';
import { sha256Hex } from '../hash';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

/**
 * Pinned after the first green run (phase-3 Task 18).
 * Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only.
 */
const D10_DUMP_SHA256 = 'bd3bc7c2c85e938423b0c4cb7a62284a900eb84e68b691b9fea94b538e9c9a92';

const MONTHS = ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'];

const spec = buildD10();
const still = buildD10({ withoutMoves: true });
let loaded: LoadedDataset;
let stillLoaded: LoadedDataset;

beforeAll(async () => {
  loaded = await loadDataset(spec);
  stillLoaded = await loadDataset(still);
});
afterAll(async () => {
  await loaded?.db.close();
  await stillLoaded?.db.close();
});

/** The test's own oracle: plain integer sums over the spec rows, never balanceOf or a service. */
function openingBalances(s: DatasetSpec): Record<string, number> {
  return Object.fromEntries(s.accounts.map((a) => [a.name, a.subtype === 'card' ? 0 - a.opening : a.opening]));
}
function apply(balances: Record<string, number>, t: GeneratedTransaction): void {
  if (t.to !== null && t.to !== OUTSIDE) balances[t.to] += t.amount;
  if (t.from !== null && t.from !== OUTSIDE) balances[t.from] -= t.amount;
}

/** Net put in per Outside label: into Outside counts up, out of it counts down. */
function outsideNet(label: string): { net: number; put: number; taken: number } {
  let put = 0;
  let taken = 0;
  for (const t of spec.transactions) {
    if (t.outsideLabel !== label) continue;
    if (t.to === OUTSIDE) put += t.amount;
    else taken += t.amount;
  }
  return { net: put - taken, put, taken };
}

test('D-10 shape: 9 accounts, two cards due 5 and 12, six months to 2026-07', () => {
  expect(spec.accounts.map((a) => a.subtype).sort()).toEqual(
    ['bank', 'bank', 'bank', 'card', 'card', 'cash', 'savings', 'upi_wallet', 'upi_wallet'],
  );
  expect(spec.accounts.filter((a) => a.subtype === 'card').map((a) => a.dueDay)).toEqual([5, 12]);
  expect([...new Set(spec.transactions.map((t) => t.date.slice(0, 7)))].sort()).toEqual(MONTHS);
  const moves = spec.transactions.filter((t) => t.kind === 'move');
  expect(moves.length).toBeGreaterThanOrEqual(MONTHS.length * 10);
  const labels = [...new Set(moves.flatMap((t) => (t.outsideLabel === undefined ? [] : [t.outsideLabel])))].sort();
  expect(labels).toEqual(['Gold scheme', 'Mutual fund', 'Savings elsewhere']);
  expect(moves.every((t) => (t.from === OUTSIDE || t.to === OUTSIDE) === (t.outsideLabel !== undefined))).toBe(true);
  expect(buildD10()).toEqual(spec);
  expect(buildD10({ seed: 'pf-tracker-v2' }).transactions).not.toEqual(spec.transactions);
});

test('withoutMoves drops every move and changes nothing else', () => {
  expect(still.transactions).toEqual(spec.transactions.filter((t) => t.kind !== 'move'));
  expect(still.accounts).toEqual(spec.accounts);
  expect(still.manifest.kindCounts.move).toBe(0);
});

test('Spent per month is the same with and without moves; Outside moves are never income (T-28, T-29)', async () => {
  expect(Object.keys(spec.manifest.spentByMonth)).toEqual(MONTHS);
  expect(still.manifest.spentByMonth).toEqual(spec.manifest.spentByMonth);
  expect(still.manifest.receivedByMonth).toEqual(spec.manifest.receivedByMonth);
  for (const month of MONTHS) {
    for (const l of [loaded, stillLoaded]) {
      const summary = await l.services.transactionQuery.summary({ period: { month } });
      expect(summary.spent).toBe(spec.manifest.spentByMonth[month]);
      expect(summary.received).toBe(spec.manifest.receivedByMonth[month] ?? 0);
    }
  }
});

test('both loads pass every startup check, flag-only ones included (T-86)', async () => {
  for (const l of [loaded, stillLoaded]) {
    expect(await runStartupChecks(l.db, { clock: testClock(ANCHOR_TIMESTAMP) })).toEqual({ ok: true, failures: [] });
  }
});

test('T-17 (EX-09): every card-to-card move leaves total owed unchanged and both cards at or below 0', () => {
  const cards = spec.accounts.filter((a) => a.subtype === 'card').map((a) => a.name);
  const balances = openingBalances(spec);
  const owed = () => cards.reduce((sum, c) => sum + Math.max(0, -balances[c]), 0);
  const directions = new Set<string>();
  for (const t of spec.transactions) {
    const transfer = t.kind === 'move' && cards.includes(t.from ?? '') && cards.includes(t.to ?? '');
    const before = owed();
    apply(balances, t);
    if (!transfer) continue;
    directions.add(`${t.from}>${t.to}`);
    expect(owed()).toBe(before);
    for (const c of cards) expect(balances[c]).toBeLessThanOrEqual(0);
  }
  expect(directions.size).toBe(2);
});

test('T-85: withdrawn labels carry no amount; Mutual fund carries what was put in', async () => {
  const mutual = outsideNet('Mutual fund');
  const elsewhere = outsideNet('Savings elsewhere');
  const gold = outsideNet('Gold scheme');
  expect(mutual.net).toBeGreaterThan(0);
  expect(elsewhere.put).toBeGreaterThan(0);
  expect(elsewhere.net).toBe(0);
  expect(gold.put).toBeGreaterThan(0);
  expect(gold.net).toBeLessThan(0);

  const summaries = await loaded.services.transactionQuery.outsideLabels();
  expect(summaries.map((s) => [s.label, s.withdrawn, s.putIn]).sort()).toEqual([
    ['Gold scheme', true, null],
    ['Mutual fund', false, mutual.net],
    ['Savings elsewhere', true, null],
  ]);
});

test('balances equal the manifest and the oracle, and the ledger is valid', async () => {
  const oracle = openingBalances(spec);
  for (const t of spec.transactions) apply(oracle, t);
  expect(spec.manifest.balancesByAccount).toEqual(oracle);
  for (const [s, l] of [[spec, loaded], [still, stillLoaded]] as const) {
    for (const [name, expected] of Object.entries(s.manifest.balancesByAccount)) {
      expect(await l.services.accounts.balance(l.accountIds[name])).toEqual({ ok: true, value: expected });
    }
    const txs = await transactionRepository(l.db).listAll();
    expect(checkLedger(await accountRepository(l.db).listAll(), txs)).toEqual([]);
    expect(txs.filter((t) => t.kind !== 'start')).toHaveLength(s.manifest.transactionCount);
  }
});

test('T-86 form: every write is Ok, asserts its touched accounts and bumps canonical_version', async () => {
  const id = (name: string) => (name === OUTSIDE ? SYSTEM_IDS.outside : loaded.accountIds[name]);
  expect(loaded.outcomes).toHaveLength(spec.accounts.length + spec.manifest.transactionCount);
  loaded.outcomes.forEach((o, i) => {
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    expect(o.value.canonicalVersion).toBe(i + 1);
    const t = spec.transactions[i - spec.accounts.length];
    const touched =
      t === undefined
        ? [loaded.accountIds[spec.accounts[i].name], SYSTEM_IDS.startingBalance]
        : [t.from, t.to].filter((n): n is string => n !== null).map(id);
    expect([...o.value.assertedAccountIds].sort()).toEqual(touched.sort());
  });
});

test('D-10 dump hash is pinned', async () => {
  expect(sha256Hex(await canonicalDump(loaded.db))).toBe(D10_DUMP_SHA256);
});
