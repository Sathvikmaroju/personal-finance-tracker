/** Time ports and pure date/time validators. The domain never reads the clock itself (doc 25 §3). */

/** `YYYY-MM-DD`, a local calendar date. */
export type IsoDate = string;
/** `HH:MM`, 24-hour local time. */
export type HhMm = string;
/** ISO-8601 local with offset, for example `2026-08-16T12:00:00+05:30` (doc 03). */
export type IsoTimestamp = string;

export interface Clock {
  /** The device's LOCAL date, never the UTC date. */
  today(): IsoDate;
  nowTime(): HhMm;
  nowTimestamp(): IsoTimestamp;
}

export type IdGenerator = () => string;

/** Days in `month` (1-12) of `year`. */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** ISO weekday of a valid date: 1 is Monday, 7 is Sunday (Sakamoto's method; integer work only). */
export function weekdayOf(date: IsoDate): number {
  const [y0, m, d] = date.split('-').map(Number) as [number, number, number];
  const offsets = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = m < 3 ? y0 - 1 : y0;
  const sunday0 = (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + offsets[m - 1]! + d) % 7;
  return sunday0 === 0 ? 7 : sunday0;
}

/** A real calendar date, years 1900-2999. */
export function isValidIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2999) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

/** `00:00` to `23:59`. */
export function isValidHhMm(s: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) return false;
  return Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

/** `YYYY-MM-DDTHH:MM:SS[.fff]` followed by `Z` or `±HH:MM`. */
export function isValidTimestamp(s: string): boolean {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(s);
  if (!m) return false;
  const offset = m[5];
  if (offset !== 'Z' && !isValidHhMm(offset.slice(1))) return false;
  return isValidIsoDate(m[1]) && isValidHhMm(m[2]) && Number(m[3]) <= 59;
}
