/**
 * Account rules (doc 03 §1) and the EX-08 start builder (doc 04 §6).
 * Pure domain code: no framework, no I/O, no clock.
 */
import type { Account, AccountClass, AccountId, AccountSubtype, Transaction, TransactionId } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { isIconKey } from '../icons';
import { constraintViolation, validationError } from '../errors';
import { absMoney, isNegative, isZero, negateMoney, type Money } from '../money';
import { err, ok, type Result } from '../result';
import type { IsoDate, IsoTimestamp } from '../time';

export const ACCOUNT_NAME_MAX = 40;

/** Length in characters (code points), as SQLite `length()` counts text, not UTF-16 units. */
export function charLength(s: string): number {
  let n = 0;
  for (const _ of s) n += 1;
  return n;
}

export interface NewAccountDraft {
  name: string;
  icon: string;
  subtype: AccountSubtype;
  countsAsAvailable: boolean;
  dueDay: number | null;
  isPrivate: boolean;
}

/** `ck_accounts_subtype`: which class each subtype belongs to. */
export function classForSubtype(s: AccountSubtype): AccountClass {
  switch (s) {
    case 'cash':
    case 'bank':
    case 'upi_wallet':
    case 'savings':
      return 'asset';
    case 'card':
    case 'loan':
      return 'owed';
    case 'system':
      return 'system';
  }
}

function checkNotSystem(d: NewAccountDraft) {
  return d.subtype === 'system' ? constraintViolation('system_account') : null;
}

function checkNotLoan(d: NewAccountDraft) {
  return d.subtype === 'loan' ? constraintViolation('loan_deferred') : null;
}

function checkNameLength(name: string) {
  const n = charLength(name);
  return n < 1 || n > ACCOUNT_NAME_MAX ? validationError('name', 'name_length') : null;
}

function checkIcon(icon: string) {
  return isIconKey(icon) ? null : validationError('icon', 'icon_unknown');
}

function checkNameFree(name: string, activeNames: readonly string[]) {
  const wanted = name.toLowerCase();
  return activeNames.some((existing) => existing.trim().toLowerCase() === wanted) ? validationError('name', 'name_taken') : null;
}

function checkDueDay(d: NewAccountDraft) {
  if (classForSubtype(d.subtype) !== 'owed') return null; // an asset carries no due day
  if (d.dueDay === null) return validationError('dueDay', 'due_day_required'); // FX-17
  if (!Number.isInteger(d.dueDay) || d.dueDay < 1 || d.dueDay > 31) return validationError('dueDay', 'due_day_range');
  return null;
}

/**
 * Validates a new account in a fixed order: system, loan, name length, name taken, icon, due day.
 * Returns the draft normalised: `name` trimmed (`ck_accounts_name`), `countsAsAvailable` false
 * unless the class is asset (T-103, `ck_accounts_available`), `dueDay` null unless owed
 * (`ck_accounts_due_day_owed`). `activeNames` are the names of non-archived accounts.
 */
export function validateNewAccount(d: NewAccountDraft, activeNames: readonly string[]): Result<NewAccountDraft> {
  const name = d.name.trim();
  const failure =
    checkNotSystem(d) ?? checkNotLoan(d) ?? checkNameLength(name) ?? checkNameFree(name, activeNames) ?? checkIcon(d.icon) ?? checkDueDay(d);
  if (failure) return err(failure);
  const cls = classForSubtype(d.subtype);
  return ok({
    ...d,
    name,
    countsAsAvailable: cls === 'asset' ? d.countsAsAvailable : false,
    dueDay: cls === 'owed' ? d.dueDay : null,
  });
}

/**
 * The signed opening balance for what the user entered (EX-08, doc 04 §6).
 * Owed: the user enters the amount owed, which is stored as a negative balance.
 * Asset: the entered balance, which may be negative for an overdrawn account.
 */
export function openingBalanceFor(cls: AccountClass, entered: Money): Money {
  if (cls === 'owed') {
    // The user enters the amount owed, zero or more (doc 04 §6). A card-in-credit opening is not specified.
    if (isNegative(entered)) throw new Error('An owed account opening must be an amount owed of zero or more');
    return negateMoney(entered);
  }
  if (cls === 'asset') return entered;
  throw new Error('A system account has no opening balance');
}

/**
 * The `start` transaction for an account, or null for a zero opening balance (EX-08: no row).
 * Non-negative: StartingBalance to account. Negative: account to StartingBalance. Amount is absolute.
 */
export function buildStartTransaction(a: {
  account: Account;
  opening: Money;
  date: IsoDate;
  id: TransactionId;
  at: IsoTimestamp;
}): Transaction | null {
  if (isZero(a.opening)) return null;
  const accountId: AccountId = a.account.id;
  const owed = isNegative(a.opening);
  return {
    id: a.id,
    kind: 'start',
    amount: absMoney(a.opening),
    date: a.date,
    time: null,
    fromAccountId: owed ? accountId : SYSTEM_IDS.startingBalance,
    toAccountId: owed ? SYSTEM_IDS.startingBalance : accountId,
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
    createdAt: a.at,
    updatedAt: a.at,
  };
}

/** What an account edit may change. An omitted field keeps the stored value. */
export interface AccountEdit {
  name?: string;
  /** Same class only (`class_change`). */
  subtype?: AccountSubtype;
  dueDay?: number | null;
  countsAsAvailable?: boolean;
  isPrivate?: boolean;
}

/** The editable fields after an edit, normalised as `validateNewAccount` does. */
export type EditedAccountFields = Pick<Account, 'name' | 'subtype' | 'countsAsAvailable' | 'dueDay' | 'isPrivate'>;

/**
 * Validates an edit of `stored` (doc 03 §1). `otherActiveNames` are the names of the non-archived accounts
 * other than `stored` itself, so an account can keep or re-case its own name (T-96). Order: system account,
 * class change, then the create rules (loan, name length, name taken, icon, due day) on the merged result.
 * A class change is refused even to a subtype of the new class, because a balance's meaning flips with it.
 */
export function validateAccountUpdate(
  stored: Account,
  edit: AccountEdit,
  otherActiveNames: readonly string[],
): Result<EditedAccountFields> {
  if (stored.isSystem || edit.subtype === 'system') return err(constraintViolation('system_account'));
  const subtype = edit.subtype ?? stored.subtype;
  if (classForSubtype(subtype) !== stored.class) return err(constraintViolation('class_change'));
  const merged = validateNewAccount(
    {
      name: edit.name ?? stored.name,
      icon: stored.icon,
      subtype,
      countsAsAvailable: edit.countsAsAvailable ?? stored.countsAsAvailable,
      dueDay: edit.dueDay === undefined ? stored.dueDay : edit.dueDay,
      isPrivate: edit.isPrivate ?? stored.isPrivate,
    },
    otherActiveNames,
  );
  if (!merged.ok) return merged;
  const { name, subtype: kept, countsAsAvailable, dueDay, isPrivate } = merged.value;
  return ok({ name, subtype: kept, countsAsAvailable, dueDay, isPrivate });
}
