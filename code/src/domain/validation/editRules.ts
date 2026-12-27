/**
 * Edit, duplicate and refund-floor rules (doc 04, D-22, C-33, T-77, FX-09). Pure domain code.
 * An edit patches the stored row and never rebuilds it, so every link survives.
 */
import type { AccountId, Category, CategoryId, PayeeId, Transaction } from '../entities';
import { constraintViolation, validationError, type ValidationError } from '../errors';
import { compareMoney, sumMoney, type Money } from '../money';
import { err, ok, type Result } from '../result';
import type { HhMm, IsoDate, IsoTimestamp, IdGenerator } from '../time';

/** A field left `undefined` keeps the stored value. */
export interface EditFields {
  amount?: Money;
  date?: IsoDate;
  time?: HhMm | null;
  payeeId?: PayeeId | null;
  note?: string | null;
  /** Only `out`, `in` and `move` rows may change kind, and only among those three. */
  kind?: Transaction['kind'];
  categoryId?: CategoryId | null;
  fromAccountId?: AccountId | null;
  toAccountId?: AccountId | null;
  /** `null` on a Spent row means "use the category default". */
  essential?: boolean | null;
  outsideLabel?: string | null;
}

export interface EditContext {
  /** The category the edited row will carry (new or unchanged), needed for `out` rows. */
  category?: Category;
  /** The `back` rows of this row. A parent with backs cannot leave kind `out` (validator rule `back_parent_not_out`). */
  backs?: readonly Transaction[];
  at: IsoTimestamp;
}

const pick = <T>(edit: T | undefined, original: T): T => (edit === undefined ? original : edit);

export function applyEdit(original: Transaction, edit: EditFields, ctx: EditContext): Result<Transaction> {
  const common = {
    amount: pick(edit.amount, original.amount),
    date: pick(edit.date, original.date),
    time: pick(edit.time, original.time),
    payeeId: pick(edit.payeeId, original.payeeId),
    note: pick(edit.note, original.note),
    updatedAt: ctx.at,
  };
  const kind = pick(edit.kind, original.kind);

  switch (original.kind) {
    case 'start':
      return err(validationError('kind', 'shape')); // Task 14 owns the starting-balance edit
    case 'back':
      // BD-54, C-33: keeps its kind, its parent and its account. The account is chosen when the money comes back
      // (D-23, refund sheet); an edit that names another account on either side is refused.
      if (
        kind !== 'back' ||
        pick(edit.fromAccountId, original.fromAccountId) !== original.fromAccountId ||
        pick(edit.toAccountId, original.toAccountId) !== original.toAccountId
      ) {
        return err(validationError('kind', 'shape'));
      }
      return ok({ ...original, ...common });
    case 'correction':
      // MT-3 (D-22, C-33): keeps its kind and its account. Naming another account on either side is refused.
      if (
        kind !== 'correction' ||
        pick(edit.fromAccountId, original.fromAccountId) !== original.fromAccountId ||
        pick(edit.toAccountId, original.toAccountId) !== original.toAccountId
      ) {
        return err(validationError('kind', 'shape'));
      }
      return ok({ ...original, ...common });
    default:
      break;
  }

  if (kind !== 'out' && kind !== 'in' && kind !== 'move') return err(validationError('kind', 'shape'));

  // The prototype's editBlock does not block this; the validator requires a back's parent to be `out`.
  if (kind !== original.kind && (ctx.backs?.length ?? 0) > 0) return err(constraintViolation('back_parent_not_out'));

  const categoryId = kind === 'move' ? null : pick(edit.categoryId, original.categoryId);
  const fromAccountId = kind === 'in' ? null : pick(edit.fromAccountId, original.fromAccountId);
  const toAccountId = kind === 'out' ? null : pick(edit.toAccountId, original.toAccountId);
  if (kind === 'in' && categoryId === null) return err(validationError('categoryId', 'category_required'));
  if (kind !== 'in' && fromAccountId === null) return err(validationError('fromAccountId', 'account_required'));
  if (kind !== 'out' && toAccountId === null) return err(validationError('toAccountId', 'account_required'));
  let essential: boolean | null = null;
  let repeating: boolean | null = null;
  if (kind === 'out') {
    const category = ctx.category;
    if (categoryId === null || category === undefined || category.id !== categoryId) {
      return err(validationError('categoryId', 'category_required'));
    }
    const chosen = pick(edit.essential, original.essential);
    essential = chosen === null ? category.essentialDefault : chosen;
    repeating =
      original.kind === 'out' && categoryId === original.categoryId && original.repeating !== null
        ? original.repeating
        : category.repeatingDefault;
  }

  return ok({
    ...original,
    ...common,
    kind,
    categoryId,
    fromAccountId,
    toAccountId,
    essential,
    repeating,
    outsideLabel: kind === 'move' ? pick(edit.outsideLabel, original.outsideLabel) : null,
  });
}

// Deferred to the refund phase: checkBackAgainstParent (a back cannot exceed the room left on its parent).

/** C-33: the amount of a parent cannot drop below what already came back. Equal passes. */
export function checkAmountAgainstBacks(amount: Money, backs: readonly Transaction[]): ValidationError | null {
  const refunded = sumMoney(backs.map((b) => b.amount));
  return compareMoney(amount, refunded) < 0 ? validationError('amount', 'below_refunded') : null;
}

/** BD-03: a purchase cannot be moved past money that already came back. The earliest back's own day passes. */
export function checkDateAgainstBacks(date: IsoDate, backs: readonly Transaction[]): ValidationError | null {
  return backs.some((b) => date > b.date) ? validationError('date', 'parent_after_back') : null;
}

export interface DuplicateContext {
  id: ReturnType<IdGenerator>;
  today: IsoDate;
  nowTime: HhMm;
  at: IsoTimestamp;
}

/** Money-back, balance-fix and starting-balance rows cannot be copied. The screen offers the action by this rule too. */
export function canDuplicate(kind: Transaction['kind']): boolean {
  return kind !== 'back' && kind !== 'correction' && kind !== 'start';
}

/** FX-09: a copy dated today at the current time, with no links. */
export function duplicateToToday(t: Transaction, ctx: DuplicateContext): Result<Transaction> {
  if (!canDuplicate(t.kind)) {
    return err(constraintViolation('duplicate_not_allowed'));
  }
  return ok({
    ...t,
    id: ctx.id,
    date: ctx.today,
    time: ctx.nowTime,
    backOfId: null,
    groupId: null,
    commitmentId: null,
    createdAt: ctx.at,
    updatedAt: ctx.at,
  });
}
