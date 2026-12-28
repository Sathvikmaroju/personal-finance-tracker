/**
 * Bill schedules (Phase 5 Task 4; PL5-2, PL5-3, G-45, P5-6, T-106, BD-01; doc 07 §7). Calendar maths on `YYYY-MM-DD`
 * strings only: the domain never reads the clock.
 */
import { periodRange, type PeriodRange } from '../periods';
import { CADENCE_MONTHS, type Commitment } from '../planning';
import { daysInMonth, type IsoDate } from '../time';

type Schedule = Pick<Commitment, 'anchor' | 'cadence'>;

/** Months since year 0, so that months add across year ends. */
const monthIndex = (date: IsoDate) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** `day` in the month at `index`; a day past the month's length follows its last day (BD-01). */
function dateInMonth(index: number, day: number): IsoDate {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`;
}

/** The `k`th due date after the anchor, always from the anchor's own day so a short month never shifts later ones. */
function dueAt(c: Schedule, k: number): IsoDate {
  return dateInMonth(monthIndex(c.anchor) + k * CADENCE_MONTHS[c.cadence], Number(c.anchor.slice(8)));
}

/** The smallest `k >= 0` whose due date is on or after `date`. */
function indexOnOrAfter(c: Schedule, date: IsoDate): number {
  const whole = Math.floor((monthIndex(date) - monthIndex(c.anchor)) / CADENCE_MONTHS[c.cadence]);
  const k = Math.max(0, whole);
  return dueAt(c, k) < date ? k + 1 : k;
}

/** Every due date `anchor + k * cadence` (`k >= 0`) inside `[from, to]`, both ends included. */
export function scheduleDates(c: Schedule, from: IsoDate, to: IsoDate): IsoDate[] {
  const dates: IsoDate[] = [];
  for (let k = indexOnOrAfter(c, from); dueAt(c, k) <= to; k += 1) dates.push(dueAt(c, k));
  return dates;
}

export function firstDateOnOrAfter(c: Schedule, date: IsoDate): IsoDate {
  return dueAt(c, indexOnOrAfter(c, date));
}

/**
 * P5-6, PL5-3: a date before the bill was created is "due now" until the end of the period that holds the creation
 * date. It reads `createdAt` and the date, not the anchor, so a frozen row keeps it.
 */
export function isDueNowWindow(
  c: Pick<Commitment, 'createdAt'>,
  due: IsoDate,
  today: IsoDate,
  monthStartDay: number,
): boolean {
  const created = c.createdAt.slice(0, 10);
  return due < created && today <= periodRange('this', created, monthStartDay).end;
}

/** A card's due date before `due`: `day` in the month before (BD-01). A move bill to a card gives no `day`: its own. */
export function previousDueDate(due: IsoDate, day = Number(due.slice(8))): IsoDate {
  return dateInMonth(monthIndex(due) - 1, day);
}

/** The date inside a one-month period that falls on `day`, for card due days (BD-01: 29-31 clamp to month end). */
export function dayInPeriod(day: number, range: PeriodRange): IsoDate {
  const startMonth = monthIndex(range.start);
  const inStartMonth = dateInMonth(startMonth, day);
  return inStartMonth >= range.start ? inStartMonth : dateInMonth(startMonth + 1, day);
}
