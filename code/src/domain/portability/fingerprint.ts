/**
 * The figures a migration must not change (doc 27 §3 step 2, §4): every account's balance, the number of rows and
 * what was spent and received in each calendar month. Kept is received less spent. Months are calendar months,
 * so the stored month start day plays no part. Pure.
 */
import { balancesFromInputs } from '../balance';
import type { Account, Transaction } from '../entities';
import { isIncomeRow, isSpendRow } from '../listing';
import { ZERO_MONEY, addMoney, subtractMoney, type Money } from '../money';

export interface Fingerprint {
  readonly balances: Readonly<Record<string, Money>>;
  readonly txCount: number;
  /** Spent by `YYYY-MM`, money back taken off. */
  readonly monthly: Readonly<Record<string, Money>>;
  /** Received by `YYYY-MM`. */
  readonly received: Readonly<Record<string, Money>>;
}

export function fingerprint(accounts: readonly Account[], txs: readonly Transaction[]): Fingerprint {
  const byId = new Map(accounts.map((a) => [a.id, a] as const));
  const monthly: Record<string, Money> = {};
  const received: Record<string, Money> = {};
  for (const t of txs) {
    const month = t.date.slice(0, 7);
    if (isSpendRow(t)) {
      const spent = monthly[month] ?? ZERO_MONEY;
      monthly[month] = t.kind === 'back' ? subtractMoney(spent, t.amount) : addMoney(spent, t.amount);
    }
    if (isIncomeRow(t, byId)) received[month] = addMoney(received[month] ?? ZERO_MONEY, t.amount);
  }
  return {
    balances: Object.fromEntries(balancesFromInputs([...byId.keys()], txs)),
    txCount: txs.length,
    monthly,
    received,
  };
}

function sameAmounts(a: Readonly<Record<string, Money>>, b: Readonly<Record<string, Money>>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key]);
}

/** True only when every figure is equal to the paisa. */
export function sameFingerprint(a: Fingerprint, b: Fingerprint): boolean {
  return (
    a.txCount === b.txCount &&
    sameAmounts(a.balances, b.balances) &&
    sameAmounts(a.monthly, b.monthly) &&
    sameAmounts(a.received, b.received)
  );
}
