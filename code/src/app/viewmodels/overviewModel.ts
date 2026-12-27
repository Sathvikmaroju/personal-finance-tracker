/**
 * The view model of the Overview month view (R-01, brief §5.3): plain strings, drill targets and panel targets for the
 * screen. It does no financial arithmetic (REPORT-ARITH): every figure comes from `ReportService.overview()` and goes
 * through the money and percent formatters. The month view only: no trend and no multi-month chips (G-30, PL4-12).
 */
import type { CategoryRowView, DayView, OverviewReport } from '../../application/reportService';
import { isNegative, isZero, type Money } from '../../domain/money';
import { monthKeyOf, type PeriodRange } from '../../domain/periods';
import type { Category, CategoryId } from '../../domain/entities';
import type { DrillQuery, ExplainId, OverviewTimeline } from '../../domain/reports';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';
import { formatPercent } from '../format/percent';
import { comparisonLine, periodLabel } from './homeModel';
import { NO_PERCENTAGES } from './reportCopy';

export const MONEY_RECEIVED = 'Money received';
export const MONEY_SPENT = 'Money spent';
export const SPENT_UNRECORDED = 'Spent but not recorded';
export const RECEIVED_UNRECORDED = 'Received but not recorded';
const FOUND_BY_CHECK = 'Found by a balance check';

export const EVERY_CATEGORY = 'Every category';
export const CATEGORY_CAPTION = 'Compare categories to see where the money went.';
export const NEGATIVE_NOTE = 'More came back here than was spent in this period.';
export const WHERE_TITLE = 'Where it goes';
export const WHERE_SUB = 'The categories that take the biggest share';
export const SPLIT_SECTION = 'Must-pay and flexible';
export const DAILY_SECTION = 'Daily spending';
export const DAILY_CAPTION = 'See which days cost the most.';
export const EMPTY_TITLE = 'Nothing recorded in this period yet';
export const EMPTY_BODY = 'Add a few expenses and this fills with your own categories, biggest first.';
export const EMPTY_ACTION = 'Record something';
export type DrillTarget = { readonly query: DrillQuery; readonly title: string };

export type OverviewAction =
  | ({ kind: 'drill' } & DrillTarget)
  | { kind: 'panel'; id: PanelId }
  | { kind: 'split'; essential: boolean }
  | { kind: 'category'; categoryId: CategoryId };

/** The panels this screen opens. */
export type PanelId = Extract<ExplainId, 'notRecordedOut' | 'notRecordedIn' | 'kept'>;

export interface OverviewRow {
  title: string;
  sub?: string;
  amount: string;
  tone: 'plain' | 'pos' | 'att';
  strong?: boolean;
  action: OverviewAction;
}

export interface OverviewBar {
  key: string;
  name: string;
  sub: string;
  amountText: string;
  /** The raw figure behind `amountText`: the rows sum to Money spent. Never shown or computed with here. */
  value: Money;
  widthRatio: number;
  hatched: boolean;
  aside?: string;
  note?: string;
  tone: 'strong' | 'soft';
  action: OverviewAction;
}

export interface CalendarDay {
  date: IsoDate;
  /** "16", or "1 Aug" on the first cell and on every 1st. */
  text: string;
  spoken: string;
  /** 0 to 3, the intensity of a day with spending; -1 for no spending (or more back than spent). */
  step: number;
  future: boolean;
  /** The line under the grid once the day is selected. */
  line: string;
  /** Set when the day's figure is not zero: what the line opens (ND4-6). */
  open: DrillTarget | null;
  /** The table row (C-13). */
  label: string;
  amount: string;
}

export interface CalendarModel {
  periodText: string;
  total: string;
  /** Empty cells before the first day; the week starts on Monday. */
  lead: number;
  days: CalendarDay[];
}

export interface OverviewModel {
  /** The key of the month on screen, for the panel and the child pages ('this' would move with the date). */
  monthKey: string;
  periodStart: IsoDate;
  periodText: string;
  today: IsoDate;
  hero: { label: string; value: string; note: string | null };
  revised: boolean;
  summaryTitle: string;
  summary: OverviewRow[];
  /** No spending rows in the period (prototype 3357). */
  emptyBanner: boolean;
  /** Null with no bar. */
  categories: { aside?: string; noShares: string | null; bars: OverviewBar[] } | null;
  /** The must-pay rows; null with no bar. */
  split: OverviewRow[] | null;
  calendar: CalendarModel;
  /** What the explanation sheet shows as total and percent: the figure's own, never a sum of its lines. */
  panels: Record<PanelId, { total: Money | null; percent: number | null }>;
}

