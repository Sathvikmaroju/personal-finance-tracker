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

/** The only columns a balance needs (BD-33 lean read). A `Transaction` is one too. */
export interface BalanceInput {
  amount: Money;
  fromAccountId: AccountId | null;
  toAccountId: AccountId | null;
}

export function balanceOf(accountId: AccountId, txs: readonly Transaction[]): Money {
  let balance = ZERO_MONEY;
  for (const t of txs) {
    if (t.toAccountId === accountId) balance = addMoney(balance, t.amount);
    if (t.fromAccountId === accountId) balance = subtractMoney(balance, t.amount);
  }
  return balance;
}

/**
 * The balance of every account in `ids`, from lean inputs in one pass (phase-2 Task 4, BD-33).
 * Same rule and same Money checks as `balanceOf`, so it equals `balanceOf` for every account. An account with no
 * input is 0. A row that touches two asked-for accounts counts on both sides; accounts not asked for are ignored.
 */
export function balancesFromInputs(ids: readonly AccountId[], inputs: readonly BalanceInput[]): ReadonlyMap<AccountId, Money> {
  const balances = new Map<AccountId, Money>(ids.map((id) => [id, ZERO_MONEY]));
  for (const t of inputs) {
    const to = t.toAccountId === null ? undefined : balances.get(t.toAccountId);
    if (to !== undefined) balances.set(t.toAccountId as AccountId, addMoney(to, t.amount));
    const from = t.fromAccountId === null ? undefined : balances.get(t.fromAccountId);
    if (from !== undefined) balances.set(t.fromAccountId as AccountId, subtractMoney(from, t.amount));
  }
  return balances;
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

/**
 * The net change a write plan makes to every account its rows name (phase-2 Task 7):
 * effect of each inserted row + effect of each `after` − effect of each `before` − effect of each deleted row.
 * Every account any of those rows names is a key, with 0 when the effects cancel, so the Writer asserts it.
 * Money operations only, so a bad amount throws MoneyIntegrityError; the Writer checks INV-15 first.
 */
export function planDeltas(
  inserted: readonly Transaction[],
  updated: readonly { before: Transaction; after: Transaction }[],
  deleted: readonly Transaction[],
): ReadonlyMap<AccountId, Money> {
  const deltas = new Map<AccountId, Money>();
  // A row adds its amount to its to-account and takes it from its from-account; removing a row does the reverse.
  const apply = (t: Transaction, sign: 1 | -1) => {
    const intoTo = sign === 1 ? addMoney : subtractMoney;
    const outOfFrom = sign === 1 ? subtractMoney : addMoney;
    if (t.toAccountId !== null) deltas.set(t.toAccountId, intoTo(deltas.get(t.toAccountId) ?? ZERO_MONEY, t.amount));
    if (t.fromAccountId !== null) deltas.set(t.fromAccountId, outOfFrom(deltas.get(t.fromAccountId) ?? ZERO_MONEY, t.amount));
  };
  for (const t of inserted) apply(t, 1);
  for (const u of updated) {
    apply(u.after, 1);
    apply(u.before, -1);
  }
  for (const t of deleted) apply(t, -1);
  return deltas;
}
