/**
 * The view model of the bill screen (S-24 detail, brief phase-5 §5.7 to §5.9): plain strings, flags and the add-sheet
 * presets. It does no financial arithmetic (REPORT-ARITH): statuses, history changes and the set-aside figure come
 * from `CommitmentService.detail()`, the rest from `domain/commitments`.
 */
import type { CommitmentDetail } from '../../application/commitmentService';
import type { TransactionDetail } from '../../application/transactionQueryService';
import { SYSTEM_IDS, type Account, type AccountId, type TransactionId } from '../../domain/entities';
import { presetAmounts, priceChange, yearlyAmount } from '../../domain/commitments/amounts';
import { isZero, paise, type Money } from '../../domain/money';
import { periodRange } from '../../domain/periods';
import { PRICE_CHANGE_MIN_PAISE, PRICE_CHANGE_MIN_PCT, type Cadence, type OccurrenceView } from '../../domain/planning';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow, MASKED, MASKED_LABEL } from '../format/money';
import type { AddPreset } from './addSheetModel';
import { buildPaymentRow, overdueTarget, type OverdueTarget } from './commitmentsModel';
import type { RowContext } from './transactionListModel';

/** Prototype 4168: the matched payments shown. */
export const MATCHED_SHOWN = 6;

const CADENCE: Readonly<Record<Cadence, string>> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Yearly' };

const money = (amount: Money) => formatMoneyRow(amount, 'none');

/** NC5-79 (G-46), with the two thresholds the domain uses. */
export const AMOUNT_BODY = `A price change is recorded when the amount moves by at least ${PRICE_CHANGE_MIN_PCT}% and at least ${money(paise(PRICE_CHANGE_MIN_PAISE))}. Unpaid bills from earlier months keep their old amount.`;

/** One date still to clear, with what its overdue sheet needs. */
export interface BillOverdueLine extends OverdueTarget {
  dueDate: IsoDate;
  /** "Overdue · was due {d Mon}" (in the attention colour) or "Due now · {d Mon}". */
  text: string;
  overdue: boolean;
  /** A card-paid date says how to clear it. */
  note?: string;
  amount: string;
}

export interface BillHistoryRow {
  key: string;
  amount: string;
  sub: string;
}

export interface BillPaymentRow {
  id: TransactionId;
  date: string;
  sub: string;
  amount: string;
  amountLabel?: string;
}

export interface BillModel {
  name: string;
  value: string;
  note: string;
  overdue: BillOverdueLine[];
  setAside: string | null;
  /** Newest first; null with fewer than two records (a changed cadence starts again, BD-75). */
  history: { rows: BillHistoryRow[]; yearSub?: string; yearAmount: string } | null;
  cadence: string;
  active: boolean;
  amountOptions: { amount: Money; label: string; current: boolean }[];
  matched: BillPaymentRow[];
  /** "Record this payment now"; null when the bill is off. */
  record: AddPreset | null;
}

export interface BillInput {
  detail: CommitmentDetail;
  /** Archived accounts too: a bill may still name one. */
  accounts: ReadonlyMap<AccountId, Account>;
  /** The newest matched payments, newest first, with their transaction. */
  payments: readonly { date: OccurrenceView; transaction: TransactionDetail }[];
  /** What a matched payment's row needs. */
  rowContext: Pick<RowContext, 'accounts' | 'categories' | 'hideAll' | 'showNotes' | 'today'>;
  today: IsoDate;
  monthStartDay: number;
}

