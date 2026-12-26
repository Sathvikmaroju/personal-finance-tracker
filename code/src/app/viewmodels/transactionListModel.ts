/**
 * The view model of the Transactions list (S-07, C-10): plain strings and flags for the screen. It does no financial
 * arithmetic: day totals come from the domain `groupByDay`, the summary from the query service, and every figure goes
 * through the money formatter. Masking follows doc 04 §11.1 (D-05c, D-05e): a masked row shows the masked text and
 * "Amount hidden" in its spoken label; no total changes.
 * Copy follows prototype `txRow` (4305-4325) and `txListVals` (4339-4400).
 */
import type { TransactionFilter, TransactionPage } from '../../application/transactionQueryService';
import { SYSTEM_IDS, type Account, type AccountId, type Category, type CategoryId, type Transaction, type TransactionId } from '../../domain/entities';
import { groupByDay, SEARCH_MIN_CHARS, type ListSummary } from '../../domain/listing';
import { isMaskedAmount } from '../../domain/masking';
import { isNegative, isZero, type Money } from '../../domain/money';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow, MASKED, MASKED_LABEL, rowSign, type RowSignChar } from '../format/money';
import type { TransactionListFilter } from '../navigation/routes';

/** The colour role of an amount: Received and money back in `pos`, Spent in `n900`, a move in `n600` (prototype 4322). */
export type AmountTone = 'pos' | 'out' | 'moved';

export interface TransactionRowModel {
  id: TransactionId;
  title: string;
  sub: string;
  /** An `Icon` name: the category's glyph, the move or money-back glyph, or `other`. */
  iconName: string;
  /** Signed and formatted, or the masked text. */
  amount: string;
  tone: AmountTone;
  /** "Came back in full" or "in part" on a purchase with money back (C-10, P1-43). */
  badge?: string;
  /** One spoken label for the whole row (PC-8, BD-46). */
  label: string;
}

/** What a row needs from the rest of the app, read once per load: never per row. */
export interface RowContext {
  accounts: ReadonlyMap<AccountId, Account>;
  categories: ReadonlyMap<CategoryId, Category>;
  /** The payee name of each row that has one, by transaction id (the query service gives it with each page). */
  payeeNames: Readonly<Record<TransactionId, string>>;
  /** The purchase of each `back` row, and the money-back totals of each refunded row (the query service's page). */
  parentOf: Readonly<TransactionPage['parentOf']>;
  refunds: Readonly<TransactionPage['refunds']>;
  hideAll: boolean;
  showNotes: boolean;
  today: IsoDate;
  /** The account the list is about (a drill-down by account): a move then carries that account's sign (BD-12). */
  accountInView?: AccountId;
}

const TONE: Record<RowSignChar, AmountTone> = { '+': 'pos', '−': 'out', none: 'moved' };

/** The name of an account on a row: a user account, "Somewhere else" (or the row's label) for Outside, or "Not recorded". */
export function accountName(id: AccountId | null, row: Transaction, accounts: ReadonlyMap<AccountId, Account>): string {
  if (id === null) return '';
  if (id === SYSTEM_IDS.outside) return row.outsideLabel ?? 'Somewhere else';
  if (id === SYSTEM_IDS.notRecorded) return 'Not recorded';
  return accounts.get(id)?.name ?? '';
}

/** The word a spoken label says for each kind (doc 19 §4: the sign is doubled with a word). */
export const VERB: Record<Transaction['kind'], string> = {
  out: 'spent',
  in: 'received',
  back: 'came back',
  move: 'moved',
  correction: 'spent',
  start: 'spent',
};

