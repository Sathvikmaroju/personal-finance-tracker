/**
 * Bill validation and the terms-change rule (Phase 5 Task 4; G-45, P5-6, PL5-5, PL5-11, PL5-25).
 */
import type { Account, Category, CommitmentId } from '../../entities';
import { paise } from '../../money';
import type { Commitment } from '../../planning';
import { isTermsChange, validateCommitment, type CommitmentDraft } from '../commitmentRules';

const AT = '2026-08-16T12:00:00+05:30';

const account = (id: string, over: Partial<Account> = {}): Account => ({
  id, name: id, icon: 'bank', class: 'asset', subtype: 'bank', countsAsAvailable: true, dueDay: null,
  isSystem: false, isArchived: false, isPrivate: false, sortOrder: 0, createdAt: AT, updatedAt: AT, ...over,
});
const category = (id: string, over: Partial<Category> = {}): Category => ({
  id, name: id, icon: 'other', kind: 'out', essentialDefault: false, repeatingDefault: false,
  isSystem: false, sortOrder: 0, createdAt: AT, updatedAt: AT, ...over,
});

const accountsById = new Map(
  [
    account('bank'),
    account('savings', { subtype: 'savings' }),
    account('old', { isArchived: true }),
    account('outside', { class: 'system', subtype: 'system', isSystem: true }),
    account('starting_balance', { class: 'system', subtype: 'system', isSystem: true }),
  ].map((a) => [a.id, a]),
);
const categoriesById = new Map(
  [
    category('rent'),
    category('salary', { kind: 'in' }),
    category('not_recorded', { isSystem: true }),
  ].map((c) => [c.id, c]),
);

const context = (over: Partial<Parameters<typeof validateCommitment>[1]> = {}) => ({
  nextDueMin: '2026-08-01', nextDueMax: '2027-08-16', settledUntil: null, accountsById, categoriesById, ...over,
});

const out = (over: Partial<CommitmentDraft> = {}): CommitmentDraft => ({
  name: 'Rent', kind: 'out', categoryId: 'rent', toAccountId: null, payeeId: null, accountId: 'bank',
  expected: paise(2_200_000), cadence: 'monthly', nextDue: '2026-09-05', ...over,
});
const move = (over: Partial<CommitmentDraft> = {}): CommitmentDraft =>
  out({ kind: 'move', categoryId: null, toAccountId: 'savings', ...over });

const ruleOf = (d: CommitmentDraft, over: Parameters<typeof context>[0] = {}) => {
  const result = validateCommitment(d, context(over));
  return result.ok ? 'ok' : result.error.rule;
};

describe('validateCommitment', () => {
  test('accepts a bill and a move bill, and trims the name', () => {
    expect(validateCommitment(out({ name: '  Rent  ' }), context())).toEqual({ ok: true, value: out() });
    expect(ruleOf(move())).toBe('ok');
    expect(ruleOf(move({ toAccountId: 'outside' }))).toBe('ok');
    expect(ruleOf(out({ accountId: null }))).toBe('ok');
  });

  test('the error names the field', () => {
    expect(validateCommitment(out({ name: '' }), context())).toMatchObject({
      ok: false,
      error: { type: 'ValidationError', field: 'name', rule: 'bill_name' },
    });
  });

  test('name is 1 to 40 characters after the trim', () => {
    expect(ruleOf(out({ name: '   ' }))).toBe('bill_name');
    expect(ruleOf(out({ name: 'x'.repeat(40) }))).toBe('ok');
    expect(ruleOf(out({ name: 'x'.repeat(41) }))).toBe('bill_name');
  });

  test('the amount is a safe whole number above zero', () => {
    expect(ruleOf(out({ expected: paise(1) }))).toBe('ok');
    expect(ruleOf(out({ expected: paise(0) }))).toBe('bill_amount');
    expect(ruleOf(out({ expected: paise(-100) }))).toBe('bill_amount');
    expect(ruleOf(out({ expected: 1.5 as CommitmentDraft['expected'] }))).toBe('bill_amount');
    expect(ruleOf(out({ expected: (Number.MAX_SAFE_INTEGER + 1) as CommitmentDraft['expected'] }))).toBe('bill_amount');
  });

  test('G-45: monthly, quarterly or yearly only', () => {
    expect(ruleOf(out({ cadence: 'quarterly' }))).toBe('ok');
    expect(ruleOf(out({ cadence: 'annual' }))).toBe('ok');
    expect(ruleOf(out({ cadence: 'custom_days' as CommitmentDraft['cadence'] }))).toBe('bill_cadence');
  });

  test('G-45: the due day is 28 at most', () => {
    expect(ruleOf(out({ nextDue: '2026-09-28' }))).toBe('ok');
    expect(ruleOf(out({ nextDue: '2026-09-29' }))).toBe('bill_due_day');
  });

  test('a next due date that is not a real date is refused', () => {
    expect(ruleOf(out({ nextDue: '2026-09-31' }))).toBe('date_invalid');
    expect(ruleOf(out({ nextDue: '' }))).toBe('date_invalid');
  });

  test('the next due date stays in the range, ends included', () => {
    const range = { nextDueMin: '2026-08-05', nextDueMax: '2027-08-05' };
    expect(ruleOf(out({ nextDue: '2026-08-05' }), range)).toBe('ok');
    expect(ruleOf(out({ nextDue: '2027-08-05' }), range)).toBe('ok');
    expect(ruleOf(out({ nextDue: '2026-08-04' }), range)).toBe('bill_next_due_range');
    expect(ruleOf(out({ nextDue: '2027-08-06' }), range)).toBe('bill_next_due_range');
  });

  test('PL5-11: a next due date on or before a settled period end is refused', () => {
    const settled = { settledUntil: '2026-08-28' };
    expect(ruleOf(out({ nextDue: '2026-08-20' }), settled)).toBe('bill_next_due_settled');
    expect(ruleOf(out({ nextDue: '2026-08-28' }), settled)).toBe('bill_next_due_settled');
    expect(ruleOf(out({ nextDue: '2026-09-01' }), settled)).toBe('ok');
  });

  test('an out bill needs a spending category that is not Not recorded, and no Moves to', () => {
    expect(ruleOf(out({ categoryId: null }))).toBe('bill_kind_fields');
    expect(ruleOf(out({ categoryId: 'missing' }))).toBe('bill_kind_fields');
    expect(ruleOf(out({ categoryId: 'salary' }))).toBe('bill_kind_fields');
    expect(ruleOf(out({ categoryId: 'not_recorded' }))).toBe('bill_kind_fields');
    expect(ruleOf(out({ toAccountId: 'savings' }))).toBe('bill_kind_fields');
  });

  test('a move bill needs Moves to, and no category', () => {
    expect(ruleOf(move({ toAccountId: null }))).toBe('bill_kind_fields');
    expect(ruleOf(move({ categoryId: 'rent' }))).toBe('bill_kind_fields');
  });

  test('Moves to is an active account of your own, or outside', () => {
    expect(ruleOf(move({ toAccountId: 'old' }))).toBe('bill_account_inactive');
    expect(ruleOf(move({ toAccountId: 'missing' }))).toBe('bill_account_inactive');
    expect(ruleOf(move({ toAccountId: 'starting_balance' }))).toBe('bill_account_inactive');
  });

  test('Paid from, when set, is an active account of your own', () => {
    expect(ruleOf(out({ accountId: 'old' }))).toBe('bill_account_inactive');
    expect(ruleOf(out({ accountId: 'missing' }))).toBe('bill_account_inactive');
    expect(ruleOf(out({ accountId: 'outside' }))).toBe('bill_account_inactive');
  });

  test('Paid from and Moves to are different accounts', () => {
    expect(ruleOf(move({ accountId: 'savings', toAccountId: 'savings' }))).toBe('bill_accounts_distinct');
  });
});

