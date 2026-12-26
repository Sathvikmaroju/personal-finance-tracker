/**
 * Qualifying months and the day-aligned comparison with last month (doc 07 §2-§4, INV-17, FX-34, PL4-4, EX-10;
 * prototype `baselineSpend`, `windowEnd`, `qualMonths`, `compareLine`). Pure domain code.
 */
import { addDays, summarize } from '../listing';
import { ZERO_MONEY, addMoney, paise, subtractMoney, type Money } from '../money';
import { completeMonthsBefore, periodRange, type PeriodRange } from '../periods';
import type { ReportRow } from '../reports';
import type { IsoDate } from '../time';

/** Complete qualifying months before a typical month exists (P1-30, prototype line 986). */
export const BASELINE_MONTHS = 3;

/** The comparison with last month starts one month before typical does. */
const lastMonthFrom = (baselineMonths: number) => baselineMonths - 1;
export const LAST_MONTH_FROM = lastMonthFrom(BASELINE_MONTHS);

/** The complete months looked at for qualifying months, newest first (prototype `qualMonths`: `monthKeys(6, false)`, 1593). */
export const QUALIFYING_WINDOW_MONTHS = 6;

const MIN_ENTRIES = 10;
const MAX_DRIFT_PERCENT = 15;

export interface MonthQuality {
  /** Rows of the month other than `start`. */
  readonly entries: number;
  /** M-04 of the month, corrections included. */
  readonly spent: Money;
  /** Every correction of the month, owed-less included. */
  readonly correctionTotal: Money;
}

/** A month with no spending is not a picture of behaviour, so it never qualifies (doc 07 §2). */
export function isQualifyingMonth(q: MonthQuality): boolean {
  return (
    q.entries >= MIN_ENTRIES &&
    q.spent > 0 &&
    paise(q.correctionTotal * 100) <= paise(q.spent * MAX_DRIFT_PERCENT)
  );
}

/** Every correction of the rows, from, to and owed-less (doc 04 §5 note; prototype 1597, 1845). */
export function correctionTotal(rows: readonly ReportRow[]): Money {
  let total = ZERO_MONEY;
  for (const row of rows) if (row.kind === 'correction') total = addMoney(total, row.amount);
  return total;
}

/**
 * The quality of one month from its rows (prototype `qualMonths`, 1592-1601). `spent` is the same M-04 as the
 * report's Spent, so an owed-less correction is not in it; it is in `correctionTotal`, the drift (doc 04 §5).
 */
export function monthQuality(rows: readonly ReportRow[]): MonthQuality {
  const { count, spent } = summarize(rows, []);
  return { entries: count, spent, correctionTotal: correctionTotal(rows) };
}

/** How many of the months qualify. */
export function countQualifying(months: readonly MonthQuality[]): number {
  return months.filter(isQualifyingMonth).length;
}

/** Money out less money back inside the dates. Corrections are left out on both sides (D-19a). */
export function baselineSpend(rows: readonly ReportRow[], start: IsoDate, end: IsoDate): Money {
  let total = ZERO_MONEY;
  for (const row of rows) {
    if (row.date < start || row.date > end) continue;
    if (row.kind === 'out') total = addMoney(total, row.amount);
    else if (row.kind === 'back') total = subtractMoney(total, row.amount);
  }
  return total;
}

/** The date of day `day` (1-based) of a period, never past its end. */
export function dayAlignedEnd(range: PeriodRange, day: number): IsoDate {
  const end = addDays(range.start, day - 1);
  return end < range.end ? end : range.end;
}

export type SpendComparison =
  | { readonly kind: 'needMonths'; readonly monthsToGo: number }
  | { readonly kind: 'lastMonth'; readonly difference: Money; readonly day: number }
  | { readonly kind: 'none' };

/**
 * Which comparison line the data supports. From `baselineMonths` on the only sourced line is the typical
 * one, which is not built yet, so there is none (EX-10).
 */
export function spendComparison(
  i: { qualifying: number; thisToDate: Money; lastToSameDay: Money; day: number },
  baselineMonths: number = BASELINE_MONTHS,
): SpendComparison {
  const from = lastMonthFrom(baselineMonths);
  if (i.qualifying < from) return { kind: 'needMonths', monthsToGo: from - i.qualifying };
  if (i.qualifying < baselineMonths) {
    return { kind: 'lastMonth', difference: subtractMoney(i.thisToDate, i.lastToSameDay), day: i.day };
  }
  return { kind: 'none' };
}

/**
 * The complete months the qualifying count looks at (newest first), and the first date a read must cover for them and
 * for last month's days 1 to d: the earlier of the oldest month's start and last month's start.
 */
export function comparisonWindow(
  today: IsoDate,
  monthStartDay: number,
  firstEntry: IsoDate | null,
): { months: { month: string; range: PeriodRange }[]; start: IsoDate } {
  const months = completeMonthsBefore(today, monthStartDay, QUALIFYING_WINDOW_MONTHS, firstEntry);
  const lastStart = periodRange('last', today, monthStartDay).start;
  const oldest = months.length > 0 ? months[months.length - 1]!.range.start : lastStart;
  return { months, start: oldest < lastStart ? oldest : lastStart };
}
