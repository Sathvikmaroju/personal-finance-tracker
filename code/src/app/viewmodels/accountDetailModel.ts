/**
 * The view model of Account detail (S-12, G-61): plain strings and flags for the screen. It does no financial
 * arithmetic: the balance comes from the account service and goes through `formatBalance`; each row goes through the
 * shared row mapping. Masking follows doc 04 §11.1 (D-05c, D-05e, BD-46). No running balance (G-61).
 * Copy follows prototype `scr_account` (3799-3811) and `scr_editaccount` (4079, 4091); the last-check note is Phase 3
 * brief §5.2.
 */
import type { LastCheck } from '../../domain/balanceCheck';
import type { Account } from '../../domain/entities';
import { isMaskedBalance } from '../../domain/masking';
import { absMoney, isNegative, isZero, type Money } from '../../domain/money';
import type { Transaction } from '../../domain/entities';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatBalance, formatMoneyRow, MASKED, MASKED_LABEL } from '../format/money';
import { buildRowModel, type RowContext, type TransactionRowModel } from './transactionListModel';

/** Prototype 4079: the banner of an archived account. */
export const ARCHIVED_BANNER = 'This account is archived. Its history is intact, but it cannot be chosen for new entries.';
/** G-61: the detail shows this many entries, then "See all". */
export const RECENT_LIMIT = 12;

export interface AccountDetailModel {
  title: string;
  /** "Balance" or "You owe", with "Private balance · " in front for a private account (prototype 3803). */
  heroLabel: string;
  /** The formatted balance, or the masked text. */
  heroValue: string;
  /** What a screen reader says for the value: "Amount hidden", or the overdrawn note. */
  heroSpoken: string;
  archived: boolean;
  /** When the account was last checked and what came of it (prototype 3803). */
  checkNote: string;
  /** "Check this balance" shows; an archived account is read-only (BD-48). */
  canCheck: boolean;
  /** The check "Undo this fix" reverses: the latest one while it is fixed (BD-58), else null. */
  undoCheckId: string | null;
  /** At most `RECENT_LIMIT`, newest first, in the order given. */
  rows: TransactionRowModel[];
}

/** The gap stays visible on a private account: it is not a balance (D-05c). */
function checkNote(last: LastCheck | null, today: IsoDate): string {
  if (last === null) return 'You have never checked this account against reality.';
  const lead = `Last checked ${formatDate(last.checkedAt.slice(0, 10), today, { relative: false })} —`;
  if (last.state === 'matched') return `${lead} it matched.`;
  if (last.state === 'fixed') return `${lead} a gap of ${formatMoneyRow(absMoney(last.difference), 'none')} was recorded.`;
  return `${lead} the gap was not recorded.`; // the fix was undone or its entry deleted (NC3-8)
}

export function buildAccountDetailModel(
  account: Account,
  balance: Money,
  rows: readonly Transaction[],
  ctx: RowContext,
  lastCheck: LastCheck | null = null,
): AccountDetailModel {
  const masked = isMaskedBalance(account, ctx.hideAll);
  const shown = formatBalance(account.class, balance);
  // An owed account stores the amount owed as a negative balance (BD-11): the hero shows the amount; a positive balance is credit.
  const owes = account.class === 'owed' && (isNegative(balance) || isZero(balance));
  const base = owes ? 'You owe' : 'Balance';
  return {
    title: account.name,
    heroLabel: account.isPrivate ? `Private balance · ${base}` : base,
    heroValue: masked ? MASKED : owes ? formatMoneyRow(absMoney(balance), 'none') : shown.text,
    heroSpoken: masked ? MASKED_LABEL : owes ? formatMoneyRow(absMoney(balance), 'none') : shown.label === null ? shown.text : `${shown.text}, ${shown.label}`,
    archived: account.isArchived,
    checkNote: checkNote(lastCheck, ctx.today),
    canCheck: !account.isArchived,
    undoCheckId: !account.isArchived && lastCheck?.canUndo === true ? lastCheck.checkId : null,
    // The sub line is the date alone (prototype 3806, brief S-12); the spoken label still names category and account.
    rows: rows.slice(0, RECENT_LIMIT).map((row) => ({
      ...buildRowModel(row, { ...ctx, accountInView: account.id }),
      sub: formatDate(row.date, ctx.today, { relative: true }),
    })),
  };
}
