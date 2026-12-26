/** @jest-environment node */
/// <reference types="node" />
import { canonicalDump } from '../../data/dump';
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { checkLedger } from '../../domain/invariants';
import { ANCHOR_DATE } from '../clock';
import { buildD06 } from '../d06';
import type { DatasetSpec, GeneratedTransaction } from '../dataset';
import { sha256Hex } from '../hash';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

const BANK = 'Bank';
const CARD_A = 'Card A';
const CARD_B = 'Card B';
const CARDS = [CARD_A, CARD_B];
const DUE_DAY: Record<string, number> = { [CARD_A]: 5, [CARD_B]: 12 };
const CHARGE = 'Interest & charges';

const MONTHS = [
  '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01',
  '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07',
];
/** Every third month. */
const PARTIAL_MONTHS = ['2025-09', '2025-12', '2026-03', '2026-06'];
const OVERPAID_MONTH = '2026-07';

const spec: DatasetSpec = buildD06();
const byRef = new Map(spec.transactions.map((t) => [t.ref, t]));

const monthOf = (t: GeneratedTransaction) => t.date.slice(0, 7);
const dayOf = (t: GeneratedTransaction) => Number(t.date.slice(8, 10));
const inMonth = (month: string) => spec.transactions.filter((t) => monthOf(t) === month);
const isPurchase = (t: GeneratedTransaction) => t.kind === 'out' && t.category !== CHARGE;
const isCharge = (t: GeneratedTransaction) => t.kind === 'out' && t.category === CHARGE;
const isCardPayment = (t: GeneratedTransaction) => t.kind === 'move' && t.from === BANK && CARDS.includes(t.to!);
const sum = (rows: readonly GeneratedTransaction[]) => rows.reduce((total, t) => total + t.amount, 0);

/** The test's own oracle: what each card owed just before each row (spec order), and the signed balances at each month end. */
function replay(): { owedBefore: Map<string, number>; monthEnd: Record<string, Record<string, number>> } {
  const balance: Record<string, number> = {};
  for (const a of spec.accounts) balance[a.name] = a.subtype === 'card' ? 0 - a.opening : a.opening;
  const owedBefore = new Map<string, number>();
  const monthEnd: Record<string, Record<string, number>> = {};
  for (const t of spec.transactions) {
    if (isCardPayment(t)) owedBefore.set(t.ref, 0 - balance[t.to!]);
    if (t.to !== null) balance[t.to] += t.amount;
    if (t.from !== null) balance[t.from] -= t.amount;
    monthEnd[monthOf(t)] = { ...balance };
  }
  return { owedBefore, monthEnd };
}

describe('D-06 shape (doc 23)', () => {
  test('Bank and two cards due on days 5 and 12, over 2025-08 to 2026-07', () => {
    expect(spec.id).toBe('D-06');
    expect(spec.accounts.map((a) => [a.name, a.subtype, a.dueDay])).toEqual([
      [BANK, 'bank', null],
      [CARD_A, 'card', 5],
      [CARD_B, 'card', 12],
    ]);
    expect([...new Set(spec.transactions.map(monthOf))]).toEqual(MONTHS);
    expect(spec.transactions.every((t) => t.date <= ANCHOR_DATE && t.date >= spec.accounts[0].openedOn)).toBe(true);
    const dates = spec.transactions.map((t) => t.date);
    expect(dates).toEqual([...dates].sort());
  });

  test('each month: one salary, 20-30 purchases across both cards and 3 refunds', () => {
    for (const month of MONTHS) {
      const rows = inMonth(month);
      expect(rows.filter((t) => t.kind === 'in').map((t) => [t.to, t.category])).toEqual([[BANK, 'Salary']]);
      const purchases = rows.filter(isPurchase);
      expect(purchases.length).toBeGreaterThanOrEqual(20);
      expect(purchases.length).toBeLessThanOrEqual(30);
      expect(new Set(purchases.map((t) => t.from))).toEqual(new Set(CARDS));
      expect(rows.filter((t) => t.kind === 'back')).toHaveLength(3);
    }
    // Spending is card spending only, so doc 23's equation has no other term.
    expect(spec.transactions.filter((t) => t.kind === 'out' && !CARDS.includes(t.from!))).toEqual([]);
  });

  test('each month pays each card in full once, on its due day; every third month adds a partial payment', () => {
    const { owedBefore } = replay();
    for (const month of MONTHS) {
      const payments = inMonth(month).filter(isCardPayment);
      for (const card of CARDS) {
        const full = payments.filter((t) => t.to === card && dayOf(t) === DUE_DAY[card]);
        expect(full).toHaveLength(1);
        expect(full[0].amount).toBe(owedBefore.get(full[0].ref));
      }
      const others = payments.filter((t) => dayOf(t) !== DUE_DAY[t.to!]);
      const partial = others.filter((t) => t.amount < owedBefore.get(t.ref)!);
      expect(partial).toHaveLength(PARTIAL_MONTHS.includes(month) ? 1 : 0);
      expect(others.length - partial.length).toBe(month === OVERPAID_MONTH ? 1 : 0);
    }
  });

  test('over the year: one annual fee per card, two interest charges and one cash advance', () => {
    const charges = spec.transactions.filter(isCharge);
    const fees = charges.filter((t) => t.payee === 'Annual fee');
    expect(fees.map((t) => t.from).sort()).toEqual(CARDS);
    expect(charges.filter((t) => t.payee === 'Interest')).toHaveLength(2);
    expect(charges).toHaveLength(4);
    const advances = spec.transactions.filter((t) => t.kind === 'move' && CARDS.includes(t.from!));
    expect(advances.map((t) => t.to)).toEqual([BANK]);
    expect(spec.manifest.kindCounts.move).toBe(spec.transactions.filter(isCardPayment).length + 1);
  });

  test('every back follows its parent purchase, within the parent amount; one a quarter goes to Bank', () => {
    const refunded = new Map<string, number>();
    const backs = spec.transactions.filter((t) => t.kind === 'back');
    for (const t of backs) {
      const parent = byRef.get(t.backOfRef!)!;
      expect(isPurchase(parent)).toBe(true);
      expect(spec.transactions.indexOf(parent)).toBeLessThan(spec.transactions.indexOf(t));
      expect(parent.date <= t.date).toBe(true);
      expect(t.date <= ANCHOR_DATE).toBe(true);
      expect([parent.from, BANK]).toContain(t.to);
      refunded.set(parent.ref, (refunded.get(parent.ref) ?? 0) + t.amount);
      expect(refunded.get(parent.ref)!).toBeLessThanOrEqual(parent.amount);
    }
    for (let quarter = 0; quarter < 4; quarter++) {
      const months = MONTHS.slice(quarter * 3, quarter * 3 + 3);
      expect(backs.filter((t) => t.to === BANK && months.includes(monthOf(t)))).toHaveLength(1);
    }
  });

  test('the overpayment month leaves a card in credit', () => {
    const end = replay().monthEnd[OVERPAID_MONTH];
    expect(end[CARD_A]).toBeGreaterThan(0);
    expect(end[CARD_B]).toBeLessThan(0);
    expect(spec.manifest.balancesByAccount[CARD_A]).toBe(end[CARD_A]);
  });

  test('the manifest publishes purchases, charges and refunds by month', () => {
    const { manifest } = spec;
    for (const month of MONTHS) {
      const rows = inMonth(month);
      const purchases = sum(rows.filter(isPurchase));
      const charges = sum(rows.filter(isCharge));
      const refunds = sum(rows.filter((t) => t.kind === 'back'));
      expect(manifest.purchasesByMonth[month]).toBe(purchases);
      expect(manifest.chargesByMonth[month] ?? 0).toBe(charges);
      expect(manifest.refundsByMonth[month]).toBe(refunds);
      expect(manifest.spentByMonth[month]).toBe(purchases + charges - refunds);
    }
  });

  test('same seed gives the same rows; another seed gives other rows', () => {
    expect(buildD06()).toEqual(spec);
    expect(buildD06('pf-tracker-v2').transactions).not.toEqual(spec.transactions);
  });
});