describe('isTermsChange (PL5-11: every field but the name)', () => {
  const before: Commitment = {
    id: 'bill-1' as CommitmentId, name: 'Rent', kind: 'out', payeeId: null, categoryId: 'rent', accountId: 'bank',
    toAccountId: null, expected: paise(2_200_000), cadence: 'monthly', anchor: '2026-09-05', isActive: true,
    createdAt: AT, updatedAt: AT,
  };

  test('the same terms under a new name are not a change', () => {
    expect(isTermsChange(before, out(), '2026-09-05')).toBe(false);
    expect(isTermsChange(before, out({ name: 'House rent' }), '2026-09-05')).toBe(false);
  });

  // The editor shows the next unresolved due date, not the stored anchor (Task 11 editDefaults().prefill).
  test('renaming an older bill compares the next due date with the prefill, not the anchor', () => {
    expect(isTermsChange(before, out({ name: 'House rent', nextDue: '2026-12-05' }), '2026-12-05')).toBe(false);
    expect(isTermsChange(before, out({ nextDue: '2026-12-06' }), '2026-12-05')).toBe(true);
  });

  test.each<[string, Partial<CommitmentDraft>]>([
    ['amount', { expected: paise(2_200_001) }],
    ['repeats', { cadence: 'quarterly' }],
    ['next due date', { nextDue: '2026-09-06' }],
    ['payee', { payeeId: 'landlord' }],
    ['category', { categoryId: 'home' }],
    ['Moves to', { toAccountId: 'savings' }],
    ['Paid from', { accountId: null }],
    ['kind', { kind: 'move' }],
  ])('a change of %s is a change', (_field, change) => {
    expect(isTermsChange(before, out(change), '2026-09-05')).toBe(true);
  });
});

describe('amount_too_large (Phase 7 T02, OQ7-2)', () => {
  test('a bill you pay takes ₹99,99,99,999.99 and refuses one paisa more', () => {
    expect(ruleOf(out({ expected: paise(99_999_999_999) }))).toBe('ok');
    expect(validateCommitment(out({ expected: paise(100_000_000_000) }), context())).toMatchObject({
      ok: false,
      error: { type: 'ValidationError', field: 'expected', rule: 'amount_too_large' },
    });
  });

  test('a regular move takes the move cap and refuses one paisa more', () => {
    expect(ruleOf(move({ expected: paise(100_000_000_000) }))).toBe('ok');
    expect(ruleOf(move({ expected: paise(99_999_999_999_999) }))).toBe('ok');
    expect(ruleOf(move({ expected: paise(100_000_000_000_000) }))).toBe('amount_too_large');
  });
});
