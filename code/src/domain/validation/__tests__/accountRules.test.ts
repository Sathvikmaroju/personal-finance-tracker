import type { Account } from '../../entities';
import { absMoney, paise } from '../../money';
import {
  buildStartTransaction,
  classForSubtype,
  openingBalanceFor,
  validateAccountUpdate,
  validateNewAccount,
  type NewAccountDraft,
} from '../accountRules';

const D = '2026-08-16';
const AT = '2026-08-16T12:00:00+05:30';

const bank: Account = {
  id: 'acc-bank',
  name: 'Bank',
  icon: 'bank',
  class: 'asset',
  subtype: 'bank',
  countsAsAvailable: true,
  dueDay: null,
  isSystem: false,
  isArchived: false,
  isPrivate: false,
  sortOrder: 0,
  createdAt: AT,
  updatedAt: AT,
};
const card: Account = { ...bank, id: 'acc-card', name: 'Card', class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 };

const draft: NewAccountDraft = {
  name: 'Wallet',
  icon: 'wallet',
  subtype: 'upi_wallet',
  countsAsAvailable: true,
  dueDay: null,
  isPrivate: false,
};

test('EX-08: non-negative opening runs StartingBalance → account', () => {
  expect(buildStartTransaction({ account: bank, opening: paise(4500000), date: D, id: 'tx-1', at: AT })).toMatchObject({
    kind: 'start',
    fromAccountId: 'starting_balance',
    toAccountId: bank.id,
    amount: 4500000,
    categoryId: null,
    essential: null,
  });
});

test('EX-08 / T-15: card owed ₹18,400 runs account → StartingBalance with the absolute amount', () => {
  const opening = openingBalanceFor('owed', paise(1840000));
  expect(opening).toBe(-1840000);
  expect(buildStartTransaction({ account: card, opening, date: D, id: 'tx-2', at: AT })).toMatchObject({
    fromAccountId: card.id,
    toAccountId: 'starting_balance',
    amount: 1840000,
  });
});

test('EX-08: zero opening writes no start row', () => {
  expect(buildStartTransaction({ account: bank, opening: paise(0), date: D, id: 'tx-3', at: AT })).toBeNull();
});

test('EX-08: an overdrawn asset (negative opening) runs account → StartingBalance', () => {
  expect(buildStartTransaction({ account: bank, opening: paise(-50000), date: D, id: 'tx-4', at: AT })).toMatchObject({
    fromAccountId: bank.id,
    toAccountId: 'starting_balance',
    amount: 50000,
  });
});

test('the start transaction carries every field a start must (shape, flags, timestamps)', () => {
  expect(buildStartTransaction({ account: bank, opening: paise(100), date: D, id: 'tx-5', at: AT })).toEqual({
    id: 'tx-5',
    kind: 'start',
    amount: 100,
    date: D,
    time: null,
    fromAccountId: 'starting_balance',
    toAccountId: bank.id,
    categoryId: null,
    payeeId: null,
    note: null,
    essential: null,
    repeating: null,
    backOfId: null,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: AT,
    updatedAt: AT,
  });
});

test('the start amount always equals the absolute opening and is positive', () => {
  for (const n of [1, 99, -1, -99, 123456789]) {
    const tx = buildStartTransaction({ account: bank, opening: paise(n), date: D, id: 'x', at: AT });
    expect(tx?.amount).toBe(absMoney(paise(n)));
    expect(tx?.amount).toBeGreaterThan(0);
  }
});

describe('classForSubtype', () => {
  test.each([
    ['cash', 'asset'],
    ['bank', 'asset'],
    ['upi_wallet', 'asset'],
    ['savings', 'asset'],
    ['card', 'owed'],
    ['loan', 'owed'],
    ['system', 'system'],
  ] as const)('%s is %s (ck_accounts_subtype)', (subtype, cls) => {
    expect(classForSubtype(subtype)).toBe(cls);
  });
});

describe('openingBalanceFor', () => {
  test('asset: unchanged, including a negative (overdrawn) entry', () => {
    expect(openingBalanceFor('asset', paise(4500000))).toBe(4500000);
    expect(openingBalanceFor('asset', paise(-200))).toBe(-200);
  });
  test('owed: the amount owed becomes negative; zero stays zero (never -0)', () => {
    expect(openingBalanceFor('owed', paise(500))).toBe(-500);
    expect(Object.is(openingBalanceFor('owed', paise(0)), 0)).toBe(true);
  });
  test('owed: a negative amount owed is rejected (no card-in-credit opening; doc 04 §6, handoff §1)', () => {
    expect(() => openingBalanceFor('owed', paise(-500))).toThrow(/amount owed/);
  });
  test('system accounts have no opening balance: a programming error throws', () => {
    expect(() => openingBalanceFor('system', paise(1))).toThrow();
  });
});

