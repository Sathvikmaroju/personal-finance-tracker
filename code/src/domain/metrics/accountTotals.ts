/**
 * Account totals (doc 04 §11; metrics M-02 and M-03). Pure domain: accounts and balances in, Money out.
 * Every figure goes through money.ts, so a bad balance throws MoneyIntegrityError (INV-15). The caller supplies a
 * balance for every account it passes; a missing one is a programming error, never a silent zero.
 *
 * A private account counts in every total (D-05c, D-05e): masking changes what is shown, never what is summed.
 * Archived and system accounts are never part of a total (EX-01 lets an account archive only at zero).
 */
import type { Account, AccountId } from '../entities';
import { ZERO_MONEY, absMoney, addMoney, isNegative, isZero, type Money } from '../money';

type Balances = ReadonlyMap<AccountId, Money>;

function balanceOfAccount(a: Account, balances: Balances): Money {
  const balance = balances.get(a.id);
  if (balance === undefined) throw new Error('No balance supplied for an account in a total');
  return balance;
}

const isListed = (a: Account): boolean => !a.isArchived && !a.isSystem;

/** M-02 Money available: listed asset accounts that count as available (Savings is off by default, BD-23). */
export function moneyAvailable(accounts: readonly Account[], balances: Balances): Money {
  let total = ZERO_MONEY;
  for (const a of accounts) {
    if (isListed(a) && a.class === 'asset' && a.countsAsAvailable) total = addMoney(total, balanceOfAccount(a, balances));
  }
  return total;
}

/** "What you have" (prototype line 3699, BD-23): every listed asset, whether or not it counts as available. */
export function whatYouHave(accounts: readonly Account[], balances: Balances): Money {
  let total = ZERO_MONEY;
  for (const a of accounts) if (isListed(a) && a.class === 'asset') total = addMoney(total, balanceOfAccount(a, balances));
  return total;
}

/** M-03 Owed: the sum of |balance| of listed owed accounts below zero. A credit balance is not netted in. */
export function owedTotal(accounts: readonly Account[], balances: Balances): Money {
  let total = ZERO_MONEY;
  for (const a of accounts) {
    if (!isListed(a) || a.class !== 'owed') continue;
    const balance = balanceOfAccount(a, balances);
    if (isNegative(balance)) total = addMoney(total, absMoney(balance));
  }
  return total;
}

/** Owed accounts above zero (a card overpaid or refunded), reported separately from M-03. */
export function inCreditTotal(accounts: readonly Account[], balances: Balances): Money {
  let total = ZERO_MONEY;
  for (const a of accounts) {
    if (!isListed(a) || a.class !== 'owed') continue;
    const balance = balanceOfAccount(a, balances);
    if (!isNegative(balance) && !isZero(balance)) total = addMoney(total, balance);
  }
  return total;
}
