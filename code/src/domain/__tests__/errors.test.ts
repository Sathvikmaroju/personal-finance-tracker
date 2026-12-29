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

test('every Phase 7 rule has the message of the Phase 7 brief §8 (gate G7)', () => {
  const brief: Record<string, string> = {
    amount_too_large: 'That amount is too large.',
    backup_not_ours: 'This is not a backup file from this app. Choose a different file',
    backup_newer: 'This backup was created by a newer version',
    backup_corrupt: 'This backup file is damaged or incomplete. Choose a different file',
    backup_unknown_table: 'This backup holds data this app does not recognise. Choose a different file',
    backup_counts: 'Some records are missing from this backup. Choose a different file',
    backup_has_loans: 'This backup holds a kind of account this app does not support yet. Choose a different file',
    restore_stale: 'The file changed after you chose it. Choose it again',
    restore_check_failed: 'The records in this backup do not add up, so your data was not changed. Try another backup',
    backup_verify_failed: 'The backup did not read back correctly, so it was not saved. Try again',
    snapshot_invalid: 'Something did not add up, so nothing was saved',
    database_copy_unverified: 'A copy of your data could not be checked, so nothing was changed. Try again',
    storage_full: 'There is not enough space. Free some space or choose another folder',
    file_write_failed: 'The file could not be saved. Choose another folder and try again',
    folder_refused: 'The app cannot use that folder. Choose or create another one',
    file_read_failed: 'This file could not be read. Choose it again, or choose another file',
    file_too_large: 'This file is too large for the app to read. Choose a different file',
    confirm_mismatch: 'Type the words shown to confirm',
    erase_copy_remains: 'Your records were erased, but an older copy is still on this phone. Erase again to remove it.',
    recovery_copy_failed: 'The backup could not be put in place. The app keeps this screen so you can try again',
    reset_failed: 'Starting again did not finish. Close the app and open it once more',
    csv_unreadable: 'This file is not set up as a CSV file. A quote may be missing. Check it and try again',
    csv_unknown_sheet: 'This is not a CSV file exported by this app',
    csv_missing_column: 'A column the app needs is missing from this file',
    csv_newer: 'This file was created by a newer version of the app. Update the app to import it',
    csv_total_too_large: 'The amounts in this file add up to more than the app can hold, so nothing was imported',
    csv_too_many_files: 'Choose five files or fewer',
    csv_duplicate_sheet: 'Two of these files hold the same kind of records. Choose one of them',
    import_stale: 'Your data changed after this preview. Choose the files again',
    unknown_account: 'Uses an account that is not on this device or in these files',
    unknown_category: 'Uses a category that is not on this device or in these files',
    unknown_parent: 'The spending this money came back from is not on this device or in these files',
    parent_invalid: 'The spending this money came back from has its own problem',
    loan_row: 'Uses a kind of account this app does not support yet',
    card_without_due_day: 'The card has no due day. Add one in the accounts file',
    name_clash: 'That name is already used by a different item. Rename one and try again',
    partial_group: 'Belongs to a set of linked entries, and another one is missing or has a problem',
    over_refund: 'More cannot come back than was spent',
    invalid_kind: 'The type of entry is not one the app knows',
    invalid_amount: 'The amount is not valid. Use a whole number of paise',
    future_date: 'The date or time is in the future',
    invalid_date: 'The date is not a real date',
    invalid_time: 'The time is not a real time',
    invalid_id: 'The id in this row is not one the app can read',
    invalid_shape: 'This row is not set up correctly',
    archived_not_zero: 'An archived account would not end at zero. Bring it back, then import again',
    duplicate_in_file: 'The same id is used earlier in this file',
  };
  const actual = Object.fromEntries(Object.keys(brief).map((rule) => [rule, ERROR_MESSAGES[rule]]));
  expect(actual).toEqual(brief);
});
