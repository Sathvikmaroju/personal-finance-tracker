import type { Account, AccountId, Transaction } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { paise, type Money } from '../money';
import type { OccurrenceId, CommitmentId, TransactionId } from '../entities';
import { assertBalanceIdentity, assertOccurrenceRows, checkLedger, checkRows } from '../invariants';
import type { StoredOccurrence } from '../planning';

const AT = '2026-08-16T12:00:00+05:30';

const BANK = 'acc-bank';
const CASH = 'acc-cash';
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
const out = (from: AccountId, amount: number, id?: string) =>
  tx({ ...(id ? { id } : {}), kind: 'out', amount: paise(amount), fromAccountId: from, categoryId: 'cat-food', essential: false, repeating: false });
const inTx = (to: AccountId, amount: number) => tx({ kind: 'in', amount: paise(amount), toAccountId: to, categoryId: 'cat-salary' });
const move = (from: AccountId, to: AccountId, amount: number) => tx({ kind: 'move', amount: paise(amount), fromAccountId: from, toAccountId: to });
const back = (id: string, parent: string, amount: number, to: AccountId = BANK) =>
  tx({ id, kind: 'back', amount: paise(amount), toAccountId: to, backOfId: parent });
const parentOut = (id: string, amount: number) => out(BANK, amount, id);

