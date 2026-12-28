/**
 * The view model of the Plan hub (S-22, Phase 5 Task 19): plain strings and flags for the screen. It does no financial
 * arithmetic: every figure comes from `plan.plan()` and goes through the money formatter. Bill, limit and summary
 * amounts are unsigned expected figures; a negative figure keeps its minus (brief phase-5 §2). Copy: brief §5.3.
 */
import type { CommitmentSummary } from '../../application/commitmentService';
import type { PlanReport } from '../../application/planService';
import type { Account, AccountId, Category, CommitmentId } from '../../domain/entities';
import { isMaskedBalance } from '../../domain/masking';
import { isNegative, isZero, type Money } from '../../domain/money';
import { daysInRange } from '../../domain/periods';
import type { OccurrenceView } from '../../domain/planning';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';
import { overdueTarget, type OverdueTarget } from './commitmentsModel';
import { figure } from './overviewModel';

const UNKNOWN_BILLS = 'I don’t know your bills yet — add them for a better picture';

export interface PlanInput {
  report: PlanReport;
  bills: readonly CommitmentSummary[];
  /** Archived accounts too: a bill may still name one. */
  accounts: readonly Account[];
  categories: readonly Category[];
  hideAll: boolean;
  today: IsoDate;
}

export interface OverdueRowModel extends OverdueTarget {
  key: string;
  dueDate: IsoDate;
  /** "Overdue · was due {d Mon}" (in the attention colour) or "Due now · {d Mon}". */
  sub: string;
  overdue: boolean;
  /** A card-paid date says how to clear it. */
  note?: string;
  amount: string;
}

export interface LimitBarModel {
  key: string;
  name: string;
  amountText: string;
  sub: string;
  fill: number;
  markerAt: number | null;
  over: boolean;
  label: string;
}

export interface PlanModel {
  /** Both null with no account (FX-28). */
  hero: { label: string; value: string; negative: boolean; note: string; spoken: string } | null;
  maths: {
    available: string;
    billsKnown: boolean;
    billsSub: string;
    billsAmount: string;
    buffer: string;
    left: string;
    /** Said in place of the row's words and figure: an estimate, "about" or "short by" (brief §2). */
    leftSpoken: string;
    leftNegative: boolean;
  } | null;
  overdue: { title: 'Overdue' | 'Due now'; rows: OverdueRowModel[] } | null;
  bills: {
    aside?: string;
    /** Null with no bill at all. */
    row: { title: string; sub: string } | null;
    hasMonthly: boolean;
    setAside: { title: string; sub: string } | null;
  };
  limits: { aside?: string; bars: LimitBarModel[] };
  /** Card accounts whose due line is masked (D-05c, OQ5-1). */
  maskedCards: ReadonlySet<string>;
}

const money = (value: Money) => formatMoneyRow(value, 'none');

