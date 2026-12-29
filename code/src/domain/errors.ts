/**
 * Domain errors (doc 26). Each carries a plain-language message for direct display
 * and a machine `rule` for tests and the diagnostics log. A message never contains
 * an amount, a payee, a note, an ID or an invariant code (doc 20 §3, doc 30 §15).
 */

/** Backup file refusals (Phase 7 brief §8.1). Typed by key, so a refusal without a message fails typecheck. */
export const BACKUP_MESSAGES = {
  backup_not_ours: 'This is not a backup file from this app. Choose a different file',
  backup_newer: 'This backup was created by a newer version',
  backup_corrupt: 'This backup file is damaged or incomplete. Choose a different file',
  backup_unknown_table: 'This backup holds data this app does not recognise. Choose a different file',
  backup_counts: 'Some records are missing from this backup. Choose a different file',
  backup_has_loans: 'This backup holds a kind of account this app does not support yet. Choose a different file',
};

/** One table for every user-facing error message. Prototype copy where it exists. */
export const ERROR_MESSAGES: Record<string, string> = {
  amount_positive: 'Enter an amount',
  amount_too_large: 'That amount is too large.',  // Phase 7 brief NC7-88
  category_required: 'Choose a category',
  category_kind: 'Choose a category of the right type',
  account_required: 'Choose an account',
  name_taken: 'That name is taken',
  name_length: 'Use a shorter name',
  note_length: 'Use a shorter note',
  self_transfer: 'Pick two different accounts',
  date_invalid: 'Choose a real date',
  date_in_future: 'Choose today or an earlier date',
  time_invalid: 'Choose a real time',
  flags_out_only: 'Only spending can be marked must-pay or regular',
  archive_account_selected: 'That account is archived. Choose another account',
  system_account: 'Choose one of your own accounts',
  loan_deferred: 'Loans are not available yet',
  outside_label: 'A label is only used when money goes somewhere else',
  back_parent_missing: 'The original spending could not be found',
  back_parent_not_out: 'Money back must link to spending',
  back_exceeds_parent: 'More cannot come back than was spent',
  start_duplicate: 'This account already has a starting balance',
  start_shape: 'This starting balance is not set up correctly',
  shape: 'This entry is not set up correctly',
  system_category: 'This category is built in and cannot be changed',
  due_day_required: 'Choose the day the card bill is due',
  due_day_range: 'Choose a day from the first to the last of the month',
  not_found: 'That item could not be found',
  reference_in_use: 'This is still in use, so it cannot be removed',
  invariant_failure: 'Something did not add up, so nothing was saved',
  write_failed: 'This could not be saved. Nothing was changed',
  database_copy_unverified: 'A copy of your data could not be checked, so nothing was changed. Try again', // Phase 7 brief NC7-141 (main thread, G7)
  stale_write: 'This changed while you were looking at it. Nothing was saved. Try again.',
  not_recorded_correction_only: 'Not recorded is only for balance fixes. Choose another category',  // BD-31; copy from plan Task 5, queued for copy review
  below_refunded: 'The amount cannot be less than what already came back',  // P2-T08 (plan copy)
  duplicate_not_allowed: 'This kind of entry cannot be copied',  // P2-T08 (plan copy)
  icon_unknown: 'Choose an icon from the list',  // P2-T09 (plan copy)
  payee_name_length: 'Use a shorter payee name',  // P2-T13 (matches name_length / note_length; no digits per the plain-message rule)
  start_locked: 'The starting balance can only change before other entries exist. Use a balance check instead',  // P2-T14 (plan copy; balance check ships in Phase 3)
  class_change: 'An account cannot change between money you have and money you owe',  // P2-T14 (plan copy)
  start_row: 'A starting balance goes only with its account',  // P2-T15 (plan copy)
  account_archived: 'This account is archived. Bring it back to change it.',  // BD-48 (prototype 4079, 4091)
  undo_empty: 'There is nothing to undo',  // P2-T18 (plan copy)
  category_name_used: 'That name is already used',  // P2-T21 (S-47)
  category_name_length: 'Use a shorter category name',  // P2-T21 (BD-15 limit; no digits per the plain-message rule)
  merge_kind_mismatch: 'Merge only into a category of the same type',  // P2-T23 (plan copy)
  merge_into_system: 'Built-in categories cannot take a merge',  // P2-T23 (plan copy)
  back_before_parent: 'Money back cannot be dated before the purchase',  // P3-T03 (BD-03; plan copy, queued for the T04 copy batch)
  parent_after_back: 'The date cannot be after the day money came back',  // P3-T03; wording NC3-24 / OQ3-4 (Phase 3 brief, owner-approved batch)
  check_superseded: 'A newer balance check replaced this one, so this fix cannot be undone',  // P3-T07 (plan copy; Phase 3 copy batch approved in advance by the owner, 2026-12-26)
  startup_check_failed: 'Your data needs a check before the app can open',
  newer_schema: 'This data was created by a newer version of the app',
  // Phase 5 copy batch, gate G5 (BD-70; docs/build/design/phase-5-ui-brief.md §8.1).
  bill_name: 'Give this bill a short name',
  bill_amount: 'Enter an amount for this bill',
  bill_cadence: 'Choose monthly, quarterly or yearly',
  bill_due_day: 'Choose a day from the first to the twenty-eighth',
  bill_next_due_range: 'Choose a date the calendar allows, no more than a year ahead',
  bill_next_due_settled: 'That date is already paid or skipped. Choose a later date',
  bill_kind_fields: 'Choose a category for a bill you pay, or where the money goes for a regular move',
  bill_accounts_distinct: 'Paid from and Moves to must be different accounts',
  bill_account_inactive: 'That account is archived or cannot be used. Choose another one',
  occurrence_resolved: 'This bill date is already paid or skipped',
  occurrence_not_found: 'That bill date is no longer there. Open the bill again',
  link_not_candidate: 'That payment does not fit this bill. Pick another one',
  skip_not_due: 'Only an overdue bill or the next one due can be skipped',
  limit_on_repeating_category: 'This category repeats, so it cannot have a limit. Add it as a regular bill instead',
  limit_exists: 'This category already has a limit. Change that one instead',
  limit_category_ineligible: 'A limit can be set on your spending categories only',
  category_has_limit: 'This category has a limit. Remove the limit before marking it as repeating',
  account_has_bills: 'A regular bill uses this account, so it cannot be deleted. Change the account on the bill first',
  account_has_active_bills: 'This account pays a regular bill. Move or turn off the bill first.',
  // Phase 7 copy batch, gate G7 (docs/build/design/phase-7-ui-brief.md §8.1).
  ...BACKUP_MESSAGES,
  restore_stale: 'The file changed after you chose it. Choose it again',
  restore_check_failed: 'The records in this backup do not add up, so your data was not changed. Try another backup',
  backup_verify_failed: 'The backup did not read back correctly, so it was not saved. Try again',
  snapshot_invalid: 'Something did not add up, so nothing was saved',  // no brief string: the invariant_failure line
  storage_full: 'There is not enough space. Free some space or choose another folder',
  file_write_failed: 'The file could not be saved. Choose another folder and try again',
  folder_refused: 'The app cannot use that folder. Choose or create another one',
  file_read_failed: 'This file could not be read. Choose it again, or choose another file',
  file_too_large: 'This file is too large for the app to read. Choose a different file',
  confirm_mismatch: 'Type the words shown to confirm',
  // NC7-143, owner approved 2026-12-29 (Phase 7 T18a). The erase committed; only an older copy could not be removed.
  erase_copy_remains: 'Your records were erased, but an older copy is still on this phone. Erase again to remove it.',
  recovery_copy_failed: 'The backup could not be put in place. The app keeps this screen so you can try again',
  reset_failed: 'Starting again did not finish. Close the app and open it once more',
  csv_unreadable: 'This file is not set up as a CSV file. A quote may be missing. Check it and try again',
  csv_unknown_sheet: 'This is not a CSV file exported by this app',
  csv_missing_column: 'A column the app needs is missing from this file',
  csv_newer: 'This file was created by a newer version of the app. Update the app to import it',
  csv_total_too_large: 'The amounts in this file add up to more than the app can hold, so nothing was imported',  // Phase 7 brief NC7-142
  csv_too_many_files: 'Choose five files or fewer',
  csv_duplicate_sheet: 'Two of these files hold the same kind of records. Choose one of them',
  import_stale: 'Your data changed after this preview. Choose the files again',
  // Import row reasons (`ImportReason`). `invalid_text` holds a digit, so it lives in the app layer (MT7-13).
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

function messageFor(rule: string): string {
  const message = ERROR_MESSAGES[rule];
  // An unknown rule is a programming error: fail loudly rather than show an empty message.
  if (message === undefined) throw new Error(`No message for error rule "${rule}"`);
  return message;
}

export type ValidationError = { type: 'ValidationError'; field: string; rule: string; message: string };
export type NotFound = { type: 'NotFound'; entity: string; id: string; rule: 'not_found'; message: string };
/** `commitmentId` is the bill a screen links to from its refusal (PL5-21). */
export type ConstraintViolation = { type: 'ConstraintViolation'; rule: string; message: string; commitmentId?: string };
export type InvariantViolation = {
  type: 'InvariantViolation';
  invariant: string;
  recordIds: string[];
  rule: 'invariant_failure';
  message: string;
};
export type ReferenceInUse = {
  type: 'ReferenceInUse';
  entity: string;
  count: number;
  rule: 'reference_in_use';
  message: string;
};
export type StorageError = { type: 'StorageError'; cause: string; rule: string; message: string };

export type DomainError =
  | ValidationError
  | NotFound
  | ConstraintViolation
  | InvariantViolation
  | ReferenceInUse
  | StorageError;

export function validationError(field: string, rule: string): ValidationError {
  return { type: 'ValidationError', field, rule, message: messageFor(rule) };
}

export function notFound(entity: string, id: string): NotFound {
  return { type: 'NotFound', entity, id, rule: 'not_found', message: messageFor('not_found') };
}

export function constraintViolation(rule: string, commitmentId?: string): ConstraintViolation {
  const refusal: ConstraintViolation = { type: 'ConstraintViolation', rule, message: messageFor(rule) };
  return commitmentId === undefined ? refusal : { ...refusal, commitmentId };
}

export function invariantViolation(invariant: string, recordIds: string[]): InvariantViolation {
  return {
    type: 'InvariantViolation',
    invariant,
    recordIds: [...recordIds],
    rule: 'invariant_failure',
    message: messageFor('invariant_failure'),
  };
}

export function referenceInUse(entity: string, count: number): ReferenceInUse {
  return { type: 'ReferenceInUse', entity, count, rule: 'reference_in_use', message: messageFor('reference_in_use') };
}

/** `cause` is for the diagnostics log only (codes, never user data); it never reaches the message. */
export function storageError(rule: string, cause?: string): StorageError {
  return { type: 'StorageError', cause: cause ?? rule, rule, message: messageFor(rule) };
}
