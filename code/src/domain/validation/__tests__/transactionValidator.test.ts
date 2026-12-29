import type { Account, AccountId, Category, CategoryId, Transaction } from '../../entities';
import { SYSTEM_IDS } from '../../entities';
import { paise } from '../../money';
import { validateTransaction, type TransactionValidationContext } from '../transactionValidator';

const AT = '2026-08-16T12:00:00+05:30';

const BANK = 'acc-bank';
const CASH = 'acc-cash';
const CARD = 'acc-card';
const LOAN = 'acc-loan';
const ARCHIVED = 'acc-old';
const GHOST_SYSTEM = 'acc-ghost-system';

const FOOD = 'cat-food';
const SALARY = 'cat-salary';

function account(id: AccountId, patch: Partial<Account> = {}): Account {
  return {
    id,
    name: id,
    icon: 'wallet',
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
    ...patch,
  };
}

function category(id: CategoryId, kind: 'in' | 'out', patch: Partial<Category> = {}): Category {
  return {
    id,
    name: id,
    icon: 'tag',
    kind,
    essentialDefault: false,
    repeatingDefault: false,
    isSystem: false,
    sortOrder: 0,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}

const accounts = new Map<AccountId, Account>(
  [
    account(BANK, { name: 'Bank' }),
    account(CASH, { subtype: 'cash' }),
    account(CARD, { class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 }),
    account(LOAN, { class: 'owed', subtype: 'loan', countsAsAvailable: false }),
    account(ARCHIVED, { isArchived: true }),
    account(SYSTEM_IDS.startingBalance, { class: 'system', subtype: 'system', countsAsAvailable: false, isSystem: true }),
    account(SYSTEM_IDS.outside, { class: 'system', subtype: 'system', countsAsAvailable: false, isSystem: true }),
    account(GHOST_SYSTEM, { class: 'system', subtype: 'system', countsAsAvailable: false, isSystem: true }),
  ].map((a) => [a.id, a]),
);

const categories = new Map<CategoryId, Category>(
  [
    category(FOOD, 'out', { essentialDefault: true }),
    category(SALARY, 'in'),
    category(SYSTEM_IDS.notRecorded, 'out', { isSystem: true }),
    category(SYSTEM_IDS.interest, 'out', { isSystem: true }),
  ].map((c) => [c.id, c]),
);

const ctx: TransactionValidationContext = {
  today: '2026-08-16',
  nowTime: '12:00',
  accounts,
  categories,
  backParent: null,
  refundedSoFar: paise(0),
  accountsWithStart: new Set<AccountId>([BANK]),
};

const base: Transaction = {
  id: 'tx-1',
  kind: 'out',
  amount: paise(300000),
  date: '2026-08-10',
  time: null,
  fromAccountId: null,
  toAccountId: null,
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
};

const out = (patch: Partial<Transaction> = {}): Transaction => ({
  ...base,
  kind: 'out',
  fromAccountId: BANK,
  categoryId: FOOD,
  essential: true,
  repeating: false,
  ...patch,
});
const inTx = (patch: Partial<Transaction> = {}): Transaction => ({
  ...base,
  id: 'tx-in',
  kind: 'in',
  toAccountId: BANK,
  categoryId: SALARY,
  ...patch,
});
const move = (patch: Partial<Transaction> = {}): Transaction => ({
  ...base,
  id: 'tx-move',
  kind: 'move',
  fromAccountId: BANK,
  toAccountId: CASH,
  ...patch,
});
const PARENT = out({ id: 'tx-parent', amount: paise(300000) });
const SALARY_TX = inTx({ id: 'tx-salary' });
const back = (patch: Partial<Transaction> = {}): Transaction => ({
  ...base,
  id: 'tx-back',
  kind: 'back',
  toAccountId: BANK,
  backOfId: PARENT.id,
  amount: paise(100000),
  ...patch,
});
const correction = (patch: Partial<Transaction> = {}): Transaction => ({
  ...base,
  id: 'tx-corr',
  kind: 'correction',
  fromAccountId: BANK,
  categoryId: SYSTEM_IDS.notRecorded,
  ...patch,
});
const start = (patch: Partial<Transaction> = {}): Transaction => ({
  ...base,
  id: 'tx-start',
  kind: 'start',
  fromAccountId: SYSTEM_IDS.startingBalance,
  toAccountId: CASH,
  ...patch,
});

function ruleOf(tx: Transaction, extra: Partial<TransactionValidationContext> = {}): string | null {
  const r = validateTransaction(tx, { ...ctx, ...extra });
  return r.ok ? null : r.error.rule;
}

test('T-02 shape: Spent ₹3,000 Food from Bank is valid', () => {
  expect(validateTransaction(out({ amount: paise(300000), fromAccountId: BANK, categoryId: FOOD }), ctx).ok).toBe(true);
});

test.each<[string, Transaction, Partial<TransactionValidationContext>?]>([
  ['date_in_future', out({ date: '2026-08-17' })],
  ['date_in_future', out({ date: '2026-08-16', time: '12:01' })],
  ['date_invalid', out({ date: '2026-02-30' })],
  ['time_invalid', out({ time: '24:00' })],
  ['amount_positive', out({ amount: paise(0) })],
  ['shape', out({ toAccountId: CASH })],
  ['self_transfer', move({ fromAccountId: BANK, toAccountId: BANK })], // T-78
  ['system_account', out({ fromAccountId: 'starting_balance' })],
  ['system_account', out({ fromAccountId: 'outside' })],
  ['loan_deferred', move({ fromAccountId: BANK, toAccountId: LOAN })],
  ['archive_account_selected', out({ fromAccountId: ARCHIVED })],
  ['category_kind', out({ categoryId: SALARY })],
  ['flags_out_only', inTx({ essential: true })], // T-91 at the validator
  ['back_parent_missing', back({ backOfId: 'ghost' }), { backParent: null }], // T-90
  ['back_parent_not_out', back({ backOfId: SALARY_TX.id }), { backParent: SALARY_TX }],
  ['back_exceeds_parent', back({ amount: paise(50000) }), { backParent: PARENT, refundedSoFar: paise(300000) }], // T-08 shape
  ['start_duplicate', start({ toAccountId: BANK })],
  ['outside_label', move({ fromAccountId: BANK, toAccountId: CASH, outsideLabel: 'MF' })],
])('%s', (rule, tx, extra = {}) => {
  const r = validateTransaction(tx, { ...ctx, ...extra });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.rule).toBe(rule);
});

