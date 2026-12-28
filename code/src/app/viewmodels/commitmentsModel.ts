/**
 * The view model of the Regular bills list (S-23, brief §5.5) and of the overdue sheet it opens (§5.8): plain strings
 * only. It does no financial arithmetic (REPORT-ARITH); statuses come from `CommitmentService.list()`.
 */
import type { CommitmentSummary } from '../../application/commitmentService';
import type { TransactionDetail } from '../../application/transactionQueryService';
import { SYSTEM_IDS, type Account, type AccountId, type Category, type CategoryId, type CommitmentId } from '../../domain/entities';
import { refundSummary } from '../../domain/linked';
import type { Money } from '../../domain/money';
import { periodRange } from '../../domain/periods';
import type { Cadence, OccurrenceView } from '../../domain/planning';
import type { IsoDate } from '../../domain/time';
import type { OverdueOccurrence } from '../components/OverdueSheet';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';
import type { AddPreset } from './addSheetModel';
import { buildRowModel, type RowContext, type TransactionRowModel } from './transactionListModel';

export const BILLS_SECTION = 'Every regular bill';
export const BILLS_NOTE =
  'Bills are a memory aid. The app matches them to transactions you record — it never creates a payment on your behalf.';
export const BILLS_EMPTY = 'Add your regular bills so I can tell you what’s coming.';
export const ADD_BILL = 'Add a regular bill';
export const CHOOSE_ACTION = 'Choose what to do';

export const CADENCE: Readonly<Record<Cadence, string>> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Yearly' };

/** What the overdue sheet and its writes need about one open date. */
export interface OverdueTarget {
  commitmentId: CommitmentId;
  name: string;
  title: string;
  occurrence: OverdueOccurrence;
  /** "Record it now": the add sheet with this bill preset. */
  preset: AddPreset;
}

export interface BillRow {
  id: CommitmentId;
  name: string;
  sub: string;
  amount: string;
  overdue: boolean;
  /** Set on an overdue or due-now row. */
  action: OverdueTarget | null;
}

export interface BillsInput {
  bills: readonly CommitmentSummary[];
  accounts: ReadonlyMap<AccountId, Account>;
  categories: ReadonlyMap<CategoryId, Category>;
  today: IsoDate;
  monthStartDay: number;
}

const accountName = (id: AccountId | null, accounts: ReadonlyMap<AccountId, Account>) =>
  id === SYSTEM_IDS.outside ? 'Somewhere else' : ((id === null ? undefined : accounts.get(id))?.name ?? '');

/** The status of this period's date; an older overdue date wins. A settled date (nothing paid) has no suffix. */
function status({ commitment, current, overdue }: CommitmentSummary, today: IsoDate): string | null {
  if (!commitment.isActive) return 'Off';
  if (overdue.length > 0) return 'overdue';
  if (current === null) return null;
  switch (current.status) {
    case 'matched':
      return current.transactionId === null ? null : 'paid';
    case 'upcoming':
      return `due ${formatDate(current.dueDate, today, { relative: false })}`;
    case 'dueNow':
      return 'due now';
    default:
      return current.status;
  }
}

/** The Plan hub, this list and the bill screen build every overdue sheet and its add-sheet preset with this. */
export function overdueTarget(
  summary: CommitmentSummary,
  date: OccurrenceView,
  { accounts, today, periodStart }: Pick<BillsInput, 'accounts' | 'today'> & { periodStart: IsoDate },
): OverdueTarget {
  const { commitment: c, payeeName } = summary;
  const dueNow = date.status === 'dueNow';
  const shared = { dueDate: date.dueDate, beforeThisPeriod: date.dueDate < periodStart, dueNow };
  const bill = { commitmentId: c.id, dueDate: date.dueDate, name: c.name, alreadyPaid: false };
  // A field the bill does not have is left out of the preset.
  const fromId = c.accountId === null ? {} : { fromId: c.accountId };
  return {
    commitmentId: c.id,
    name: c.name,
    title: dueNow ? `${c.name} · due now` : `${c.name} · was due ${formatDate(date.dueDate, today, { relative: false })}`,
    occurrence:
      c.kind === 'move'
        ? { ...shared, kind: 'move', toAccountName: accountName(c.toAccountId, accounts) }
        : { ...shared, kind: 'out', hasPayee: c.payeeId !== null },
    preset:
      c.kind === 'move'
        ? { chip: 'Moved', amount: date.expected, ...fromId, ...(c.toAccountId === null ? {} : { toId: c.toAccountId }), bill }
        : {
            chip: 'Spent',
            amount: date.expected,
            ...(c.categoryId === null ? {} : { categoryId: c.categoryId }),
            ...fromId,
            ...(payeeName === null ? {} : { payeeName }),
            bill,
          },
  };
}

/** A payment drawn as a transaction row: a link candidate, or a matched payment of the bill screen. */
export function buildPaymentRow(
  detail: TransactionDetail,
  ctx: Pick<RowContext, 'accounts' | 'categories' | 'hideAll' | 'showNotes' | 'today'>,
): TransactionRowModel {
  const row = detail.transaction;
  return buildRowModel(row, {
    ...ctx,
    payeeNames: detail.payeeNames,
    parentOf: {},
    // `getDetail` already holds the row's backs, so the "Came back" badge costs no read.
    refunds: row.kind === 'out' && detail.backs.length > 0 ? { [row.id]: refundSummary(row.amount, detail.backs) } : {},
  });
}

const figure = (amount: Money) => formatMoneyRow(amount, 'none');

/** The rows keep the service's order: bills that are on first, then by name (ND5-14). */
export function buildBillRows(input: BillsInput): BillRow[] {
  const periodStart = periodRange('this', input.today, input.monthStartDay).start;
  return input.bills.map((summary) => {
    const { commitment: c, current, overdue, payeeName } = summary;
    const who =
      c.kind === 'move'
        ? `moves to ${accountName(c.toAccountId, input.accounts)}`
        : (payeeName ?? (c.categoryId === null ? '' : (input.categories.get(c.categoryId)?.name ?? '')));
    const open = overdue[0] ?? (current?.status === 'dueNow' ? current : undefined);
    return {
      id: c.id,
      name: c.name,
      sub: [CADENCE[c.cadence], who, status(summary, input.today)].filter(Boolean).join(' · '),
      amount: figure(c.expected),
      overdue: c.isActive && overdue.length > 0,
      action: c.isActive && open !== undefined ? overdueTarget(summary, open, { ...input, periodStart }) : null,
    };
  });
}
