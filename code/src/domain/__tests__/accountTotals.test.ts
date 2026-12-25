import type { Account } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { MoneyIntegrityError, paise, type Money } from '../money';
import { inCreditTotal, moneyAvailable, owedTotal, whatYouHave } from '../metrics/accountTotals';

/** M-02, M-03 (doc 04 §11; BD-23, D-05c, D-05e). Pure domain: accounts and balances in, Money out. */

let n = 0;
const acct = (over: Partial<Account>): Account => ({
  id: `a${++n}`,
  name: `Account ${n}`,
  icon: 'wallet',
  class: 'asset',
  subtype: 'bank',
  countsAsAvailable: true,
  dueDay: null,
  isSystem: false,
  isArchived: false,
  isPrivate: false,
  sortOrder: n,
  createdAt: '2026-08-16T12:00:00+05:30',
  updatedAt: '2026-08-16T12:00:00+05:30',
  ...over,
});
const balances = (pairs: [Account, number][]): ReadonlyMap<string, Money> => new Map(pairs.map(([a, b]) => [a.id, paise(b)]));

const cash = acct({ subtype: 'cash' });
const bank = acct({ subtype: 'bank' });
const savings = acct({ subtype: 'savings', countsAsAvailable: false });
const hidden = acct({ subtype: 'bank', isPrivate: true });
const old = acct({ subtype: 'bank', isArchived: true });
const card = acct({ class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 });
const refund = acct({ class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 5 });
const sys = acct({ id: SYSTEM_IDS.outside, class: 'system', subtype: 'system', isSystem: true, countsAsAvailable: false });
const all = [cash, bank, savings, hidden, old, card, refund, sys];
const b = balances([
  [cash, 100000],
  [bank, 250050],
  [savings, 900000],
  [hidden, 70000],
  [old, 5000],
  [card, -30000],
  [refund, 1200],
  [sys, 777],
]);

describe('moneyAvailable (M-02)', () => {
  test('sums asset accounts that count as available; private ones count; savings (off by default), archived, owed and system do not', () => {
    // cash 1000.00 + bank 2500.50 + private 700.00
    expect(moneyAvailable(all, b)).toBe(420050);
  });

  test('switching a savings account on adds it (BD-23)', () => {
    const on = { ...savings, countsAsAvailable: true };
    expect(moneyAvailable([cash, on], b)).toBe(1000000);
  });

  test('an overdrawn asset reduces the total', () => {
    expect(moneyAvailable([cash, bank], balances([[cash, 100000], [bank, -25000]]))).toBe(75000);
  });

  test('no accounts is zero', () => {
    expect(moneyAvailable([], new Map())).toBe(0);
  });

  test('an account missing from the balances is a programming error, not zero', () => {
    expect(() => moneyAvailable([cash], new Map())).toThrow();
  });

  test('a balance that is not a safe integer throws (INV-15)', () => {
    expect(() => moneyAvailable([cash], new Map([[cash.id, 1.5 as Money]]))).toThrow(MoneyIntegrityError);
  });
});

describe('owedTotal and inCreditTotal (M-03)', () => {
  test('owedTotal is the sum of |balance| of owed accounts below zero; a credit balance is not netted in', () => {
    expect(owedTotal(all, b)).toBe(30000);
  });

  test('inCreditTotal is the sum of owed accounts above zero, reported separately', () => {
    expect(inCreditTotal(all, b)).toBe(1200);
  });

  test('an archived owed account is not counted; a zero owed account adds nothing', () => {
    const closed = acct({ class: 'owed', subtype: 'card', countsAsAvailable: false, isArchived: true });
    const paid = acct({ class: 'owed', subtype: 'card', countsAsAvailable: false });
    const bal = balances([[closed, -9000], [paid, 0], [card, -30000]]);
    expect(owedTotal([closed, paid, card], bal)).toBe(30000);
    expect(inCreditTotal([closed, paid, card], bal)).toBe(0);
  });

  test('asset accounts never count as owed, even when overdrawn', () => {
    expect(owedTotal([bank], balances([[bank, -25000]]))).toBe(0);
  });
});

describe('whatYouHave (prototype "What you have": the listed assets)', () => {
  test('sums every listed asset, savings and private included, archived and owed excluded', () => {
    expect(whatYouHave(all, b)).toBe(100000 + 250050 + 900000 + 70000);
  });
});
