/**
 * The view model of the transaction detail screen (S-08, C-10): plain strings and flags. It does no financial
 * arithmetic: the money-back figures come from the domain `refundSummary`, every amount goes through the money
 * formatter, and masking follows doc 04 §11.1 (D-05c, D-05e): a masked amount shows the mask, its spoken label is
 * "Amount hidden" (BD-46), and no line of the screen or the delete confirmation carries the figure.
 * Copy follows prototype `detailVals` (4402-4444) and the delete sheet (2502-2521).
 */
import type { CommitmentService } from '../../application/commitmentService';
import type { TransactionDetail } from '../../application/transactionQueryService';
import type { Account, AccountId, Category, CategoryId, CommitmentId, Transaction } from '../../domain/entities';
import { refundSummary } from '../../domain/linked';
import { isMaskedAmount, isMaskedBalance } from '../../domain/masking';
import type { IsoDate } from '../../domain/time';
import { formatDate, formatTime } from '../format/dates';
import { formatBalance, formatMoneyDetail, formatMoneyRow, MASKED, MASKED_LABEL, rowSign } from '../format/money';
import { accountName, VERB } from './transactionListModel';

/** What the model needs from the rest of the app, read once per load. */
export interface DetailLookups {
  accounts: ReadonlyMap<AccountId, Account>;
  categories: ReadonlyMap<CategoryId, Category>;
  hideAll: boolean;
  today: IsoDate;
  /** The bill date the row pays (`commitments.billFor`); absent or null when it pays none. */
  bill?: BillLink | null;
}

export type BillLink = NonNullable<Awaited<ReturnType<CommitmentService['billFor']>>>;

export interface DetailRow {
  key: string;
  value: string;
  /** What a screen reader says for the value, when it differs (a masked figure). */
  spoken?: string;
  /** The "Bill" row only: the bill it opens. */
  commitmentId?: CommitmentId;
}

export interface LinkedRowModel {
  id: string;
  title: string;
  /** Formatted, or the mask. */
  amount: string;
  label: string;
}

export interface TransactionDetailModel {
  /** The signed amount with two decimals, or the mask. */
  amount: string;
  /** What a screen reader says for the amount. */
  amountLabel: string;
  /** `pos` for money in, `out` otherwise, `masked` for a hidden amount (prototype 4428). */
  tone: 'pos' | 'out' | 'masked';
  headline: string;
  /** "Bank went down by" and the amount (NC-2); null when the amount is hidden. */
  effect: string | null;
  rows: DetailRow[];
  linked: { title: string; rows: LinkedRowModel[] } | null;
}

export interface DeleteConfirmModel {
  title: string;
  body: string;
  confirmLabel: string;
}

const isIncoming = (t: Transaction): boolean => t.kind === 'in' || t.kind === 'back' || (t.kind === 'correction' && t.toAccountId !== null);

/**
 * What a row is called: its payee, else its category, else the fallback. A money-back row has neither of its own, so it
 * takes the name of the row it came back from (prototype 4566), found among the rows the detail read.
 */
function nameOf(t: Transaction, detail: TransactionDetail, lookups: DetailLookups, fallback: string): string {
  const source =
    t.kind === 'back' && t.backOfId !== null
      ? [detail.transaction, detail.parent, ...detail.backs, ...detail.group, ...detail.cascade].find((r) => r?.id === t.backOfId) ?? t
      : t;
  const category = source.categoryId === null ? undefined : lookups.categories.get(source.categoryId);
  return detail.payeeNames[source.id] ?? category?.name ?? fallback;
}

/** "Bank went down by" and the amount, or for a card "Card owes" the amount "more" (NC-2). Only an account the user tracks is named. */
function effectLine(side: 'from' | 'to', t: Transaction, lookups: DetailLookups): string | null {
  const id = side === 'from' ? t.fromAccountId : t.toAccountId;
  const account = id === null ? undefined : lookups.accounts.get(id);
  if (account === undefined) return null;
  const amount = formatMoneyRow(t.amount, 'none');
  if (account.class === 'owed') return `${account.name} owes ${amount} ${side === 'from' ? 'more' : 'less'}`;
  return `${account.name} went ${side === 'from' ? 'down' : 'up'} by ${amount}`;
}