export function buildPlanModel({ report, bills, accounts, categories, hideAll, today }: PlanInput): PlanModel {
  const day = (date: IsoDate) => formatDate(date, today, { relative: false });
  const accountsById = new Map<AccountId, Account>(accounts.map((a) => [a.id, a]));
  const byId = new Map(bills.map((b) => [b.commitment.id, b]));
  const nameOf = (id: CommitmentId) => report.names.get(id) ?? '';
  const billsKnown = report.billsKnown;

  function overdueRow(o: OccurrenceView): OverdueRowModel {
    const summary = byId.get(o.commitmentId)!;
    const dueNow = o.status === 'dueNow';
    const cardName = () => accountsById.get(summary.commitment.accountId!)?.name ?? '';
    return {
      ...overdueTarget(summary, o, { accounts: accountsById, today, periodStart: report.period.start }),
      key: `${o.commitmentId}|${o.dueDate}`,
      dueDate: o.dueDate,
      sub: dueNow ? `Due now · ${day(o.dueDate)}` : `Overdue · was due ${day(o.dueDate)}`,
      overdue: !dueNow,
      ...(o.cardPaid ? { note: `You pay this by card. Record it to add it to what ${cardName()} owes` } : {}),
      amount: money(o.expected),
    };
  }

  const rows = report.overdue.map(overdueRow);
  const overdue =
    rows.length === 0 ? null : { title: rows.some((r) => r.overdue) ? ('Overdue' as const) : ('Due now' as const), rows };

  let hero: PlanModel['hero'] = null;
  let maths: PlanModel['maths'] = null;
  const left = report.leftToSpend.value;
  if (left !== null) {
    const promised = report.promised.value;
    const negative = isNegative(left);
    const value = figure(left);
    const note =
      promised === null
        ? UNKNOWN_BILLS
        : isZero(report.buffer)
          ? `After ${money(promised)} of bills still to come.`
          : `After ${money(promised)} of bills still to come and a ${money(report.buffer)} buffer you asked me to keep back.`;
    hero = {
      label: 'Left to spend this month · estimate',
      value,
      negative,
      note,
      spoken: `Left to spend this month, ${negative ? 'short by about' : 'about'} ${money(left)}, an estimate. ${note}`,
    };

    const count = report.promisedItems.length;
    const older = report.promisedItems.some((i) => i.dueDate < report.period.start);
    maths = {
      available: figure(report.summary.available),
      billsKnown,
      billsSub: !billsKnown
        ? UNKNOWN_BILLS
        : count === 0
          ? 'An estimate — nothing left to pay this month'
          : older
            ? `An estimate — ${count} still to pay, including overdue, at the amounts you gave me`
            : `An estimate — ${count} left this month, at the amounts you gave me`,
      billsAmount: promised === null ? '—' : formatMoneyRow(promised, '−'),
      buffer: formatMoneyRow(report.buffer, '−'),
      left: value,
      leftSpoken: `Left to spend, ${negative ? 'short by about' : 'about'} ${money(left)}, an estimate`,
      leftNegative: negative,
    };
  }

  /** P2-10: the first of these that applies. */
  function billsTitle(): string {
    const { active, monthlyLoad, overdueCount, next } = report.bills;
    if (active === 0) return 'All your bills are turned off';
    const lead = `${money(monthlyLoad)} a month`;
    if (overdueCount > 1) return `${lead}, ${overdueCount} bills overdue`;
    if (overdueCount === 1) return `${lead}, overdue: ${nameOf(report.overdue.find((o) => o.status === 'overdue')!.commitmentId)}`;
    const due = report.overdue.find((o) => o.status === 'dueNow');
    if (due !== undefined) return `${lead}, ${nameOf(due.commitmentId)} is due now`;
    if (next === null) return `${lead}, nothing coming up`;
    const days = daysInRange({ start: today, end: next.dueDate }) - 1;
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
    return `${lead}, next: ${next.name} ${when}`;
  }

  const categoryNames = new Map<string, string>(categories.map((c) => [c.id, c.name]));
  const bars = report.limits.map((l): LimitBarModel => {
    const name = categoryNames.get(l.categoryId) ?? '';
    const spent = figure(l.spent);
    const limit = money(l.limit);
    const pace = l.over ? '' : l.pace === 'ahead' ? ', Ahead of pace' : l.pace === 'on' ? ', On pace' : '';
    return {
      key: l.limitId,
      name,
      amountText: spent,
      // The formatter drops the sign, so an over amount reads as its size.
      sub: l.over ? `${money(l.remaining)} over ${limit}` : `${money(l.remaining)} left of ${limit}`,
      fill: l.fill,
      markerAt: l.markerAt,
      over: l.over,
      label: `${name}, ${spent} of ${limit}, ${l.percent} per cent${pace}`,
    };
  });
  const ahead = report.limits.filter((l) => l.pace === 'ahead').length;

  const hasBills = bills.length > 0;
  const { active } = report.bills;
  return {
    hero,
    maths,
    overdue,
    bills: {
      aside: active > 0 ? `${active} set up` : undefined,
      row: hasBills ? { title: billsTitle(), sub: 'View, add or edit what repeats regularly' } : null,
      hasMonthly: active > 0,
      setAside:
        report.setAside.items.length === 0
          ? null
          : { title: `Set aside about ${money(report.setAside.total)} a month`, sub: 'For quarterly and yearly bills' },
    },
    limits: {
      aside:
        bars.length === 0 ? undefined : report.limitsOver > 0 ? `${report.limitsOver} over` : ahead > 0 ? `${ahead} ahead of pace` : 'all on track',
      bars,
    },
    maskedCards: new Set(accounts.filter((a) => a.subtype === 'card' && isMaskedBalance(a, hideAll)).map((a) => a.id)),
  };
}
