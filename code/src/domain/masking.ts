/**
 * Which amounts the screen masks (doc 04 §11.1; D-05c, D-05e). Presentation only: no total changes.
 * An `in` into a private account is masked, or any `in` while Hide all is on. Spending, money back, moves,
 * `start` and corrections stay visible. The screen reader label is "Amount hidden" (BD-46), built by the formatter.
 */
import type { Account, AccountId, Transaction } from './entities';

export function isMaskedAmount(
  row: Transaction,
  accountsById: ReadonlyMap<AccountId, Account>,
  hideAll: boolean,
): boolean {
  if (row.kind !== 'in') return false;
  if (hideAll) return true;
  const to = row.toAccountId === null ? undefined : accountsById.get(row.toAccountId);
  return to?.isPrivate === true;
}

/** A balance is masked for a private account, or for every account under Hide all (D-05e). */
export function isMaskedBalance(account: Account, hideAll: boolean): boolean {
  return hideAll || account.isPrivate;
}