export function buildRowModel(row: Transaction, ctx: RowContext): TransactionRowModel {
  // A money-back row has no payee or category of its own: it takes its purchase's.
  const parent = row.kind === 'back' ? ctx.parentOf[row.id] : undefined;
  const categoryId = row.categoryId ?? parent?.categoryId ?? null;
  const category = categoryId === null ? undefined : ctx.categories.get(categoryId);
  const from = accountName(row.fromAccountId, row, ctx.accounts);
  const to = accountName(row.toAccountId, row, ctx.accounts);
  const account = from || to;
  const isMove = row.kind === 'move';
  const route = `${from} → ${to}`;
  const payee = ctx.payeeNames[row.id] ?? parent?.payeeName;

  const title = payee ?? category?.name ?? (isMove ? route : 'Transaction');

  let sub: string;
  if (isMove) sub = `Moved · ${route}`;
  else if (row.kind === 'back') sub = ['Came back', category?.name, to].filter(Boolean).join(' · ');
  else if (row.kind === 'correction') sub = `Not recorded · found by a balance check · ${account}`;
  else sub = `${category?.name ?? 'Uncategorised'} · ${account}`;
  if (row.note !== null && row.note !== '' && ctx.showNotes) sub += ` · ${row.note}`;

  const sign = rowSign(row, ctx.accountInView);
  const masked = isMaskedAmount(row, ctx.accounts, ctx.hideAll);
  const spoken = masked ? MASKED_LABEL : formatMoneyRow(row.amount, 'none');
  // A move names both accounts in its title; the other kinds name the category, then the account.
  const where = isMove ? [] : [category !== undefined && category.name !== title ? category.name : undefined, account];
  const refund = ctx.refunds[row.id];
  const badge = refund === undefined ? undefined : refund.inFull ? 'Came back in full' : 'Came back in part';

  const label = [`${spoken} ${row.kind === 'correction' && sign === '+' ? 'received' : VERB[row.kind]}`, title, ...where, formatDate(row.date, ctx.today, { relative: true }), badge]
    .filter((part) => part !== undefined && part !== '')
    .join(', ');

  return {
    id: row.id,
    title,
    sub,
    iconName: isMove ? 'move' : row.kind === 'back' ? 'back' : (category?.icon ?? 'other'),
    amount: masked ? MASKED : formatMoneyRow(row.amount, sign),
    tone: TONE[sign],
    ...(badge === undefined ? {} : { badge }),
    label,
  };
}

/** A total that keeps its minus sign (net of money back can fall below zero); zero shows nothing on a day header. */
function figure(amount: Money): string {
  return formatMoneyRow(amount, isNegative(amount) ? '−' : 'none');
}

export interface SummaryItem {
  type: 'summary';
  key: 'summary';
  /** Null while the total is still being counted. */
  text: string | null;
}
export interface DayItem {
  type: 'day';
  key: string;
  label: string;
  /** The day's spend, net of money that came back; empty when the day spent nothing. */
  total: string;
}
export interface RowItem {
  type: 'row';
  key: string;
  row: TransactionRowModel;
  /** First and last row of the day's card, so the screen draws the card's edges. */
  first: boolean;
  last: boolean;
}
export type ListItem = SummaryItem | DayItem | RowItem;

/**
 * The flat list: day items each followed by its rows, newest day first. The rows arrive in display order (the service
 * keeps it), so a day is a run of adjacent rows. The totals come from the domain over every loaded row, so a day that
 * continues on the next page keeps one header with the right total.
 */
export function buildListItems(rows: readonly Transaction[], ctx: RowContext): (DayItem | RowItem)[] {
  const spent = new Map(groupByDay(rows).map((d) => [d.date, d.spent] as const));
  const items: (DayItem | RowItem)[] = [];
  let start = 0;
  while (start < rows.length) {
    const date = rows[start].date;
    let end = start;
    while (end < rows.length && rows[end].date === date) end += 1;
    const total = spent.get(date);
    items.push({
      type: 'day',
      key: `day:${date}`,
      label: formatDate(date, ctx.today, { relative: true }),
      total: total === undefined || isZero(total) ? '' : figure(total),
    });
    for (let i = start; i < end; i += 1) {
      items.push({ type: 'row', key: `tx:${rows[i].id}`, row: buildRowModel(rows[i], ctx), first: i === start, last: i === end - 1 });
    }
    start = end;
  }
  return items;
}

/** "N transactions · X spent (net of Y came back) · Z in", each figure from the formatter (prototype 4389). */
export function summaryLine(summary: ListSummary): string {
  const back = isZero(summary.cameBack) ? '' : ` (net of ${figure(summary.cameBack)} came back)`;
  return `${summary.count} transaction${summary.count === 1 ? '' : 's'} · ${figure(summary.spent)} spent${back} · ${figure(summary.received)} in`;
}

/** The drill-down filter plus the search text (the search field arrives with Task 33). */
export type ListFilter = TransactionListFilter & { query?: string };

/** The drill-down filter as the query service reads it. `start` rows are never listed, so that kind selects nothing. */
export function toQueryFilter(filter: ListFilter): TransactionFilter {
  const { kind, ...rest } = filter;
  const listed = kind === 'out' || kind === 'in' || kind === 'move' || kind === 'back' || kind === 'correction' ? { kind } : {};
  return { ...rest, ...listed };
}

/** Prototype 4391: any narrowing besides the period makes an empty list a "filtered" empty list. */
export function isFilteredList(filter: ListFilter): boolean {
  const searching = [...(filter.query ?? '').trim()].length >= SEARCH_MIN_CHARS;
  return searching || filter.kind !== undefined || filter.accountId !== undefined || filter.categoryId !== undefined || filter.payeeId !== undefined;
}

export function emptyCopy(filtered: boolean): { message: string; action: string } {
  return filtered
    ? { message: 'Nothing matches those filters. Try a wider period.', action: 'Clear filters' }
    : { message: 'No transactions in this period yet.', action: 'Record something' };
}