export function buildBillModel({ detail, accounts, payments, rowContext, today, monthStartDay }: BillInput): BillModel {
  const { commitment: c, current, next } = detail;
  const day = (date: IsoDate) => formatDate(date, today, { relative: false });
  const nameOf = (id: AccountId | null) =>
    id === SYSTEM_IDS.outside ? 'Somewhere else' : id === null ? '' : (accounts.get(id)?.name ?? '');
  const periodStart = periodRange('this', today, monthStartDay).start;
  const targetOf = (date: OccurrenceView) => overdueTarget(detail, date, { accounts, today, periodStart });

  /** P0-11: a settled date (matched with no transaction) reads as paid, or it would save unlinked with no warning. */
  function recordPreset(date: OccurrenceView): AddPreset {
    const { preset } = targetOf(date);
    return {
      ...preset,
      bill: {
        ...preset.bill!,
        alreadyPaid: date.status === 'matched',
        ...(date.status === 'skipped' ? { skipped: true } : {}),
      },
    };
  }

  // Due now is a first date that has passed (PL5-3); it is this period's date, so it is never in `overdue`.
  const open = [...detail.overdue, ...(current?.status === 'dueNow' ? [current] : [])].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate),
  );

  const overdue = open.map((o): BillOverdueLine => {
    const dueNow = o.status === 'dueNow';
    return {
      ...targetOf(o),
      dueDate: o.dueDate,
      text: dueNow ? `Due now · ${day(o.dueDate)}` : `Overdue · was due ${day(o.dueDate)}`,
      overdue: !dueNow,
      ...(o.cardPaid ? { note: `You pay this by card. Record it to add it to what ${nameOf(c.accountId)} owes` } : {}),
      amount: money(o.expected),
    };
  });

  // Brief §5.7: "next due" for a quarterly or yearly bill, the day for a monthly one; an off bill names no date.
  const due = !c.isActive
    ? null
    : c.cadence === 'monthly'
      ? `due on day ${Number(c.anchor.slice(8))}`
      : next === null
        ? null
        : `next due ${day(next.dueDate)}`;
  const note = [
    CADENCE[c.cadence],
    due,
    c.kind === 'move' ? `moves to ${nameOf(c.toAccountId)}` : null,
    c.accountId === null ? null : `paid from ${nameOf(c.accountId)}`,
  ]
    .filter((part) => part !== null)
    .join(', ');

  const setAside =
    c.isActive && detail.setAside !== null && next !== null
      ? `${money(c.expected)} due ${day(next.dueDate)} — about ${money(detail.setAside.perMonth)} a month`
      : null;

  let history: BillModel['history'] = null;
  if (detail.history.length > 1) {
    // The year row is about the current amount, which may have moved by too little to be recorded (BD-74).
    const previous = detail.history[1]!.amount;
    const year = c.expected === previous ? null : priceChange(previous, c.expected, c.cadence);
    const oldest = detail.history.length - 1;
    history = {
      rows: detail.history.map((h, i) => ({
        key: String(i),
        amount: money(h.amount),
        sub:
          i === oldest
            ? 'Before that'
            : i === 0
              ? `Since ${day(h.since)} · went ${h.change!.direction}`
              : `Since ${day(h.since)}`,
      })),
      ...(year === null ? {} : { yearSub: `${money(year.perYear)} ${year.direction === 'up' ? 'more' : 'less'} a year than before` }),
      yearAmount: money(yearlyAmount(c.expected, c.cadence)),
    };
  }

  const { up, down } = presetAmounts(c.expected);
  // A tiny amount rounds a preset to the current one or to zero: neither is offered twice.
  const amountOptions = [...new Set([c.expected, up, down])]
    .filter((amount) => !isZero(amount))
    .map((amount) => ({ amount, label: money(amount), current: amount === c.expected }));

  const matched = payments.map(({ date, transaction }): BillPaymentRow => {
    const row = buildPaymentRow(transaction, rowContext);
    return {
      id: row.id,
      date: day(transaction.transaction.date),
      sub: date.manual ? `${row.title} · Linked by you` : row.title,
      amount: row.amount,
      ...(row.amount === MASKED ? { amountLabel: MASKED_LABEL } : {}),
    };
  });

  // OQ5-6: the oldest overdue or due-now date; else this period's; else the next one still open.
  const recordDate = open[0] ?? current ?? next;

  return {
    name: c.name,
    value: money(c.expected),
    note: c.isActive ? `${note}.` : `${note}. Turned off.`,
    overdue,
    setAside,
    history,
    cadence: CADENCE[c.cadence],
    active: c.isActive,
    amountOptions,
    matched,
    record: c.isActive && recordDate !== null ? recordPreset(recordDate) : null,
  };
}