test('today with time equal to now is valid (D-21 boundary)', () => {
  expect(validateTransaction(out({ date: '2026-08-16', time: '12:00' }), ctx).ok).toBe(true);
});

test('a move to Outside with a label is valid (T-28)', () => {
  expect(
    validateTransaction(move({ fromAccountId: BANK, toAccountId: 'outside', amount: paise(2000000), outsideLabel: 'Mutual fund' }), ctx).ok,
  ).toBe(true);
});

describe('valid transactions of every kind', () => {
  test.each<[string, Transaction, Partial<TransactionValidationContext>?]>([
    ['in', inTx()],
    ['move', move()],
    ['move from Outside', move({ fromAccountId: 'outside', toAccountId: BANK })],
    ['back, partial', back(), { backParent: PARENT, refundedSoFar: paise(0) }],
    ['back, exactly the remaining amount', back({ amount: paise(100000) }), { backParent: PARENT, refundedSoFar: paise(200000) }],
    ['correction, from side', correction()],
    ['correction, to side', correction({ fromAccountId: null, toAccountId: CARD })],
    ['start, non-negative direction', start()],
    ['start, owed direction (account to StartingBalance)', start({ fromAccountId: CARD, toAccountId: 'starting_balance' })],
    ['out from a card with interest category', out({ fromAccountId: CARD, categoryId: SYSTEM_IDS.interest })],
    ['out on a past date with no time', out({ date: '2026-08-15', time: null })],
    ['out on today with no time', out({ date: '2026-08-16', time: null })],
    ['out with a note of exactly 200 characters', out({ note: 'n'.repeat(200) })],
    ['move to Outside with a label of exactly 40 characters', move({ toAccountId: 'outside', outsideLabel: 'l'.repeat(40) })],
    ['label of 40 emoji (length counts characters, as SQLite does)', move({ toAccountId: 'outside', outsideLabel: '😀'.repeat(40) })],
  ])('%s', (_name, tx, extra = {}) => {
    expect(ruleOf(tx, extra)).toBeNull();
  });
});

