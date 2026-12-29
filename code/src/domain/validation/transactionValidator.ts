/**
 * TransactionValidator (doc 03 §4, doc 04 §1-6 and §12, D-21, D-03c).
 * One function per rule, run in table order; the first failure wins. Pure domain code.
 * No message, field or error here carries an amount, a payee, a note or a label (doc 20 §3).
 */
import { withinEntryBound } from '../amountBounds';
import type { Account, AccountId, Category, CategoryId, Transaction } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { constraintViolation, notFound, validationError, type DomainError } from '../errors';
import { addMoney, type Money } from '../money';
import { err, ok, type Result } from '../result';
import { isValidHhMm, isValidIsoDate, type HhMm, type IsoDate } from '../time';
import { charLength } from './accountRules';

export interface TransactionValidationContext {
  today: IsoDate;
  nowTime: HhMm;
  accounts: ReadonlyMap<AccountId, Account>;
  categories: ReadonlyMap<CategoryId, Category>;
  /** The transaction `tx.backOfId` points to, or null when it does not exist. Only these columns are read. */
  backParent: Pick<Transaction, 'id' | 'kind' | 'date' | 'amount'> | null;
  /** Sum of the other `back` rows against that parent, excluding `tx` itself (so an edit does not count twice). */
  refundedSoFar: Money;
  /** Accounts that already have a `start` row, excluding `tx` itself. */
  accountsWithStart: ReadonlySet<AccountId>;
  /** The stored row when `tx` is an edit; null or absent for a new transaction (FX-50). */
  original?: Transaction | null;
  /**
   * A row from a CSV file (PL7-11d, OQ7-2). It may use an archived account, because the import then checks that the
   * account ends at zero (EX-01), and a correction takes the balance cap, because no one typed a balance for it.
   */
  importing?: boolean;
}

type Check = (tx: Transaction, ctx: TransactionValidationContext) => DomainError | null;

const NOTE_MAX = 200;
const LABEL_MAX = 40;

function sides(tx: Transaction): AccountId[] {
  const ids: AccountId[] = [];
  if (tx.fromAccountId !== null) ids.push(tx.fromAccountId);
  if (tx.toAccountId !== null) ids.push(tx.toAccountId);
  return ids;
}

/** The accounts on each side that exist in the context. Callers run `notFound` first. */
function sideAccounts(tx: Transaction, ctx: TransactionValidationContext): Account[] {
  return sides(tx).flatMap((id) => {
    const a = ctx.accounts.get(id);
    return a ? [a] : [];
  });
}

// Rule 1: amount_positive (doc 03 §4). A non-integer is also rejected here (INV-15).
const amountPositive: Check = (tx) =>
  Number.isSafeInteger(tx.amount) && tx.amount > 0 ? null : validationError('amount', 'amount_positive');

// Rule 1b: amount_too_large (OQ7-2). An edit may keep the stored figure, which a restore does not cap (PL7-20). A new
// correction is the difference of two balances; BalanceCheckService caps the figure the user typed. A correction from
// a file is capped here.
const amountWithinBound: Check = (tx, ctx) => {
  const orig = ctx.original ?? null;
  if (orig === null ? tx.kind === 'correction' && !ctx.importing : orig.amount === tx.amount && orig.kind === tx.kind) return null;
  const bound = tx.kind === 'move' || tx.kind === 'start' || tx.kind === 'correction' ? 'balance' : 'entry';
  return withinEntryBound(tx.amount, bound) ? null : validationError('amount', 'amount_too_large');
};

// Rule 2: date_invalid, time_invalid (Review Focus 1).
const dateAndTimeReal: Check = (tx) => {
  if (!isValidIsoDate(tx.date)) return validationError('date', 'date_invalid');
  if (tx.time !== null && !isValidHhMm(tx.time)) return validationError('time', 'time_invalid');
  return null;
};

