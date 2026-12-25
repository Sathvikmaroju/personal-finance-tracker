import { DEFAULT_CATEGORIES } from '../defaultCategories';
import { SYSTEM_IDS } from '../entities';
import { ICON_KEYS, accountIconForSubtype, isIconKey } from '../icons';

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

test('every default category icon is in ICON_KEYS and matches the prototype seed (lines 1056-1066)', () => {
  expect(DEFAULT_CATEGORIES.map((c) => [c.name, c.icon])).toEqual([
    ['Food & Groceries', 'food'],
    ['Eating Out', 'eating_out'],
    ['Transport', 'transport'],
    ['Home & Rent', 'home_rent'],
    ['Bills & Utilities', 'bills'],
    ['Health', 'health'],
    ['Shopping', 'shopping'],
    ['Entertainment', 'entertainment'],
    ['Subscriptions', 'subs'],
    ['Family & Gifts', 'family'],
    ['EMI & Loans', 'emi'],
    ['Other', 'other'],
    ['Salary', 'salary'],
    ['Other Income', 'other_income'],
  ]);
  for (const c of DEFAULT_CATEGORIES) expect(isIconKey(c.icon)).toBe(true);
});

test('ICON_KEYS is the prototype iconPath key set plus tag', () => {
  expect([...ICON_KEYS].sort()).toEqual(
    [
      'food', 'eating_out', 'transport', 'home_rent', 'bills', 'health', 'shopping', 'entertainment', 'subs',
      'family', 'emi', 'other', 'interest', 'not_recorded', 'salary', 'other_income', 'move', 'back', 'bank',
      'cash', 'wallet', 'card', 'tag',
    ].sort(),
  );
  expect(isIconKey('rocket')).toBe(false);
});

test('accountIconForSubtype maps each subtype to a glyph; savings reuses bank (BD-44)', () => {
  expect(accountIconForSubtype('bank')).toBe('bank');
  expect(accountIconForSubtype('cash')).toBe('cash');
  expect(accountIconForSubtype('upi_wallet')).toBe('wallet');
  expect(accountIconForSubtype('card')).toBe('card');
  expect(accountIconForSubtype('savings')).toBe('bank');
  expect(accountIconForSubtype('loan')).toBe('bank');
  expect(accountIconForSubtype('system')).toBe('tag');
});