export function buildDetailModel(detail: TransactionDetail, lookups: DetailLookups): TransactionDetailModel {
  const t = detail.transaction;
  const masked = isMaskedAmount(t, lookups.accounts, lookups.hideAll);
  const category = t.categoryId === null ? undefined : lookups.categories.get(t.categoryId);
  const names = (id: AccountId | null) => accountName(id, t, lookups.accounts);
  const incoming = isIncoming(t);
  const isMove = t.kind === 'move';

  const headline = nameOf(t, detail, lookups, 'Money moved');

  const sign = rowSign(t);
  const amount = masked ? MASKED : formatMoneyDetail(t.amount, sign);

  const effects = masked ? [] : [effectLine('from', t, lookups), effectLine('to', t, lookups)].filter((line): line is string => line !== null);

  const refund = detail.backs.length > 0 ? refundSummary(t.amount, detail.backs) : null;
  const rows: DetailRow[] = [];
  const add = (key: string, value: string) => rows.push({ key, value });
  if (masked) add('Amount', 'Hidden. Turn off private to see it.');
  add('When', formatDate(t.date, lookups.today, { relative: true }) + (t.time === null ? '' : ` at ${formatTime(t.time)}`));
  if (category !== undefined) add('Category', category.name);
  if (detail.payeeNames[t.id] !== undefined) add('Payee', detail.payeeNames[t.id]);
  add(isMove ? 'From' : incoming ? 'Into' : 'Paid from', names(isMove || !incoming ? t.fromAccountId : t.toAccountId));
  if (isMove) add('To', names(t.toAccountId));
  // T-69: a correction is explained by its check (addendum NC3-16 to 19), never by a list of rows. The figures are
  // account balances, so they are hidden whenever the account's balance is (D-05c).
  const check = detail.balanceCheck;
  const checked = check === null || check.undoneAt !== null ? undefined : lookups.accounts.get(check.accountId);
  if (check !== null && checked !== undefined) {
    add('Checked on', formatDate(check.checkedAt.slice(0, 10), lookups.today, { relative: false }));
    const hidden = isMaskedBalance(checked, lookups.hideAll);
    for (const [key, figure] of [['App figure then', check.appBalance], ['You entered', check.userReported]] as const) {
      if (hidden) rows.push({ key, value: MASKED, spoken: MASKED_LABEL });
      else add(key, formatBalance(checked.class, figure).text);
    }
    if (checked.class === 'owed' && t.toAccountId !== null) add('Counts as', 'Not spending or money received');
  }
  if (t.note !== null && t.note !== '') add('Note', t.note);
  // Only a Spent row carries the must-pay and repeats flags.
  if (t.essential !== null) add('Kind', (t.essential ? 'Must-pay' : 'Flexible') + (t.repeating === true ? ' · repeats' : ''));
  // Brief 5.16 (NC5-87, NC5-88): after "Kind".
  if (lookups.bill) {
    const { name, dueDate, manual, commitmentId } = lookups.bill;
    const due = formatDate(dueDate, lookups.today, { relative: false });
    rows.push({ key: 'Bill', value: `${name} · due ${due}${manual ? ' · linked by you' : ''}`, commitmentId });
  }
  if (refund !== null) {
    const refunds = refund.count > 1 ? ` · ${refund.count} refunds` : '';
    add(refund.inFull ? 'Came back in full' : 'Came back in part', `${formatMoneyRow(refund.cameBack, 'none')} of ${formatMoneyRow(t.amount, 'none')}${refunds}`);
    if (!refund.inFull) add('Still counted as spending', formatMoneyRow(refund.stillCounted, 'none'));
  }

  const linkedSource = detail.parent !== null ? [detail.parent] : detail.backs.length > 0 ? detail.backs : detail.group;
  const linked =
    linkedSource.length === 0
      ? null
      : {
          title: detail.parent !== null ? 'This came back from' : detail.backs.length > 0 ? 'Money that came back' : 'Recorded together',
          rows: linkedSource.map((g): LinkedRowModel => {
            const title = nameOf(g, detail, lookups, accountName(g.toAccountId, g, lookups.accounts));
            const hidden = isMaskedAmount(g, lookups.accounts, lookups.hideAll);
            const figure = hidden ? MASKED : formatMoneyRow(g.amount, 'none');
            // The spoken label names the direction like a list row does (doc 19 §4): "the amount, came back, Eating Out".
            return { id: g.id, title, amount: figure, label: `${hidden ? MASKED_LABEL : figure} ${VERB[g.kind]}, ${title}` };
          }),
        };

  return {
    amount,
    amountLabel: masked ? MASKED_LABEL : amount,
    tone: masked ? 'masked' : sign === '+' ? 'pos' : 'out',
    headline,
    effect: effects.length === 0 ? null : effects.join(' and '),
    rows,
    linked,
  };
}

/** The deleted row's money as the confirmation words it: no `.00`, or the mask (D-05c). */
function figureOf(t: Transaction, lookups: DetailLookups): string {
  return isMaskedAmount(t, lookups.accounts, lookups.hideAll) ? MASKED : formatMoneyRow(t.amount, 'none');
}

/** Prototype 2502-2521: what the delete sheet says about a linked record. */
function describeLinked(t: Transaction, detail: TransactionDetail, lookups: DetailLookups): string {
  const figure = figureOf(t, lookups);
  if (t.kind === 'back') return `${figure} that came back on ${formatDate(t.date, lookups.today, { relative: false })}`;
  const what = nameOf(t, detail, lookups, t.kind === 'move' ? `moved to ${accountName(t.toAccountId, t, lookups.accounts)}` : 'transaction');
  return `${figure} · ${what} · ${formatDate(t.date, lookups.today, { relative: true })}`;
}

/** S-08 delete sheet (prototype 2520, PC-6): the row, every linked record, the cost on the button. */
export function buildDeleteConfirm(detail: TransactionDetail, lookups: DetailLookups): DeleteConfirmModel {
  const t = detail.transaction;
  const others = detail.cascade;
  const first = `${figureOf(t, lookups)} · ${nameOf(t, detail, lookups, 'transaction')} · ${formatDate(t.date, lookups.today, { relative: true })}`;
  const also =
    others.length === 0
      ? ''
      : others.length === 1
        ? `\nThis will also delete ${describeLinked(others[0], detail, lookups)}.`
        : `\nThis will also delete:\n${others.map((x) => `· ${describeLinked(x, detail, lookups)}`).join('\n')}`;
  // FX-46, NC5-89a.
  const unpays = lookups.bill
    ? `\nThe ${lookups.bill.name} bill for ${formatDate(lookups.bill.dueDate, lookups.today, { relative: false })} will no longer count this payment.`
    : '';
  return {
    title: 'Delete this?',
    body: `${first}${also}${unpays}\nYour balances will change to match. You can undo straight after.`,
    confirmLabel: others.length === 0 ? 'Delete' : others.length === 1 ? 'Delete both' : `Delete all ${others.length + 1}`,
  };
}

/** The toast after a delete (prototype 2212). */
export function deletedMessage(linkedDeleted: number): string {
  return linkedDeleted === 0 ? 'Deleted' : `Deleted with ${linkedDeleted} linked record${linkedDeleted > 1 ? 's' : ''}`;
}
