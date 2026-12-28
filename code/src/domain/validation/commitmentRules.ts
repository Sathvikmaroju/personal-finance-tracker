/**
 * Bill validation (Phase 5 Task 4; doc 03 §5; G-45, P5-6, PL5-5, PL5-11, PL5-25). Pure domain code. The rules run
 * in a fixed order and the first failure wins. No message or error here carries a name or an amount (doc 20 §3).
 */
import { withinEntryBound } from '../amountBounds';
import type { Account, AccountId, Category, CategoryId, PayeeId } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { validationError, type DomainError } from '../errors';
import type { Money } from '../money';
import { CADENCE_MONTHS, MAX_DUE_DAY, type Cadence, type Commitment } from '../planning';
import { err, ok, type Result } from '../result';
import { isValidIsoDate, type IsoDate } from '../time';
import { charLength } from './accountRules';

/** `ck_commit_name`. */
export const BILL_NAME_MAX = 40;

export interface CommitmentDraft {
  name: string;
  kind: 'out' | 'move';
  categoryId: CategoryId | null;
  toAccountId: AccountId | null;
  payeeId: PayeeId | null;
  accountId: AccountId | null;
  expected: Money;
  cadence: Cadence;
  nextDue: IsoDate;
}

export interface CommitmentContext {
  /** The create range, or the edit range of `editDefaults` (PL5-25). */
  nextDueMin: IsoDate;
  nextDueMax: IsoDate;
  /** The end of a period whose bill is already paid or skipped (PL5-11), else null. */
  settledUntil: IsoDate | null;
  accountsById: ReadonlyMap<AccountId, Account>;
  categoriesById: ReadonlyMap<CategoryId, Category>;
}

type Check = (d: CommitmentDraft, ctx: CommitmentContext) => DomainError | null;

const nameError = (name: string): DomainError | null => {
  const length = charLength(name);
  return length < 1 || length > BILL_NAME_MAX ? validationError('name', 'bill_name') : null;
};

const checkName: Check = (d) => nameError(d.name);

const checkAmount: Check = (d) => {
  if (!Number.isSafeInteger(d.expected) || d.expected <= 0) return validationError('expected', 'bill_amount');
  const bound = d.kind === 'move' ? 'balance' : 'entry';
  return withinEntryBound(d.expected, bound) ? null : validationError('expected', 'amount_too_large');
};

const checkCadence: Check = (d) =>
  Object.prototype.hasOwnProperty.call(CADENCE_MONTHS, d.cadence) ? null : validationError('cadence', 'bill_cadence');

const checkNextDue: Check = (d, ctx) => {
  if (!isValidIsoDate(d.nextDue)) return validationError('nextDue', 'date_invalid');
  if (Number(d.nextDue.slice(8)) > MAX_DUE_DAY) return validationError('nextDue', 'bill_due_day');
  if (d.nextDue < ctx.nextDueMin || d.nextDue > ctx.nextDueMax) return validationError('nextDue', 'bill_next_due_range');
  if (ctx.settledUntil !== null && d.nextDue <= ctx.settledUntil) return validationError('nextDue', 'bill_next_due_settled');
  return null;
};

/** `ck_commit_category` and `ck_commit_to_account`: a category for `out` only, "Moves to" for `move` only. */
const checkKindFields: Check = (d, ctx) => {
  if (d.kind === 'out') {
    const category = d.categoryId === null ? undefined : ctx.categoriesById.get(d.categoryId);
    const spending = category?.kind === 'out' && category.id !== SYSTEM_IDS.notRecorded;
    return spending && d.toAccountId === null ? null : validationError('categoryId', 'bill_kind_fields');
  }
  return d.categoryId === null && d.toAccountId !== null ? null : validationError('toAccountId', 'bill_kind_fields');
};

/** An account that is there, not archived and the user's own; `Moves to` may also be Outside (PL5-5). */
function isUsable(ctx: CommitmentContext, id: AccountId, allowOutside: boolean): boolean {
  const account = ctx.accountsById.get(id);
  if (!account || account.isArchived) return false;
  return !account.isSystem || (allowOutside && account.id === SYSTEM_IDS.outside);
}

const checkAccounts: Check = (d, ctx) => {
  if (d.toAccountId !== null && !isUsable(ctx, d.toAccountId, true)) {
    return validationError('toAccountId', 'bill_account_inactive');
  }
  if (d.accountId === null) return null;
  if (!isUsable(ctx, d.accountId, false)) return validationError('accountId', 'bill_account_inactive');
  return d.accountId === d.toAccountId ? validationError('accountId', 'bill_accounts_distinct') : null;
};

const CHECKS: readonly Check[] = [
  checkName,
  checkAmount,
  checkCadence,
  checkNextDue,
  checkKindFields,
  checkAccounts,
];

/** The name rule alone, for a rename that changes no term. Returns the trimmed name. */
export function validateBillName(name: string): Result<string> {
  const trimmed = name.trim();
  const failure = nameError(trimmed);
  return failure ? err(failure) : ok(trimmed);
}

/** Returns the draft with the name trimmed. */
export function validateCommitment(d: CommitmentDraft, ctx: CommitmentContext): Result<CommitmentDraft> {
  const draft = { ...d, name: d.name.trim() };
  for (const check of CHECKS) {
    const failure = check(draft, ctx);
    if (failure) return err(failure);
  }
  return ok(draft);
}

/**
 * PL5-11: every field but the name is a term. `nextDue` is compared with `prefill`, the next due date the form showed
 * (`editDefaults().prefill`), not the stored anchor: an older anchor would make a rename look like a change of terms.
 */
export function isTermsChange(before: Commitment, after: CommitmentDraft, prefill: IsoDate): boolean {
  return (
    before.kind !== after.kind ||
    before.categoryId !== after.categoryId ||
    before.toAccountId !== after.toAccountId ||
    before.payeeId !== after.payeeId ||
    before.accountId !== after.accountId ||
    before.expected !== after.expected ||
    before.cadence !== after.cadence ||
    prefill !== after.nextDue
  );
}
