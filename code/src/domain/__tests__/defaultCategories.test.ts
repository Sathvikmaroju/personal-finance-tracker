import { DEFAULT_CATEGORIES } from '../defaultCategories';
import { SYSTEM_IDS } from '../entities';

test('default categories follow doc 03 §2 order and BD-20/BD-21 flags', () => {
  expect(DEFAULT_CATEGORIES.map((c) => [c.kind, c.name, c.essentialDefault, c.repeatingDefault])).toEqual([
    ['out', 'Food & Groceries', true, false],
    ['out', 'Eating Out', false, false],
    ['out', 'Transport', false, false],
    ['out', 'Home & Rent', true, true],
    ['out', 'Bills & Utilities', true, true],
    ['out', 'Health', true, false],
    ['out', 'Shopping', false, false],
    ['out', 'Entertainment', false, false],
    ['out', 'Subscriptions', false, true],
    ['out', 'Family & Gifts', false, false],
    ['out', 'EMI & Loans', true, true],
    ['out', 'Other', false, false],
    ['in', 'Salary', false, false],
    ['in', 'Other Income', false, false],
  ]);
});

test('income categories carry no flag (flags are spending-only)', () => {
  for (const c of DEFAULT_CATEGORIES.filter((x) => x.kind === 'in')) {
    expect(c.essentialDefault || c.repeatingDefault).toBe(false);
  }
});

test('system IDs match doc 03 §14', () => {
  expect(SYSTEM_IDS).toEqual({ startingBalance: 'starting_balance', outside: 'outside', interest: 'interest', notRecorded: 'not_recorded' });
});