export interface OverviewInput {
  report: OverviewReport;
  categories: readonly Category[];
  today: IsoDate;
  /** G-30 seam: the month view is the only timeline. */
  timeline: OverviewTimeline;
}

/** `formatMoneyRow(x, 'none')` drops the minus of a negative figure, so the sign is passed (MT4-3). */
export const figure = (value: Money): string => formatMoneyRow(value, isNegative(value) ? '−' : 'none');

/** "+" above zero, "−" below, none at zero (prototype 3347). */
const kept = (value: Money): string => formatMoneyRow(value, isNegative(value) ? '−' : '+');

/** "Aug 2026", or the range when the month starts on another day (D-15). */
export const periodTextOf = (period: PeriodRange, today: IsoDate): string =>
  period.start.endsWith('-01')
    ? periodLabel(period.start, 1)
    : `${formatDate(period.start, today, { relative: false })} – ${formatDate(period.end, today, { relative: false })}`;

function heroNote(report: OverviewReport, noRows: boolean, periodText: string): string | null {
  if (noRows) return 'Nothing recorded in this period yet.';
  if (!report.isCurrent) return `Across ${periodText}.`;
  return report.comparison === null ? null : comparisonLine(report.comparison);
}

function keptSub(report: OverviewReport): string {
  const pct = report.keptPct.value;
  if (pct === null) return 'No income recorded';
  const text = `${formatPercent(pct.percent, { nonZero: !isZero(pct.numerator) })} of what came in`;
  return isNegative(report.spent.value!) ? `${text} — money came back, so spending is lower than what you paid out` : text;
}

const drill = (query: DrillQuery, title: string): OverviewAction => ({ kind: 'drill', query, title });
const panel = (id: PanelId): OverviewAction => ({ kind: 'panel', id });

function summaryRows(report: OverviewReport): OverviewRow[] {
  const keptValue = report.kept.value!;
  const rows: OverviewRow[] = [
    { title: MONEY_RECEIVED, amount: figure(report.received.value!), tone: 'pos', action: drill(report.received.drillQuery!, MONEY_RECEIVED) },
    { title: MONEY_SPENT, amount: figure(report.spent.value!), tone: 'plain', action: drill(report.spent.drillQuery!, MONEY_SPENT) },
    { title: 'Kept', sub: keptSub(report), amount: kept(keptValue), tone: isNegative(keptValue) ? 'att' : 'pos', action: panel('kept') },
  ];
  const out = report.notRecordedOut.value!;
  if (!isZero(out)) rows.push({ title: SPENT_UNRECORDED, sub: FOUND_BY_CHECK, amount: figure(out), tone: 'att', action: panel('notRecordedOut') });
  const into = report.notRecordedIn.value!;
  if (!isZero(into)) rows.push({ title: RECEIVED_UNRECORDED, sub: FOUND_BY_CHECK, amount: figure(into), tone: 'pos', action: panel('notRecordedIn') });
  return rows;
}

function categoryBar(row: CategoryRowView, name: string): OverviewBar {
  const value = row.amount.value!;
  const share = row.share === null ? '' : `${formatPercent(row.share, { nonZero: !isZero(value) })} of spending`;
  return {
    key: row.categoryId,
    name,
    sub: share,
    amountText: figure(value),
    value,
    widthRatio: row.widthRatio,
    hatched: false,
    aside: row.mustPay ? 'Must-pay' : 'Flexible',
    ...(isNegative(value) ? { note: NEGATIVE_NOTE } : {}),
    tone: row.mustPay ? 'strong' : 'soft',
    action: { kind: 'category', categoryId: row.categoryId },
  };
}

/** The category rows, then "Not recorded" (last, hatched, in neither group: PC4-14). Where it goes shares it. */
export function barsOf(
  report: Pick<OverviewReport, 'categories' | 'notRecordedOut' | 'notRecordedWidthRatio'>,
  categories: readonly Category[],
): OverviewBar[] {
  const names = new Map(categories.map((c) => [c.id, c.name] as const));
  const bars = report.categories.map((row) => categoryBar(row, names.get(row.categoryId) ?? 'Category'));
  const unrecorded = report.notRecordedOut.value!;
  if (!isZero(unrecorded)) {
    bars.push({
      key: 'notRecorded',
      name: 'Not recorded',
      sub: 'Spending found by a balance check',
      amountText: figure(unrecorded),
      value: unrecorded,
      widthRatio: report.notRecordedWidthRatio,
      hatched: true,
      tone: 'strong',
      action: panel('notRecordedOut'),
    });
  }
  return bars;
}

