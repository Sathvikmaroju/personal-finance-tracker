/**
 * InvariantAsserter (engineering doc 05): pure checks that return failures as data.
 *
 * A failure carries record IDs only, never an amount, payee or note (doc 20 §3).
 * The checks never throw for bad data. A bad amount is an INV-15 failure, and the
 * rows that carry one are left out of every sum so that no Money operation throws.
 *
 * `checkRows(rows, ledger)`: `rows` are new or edited rows; `ledger` is the stored ledger. The checks
 * run over `ledger` with `rows` laid over it (a row in `rows` replaces the ledger row with its ID), so a
 * write path can check rows before they are stored. INV-06 sums backs over that combined view; INV-11 looks
 * the parent up in it by ID.
 *
 * `assertOccurrenceRows` (INV-08) is the one check that throws: it takes the stored rows of a bill after a write.
 */
import { balanceOf } from './balance';
import type { Account, AccountId, Transaction, TransactionId } from './entities';
import { SYSTEM_IDS } from './entities';
import { invariantViolation } from './errors';
import { MoneyIntegrityError, ZERO_MONEY, addMoney, compareMoney, type Money } from './money';
import type { StoredOccurrence } from './planning';

export type InvariantId = 'INV-01' | 'INV-06' | 'INV-08' | 'INV-10' | 'INV-11' | 'INV-12' | 'INV-15';

export interface InvariantFailure {
  invariant: InvariantId;
  recordIds: string[];
}

function failure(invariant: InvariantId, recordIds: string[]): InvariantFailure {
  return { invariant, recordIds };
}

/** INV-15: an amount is a safe integer greater than zero. Does not call Money, so it cannot throw. */
function hasValidAmount(t: Transaction): boolean {
  return typeof t.amount === 'number' && Number.isSafeInteger(t.amount) && t.amount > 0;
}

/** INV-01 for one account: after = before + delta, exactly. A non-integer input is a failure too. */
export function assertBalanceIdentity(accountId: AccountId, before: Money, delta: Money, after: Money): InvariantFailure | null {
  try {
    if (addMoney(before, delta) === after) return null;
  } catch (e) {
    // A value outside the safe-integer range breaks the identity; report it below.
    if (!(e instanceof MoneyIntegrityError)) throw e;
  }
  return failure('INV-01', [accountId]);
}

function checkBackTotals(rows: readonly Transaction[], byId: ReadonlyMap<TransactionId, Transaction>): InvariantFailure[] {
  const all = [...byId.values()];
  const parentIds: TransactionId[] = [];
  const addParent = (id: TransactionId) => {
    if (!parentIds.includes(id)) parentIds.push(id);
  };
  for (const row of rows) {
    if (row.backOfId !== null) addParent(row.backOfId); // a new or edited back
    if (all.some((t) => t.backOfId === row.id)) addParent(row.id); // an edited parent that has backs
  }
  const failures: InvariantFailure[] = [];
  for (const parentId of parentIds) {
    const parent = byId.get(parentId);
    if (parent === undefined || !hasValidAmount(parent)) continue; // INV-11 or INV-15 reports it
    const backs = all.filter((t) => t.backOfId === parentId && hasValidAmount(t));
    let total = ZERO_MONEY;
    let exceeds = false;
    try {
      for (const b of backs) total = addMoney(total, b.amount);
      exceeds = compareMoney(total, parent.amount) > 0;
    } catch (e) {
      if (!(e instanceof MoneyIntegrityError)) throw e;
      exceeds = true; // a sum beyond the safe-integer range is certainly more than the parent
    }
    if (exceeds) failures.push(failure('INV-06', [parentId, ...backs.map((b) => b.id)]));
  }
  return failures;
}

export function checkRows(rows: readonly Transaction[], ledger: readonly Transaction[]): InvariantFailure[] {
  const byId = new Map<TransactionId, Transaction>(ledger.map((t) => [t.id, t]));
  for (const t of rows) byId.set(t.id, t); // new or edited rows replace their stored version
  const failures: InvariantFailure[] = [];

  for (const t of rows) {
    // INV-15: every amount is a safe integer greater than zero.
    if (!hasValidAmount(t)) failures.push(failure('INV-15', [t.id]));

    // INV-10: a start has StartingBalance on exactly one side; no other kind has it at all.
    const fromSb = t.fromAccountId === SYSTEM_IDS.startingBalance;
    const toSb = t.toAccountId === SYSTEM_IDS.startingBalance;
    if (t.kind === 'start' ? fromSb === toSb : fromSb || toSb) failures.push(failure('INV-10', [t.id]));

    // INV-11: a back names a parent that exists in the ledger (by ID, in any account).
    if (t.backOfId !== null && !byId.has(t.backOfId)) failures.push(failure('INV-11', [t.id]));

    // INV-12: essential and repeating are non-null if and only if kind = out.
    const isOut = t.kind === 'out';
    if ((t.essential !== null) !== isOut || (t.repeating !== null) !== isOut) failures.push(failure('INV-12', [t.id]));
  }

  // INV-06: the backs of a parent never total more than the parent.
  failures.push(...checkBackTotals(rows, byId));
  return failures;
}

export function checkLedger(accounts: readonly Account[], txs: readonly Transaction[]): InvariantFailure[] {
  const failures = checkRows(txs, txs);

  // INV-11: every account ID in a row exists.
  const known = new Set<AccountId>(accounts.map((a) => a.id));
  for (const t of txs) {
    const missing = (t.fromAccountId !== null && !known.has(t.fromAccountId)) || (t.toAccountId !== null && !known.has(t.toAccountId));
    if (missing) failures.push(failure('INV-11', [t.id]));
  }

  // INV-01: the derived balance of every account is a safe integer. Rows with a bad
  // amount are already INV-15 failures, so they stay out of the sum.
  const valid = txs.filter(hasValidAmount);
  for (const a of accounts) {
    try {
      balanceOf(a.id, valid);
    } catch (e) {
      if (!(e instanceof MoneyIntegrityError)) throw e;
      failures.push(failure('INV-01', [a.id]));
    }
  }
  return failures;
}

/**
 * INV-08 over stored occurrence rows: one row for a bill and due date, one row for a transaction, `matched` exactly
 * when a transaction is set, and every held transaction there (`null` or absent: it is gone). Throws an
 * `InvariantViolation` naming the row ids of the first failure.
 */
export function assertOccurrenceRows(
  rows: readonly StoredOccurrence[],
  heldTransactions: ReadonlyMap<TransactionId, { kind: string } | null>,
): void {
  const dates = new Map<string, string>();
  const holders = new Map<TransactionId, string>();
  for (const row of rows) {
    const date = `${row.commitmentId}|${row.dueDate}`;
    const twin = dates.get(date);
    if (twin !== undefined) throw invariantViolation('INV-08', [twin, row.id]);
    dates.set(date, row.id);
    if ((row.status === 'matched') !== (row.transactionId !== null)) throw invariantViolation('INV-08', [row.id]);
    if (row.transactionId === null) continue;
    const holder = holders.get(row.transactionId);
    if (holder !== undefined) throw invariantViolation('INV-08', [holder, row.id]);
    holders.set(row.transactionId, row.id);
    if (!heldTransactions.get(row.transactionId)) throw invariantViolation('INV-08', [row.id]);
  }
}