// Rule 3: date_in_future (D-21). Today with no time is allowed.
const notInFuture: Check = (tx, ctx) => {
  if (tx.date > ctx.today) return validationError('date', 'date_in_future');
  if (tx.date === ctx.today && tx.time !== null && tx.time > ctx.nowTime) return validationError('time', 'date_in_future');
  return null;
};

// Rule 4: shape (doc 03 §4 per-kind table, ck_tx_shape, ck_tx_back_of).
// A `back` with a null back_of_id passes here and fails rule 12 (back_parent_missing).
function shapeOk(tx: Transaction): boolean {
  const from = tx.fromAccountId;
  const to = tx.toAccountId;
  const cat = tx.categoryId;
  switch (tx.kind) {
    case 'out':
      return from !== null && to === null && cat !== null;
    case 'in':
      return from === null && to !== null && cat !== null;
    case 'move':
      return from !== null && to !== null && cat === null;
    case 'back':
      return from === null && to !== null && cat === null;
    case 'correction':
      return (from === null) !== (to === null) && cat !== null;
    case 'start': {
      const sb = SYSTEM_IDS.startingBalance;
      return cat === null && ((from === sb && to !== null) || (to === sb && from !== null));
    }
  }
}
const shape: Check = (tx) => {
  if (!shapeOk(tx)) return validationError('kind', 'shape');
  if (tx.kind !== 'back' && tx.backOfId !== null) return validationError('backOfId', 'shape');
  return null;
};

// Rule 5: not_found, for any account or category ID not in the context.
const referencesExist: Check = (tx, ctx) => {
  if (tx.fromAccountId !== null && !ctx.accounts.has(tx.fromAccountId)) return notFound('account', tx.fromAccountId);
  if (tx.toAccountId !== null && !ctx.accounts.has(tx.toAccountId)) return notFound('account', tx.toAccountId);
  if (tx.categoryId !== null && !ctx.categories.has(tx.categoryId)) return notFound('category', tx.categoryId);
  return null;
};

// Rule 6: loan_deferred (D-03c, EX-07).
const noLoanAccount: Check = (tx, ctx) =>
  sideAccounts(tx, ctx).some((a) => a.subtype === 'loan') ? constraintViolation('loan_deferred') : null;

// Rule 7: archive_account_selected. An edit may keep an archived account on a side it already
// had on that side in the stored row (FX-50); choosing an archived account is still rejected (T-79).
const noArchivedAccount: Check = (tx, ctx) => {
  if (ctx.importing) return null;
  const orig = ctx.original ?? null;
  const archived = (id: AccountId | null, was: AccountId | null | undefined): boolean => {
    if (id === null || (orig !== null && id === was)) return false;
    return ctx.accounts.get(id)?.isArchived === true;
  };
  return archived(tx.fromAccountId, orig?.fromAccountId) || archived(tx.toAccountId, orig?.toAccountId)
    ? constraintViolation('archive_account_selected')
    : null;
};

// Rule 8: system_account. StartingBalance only in a `start`; Outside only in a `move`.
const systemAccountsInPlace: Check = (tx) => {
  const ids = sides(tx);
  if (tx.kind !== 'start' && ids.includes(SYSTEM_IDS.startingBalance)) return constraintViolation('system_account');
  if (tx.kind !== 'move' && ids.includes(SYSTEM_IDS.outside)) return constraintViolation('system_account');
  return null;
};

// Rule 9: self_transfer (ck_tx_distinct_accounts; also stops Outside on both sides of a move).
const distinctSides: Check = (tx) =>
  tx.fromAccountId !== null && tx.fromAccountId === tx.toAccountId ? constraintViolation('self_transfer') : null;

// Rule 10a: not_recorded_correction_only (BD-31). Runs before category_kind so `in` reports this rule.
const notRecordedOnlyForCorrection: Check = (tx) =>
  (tx.kind === 'out' || tx.kind === 'in') && tx.categoryId === SYSTEM_IDS.notRecorded
    ? validationError('categoryId', 'not_recorded_correction_only')
    : null;