test.each([
  ['loan_deferred', { subtype: 'loan' }],
  ['due_day_required', { subtype: 'card', dueDay: null }], // FX-17: required for a new card
  ['due_day_range', { subtype: 'card', dueDay: 32 }],
  ['name_length', { name: '' }],
  ['name_taken', { name: 'bank' }], // T-96: case-insensitive vs active 'Bank'
  ['system_account', { subtype: 'system' }],
] as const)('validateNewAccount rejects %s', (rule, patch) => {
  const r = validateNewAccount({ ...draft, ...patch } as NewAccountDraft, ['Bank']);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.rule).toBe(rule);
});

test('name is trimmed and owed accounts never count as available (T-103)', () => {
  const r = validateNewAccount({ ...draft, name: ' Card ', subtype: 'card', dueDay: 20, countsAsAvailable: true }, []);
  expect(r.ok && r.value).toMatchObject({ name: 'Card', countsAsAvailable: false });
});

describe('validateNewAccount, further rows of doc 03 §1', () => {
  const rule = (patch: Partial<NewAccountDraft>, names: readonly string[] = ['Bank']) => {
    const r = validateNewAccount({ ...draft, ...patch }, names);
    return r.ok ? null : r.error.rule;
  };

  test('error types: constraint for system and loan, validation for the rest', () => {
    const type = (patch: Partial<NewAccountDraft>) => {
      const r = validateNewAccount({ ...draft, ...patch }, ['Bank']);
      return r.ok ? null : r.error.type;
    };
    expect(type({ subtype: 'loan' })).toBe('ConstraintViolation');
    expect(type({ subtype: 'system' })).toBe('ConstraintViolation');
    expect(type({ name: '' })).toBe('ValidationError');
    expect(type({ name: 'bank' })).toBe('ValidationError');
    expect(type({ subtype: 'card', dueDay: null })).toBe('ValidationError');
  });

  test('a whitespace-only name is too short; 40 characters pass, 41 fail', () => {
    expect(rule({ name: '   ' })).toBe('name_length');
    expect(rule({ name: 'a'.repeat(40) })).toBeNull();
    expect(rule({ name: 'a'.repeat(41) })).toBe('name_length');
  });

  test('length is counted in characters, as SQLite length() does', () => {
    expect(rule({ name: '😀'.repeat(40) })).toBeNull();
    expect(rule({ name: '😀'.repeat(41) })).toBe('name_length');
  });

  test('the length limit applies to the trimmed name', () => {
    expect(rule({ name: ` ${'a'.repeat(40)} ` })).toBeNull();
  });

  test('uniqueness is case-insensitive and ignores surrounding spaces on both sides', () => {
    expect(rule({ name: '  BANK ' }, ['Bank'])).toBe('name_taken');
    expect(rule({ name: 'Bank' }, [' bank '])).toBe('name_taken');
    expect(rule({ name: 'Bank 2' }, ['Bank'])).toBeNull();
  });

  test('due day 1 and 31 pass for a card; 0, 32 and 1.5 fail', () => {
    expect(rule({ subtype: 'card', dueDay: 1 })).toBeNull();
    expect(rule({ subtype: 'card', dueDay: 31 })).toBeNull();
    expect(rule({ subtype: 'card', dueDay: 0 })).toBe('due_day_range');
    expect(rule({ subtype: 'card', dueDay: 32 })).toBe('due_day_range');
    expect(rule({ subtype: 'card', dueDay: 1.5 })).toBe('due_day_range');
  });

  test('a due day on an asset account is dropped to null (ck_accounts_due_day_owed)', () => {
    const r = validateNewAccount({ ...draft, subtype: 'bank', dueDay: 5 }, []);
    expect(r.ok && r.value.dueDay).toBeNull();
  });

  test('an asset keeps countsAsAvailable as entered; the input draft is not mutated', () => {
    const input = { ...draft, name: ' Wallet ', countsAsAvailable: false };
    const r = validateNewAccount(input, []);
    expect(r.ok && r.value.countsAsAvailable).toBe(false);
    expect(input.name).toBe(' Wallet ');
  });

  test('rule order: system, then loan, then name, then due day', () => {
    expect(rule({ subtype: 'system', name: '' })).toBe('system_account');
    expect(rule({ subtype: 'loan', name: '' })).toBe('loan_deferred');
    expect(rule({ subtype: 'card', name: '', dueDay: null })).toBe('name_length');
    expect(rule({ subtype: 'card', name: 'bank', dueDay: null })).toBe('name_taken');
  });
});