describe('one test per rule-table row, beyond the plan list', () => {
  test.each<[string, string, Transaction]>([
    ['1 amount_positive: negative', 'amount_positive', out({ amount: -5 as never })],
    ['1 amount_positive: NaN', 'amount_positive', out({ amount: NaN as never })],
    ['1 amount_positive: fraction (INV-15)', 'amount_positive', out({ amount: 1.5 as never })],
    ['2 date_invalid: month 13', 'date_invalid', out({ date: '2026-13-01' })],
    ['2 date_invalid: malformed', 'date_invalid', out({ date: '16-08-2026' })],
    ['2 date_invalid: 29 Feb in a non-leap year', 'date_invalid', out({ date: '2026-02-29' })],
    ['2 time_invalid: 29:59', 'time_invalid', out({ time: '29:59' })],
    ['2 time_invalid: minute 60', 'time_invalid', out({ time: '12:60' })],
    ['3 date_in_future: later today by one minute', 'date_in_future', out({ date: '2026-08-16', time: '12:01' })],
    ['4 shape: out without a category', 'shape', out({ categoryId: null })],
    ['4 shape: out without from', 'shape', out({ fromAccountId: null })],
    ['4 shape: in with a from side', 'shape', inTx({ fromAccountId: CASH })],
    ['4 shape: in without a category', 'shape', inTx({ categoryId: null })],
    ['4 shape: move with a category', 'shape', move({ categoryId: FOOD })],
    ['4 shape: move without to', 'shape', move({ toAccountId: null })],
    ['4 shape: back with a from side', 'shape', back({ fromAccountId: CASH })],
    ['4 shape: back with a category', 'shape', back({ categoryId: FOOD })],
    ['4 shape: correction with both sides', 'shape', correction({ toAccountId: CASH })],
    ['4 shape: correction with neither side', 'shape', correction({ fromAccountId: null })],
    ['4 shape: correction without a category', 'shape', correction({ categoryId: null })],
    ['4 shape: start with a category', 'shape', start({ categoryId: FOOD })],
    ['4 shape: start with neither side StartingBalance', 'shape', start({ fromAccountId: BANK, toAccountId: CASH })],
    ['4 shape: a non-back with back_of_id', 'shape', out({ backOfId: 'tx-parent' })],
    ['5 not_found: unknown from account', 'not_found', out({ fromAccountId: 'nope' })],
    ['5 not_found: unknown to account', 'not_found', move({ toAccountId: 'nope' })],
    ['5 not_found: unknown category', 'not_found', out({ categoryId: 'nope' })],
    ['6 loan_deferred: loan on the from side', 'loan_deferred', move({ fromAccountId: LOAN, toAccountId: BANK })],
    ['7 archive_account_selected: archived on the to side', 'archive_account_selected', move({ toAccountId: ARCHIVED })],
    ['8 system_account: StartingBalance outside a start', 'system_account', move({ fromAccountId: 'starting_balance', toAccountId: BANK })],
    ['8 system_account: Outside on an in', 'system_account', inTx({ toAccountId: 'outside' })],
    ['8 system_account: Outside on a start', 'system_account', start({ toAccountId: 'outside' })],
    ['9 self_transfer: Outside on both sides of a move', 'self_transfer', move({ fromAccountId: 'outside', toAccountId: 'outside' })],
    ['9 self_transfer: StartingBalance on both sides of a start', 'self_transfer', start({ toAccountId: 'starting_balance' })],
    ['10 category_kind: in with an out category', 'category_kind', inTx({ categoryId: FOOD })],
    ['10 category_kind: correction with another category', 'category_kind', correction({ categoryId: FOOD })],
    ['11 flags_out_only: out with essential null', 'flags_out_only', out({ essential: null })],
    ['11 flags_out_only: out with repeating null', 'flags_out_only', out({ repeating: null })],
    ['11 flags_out_only: move with repeating set', 'flags_out_only', move({ repeating: false })],
    ['12 back_parent_missing: back_of_id null', 'back_parent_missing', back({ backOfId: null })],
    ['13 start_shape: the non-system side is a system account', 'start_shape', start({ toAccountId: GHOST_SYSTEM })],
    ['13 start_duplicate: owed direction for an account with a start', 'start_duplicate', start({ fromAccountId: BANK, toAccountId: 'starting_balance' })],
    ['14 outside_label: no Outside side', 'outside_label', move({ outsideLabel: 'x' })],
    ['14 outside_label: 41 characters', 'outside_label', move({ toAccountId: 'outside', outsideLabel: 'l'.repeat(41) })],
    ['14 note_length: 201 characters', 'note_length', out({ note: 'n'.repeat(201) })],
  ])('%s', (_name, rule, tx) => {
    const extra: Partial<TransactionValidationContext> = tx.kind === 'back' ? { backParent: PARENT } : {};
    expect(ruleOf(tx, extra)).toBe(rule);
  });

  test('12 back_parent_missing: the supplied parent is not the linked one', () => {
    expect(ruleOf(back({ backOfId: 'other' }), { backParent: PARENT })).toBe('back_parent_missing');
  });

  test('12 back_exceeds_parent: a single refund larger than the parent', () => {
    expect(ruleOf(back({ amount: paise(300001) }), { backParent: PARENT })).toBe('back_exceeds_parent');
  });

  test('error types follow the plan table', () => {
    const type = (tx: Transaction, extra: Partial<TransactionValidationContext> = {}) => {
      const r = validateTransaction(tx, { ...ctx, ...extra });
      return r.ok ? null : r.error.type;
    };
    expect(type(out({ amount: paise(0) }))).toBe('ValidationError');
    expect(type(out({ fromAccountId: 'nope' }))).toBe('NotFound');
    expect(type(move({ toAccountId: LOAN }))).toBe('ConstraintViolation');
    expect(type(out({ fromAccountId: ARCHIVED }))).toBe('ConstraintViolation');
    expect(type(out({ fromAccountId: 'outside' }))).toBe('ConstraintViolation');
    expect(type(move({ toAccountId: BANK }))).toBe('ConstraintViolation');
    expect(type(out({ categoryId: SALARY }))).toBe('ValidationError');
  });

  test('a failure never puts an amount, note or label in the message (doc 20 §3)', () => {
    const r = validateTransaction(out({ amount: paise(123457), note: 'x'.repeat(201) }), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).not.toMatch(/\d/);
  });
});

