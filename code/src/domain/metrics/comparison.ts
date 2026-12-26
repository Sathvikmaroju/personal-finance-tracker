/**
 * Qualifying months and the day-aligned comparison with last month (doc 07 §2-§4, INV-17, FX-34, PL4-4, EX-10;
 * prototype `baselineSpend`, `windowEnd`, `qualMonths`, `compareLine`). Pure domain code.
 */
import { addDays } from '../listing';
import { ZERO_MONEY, addMoney, paise, subtractMoney, type Money } from '../money';
import type { PeriodRange } from '../periods';
import type { ReportRow } from '../reports';
import type { IsoDate } from '../time';

/** Complete qualifying months before a typical month exists (P1-30, prototype line 986). */
export const BASELINE_MONTHS = 3;

/** The comparison with last month starts one month before typical does. */
const lastMonthFrom = (baselineMonths: number) => baselineMonths - 1;
export const LAST_MONTH_FROM = lastMonthFrom(BASELINE_MONTHS);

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