describe('D-06 through the services', () => {
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded.db.close();
  });

  const spentIn = async (month: string) => (await loaded.services.transactionQuery.summary({ period: { month } })).spent;

  test('Spent = purchases + fees and interest - refunds, every month and in total', async () => {
    const { manifest } = spec;
    let total = 0;
    for (const month of MONTHS) {
      const expected = manifest.purchasesByMonth[month] + (manifest.chargesByMonth[month] ?? 0) - manifest.refundsByMonth[month];
      expect(await spentIn(month)).toBe(expected);
      total += expected;
    }
    expect((await loaded.services.transactionQuery.summary({ period: 'all' })).spent).toBe(total);
  });

  test('card payments and the cash advance add nothing to Spent', async () => {
    const moves = await loaded.services.transactionQuery.summary({ period: 'all', kind: 'move' });
    expect(moves.count).toBe(spec.manifest.kindCounts.move);
    expect(moves.spent).toBe(0);
  });

  test('account balances, Owed and In credit equal the manifest', async () => {
    const { balancesByAccount } = spec.manifest;
    for (const [name, expected] of Object.entries(balancesByAccount)) {
      expect(await loaded.services.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
    }
    const summary = await loaded.services.accounts.summary();
    expect(summary.owed).toBe(CARDS.reduce((total, c) => total + Math.max(0, 0 - balancesByAccount[c]), 0));
    expect(summary.inCredit).toBe(CARDS.reduce((total, c) => total + Math.max(0, balancesByAccount[c]), 0));
    expect(summary.inCredit).toBeGreaterThan(0);
  });

  test('T-86: every write is Ok, asserts its touched accounts and is counted; the ledger is valid', async () => {
    const { db, outcomes, accountIds } = loaded;
    expect(outcomes).toHaveLength(spec.accounts.length + spec.transactions.length);
    outcomes.forEach((o, i) => {
      expect(o.ok).toBe(true);
      if (!o.ok) return;
      let expected: string[];
      if (i < spec.accounts.length) expected = [accountIds[spec.accounts[i].name], 'starting_balance'];
      else {
        const t = spec.transactions[i - spec.accounts.length];
        expected = [t.from, t.to].filter((n): n is string => n !== null).map((n) => accountIds[n]);
      }
      expect([...o.value.assertedAccountIds].sort()).toEqual(expected.sort());
      expect(o.value.canonicalVersion).toBe(i + 1);
    });
    expect(await db.get('SELECT canonical_version AS v FROM app_meta')).toEqual({ v: outcomes.length });
    expect(checkLedger(await accountRepository(db).listAll(), await transactionRepository(db).listAll())).toEqual([]);
    expect(await db.get("SELECT COUNT(*) AS n FROM diagnostics_log WHERE event = 'invariant_failure'")).toEqual({ n: 0 });
  });

  test('two builds give identical dumps', async () => {
    const again = await loadDataset(buildD06());
    try {
      const dump = await canonicalDump(loaded.db);
      expect(await canonicalDump(again.db)).toBe(dump);
      expect(sha256Hex(dump)).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      await again.db.close();
    }
  });
});