describe('rule ORDER: the first rule in the table wins', () => {
  test('a transaction breaking rule 1 and rule 9 reports rule 1', () => {
    expect(ruleOf(move({ fromAccountId: BANK, toAccountId: BANK, amount: paise(0) }))).toBe('amount_positive');
  });

  test.each<[string, string, Transaction, Partial<TransactionValidationContext>?]>([
    ['rule 1 before rule 2', 'amount_positive', out({ amount: paise(0), date: '2026-02-30' })],
    ['rule 2 before rule 3 (invalid date that sorts after today)', 'date_invalid', out({ date: '2026-13-40' })],
    ['rule 2: date_invalid before time_invalid', 'date_invalid', out({ date: '2026-02-30', time: '24:00' })],
    ['rule 3 before rule 4', 'date_in_future', out({ date: '2026-08-17', toAccountId: CASH })],
    ['rule 4 before rule 5', 'shape', out({ categoryId: null, fromAccountId: 'nope' })],
    ['rule 5 before rule 6', 'not_found', move({ fromAccountId: LOAN, toAccountId: 'nope' })],
    ['rule 6 before rule 7', 'loan_deferred', move({ fromAccountId: LOAN, toAccountId: ARCHIVED })],
    ['rule 7 before rule 8', 'archive_account_selected', move({ fromAccountId: ARCHIVED, toAccountId: 'starting_balance' })],
    ['rule 8 before rule 9', 'system_account', move({ fromAccountId: 'starting_balance', toAccountId: 'starting_balance' })],
    ['rule 9 before rule 10', 'self_transfer', move({ fromAccountId: BANK, toAccountId: BANK, categoryId: null })],
    ['rule 10 before rule 11', 'category_kind', out({ categoryId: SALARY, essential: null })],
    ['rule 11 before rule 12', 'flags_out_only', back({ essential: true, backOfId: 'ghost' })],
    ['rule 12 before rule 14', 'back_parent_missing', back({ backOfId: 'ghost', note: 'n'.repeat(201) })],
    ['rule 13 before rule 14', 'start_duplicate', start({ toAccountId: BANK, note: 'n'.repeat(201) })],
    ['rule 14: outside_label before note_length', 'outside_label', move({ outsideLabel: 'x', note: 'n'.repeat(201) })],
  ])('%s', (_name, rule, tx, extra = {}) => {
    expect(ruleOf(tx, extra)).toBe(rule);
  });
});

