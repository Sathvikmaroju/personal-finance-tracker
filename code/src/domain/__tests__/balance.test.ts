/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { buildD02 } from '../../testfixtures/d02';
import { loadDataset } from '../../testfixtures/load';
import type { AccountId, Transaction } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { MoneyIntegrityError, paise, type Money } from '../money';
import { balanceDeltas, balanceOf, balancesFromInputs, planDeltas, type BalanceInput } from '../balance';

const AT = '2026-08-16T12:00:00+05:30';

const BANK = 'acc-bank';
const CASH = 'acc-cash';
const WALLET = 'acc-wallet';
const CARD = 'acc-card';
const SB = SYSTEM_IDS.startingBalance;
const OUTSIDE = SYSTEM_IDS.outside;

let seq = 0;
function tx(patch: Partial<Transaction> & Pick<Transaction, 'kind' | 'amount'>): Transaction {
  seq += 1;
  return {
    id: `tx-${seq}`,
    date: '2026-08-16',
    time: null,
    fromAccountId: null,
    toAccountId: null,
    categoryId: null,
    payeeId: null,
    note: null,
    essential: null,
    repeating: null,
    backOfId: null,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}

const start = (to: AccountId, amount: number) => tx({ kind: 'start', amount: paise(amount), fromAccountId: SB, toAccountId: to });
const startOwed = (from: AccountId, amount: number) => tx({ kind: 'start', amount: paise(amount), fromAccountId: from, toAccountId: SB });
const out = (from: AccountId, amount: number) =>
  tx({ kind: 'out', amount: paise(amount), fromAccountId: from, categoryId: 'cat-food', essential: false, repeating: false });
const inTx = (to: AccountId, amount: number) => tx({ kind: 'in', amount: paise(amount), toAccountId: to, categoryId: 'cat-salary' });
const move = (from: AccountId, to: AccountId, amount: number) => tx({ kind: 'move', amount: paise(amount), fromAccountId: from, toAccountId: to });
const back = (to: AccountId, parent: string, amount: number) => tx({ kind: 'back', amount: paise(amount), toAccountId: to, backOfId: parent });
const correction = (side: 'from' | 'to', account: AccountId, amount: number) =>
  tx({
    kind: 'correction',
    amount: paise(amount),
    categoryId: 'not_recorded',
    ...(side === 'from' ? { fromAccountId: account } : { toAccountId: account }),
  });

describe('balanceOf', () => {
  test('T-02 / T-04 / T-19 balances', () => {
    const txs = [start(BANK, 10000000), out(BANK, 300000), out(CARD, 300000), move(BANK, CARD, 300000), move(BANK, CASH, 500000)];
    expect(balanceOf(BANK, txs)).toBe(10000000 - 300000 - 300000 - 500000);
    expect(balanceOf(CARD, txs)).toBe(0); // T-04: owed 0 after payment
    expect(balanceOf(CASH, txs)).toBe(500000); // T-19
    expect(balanceOf('starting_balance', txs)).toBe(-10000000);
  });

  test('T-15: card start of 1840000 to StartingBalance gives -1840000', () => {
    expect(balanceOf(CARD, [startOwed(CARD, 1840000)])).toBe(-1840000);
  });

  test('every kind counts, system accounts included', () => {
    const parent = out(BANK, 1000);
    const txs = [
      start(BANK, 5000),
      parent,
      back(BANK, parent.id, 400),
      inTx(BANK, 200),
      correction('to', BANK, 50),
      correction('from', BANK, 30),
      move(BANK, OUTSIDE, 100),
    ];
    expect(balanceOf(BANK, txs)).toBe(5000 - 1000 + 400 + 200 + 50 - 30 - 100);
    expect(balanceOf(OUTSIDE, txs)).toBe(100);
  });

  test('an account with no rows has balance 0, not -0', () => {
    expect(Object.is(balanceOf(BANK, []), 0)).toBe(true);
  });
});

describe('balanceDeltas', () => {
  test('returns the net change of every account that appears', () => {
    const txs = [start(BANK, 1000), out(BANK, 300), move(BANK, CASH, 200)];
    const deltas = balanceDeltas(txs);
    expect(deltas.get(BANK)).toBe(500);
    expect(deltas.get(CASH)).toBe(200);
    expect(deltas.get(SB)).toBe(-1000);
    expect(deltas.has(CARD)).toBe(false);
  });

  test('agrees with balanceOf for every account', () => {
    const txs = [start(BANK, 1000), startOwed(CARD, 700), out(CARD, 50), move(BANK, WALLET, 300)];
    for (const [id, delta] of balanceDeltas(txs)) expect(delta).toBe(balanceOf(id, txs));
  });
});

describe('planDeltas (phase-2 Task 7)', () => {
  const asObject = (m: ReadonlyMap<AccountId, Money>) => Object.fromEntries(m);

  test('inserted rows only: same as balanceDeltas', () => {
    const rows = [start(BANK, 1000), out(BANK, 300), move(BANK, CASH, 200)];
    expect(asObject(planDeltas(rows, [], []))).toEqual(asObject(balanceDeltas(rows)));
  });

  test('an update that changes the account moves the amount off the old account and onto the new one', () => {
    const before = out(CASH, 50000);
    const after = { ...before, fromAccountId: BANK };
    expect(asObject(planDeltas([], [{ before, after }], []))).toEqual({ [CASH]: 50000, [BANK]: -50000 });
  });

  test('an update that changes the amount gives the difference, and an unchanged row names its account with 0', () => {
    const before = out(BANK, 1000);
    const same = inTx(CASH, 700);
    expect(
      asObject(
        planDeltas(
          [],
          [
            { before, after: { ...before, amount: paise(1500) } },
            { before: same, after: same },
          ],
          [],
        ),
      ),
    ).toEqual({ [BANK]: -500, [CASH]: 0 });
  });

  test('an update that changes the kind (out to in) reverses the effect', () => {
    const before = out(BANK, 400);
    const after: Transaction = { ...before, kind: 'in', fromAccountId: null, toAccountId: BANK, essential: null, repeating: null };
    expect(asObject(planDeltas([], [{ before, after }], []))).toEqual({ [BANK]: 800 });
  });

  test('a delete removes the row effect, on both sides of a move and of a start', () => {
    const m = move(BANK, CASH, 200);
    const s = start(WALLET, 900);
    expect(asObject(planDeltas([], [], [m, s]))).toEqual({ [BANK]: 200, [CASH]: -200, [WALLET]: -900, [SB]: 900 });
  });

  test('inserted + after - before - deleted, together', () => {
    const before = out(BANK, 100);
    const deleted = out(CASH, 30);
    const inserted = inTx(CARD, 5);
    const result = planDeltas([inserted], [{ before, after: { ...before, amount: paise(160) } }], [deleted]);
    expect(asObject(result)).toEqual({ [CARD]: 5, [BANK]: -60, [CASH]: 30 });
  });

  test('a bad amount throws MoneyIntegrityError (callers check INV-15 first)', () => {
    const bad = { ...out(BANK, 1), amount: 1.5 as unknown as Money };
    expect(() => planDeltas([], [{ before: out(BANK, 1), after: bad }], [])).toThrow(MoneyIntegrityError);
  });
});

describe('balancesFromInputs (phase-2 Task 4, BD-33)', () => {
  const input = (t: Transaction): BalanceInput => ({ amount: t.amount, fromAccountId: t.fromAccountId, toAccountId: t.toAccountId });

  test('D-02: equals balanceOf over listAll() for every account, from one lean read of all of them', async () => {
    const { db } = await loadDataset(buildD02());
    try {
      const ids = (await accountRepository(db).listAll()).map((a) => a.id);
      const all = await transactionRepository(db).listAll();
      const balances = balancesFromInputs(ids, await transactionRepository(db).balanceInputs(ids));
      expect([...balances.keys()].sort()).toEqual([...ids].sort());
      for (const id of ids) {
        expect(balances.get(id)).toBe(balanceOf(id, all));
        // One account at a time agrees too, so a move between two asked-for accounts is counted on both sides once.
        expect(balancesFromInputs([id], await transactionRepository(db).balanceInputs([id])).get(id)).toBe(balanceOf(id, all));
      }
    } finally {
      await db.close();
    }
  }, 120000);

  test('every kind counts on both sides; an asked-for account with no rows is 0, not -0', () => {
    const parent = out(BANK, 1000);
    const txs = [start(BANK, 5000), startOwed(CARD, 700), parent, back(CASH, parent.id, 400), move(BANK, CASH, 250), correction('from', CASH, 30)];
    const balances = balancesFromInputs([BANK, CASH, CARD, WALLET, SB], txs.map(input));
    for (const id of [BANK, CASH, CARD, SB]) expect(balances.get(id)).toBe(balanceOf(id, txs));
    expect(Object.is(balances.get(WALLET), 0)).toBe(true);
    expect(balances.has(OUTSIDE)).toBe(false);
  });

  test('an input amount of 1.5 throws MoneyIntegrityError', () => {
    const bad: BalanceInput = { amount: 1.5 as unknown as Money, fromAccountId: BANK, toAccountId: null };
    expect(() => balancesFromInputs([BANK], [bad])).toThrow(MoneyIntegrityError);
  });
});

// Property test: a seeded generator of valid ledgers.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomLedger(rand: () => number): Transaction[] {
  const accounts = [BANK, CASH, WALLET, CARD];
  const nonStart = [...accounts, OUTSIDE];
  const pick = (xs: readonly string[]): string => xs[Math.floor(rand() * xs.length)];
  const amount = () => 1 + Math.floor(rand() * 500000);
  const rows: Transaction[] = [];
  const remaining = new Map<string, number>();
  const count = 5 + Math.floor(rand() * 40);
  for (let i = 0; i < count; i += 1) {
    const r = rand();
    if (r < 0.1) {
      rows.push(rand() < 0.5 ? start(pick(accounts), amount()) : startOwed(pick(accounts), amount()));
    } else if (r < 0.35) {
      const row = out(pick(accounts), amount());
      remaining.set(row.id, row.amount);
      rows.push(row);
    } else if (r < 0.5) {
      rows.push(inTx(pick(accounts), amount()));
    } else if (r < 0.7) {
      const from = pick(nonStart);
      const to = pick(nonStart.filter((a) => a !== from));
      rows.push(move(from, to, amount()));
    } else if (r < 0.85) {
      const open = [...remaining.entries()].filter(([, left]) => left > 0);
      if (open.length === 0) continue;
      const [parentId, left] = open[Math.floor(rand() * open.length)];
      const part = 1 + Math.floor(rand() * left);
      remaining.set(parentId, left - part);
      rows.push(back(pick(nonStart), parentId, part));
    } else {
      rows.push(correction(rand() < 0.5 ? 'from' : 'to', pick(accounts), amount()));
    }
  }
  return rows;
}

// Plain integer sums, deliberately independent of money.ts.
function independentNet(ledger: readonly Transaction[]): number {
  let net = 0;
  for (const t of ledger) {
    const a = t.amount as number;
    if (t.kind === 'in' || t.kind === 'back') net += a;
    else if (t.kind === 'out') net -= a;
    else if (t.kind === 'correction') net += t.toAccountId !== null ? a : -a;
    // start and move: both sides are inside the account set, net 0.
  }
  return net;
}

test('property: Σ all balances = Σ(in, back, correction-to) − Σ(out, correction-from), 500 random ledgers', () => {
  const rand = mulberry32(0x51664a58);
  const ids = [BANK, CASH, WALLET, CARD, SB, OUTSIDE];
  for (let n = 0; n < 500; n += 1) {
    const ledger = randomLedger(rand);
    let total = 0;
    for (const id of ids) total += balanceOf(id, ledger) as number;
    expect(total).toBe(independentNet(ledger));
    // balanceDeltas must agree with balanceOf for every account it reports.
    for (const [id, delta] of balanceDeltas(ledger)) expect(delta).toBe(balanceOf(id, ledger));
  }
});
