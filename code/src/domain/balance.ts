/**
 * BalanceCalculator (INV-01, engineering doc 05; amended per EX-08).
 *
 * balance(A) = Σ amount where toAccountId = A  −  Σ amount where fromAccountId = A.
 * It holds for every kind and every account, system accounts included. A `start` row
 * is an ordinary inflow from, or outflow to, StartingBalance, so it needs no special case.
 *
 * Every step goes through money.ts, so a bad amount throws MoneyIntegrityError here.
 * Callers that must REPORT a bad amount instead (invariants.ts) filter it out first.
 */
import type { AccountId, Transaction } from './entities';
import { ZERO_MONEY, addMoney, subtractMoney, type Money } from './money';

export function balanceOf(accountId: AccountId, txs: readonly Transaction[]): Money {
  let balance = ZERO_MONEY;
  for (const t of txs) {
    if (t.toAccountId === accountId) balance = addMoney(balance, t.amount);
    if (t.fromAccountId === accountId) balance = subtractMoney(balance, t.amount);
  }
  return balance;
}

/** The net change of every account that appears in `txs`. */
export function balanceDeltas(txs: readonly Transaction[]): ReadonlyMap<AccountId, Money> {
  const deltas = new Map<AccountId, Money>();
  for (const t of txs) {
    if (t.toAccountId !== null) deltas.set(t.toAccountId, addMoney(deltas.get(t.toAccountId) ?? ZERO_MONEY, t.amount));
    if (t.fromAccountId !== null) deltas.set(t.fromAccountId, subtractMoney(deltas.get(t.fromAccountId) ?? ZERO_MONEY, t.amount));
  }
  return deltas;
}