describe('BD-31: Not recorded is for corrections only', () => {
  test.each<[string, Transaction]>([
    ['out', out({ categoryId: SYSTEM_IDS.notRecorded })],
    ['in', inTx({ categoryId: SYSTEM_IDS.notRecorded })],
  ])('%s with Not recorded is rejected', (_k, tx) => {
    expect(ruleOf(tx)).toBe('not_recorded_correction_only');
  });

  test('a correction with Not recorded is accepted', () => {
    expect(validateTransaction(correction(), ctx).ok).toBe(true);
  });
});

describe('FX-50: an edit keeps an archived account it already had', () => {
  const stored = out({ fromAccountId: ARCHIVED });

  test('unchanged archived side is accepted', () => {
    const r = validateTransaction(out({ fromAccountId: ARCHIVED, amount: paise(1000) }), { ...ctx, original: stored });
    expect(r.ok).toBe(true);
  });

  test('a newly chosen archived account is rejected (T-79)', () => {
    expect(ruleOf(out({ fromAccountId: ARCHIVED }), { original: out({ fromAccountId: BANK }) })).toBe('archive_account_selected');
  });

  test('a new transaction (no original) with an archived account is rejected', () => {
    expect(ruleOf(out({ fromAccountId: ARCHIVED }), { original: null })).toBe('archive_account_selected');
  });

  test('moving the archived account to the other side is rejected', () => {
    const was = move({ fromAccountId: ARCHIVED, toAccountId: CASH });
    expect(ruleOf(move({ fromAccountId: CASH, toAccountId: ARCHIVED }), { original: was })).toBe('archive_account_selected');
  });
});

test('date_in_future message equals the prototype text (line 2259)', () => {
  const r = validateTransaction(out({ date: '2026-08-17' }), ctx);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.message).toBe('Choose today or an earlier date');
});

describe('BD-03: money back is dated on or after the purchase', () => {
  // PARENT is dated 2026-08-10.
  test('the purchase day is allowed', () => {
    expect(ruleOf(back({ date: '2026-08-10' }), { backParent: PARENT })).toBeNull();
  });

  test('one day earlier is rejected on the date field', () => {
    const r = validateTransaction(back({ date: '2026-08-09' }), { ...ctx, backParent: PARENT });
    expect(r).toMatchObject({ ok: false, error: { type: 'ValidationError', field: 'date', rule: 'back_before_parent' } });
  });

  test('an edited back moved before its purchase is rejected', () => {
    expect(ruleOf(back({ date: '2026-08-09' }), { backParent: PARENT, original: back() })).toBe('back_before_parent');
  });

  test('the parent checks run first', () => {
    expect(ruleOf(back({ date: '2026-08-09', backOfId: SALARY_TX.id }), { backParent: SALARY_TX })).toBe('back_parent_not_out');
  });
});