// Rule 10: category_kind (doc 03 §2). `correction` is exempt from kind but must use `not_recorded`.
const categoryKindMatches: Check = (tx, ctx) => {
  if (tx.kind === 'correction') {
    return tx.categoryId === SYSTEM_IDS.notRecorded ? null : validationError('categoryId', 'category_kind');
  }
  if (tx.kind !== 'out' && tx.kind !== 'in') return null;
  const category = tx.categoryId === null ? undefined : ctx.categories.get(tx.categoryId);
  return category !== undefined && category.kind === tx.kind ? null : validationError('categoryId', 'category_kind');
};

// Rule 11: flags_out_only (INV-12). Non-null iff kind = 'out'.
const flagsOutOnly: Check = (tx) => {
  const required = tx.kind === 'out';
  const flagsSet = tx.essential !== null && tx.repeating !== null;
  const flagsClear = tx.essential === null && tx.repeating === null;
  return (required ? flagsSet : flagsClear) ? null : validationError('essential', 'flags_out_only');
};

// Rule 12: back_parent_missing, back_parent_not_out, back_before_parent (BD-03), back_exceeds_parent (INV-06).
const backRules: Check = (tx, ctx) => {
  if (tx.kind !== 'back') return null;
  const parent = ctx.backParent;
  if (tx.backOfId === null || parent === null || parent.id !== tx.backOfId) return validationError('backOfId', 'back_parent_missing');
  if (parent.kind !== 'out') return validationError('backOfId', 'back_parent_not_out');
  if (tx.date < parent.date) return validationError('date', 'back_before_parent');
  if (addMoney(ctx.refundedSoFar, tx.amount) > parent.amount) return validationError('amount', 'back_exceeds_parent');
  return null;
};

// Rule 13: start_shape, start_duplicate (doc 03 §4).
const startRules: Check = (tx, ctx) => {
  if (tx.kind !== 'start') return null;
  const otherId = tx.fromAccountId === SYSTEM_IDS.startingBalance ? tx.toAccountId : tx.fromAccountId;
  const other = otherId === null ? undefined : ctx.accounts.get(otherId);
  if (other === undefined || other.isSystem) return validationError('kind', 'start_shape');
  if (ctx.accountsWithStart.has(other.id)) return validationError('kind', 'start_duplicate');
  return null;
};

// Rule 14: outside_label, note_length (doc 03 §4). Lengths count characters, as SQLite does.
const labelAndNote: Check = (tx) => {
  if (tx.outsideLabel !== null) {
    const hasOutside = tx.fromAccountId === SYSTEM_IDS.outside || tx.toAccountId === SYSTEM_IDS.outside;
    if (!hasOutside || charLength(tx.outsideLabel) > LABEL_MAX) return validationError('outsideLabel', 'outside_label');
  }
  if (tx.note !== null && charLength(tx.note) > NOTE_MAX) return validationError('note', 'note_length');
  return null;
};

/** In the order of the plan's rule table (phase-1 plan, Task 5). Do not reorder. */
const RULES: readonly Check[] = [
  amountPositive,
  amountWithinBound,
  dateAndTimeReal,
  notInFuture,
  shape,
  referencesExist,
  noLoanAccount,
  noArchivedAccount,
  systemAccountsInPlace,
  distinctSides,
  notRecordedOnlyForCorrection,
  categoryKindMatches,
  flagsOutOnly,
  backRules,
  startRules,
  labelAndNote,
];

/** Returns the transaction unchanged, or the first rule in table order that it breaks. */
export function validateTransaction(tx: Transaction, ctx: TransactionValidationContext): Result<Transaction> {
  for (const rule of RULES) {
    const failure = rule(tx, ctx);
    if (failure) return err(failure);
  }
  return ok(tx);
}
