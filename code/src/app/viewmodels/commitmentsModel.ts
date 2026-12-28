/**
 * The view model of the Regular bills list (S-23, brief §5.5) and of the overdue sheet it opens (§5.8): plain strings
 * only. It does no financial arithmetic (REPORT-ARITH); statuses come from `CommitmentService.list()`.
 */
import type { CommitmentSummary } from '../../application/commitmentService';
import { SYSTEM_IDS, type Account, type AccountId, type Category, type CategoryId, type CommitmentId } from '../../domain/entities';
import type { Money } from '../../domain/money';
import { periodRange } from '../../domain/periods';
import type { Cadence, OccurrenceView } from '../../domain/planning';
import type { IsoDate } from '../../domain/time';
import type { OverdueOccurrence } from '../components/OverdueSheet';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';
import type { AddPreset } from './addSheetModel';

export const BILLS_SECTION = 'Every regular bill';
export const BILLS_NOTE =
  'Bills are a memory aid. The app matches them to transactions you record — it never creates a payment on your behalf.';
export const BILLS_EMPTY = 'Add your regular bills so I can tell you what’s coming.';
export const ADD_BILL = 'Add a regular bill';
export const CHOOSE_ACTION = 'Choose what to do';

const CADENCE: Readonly<Record<Cadence, string>> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Yearly' };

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

function target(summary: CommitmentSummary, date: OccurrenceView, input: BillsInput): OverdueTarget {
  const { commitment: c, payeeName } = summary;
  const dueNow = date.status === 'dueNow';
  const shared = {
    dueDate: date.dueDate,
    beforeThisPeriod: date.dueDate < periodRange('this', input.today, input.monthStartDay).start,
    dueNow,
  };
  const bill = { commitmentId: c.id, dueDate: date.dueDate, name: c.name, alreadyPaid: false };
  const fromId = c.accountId ?? undefined;
  return {
    commitmentId: c.id,
    name: c.name,
    title: dueNow ? `${c.name} · due now` : `${c.name} · was due ${formatDate(date.dueDate, input.today, { relative: false })}`,
    occurrence:
      c.kind === 'move'
        ? { ...shared, kind: 'move', toAccountName: accountName(c.toAccountId, input.accounts) }
        : { ...shared, kind: 'out', hasPayee: c.payeeId !== null },
    preset:
      c.kind === 'move'
        ? { chip: 'Moved', amount: date.expected, fromId, toId: c.toAccountId ?? undefined, bill }
        : {
            chip: 'Spent',
            amount: date.expected,
            categoryId: c.categoryId ?? undefined,
            fromId,
            payeeName: payeeName ?? undefined,
            bill,
          },
  };
}

const figure = (amount: Money) => formatMoneyRow(amount, 'none');

/** The rows keep the service's order: bills that are on first, then by name (ND5-14). */
export function buildBillRows(input: BillsInput): BillRow[] {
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
      action: c.isActive && open !== undefined ? target(summary, open, input) : null,
    };
  });
}
