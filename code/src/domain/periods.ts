/**
 * Period ranges (doc 17 §2, BD-40, BD-01). Pure calendar maths on `YYYY-MM-DD` strings.
 * The month start day is a parameter (G-41 is undecided): no choice list lives here.
 */
import type { IsoDate } from './time';

export type PeriodKey = 'this' | 'last' | 'all' | { readonly month: string };

export interface PeriodRange {
  readonly start: IsoDate;
  readonly end: IsoDate;
}

/** The first and last valid dates (`isValidIsoDate` accepts years 1900-2999). */
const ALL_START = '1900-01-01';
const ALL_END = '2999-12-31';

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const iso = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

/** Month `m` (1-12) shifted by `delta` months. */
function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + delta;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

/** The start day in a month; a day past the month's length follows its last day (BD-01). */
function startIn(y: number, m: number, startDay: number): number {
  return Math.min(startDay, daysInMonth(y, m));
}

/** The day before a date. */
function dayBefore(y: number, m: number, d: number): IsoDate {
  if (d > 1) return iso(y, m, d - 1);
  const p = shiftMonth(y, m, -1);
  return iso(p.y, p.m, daysInMonth(p.y, p.m));
}

function monthPeriod(y: number, m: number, startDay: number): PeriodRange {
  const next = shiftMonth(y, m, 1);
  return {
    start: iso(y, m, startIn(y, m, startDay)),
    end: dayBefore(next.y, next.m, startIn(next.y, next.m, startDay)),
  };
}

/**
 * The date range of a period. A monthly period is named for the month it starts in, so with start
 * day 25 "August" runs 25 Aug to 24 Sep. `this` is the period that holds `today`.
 */
export function periodRange(key: PeriodKey, today: IsoDate, monthStartDay: number): PeriodRange {
  if (key === 'all') return { start: ALL_START, end: ALL_END };
  if (typeof key === 'object') {
    const [y, m] = key.month.split('-').map(Number);
    return monthPeriod(y, m, monthStartDay);
  }
  const [ty, tm, td] = today.split('-').map(Number);
  let cur = { y: ty, m: tm };
  if (td < startIn(ty, tm, monthStartDay)) cur = shiftMonth(ty, tm, -1);
  if (key === 'last') cur = shiftMonth(cur.y, cur.m, -1);
  return monthPeriod(cur.y, cur.m, monthStartDay);
}

/** Whole days since 1970-01-01. Both dates are UTC midnights, so no daylight saving shift applies. */
function dayNumber(date: IsoDate): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function daysInRange(range: PeriodRange): number {
  return dayNumber(range.end) - dayNumber(range.start) + 1;
}

/** The 1-based day of `today` in the period: the full length once it has ended, 0 before it begins. */
export function elapsedDays(range: PeriodRange, today: IsoDate): number {
  return Math.max(0, Math.min(dayNumber(today) - dayNumber(range.start) + 1, daysInRange(range)));
}

/** `YYYY-MM` of the period's start, the key `periodRange` takes. */
export function monthKeyOf(range: PeriodRange): string {
  return range.start.slice(0, 7);
}

/**
 * Up to `count` ended periods before the one that holds `today`, newest first. A period that starts
 * before the first entry does not count, so a part first period is never a complete month (FX-20).
 */
export function completeMonthsBefore(
  today: IsoDate,
  monthStartDay: number,
  count: number,
  firstEntry: IsoDate | null,
): { month: string; range: PeriodRange }[] {
  const months: { month: string; range: PeriodRange }[] = [];
  if (firstEntry === null) return months;
  const [y, m] = monthKeyOf(periodRange('this', today, monthStartDay)).split('-').map(Number);
  for (let back = 1; months.length < count; back += 1) {
    const prior = shiftMonth(y, m, -back);
    const range = monthPeriod(prior.y, prior.m, monthStartDay);
    if (range.start < firstEntry) break;
    months.push({ month: monthKeyOf(range), range });
  }
  return months;
}

/**
 * Up to `count` periods ending with the one that holds `today`, oldest first (prototype `monthKeys(count, true)`,
 * 1340-1352, P1-16; MT4-7). A period that ends before `firstEntry` is left out, so the period that holds the first entry
 * counts even when it is a part period. The current period is always there, also with no entry.
 */
export function periodsThrough(
  today: IsoDate,
  monthStartDay: number,
  count: number,
  firstEntry: IsoDate | null,
): { month: string; range: PeriodRange }[] {
  const current = periodRange('this', today, monthStartDay);
  const periods = [{ month: monthKeyOf(current), range: current }];
  const [y, m] = monthKeyOf(current).split('-').map(Number);
  for (let back = 1; firstEntry !== null && periods.length < count; back += 1) {
    const prior = shiftMonth(y, m, -back);
    const range = monthPeriod(prior.y, prior.m, monthStartDay);
    if (range.end < firstEntry) break;
    periods.unshift({ month: monthKeyOf(range), range });
  }
  return periods;
}

/** The unique period keys of the dates, in the order they first appear (the R-02 chips, from the dates with entries). */
export function periodKeysOf(dates: readonly IsoDate[], monthStartDay: number): string[] {
  return [...new Set(dates.map((date) => monthKeyOf(periodRange('this', date, monthStartDay))))];
}
