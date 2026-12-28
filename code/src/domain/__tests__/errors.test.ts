import {
  validationError,
  notFound,
  constraintViolation,
  invariantViolation,
  storageError,
  referenceInUse,
  ERROR_MESSAGES,
} from '../errors';
import { ok, err } from '../result';

test('every DomainError has a non-empty message and no digits', () => {
  for (const e of [
    validationError('amount', 'amount_positive'),
    constraintViolation('self_transfer'),
    constraintViolation('loan_deferred'),
    notFound('account', 'acc-1'),
    invariantViolation('INV-01', ['acc-1']),
    storageError('write_failed', 'SQLITE_BUSY 5'),
    referenceInUse('account', 3),
  ]) {
    expect(e.message.length).toBeGreaterThan(0);
    expect(e.message).not.toMatch(/\d/); // no amounts, IDs or codes in messages (doc 20 §3)
  }
});

test('every message in the table is plain: no digits, no ID-like text, no invariant code', () => {
  for (const [rule, message] of Object.entries(ERROR_MESSAGES)) {
    expect(message.length).toBeGreaterThan(0);
    expect(message).not.toMatch(/\d|INV-|acc-|_/);
    expect(rule).toMatch(/^[a-z_]+$/);
  }
});

test('every rule the validator and services use has a message (plan Tasks 5-12)', () => {
  const rules = [
    'amount_positive', 'category_required', 'category_kind', 'account_required', 'name_taken', 'name_length',
    'note_length', 'self_transfer', 'date_invalid', 'date_in_future', 'time_invalid', 'flags_out_only',
    'archive_account_selected', 'system_account', 'system_category', 'loan_deferred', 'outside_label',
    'back_parent_missing', 'back_parent_not_out', 'back_exceeds_parent', 'start_duplicate', 'start_shape',
    'shape', 'due_day_required', 'due_day_range', 'not_found', 'reference_in_use', 'invariant_failure',
    'write_failed', 'startup_check_failed', 'newer_schema', 'amount_too_large',
  ];
  for (const rule of rules) expect(ERROR_MESSAGES[rule]).toBeDefined();
});

test('prototype copy is used where it exists', () => {
  expect(constraintViolation('self_transfer').message).toBe('Pick two different accounts');
  expect(validationError('categoryId', 'category_required').message).toBe('Choose a category');
  expect(validationError('amount', 'amount_positive').message).toBe('Enter an amount');
  expect(validationError('name', 'name_taken').message).toBe('That name is taken');
  expect(validationError('date', 'date_in_future').message).toBe('Choose today or an earlier date');
});

test('a skip of a date that is not due says which dates can be skipped (BD-70)', () => {
  expect(constraintViolation('skip_not_due').message).toBe('Only an overdue bill or the next one due can be skipped');
});

test('errors carry their machine fields', () => {
  expect(validationError('amount', 'amount_positive')).toMatchObject({ type: 'ValidationError', field: 'amount', rule: 'amount_positive' });
  expect(notFound('account', 'acc-1')).toMatchObject({ type: 'NotFound', entity: 'account', id: 'acc-1', rule: 'not_found' });
  expect(invariantViolation('INV-01', ['acc-1'])).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-01', recordIds: ['acc-1'], rule: 'invariant_failure' });
  expect(storageError('write_failed', 'SQLITE_BUSY')).toMatchObject({ type: 'StorageError', rule: 'write_failed', cause: 'SQLITE_BUSY' });
  expect(referenceInUse('account', 3)).toMatchObject({ type: 'ReferenceInUse', entity: 'account', count: 3, rule: 'reference_in_use' });
});

test('an unknown rule fails loudly instead of showing an empty message', () => {
  expect(() => constraintViolation('no_such_rule')).toThrow(/no_such_rule/);
});

test('Result helpers', () => {
  expect(ok(5)).toEqual({ ok: true, value: 5 });
  expect(err('x')).toEqual({ ok: false, error: 'x' });
});