/** The must-pay rows, which Where it goes shows too. */
export function splitRows(report: Pick<OverviewReport, 'mustPay' | 'flexible' | 'notRecordedOut' | 'spent'>): OverviewRow[] {
  const rows: OverviewRow[] = [
    {
      title: 'Must-pay',
      sub: 'Rent, food, bills, health',
      amount: figure(report.mustPay.value!),
      tone: 'plain',
      action: { kind: 'split', essential: true },
    },
    {
      title: 'Flexible',
      sub: 'Everything you choose month to month',
      amount: figure(report.flexible.value!),
      tone: 'plain',
      action: { kind: 'split', essential: false },
    },
  ];
  const fixes = report.notRecordedOut.value!;
  if (!isZero(fixes)) {
    rows.push({
      title: 'Balance fixes',
      sub: 'Spent but not recorded, found by a balance check',
      amount: figure(fixes),
      tone: 'plain',
      action: panel('notRecordedOut'),
    });
  }
  rows.push({
    title: MONEY_SPENT,
    sub: 'These lines add up to it',
    amount: figure(report.spent.value!),
    tone: 'plain',
    strong: true,
    action: drill(report.spent.drillQuery!, MONEY_SPENT),
  });
  return rows;
}

/** Monday 0 to Sunday 6. Calendar maths only. */
function weekday(date: IsoDate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

function calendarDay(day: DayView, index: number, today: IsoDate): CalendarDay {
  const { date } = day;
  const value = day.spent.value!;
  const dayMonth = formatDate(date, date, { relative: false });
  const label = formatDate(date, today, { relative: false });
  const future = date > today;
  const nothing = isZero(value);
  const what = nothing ? 'nothing spent' : `${figure(value)} spent`;
  return {
    date,
    text: index === 0 || date.endsWith('-01') ? dayMonth : String(Number(date.slice(8))),
    spoken: `${label}, ${future ? 'not yet' : what}`,
    // Four steps of the month's largest day, from the domain's width ratio (not money).
    step: future || day.widthRatio <= 0 ? -1 : Math.max(0, Math.min(3, Math.floor(day.widthRatio * 4 - 1e-9))),
    future,
    line: `${label}: ${what}`,
    open: future || nothing ? null : { query: day.spent.drillQuery!, title: label },
    label,
    amount: figure(value),
  };
}

export function buildOverviewModel({ report, categories, today }: OverviewInput): OverviewModel {
  const periodText = periodTextOf(report.period, today);
  // A period with money-out fixes only still has spending rows: its state is then 'noCategorised'.
  const noRows = report.sharesState.kind === 'insufficient' && report.sharesState.reason === 'noSpending';
  const bars = barsOf(report, categories);
  const noShares = report.sharesState.kind === 'insufficient' && report.sharesState.reason === 'noCategorised';
  return {
    monthKey: monthKeyOf(report.period),
    periodStart: report.period.start,
    periodText,
    today,
    hero: {
      label: `${report.isCurrent ? 'Spent so far in' : 'Spent in'} ${periodText}`,
      value: figure(report.spent.value!),
      note: heroNote(report, noRows, periodText),
    },
    revised: report.revised,
    summaryTitle: report.isCurrent ? 'The month so far' : periodText,
    summary: summaryRows(report),
    emptyBanner: noRows,
    categories:
      bars.length === 0
        ? null
        : { ...(report.isCurrent ? { aside: `to day ${report.day}` } : {}), noShares: noShares ? NO_PERCENTAGES : null, bars },
    split: bars.length === 0 ? null : splitRows(report),
    calendar: {
      periodText,
      total: figure(report.spent.value!),
      lead: weekday(report.period.start),
      days: report.daily.map((d, i) => calendarDay(d, i, today)),
    },
    panels: {
      notRecordedOut: { total: report.notRecordedOut.value, percent: null },
      notRecordedIn: { total: report.notRecordedIn.value, percent: null },
      kept: { total: report.kept.value, percent: report.keptPct.value?.percent ?? null },
    },
  };
}