test('an unknown icon is rejected with icon_unknown, after the name checks', () => {
  expect(validateNewAccount({ ...draft, icon: 'rocket' }, [])).toEqual({
    ok: false,
    error: expect.objectContaining({ field: 'icon', rule: 'icon_unknown' }),
  });
  expect(validateNewAccount({ ...draft, icon: 'wallet' }, []).ok).toBe(true);
  // A taken name is reported before an unknown icon.
  expect(validateNewAccount({ ...draft, name: 'Bank', icon: 'rocket' }, ['Bank'])).toEqual({
    ok: false,
    error: expect.objectContaining({ rule: 'name_taken' }),
  });
});

describe('validateAccountUpdate (phase-2 Task 14)', () => {
  const others = ['Cash'];
  const result = (stored: Account, cmd: Parameters<typeof validateAccountUpdate>[1], names: readonly string[] = others) =>
    validateAccountUpdate(stored, cmd, names);
  const ruleOf = (r: ReturnType<typeof result>) => (r.ok ? null : r.error.rule);

  test('T-96: a duplicate name is name_taken, case-insensitive; the account keeps its own name (names exclude itself)', () => {
    expect(ruleOf(result(bank, { name: 'cash' }))).toBe('name_taken');
    expect(ruleOf(result(bank, { name: 'BANK' }))).toBeNull();
  });

  test('T-103: an owed account keeps countsAsAvailable false, whatever the command says', () => {
    const r = result(card, { countsAsAvailable: true });
    expect(r.ok && r.value.countsAsAvailable).toBe(false);
  });

  test('an asset takes the countsAsAvailable it is given, else keeps its own', () => {
    expect((result(bank, { countsAsAvailable: false }) as { value: { countsAsAvailable: boolean } }).value.countsAsAvailable).toBe(false);
    expect((result(bank, {}) as { value: { countsAsAvailable: boolean } }).value.countsAsAvailable).toBe(true);
  });

  test('FX-17: a card keeps a due day from 1 to 31; null, 0 and 32 fail; an omitted due day keeps the stored one', () => {
    expect(ruleOf(result(card, { dueDay: null }))).toBe('due_day_required');
    expect(ruleOf(result(card, { dueDay: 0 }))).toBe('due_day_range');
    expect(ruleOf(result(card, { dueDay: 32 }))).toBe('due_day_range');
    expect(ruleOf(result(card, { dueDay: 31 }))).toBeNull();
    const kept = result(card, {});
    expect(kept.ok && kept.value.dueDay).toBe(20);
  });

  test('an asset carries no due day', () => {
    const r = result(bank, { dueDay: 12 });
    expect(r.ok && r.value.dueDay).toBeNull();
  });

  test('class_change: bank to card and card to bank; a subtype in the same class passes', () => {
    expect(ruleOf(result(bank, { subtype: 'card', dueDay: 5 }))).toBe('class_change');
    expect(ruleOf(result(card, { subtype: 'bank' }))).toBe('class_change');
    expect(ruleOf(result(bank, { subtype: 'savings' }))).toBeNull();
  });

  test('a system account is system_account; loan stays deferred; a user account cannot become system', () => {
    expect(ruleOf(result({ ...bank, isSystem: true, class: 'system', subtype: 'system' }, { name: 'x' }))).toBe('system_account');
    expect(ruleOf(result(card, { subtype: 'loan' }))).toBe('loan_deferred');
    expect(ruleOf(result(bank, { subtype: 'system' }))).toBe('system_account');
  });

  test('the name is trimmed and its length is checked', () => {
    const r = result(bank, { name: '  Savings pot ' });
    expect(r.ok && r.value.name).toBe('Savings pot');
    expect(ruleOf(result(bank, { name: ' ' }))).toBe('name_length');
  });

  test('isPrivate is set when given, else kept', () => {
    expect((result(bank, { isPrivate: true }) as { value: { isPrivate: boolean } }).value.isPrivate).toBe(true);
    expect((result({ ...bank, isPrivate: true }, {}) as { value: { isPrivate: boolean } }).value.isPrivate).toBe(true);
  });
});