describe('INV-03: a Spent or Received row has one account side', () => {
  test.each<[string, Transaction]>([
    ['out', out({ toAccountId: CASH })],
    ['in', inTx({ fromAccountId: CASH })],
  ])('INV-03: %s with both account sides set is rejected', (_kind, tx) => {
    expect(ruleOf(tx)).toBe('shape');
  });

  test('INV-03: a Moved row to a card stays a move', () => {
    const r = validateTransaction(move({ toAccountId: CARD }), ctx);
    expect(r).toMatchObject({ ok: true, value: { kind: 'move', categoryId: null } });
  });
});

describe('amount_too_large (Phase 7 T02, OQ7-2)', () => {
  const ENTRY = 99_999_999_999; // ₹99,99,99,999.99
  const BALANCE = 99_999_999_999_999; // ₹9,99,99,99,99,999.99
  const bigParent = out({ id: 'tx-parent', amount: paise(ENTRY + 1) });

  test.each<[string, (amount: number) => Transaction, number, Partial<TransactionValidationContext>]>([
    ['out', (a) => out({ amount: paise(a) }), ENTRY, {}],
    ['in', (a) => inTx({ amount: paise(a) }), ENTRY, {}],
    ['back', (a) => back({ amount: paise(a) }), ENTRY, { backParent: bigParent }],
    ['move', (a) => move({ amount: paise(a) }), BALANCE, {}],
    ['start', (a) => start({ amount: paise(a) }), BALANCE, {}],
  ])('a new %s row takes its cap and refuses one paisa more', (_kind, row, cap, extra) => {
    expect(ruleOf(row(cap), extra)).toBeNull();
    expect(validateTransaction(row(cap + 1), { ...ctx, ...extra })).toMatchObject({
      ok: false,
      error: { type: 'ValidationError', field: 'amount', rule: 'amount_too_large' },
    });
  });

  test('a move takes more than the entry cap', () => {
    expect(ruleOf(move({ amount: paise(ENTRY + 1) }))).toBeNull();
  });

  test('a new correction is derived from two balances, so it has no cap of its own', () => {
    expect(ruleOf(correction({ amount: paise(BALANCE + 1) }))).toBeNull();
  });

  test('an edit that changes a correction amount takes the balance cap', () => {
    const original = correction({ amount: paise(100) });
    expect(ruleOf(correction({ amount: paise(BALANCE) }), { original })).toBeNull();
    expect(ruleOf(correction({ amount: paise(BALANCE + 1) }), { original })).toBe('amount_too_large');
  });

  test('an edit may keep a stored amount over the cap (a restore applies no cap, PL7-20)', () => {
    const original = out({ amount: paise(ENTRY + 1) });
    expect(ruleOf(out({ amount: paise(ENTRY + 1), note: 'kept' }), { original })).toBeNull();
    expect(ruleOf(out({ amount: paise(ENTRY + 2) }), { original })).toBe('amount_too_large');
  });

  test('an edit that changes the kind takes the cap of the new kind', () => {
    const original = move({ id: 'tx-1', amount: paise(ENTRY + 1) });
    expect(ruleOf(out({ amount: paise(ENTRY + 1) }), { original })).toBe('amount_too_large');
  });
});

describe('import context (Phase 7 T08b, PL7-11d, OQ7-2)', () => {
  const imported = { importing: true } as const;

  test('a new row may use an archived account: the import checks that the account ends at zero', () => {
    expect(ruleOf(out({ fromAccountId: ARCHIVED }), imported)).toBeNull();
    expect(ruleOf(move({ toAccountId: ARCHIVED }), imported)).toBeNull();
  });

  test('a correction from a file takes the balance cap', () => {
    expect(ruleOf(correction({ amount: paise(99_999_999_999_999) }), imported)).toBeNull();
    expect(ruleOf(correction({ amount: paise(100_000_000_000_000) }), imported)).toBe('amount_too_large');
  });
});
