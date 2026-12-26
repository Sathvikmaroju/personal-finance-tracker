/**
 * Balance checks (doc 03 §9, doc 04 §5 and §10, INV-16, D-18, D-18a, EX-05).
 *
 * Every amount here is signed as the derived balance: negative means owed. In that form one subtraction,
 * reported minus app, is the class rule of INV-16 for both assets and owed accounts. The account class
 * then names the direction. Callers read the direction and never compare the raw figures themselves.
 * Pure domain code.
 */
import type { AccountClass, AccountId, BalanceCheck, Transaction, TransactionId } from './entities';
import { SYSTEM_IDS } from './entities';
import { absMoney, isNegative, isZero, negateMoney, subtractMoney, type Money } from './money';
import type { HhMm, IsoDate, IsoTimestamp } from './time';

/** `owedLess` is a card that owes less than recorded: it is not income (D-18a). */
export type CheckDirection = 'missedSpending' | 'missedIncome' | 'owedLess' | 'matched';

export interface CheckOutcome {
  difference: Money;
  direction: CheckDirection;
  correction: { side: 'from' | 'to'; amount: Money } | null;
}

export function balanceCheckOutcome(cls: AccountClass, appBalance: Money, reported: Money): CheckOutcome {
  const difference = subtractMoney(reported, appBalance);
  if (isZero(difference)) return { difference, direction: 'matched', correction: null };
  if (isNegative(difference)) {
    return { difference, direction: 'missedSpending', correction: { side: 'from', amount: absMoney(difference) } };
  }
  return { difference, direction: cls === 'owed' ? 'owedLess' : 'missedIncome', correction: { side: 'to', amount: difference } };
}

/** The `correction` row a balance check writes (doc 04 §5). The caller validates it like any other row. */
export function buildCorrection(i: {
  id: TransactionId;
  accountId: AccountId;
  side: 'from' | 'to';
  amount: Money;
  date: IsoDate;
  time: HhMm;
  at: IsoTimestamp;
}): Transaction {
  return {
    id: i.id,
    kind: 'correction',
    amount: i.amount,
    date: i.date,
    time: i.time,
    fromAccountId: i.side === 'from' ? i.accountId : null,
    toAccountId: i.side === 'to' ? i.accountId : null,
    categoryId: SYSTEM_IDS.notRecorded,
    payeeId: null,
    note: null,
    essential: null,
    repeating: null,
    backOfId: null,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: i.at,
    updatedAt: i.at,
  };
}

/** `notFixed`: the fix was undone or deleted. */
export type LastCheckState = 'matched' | 'fixed' | 'notFixed';

export interface LastCheck {
  checkId: string;
  checkedAt: IsoTimestamp;
  difference: Money;
  state: LastCheckState;
  canUndo: boolean;
}

/** Pass only the account's latest check, so that "undo until the next check" holds. */
export function lastCheckOf(latest: BalanceCheck | null): LastCheck | null {
  if (latest === null) return null;
  const state: LastCheckState = isZero(latest.difference) ? 'matched' : latest.outcome === 'corrected' ? 'fixed' : 'notFixed';
  return { checkId: latest.id, checkedAt: latest.checkedAt, difference: latest.difference, state, canUndo: state === 'fixed' };
}

/** EX-05: an edited correction keeps the direction of its check and takes the new size. */
export function differenceAfterEdit(previous: Money, newAmount: Money): Money {
  return isNegative(previous) ? negateMoney(absMoney(newAmount)) : absMoney(newAmount);
}

/** T-68: at most one prompt per account per day. A check the user starts never asks this. */
export function mayPromptToday(lastCheckedOn: IsoDate | null, lastPromptOn: IsoDate | null, today: IsoDate): boolean {
  return lastCheckedOn !== today && lastPromptOn !== today;
}

/** A negative difference sits on the from side, a positive one on the to side, with the same size. */
function correctionAgrees(check: BalanceCheck, tx: Transaction | undefined): boolean {
  if (tx === undefined || tx.kind !== 'correction' || check.difference === 0) return false;
  const [side, otherSide] = check.difference < 0 ? [tx.fromAccountId, tx.toAccountId] : [tx.toAccountId, tx.fromAccountId];
  // Math.abs, not a Money operation: this check reports bad stored data and must not throw on it.
  return side === check.accountId && otherSide === null && tx.amount === Math.abs(check.difference);
}

/** The IDs of the checks that disagree with their correction (EX-05, doc 02 §7). IDs only (doc 20 §3). */
export function checkBalanceCheckLinks(
  checks: readonly BalanceCheck[],
  txById: ReadonlyMap<TransactionId, Transaction>,
): string[] {
  return checks
    .filter((c) => {
      const id = c.resultingTransactionId;
      if (c.outcome === 'ignored') return id !== null;
      return !correctionAgrees(c, id === null ? undefined : txById.get(id));
    })
    .map((c) => c.id);
}