function account(id: AccountId, patch: Partial<Account> = {}): Account {
  return {
    id,
    name: id,
    icon: 'wallet',
    class: 'asset',
    subtype: 'bank',
    countsAsAvailable: true,
    dueDay: null,
    isSystem: false,
    isArchived: false,
    isPrivate: false,
    sortOrder: 0,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}

const system = { class: 'system', subtype: 'system', countsAsAvailable: false, isSystem: true } as const;
const ACCOUNTS: Account[] = [
  account(BANK),
  account(CASH, { subtype: 'cash' }),
  account(CARD, { class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 }),
  account(SB, system),
  account(OUTSIDE, system),
];

describe('checkRows', () => {
  test.each<[string, Transaction[]]>([
    ['INV-06', [parentOut('p', 300000), back('b1', 'p', 200000), back('b2', 'p', 200000)]],
    ['INV-10', [{ ...out(BANK, 100), fromAccountId: 'starting_balance' }]],
    ['INV-11', [back('b', 'ghost', 100)]],
    ['INV-12', [{ ...inTx(BANK, 100), essential: true }]],
    ['INV-15', [{ ...out(BANK, 100), amount: 1.5 as Money }]],
  ])('checkRows reports %s', (inv, rows) => {
    expect(checkRows(rows, rows).map((f) => f.invariant)).toContain(inv);
  });

  test('a clean ledger reports no failure', () => {
    const p = parentOut('p', 1000);
    const rows = [start(BANK, 5000), startOwed(CARD, 700), p, back('b', 'p', 400), inTx(BANK, 10), move(BANK, CASH, 100)];
    expect(checkRows(rows, rows)).toEqual([]);
    expect(checkLedger(ACCOUNTS, rows)).toEqual([]);
  });

  test('INV-06 boundary: backs summing exactly to the parent are fine', () => {
    const rows = [parentOut('p', 300000), back('b1', 'p', 100000), back('b2', 'p', 200000)];
    expect(checkRows(rows, rows)).toEqual([]);
  });

  test('INV-06 boundary: a single back exactly equal to its parent is fine', () => {
    const rows = [parentOut('p', 300000), back('b1', 'p', 300000)];
    expect(checkRows(rows, rows)).toEqual([]);
  });

  test('INV-06 boundary: one paisa over is reported with the parent and its backs', () => {
    const rows = [parentOut('p', 300000), back('b1', 'p', 100000), back('b2', 'p', 200001)];
    expect(checkRows(rows, rows)).toEqual([{ invariant: 'INV-06', recordIds: ['p', 'b1', 'b2'] }]);
  });

  test('INV-06 sums backs from the whole ledger, not just the rows checked', () => {
    const p = parentOut('p', 300);
    const b1 = back('b1', 'p', 200);
    const b2 = back('b2', 'p', 200);
    expect(checkRows([b2], [p, b1, b2]).map((f) => f.invariant)).toEqual(['INV-06']);
  });

  test('INV-11: a refund to a different account than its parent is not a failure', () => {
    const p = parentOut('p', 1000);
    const refund = back('b', 'p', 500, CASH);
    expect(checkRows([refund], [p, refund])).toEqual([]);
  });

  test('INV-11 looks the parent up in the ledger, not in the rows', () => {
    const p = parentOut('p', 1000);
    const refund = back('b', 'p', 500);
    expect(checkRows([refund], [refund]).map((f) => f.invariant)).toEqual(['INV-11']);
    expect(checkRows([refund], [p, refund])).toEqual([]);
  });

  test('INV-10: a start with StartingBalance on both sides or neither is reported', () => {
    const both = tx({ kind: 'start', amount: paise(1), fromAccountId: SB, toAccountId: SB });
    const neither = tx({ kind: 'start', amount: paise(1), fromAccountId: BANK, toAccountId: CASH });
    expect(checkRows([both], [both])).toEqual([{ invariant: 'INV-10', recordIds: [both.id] }]);
    expect(checkRows([neither], [neither])).toEqual([{ invariant: 'INV-10', recordIds: [neither.id] }]);
  });

  test('INV-10: both start directions are accepted; StartingBalance in a non-start is reported', () => {
    const ok = [start(BANK, 5), startOwed(CARD, 5)];
    expect(checkRows(ok, ok)).toEqual([]);
    const bad = { ...inTx(BANK, 5), fromAccountId: SB };
    expect(checkRows([bad], [bad])).toEqual([{ invariant: 'INV-10', recordIds: [bad.id] }]);
  });

  test('INV-12: flags are required on out and forbidden elsewhere', () => {
    const noFlags = { ...out(BANK, 5), essential: null, repeating: null };
    const halfFlags = { ...out(BANK, 5), repeating: null };
    const repeatingOnMove = { ...move(BANK, CASH, 5), repeating: false };
    for (const row of [noFlags, halfFlags, repeatingOnMove]) {
      expect(checkRows([row], [row])).toEqual([{ invariant: 'INV-12', recordIds: [row.id] }]);
    }
  });

  test.each([1.5, 0, -5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 2])('INV-15: amount %p is reported, not thrown', (bad) => {
    const row = { ...out(BANK, 100), amount: bad as Money };
    expect(checkRows([row], [row])).toEqual([{ invariant: 'INV-15', recordIds: [row.id] }]);
  });

  test('INV-15: a back with a bad amount does not crash the INV-06 sum', () => {
    const p = parentOut('p', 100);
    const rows = [p, { ...back('b1', 'p', 50), amount: 1.5 as Money }, back('b2', 'p', 50)];
    expect(checkRows(rows, rows)).toEqual([{ invariant: 'INV-15', recordIds: ['b1'] }]);
  });

  test('failures carry IDs only, never an amount, payee or note', () => {
    const row = { ...out(BANK, 987654), note: 'secret note', payeeId: 'payee-x', amount: 987654.5 as Money };
    const text = JSON.stringify(checkRows([row], [row]));
    expect(text).not.toContain('987654');
    expect(text).not.toContain('secret note');
  });
});

describe('checkLedger', () => {
  test('a clean ledger reports []', () => {
    const rows = [start(BANK, 10000), out(BANK, 300), move(BANK, OUTSIDE, 100)];
    expect(checkLedger(ACCOUNTS, rows)).toEqual([]);
  });

  test('reports INV-11 for an account ID that is not in accounts', () => {
    const row = inTx('acc-ghost', 100);
    expect(checkLedger(ACCOUNTS, [row])).toEqual([{ invariant: 'INV-11', recordIds: [row.id] }]);
  });

  test('reports a bad amount as INV-15 and does not throw', () => {
    const row = { ...inTx(BANK, 100), amount: 1.5 as Money };
    expect(checkLedger(ACCOUNTS, [start(BANK, 10), row])).toEqual([{ invariant: 'INV-15', recordIds: [row.id] }]);
  });

  test('reports INV-01 when a derived balance leaves the safe-integer range', () => {
    const big = Number.MAX_SAFE_INTEGER;
    const rows = [inTx(BANK, big), inTx(BANK, big)];
    expect(checkLedger(ACCOUNTS, rows)).toContainEqual({ invariant: 'INV-01', recordIds: [BANK] });
  });
});

describe('assertBalanceIdentity', () => {
  test('flags drift with IDs only', () => {
    expect(assertBalanceIdentity(BANK, paise(100), paise(-30), paise(70))).toBeNull();
    expect(assertBalanceIdentity(BANK, paise(100), paise(-30), paise(71))).toEqual({ invariant: 'INV-01', recordIds: [BANK] });
  });

  test('reports a non-integer input as a failure instead of throwing', () => {
    expect(assertBalanceIdentity(BANK, 1.5 as Money, paise(1), paise(3))).toEqual({ invariant: 'INV-01', recordIds: [BANK] });
  });
});

describe('checkRows on a write path (rows not yet in the ledger)', () => {
  test('a new back that pushes a parent past its amount is INV-06, though the ledger lacks it', () => {
    const ledger = [parentOut('p', 300000), back('b1', 'p', 200000)];
    const newRows = [back('b2', 'p', 200000)];
    expect(checkRows(newRows, ledger).map((f) => f.invariant)).toContain('INV-06');
  });
  test('a new back whose parent is also new is not an INV-11 failure', () => {
    const newRows = [parentOut('p2', 300000), back('b3', 'p2', 100000)];
    expect(checkRows(newRows, []).map((f) => f.invariant)).toEqual([]);
  });
  test('an edited row overrides its stale ledger version', () => {
    const ledger = [parentOut('p', 300000), back('b1', 'p', 100000)];
    const edited = [back('b1', 'p', 400000)]; // same id, larger amount
    expect(checkRows(edited, ledger).map((f) => f.invariant)).toContain('INV-06');
    const shrunk = [parentOut('p', 50000)]; // parent edited below its existing back
    expect(checkRows(shrunk, ledger).map((f) => f.invariant)).toContain('INV-06');
  });
});

describe('assertOccurrenceRows (INV-08)', () => {
  const stored = (id: string, dueDate: string, patch: Partial<StoredOccurrence> = {}): StoredOccurrence => ({
    id: id as OccurrenceId,
    commitmentId: 'bill-1' as CommitmentId,
    dueDate,
    expected: paise(1000),
    status: 'skipped',
    transactionId: null,
    matchedAt: null,
    ...patch,
  });
  const matched = (id: string, dueDate: string, transactionId: TransactionId) =>
    stored(id, dueDate, { status: 'matched', transactionId });
  const held = new Map<TransactionId, { kind: string } | null>([
    ['t1', { kind: 'out' }],
    ['gone', null],
  ]);
  const thrown = (rows: StoredOccurrence[]): unknown => {
    try {
      assertOccurrenceRows(rows, held);
    } catch (e) {
      return e;
    }
    return null;
  };

  test('good rows pass, and the same date of another bill is not a duplicate', () => {
    const rows = [
      matched('a', '2026-08-05', 't1'),
      stored('b', '2026-09-05'),
      stored('c', '2026-08-05', { commitmentId: 'bill-2' as CommitmentId, status: 'upcoming' }),
    ];
    expect(thrown(rows)).toBeNull();
  });

  test.each<[string, StoredOccurrence[], string[]]>([
    ['two rows for one bill and due date', [stored('a', '2026-08-05'), stored('b', '2026-08-05')], ['a', 'b']],
    ['one transaction on two rows', [matched('a', '2026-08-05', 't1'), matched('b', '2026-09-05', 't1')], ['a', 'b']],
    ['matched with no transaction', [stored('a', '2026-08-05', { status: 'matched' })], ['a']],
    ['a transaction on a row that is not matched', [stored('a', '2026-08-05', { transactionId: 't1' })], ['a']],
    ['a held transaction that no longer exists', [matched('a', '2026-08-05', 'gone')], ['a']],
    ['a held transaction that was not supplied', [matched('a', '2026-08-05', 'unknown')], ['a']],
  ])('%s', (_, rows, recordIds) => {
    expect(thrown(rows)).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-08', recordIds });
  });
});
