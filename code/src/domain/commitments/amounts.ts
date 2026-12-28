/**
 * Bill amounts (Phase 5 Task 4; G-46, P5-8, PL5-8, PL5-9, PL5-10). Integer maths on paise only: a ratio is compared
 * as two whole products and a quotient is rounded from its remainder.
 */
import type { CommitmentId } from '../entities';
import { absMoney, compareMoney, paise, subtractMoney, sumMoney, type Money } from '../money';
import { monthKeyOf, periodRange } from '../periods';
import {
  CADENCE_MONTHS,
  PRICE_CHANGE_MIN_PAISE,
  PRICE_CHANGE_MIN_PCT,
  type Cadence,
  type Commitment,
  type OccurrenceView,
} from '../planning';
import type { IsoDate } from '../time';
import { nextUnresolved } from './matching';

type BillTerms = Pick<Commitment, 'expected' | 'cadence'>;

/** `n / d` rounded half up; `n` is zero or more, `d` is above zero. */
function divideHalfUp(n: number, d: number): number {
  const remainder = n % d;
  return (n - remainder) / d + (remainder * 2 >= d ? 1 : 0);
}

/** `n / d` rounded up; `n` is zero or more, `d` is above zero. */
function divideUp(n: number, d: number): number {
  const remainder = n % d;
  return (n - remainder) / d + (remainder > 0 ? 1 : 0);
}

/** G-46: a move from the last recorded amount counts only at 5 per cent or more AND Rs 100 or more, either way. */
export function isPriceChange(lastRecorded: Money, next: Money): boolean {
  const delta = absMoney(subtractMoney(next, lastRecorded));
  return delta >= PRICE_CHANGE_MIN_PAISE && paise(delta * 100) >= paise(lastRecorded * PRICE_CHANGE_MIN_PCT);
}

export type PriceDirection = 'up' | 'down';

/**
 * For "A year at the new price": the direction and the difference over a year, which is the difference times the
 * payments in a year (12, 4 or 1; BD-71). Call it for a real change only.
 */
export function priceChange(previous: Money, current: Money, cadence: Cadence): { direction: PriceDirection; perYear: Money } {
  return {
    direction: compareMoney(current, previous) > 0 ? 'up' : 'down',
    perYear: paise(absMoney(subtractMoney(current, previous)) * (12 / CADENCE_MONTHS[cadence])),
  };
}

/** What a year of payments comes to: the amount times 12, 4 or 1 payments (BD-71). */
export function yearlyAmount(amount: Money, cadence: Cadence): Money {
  return paise(paise(amount) * (12 / CADENCE_MONTHS[cadence]));
}

/** The editor's shortcuts: 10 per cent up and down, rounded half up to the rupee (prototype line 2622). */
export function presetAmounts(expected: Money): { up: Money; down: Money } {
  const tenth = (percent: number) => paise(divideHalfUp(paise(paise(expected) * percent), 10_000) * 100);
  return { up: tenth(110), down: tenth(90) };
}

/** PL5-8, "Rs X a month": each bill's amount over its months, rounded half up to the paise, then added. */
export function monthlyLoad(active: readonly BillTerms[]): Money {
  return sumMoney(active.map((c) => paise(divideHalfUp(paise(c.expected), CADENCE_MONTHS[c.cadence]))));
}

/** The count of the period that holds `date`, so two dates differ by whole periods. */
function periodIndex(date: IsoDate, monthStartDay: number): number {
  const [year, month] = monthKeyOf(periodRange('this', date, monthStartDay)).split('-').map(Number) as [number, number];
  return year * 12 + month;
}

/**
 * P5-8, PL5-9: what to keep back each month for a quarterly or yearly bill. `nextDue` is the next unresolved date.
 * Rounded up to the whole rupee, so the money is there on the date. Null for a monthly bill.
 */
export function setAside(
  c: BillTerms,
  nextDue: IsoDate,
  today: IsoDate,
  monthStartDay: number,
): { months: number; perMonth: Money } | null {
  if (c.cadence === 'monthly') return null;
  const months = Math.max(1, periodIndex(nextDue, monthStartDay) - periodIndex(today, monthStartDay));
  return { months, perMonth: paise(divideUp(paise(c.expected), months * 100) * 100) };
}

export interface SetAsideItem {
  commitmentId: CommitmentId;
  name: string;
  /** The bill's amount. */
  amount: Money;
  /** The next unresolved date. */
  dueDate: IsoDate;
  months: number;
  perMonth: Money;
}

/**
 * P5-8, PL5-31: each quarterly or yearly bill with what to keep back each month for its next unresolved date, in the
 * order of the bills, and the sum. Give the bills that are on and their occurrences, sorted by due date.
 */
export function setAsidePlan(
  active: readonly Pick<Commitment, 'id' | 'name' | 'expected' | 'cadence'>[],
  occurrences: readonly OccurrenceView[],
  today: IsoDate,
  monthStartDay: number,
): { total: Money; items: SetAsideItem[] } {
  const items = active.flatMap((c) => {
    const next = nextUnresolved(occurrences, c.id, today);
    const aside = next === null ? null : setAside(c, next.dueDate, today, monthStartDay);
    return next === null || aside === null
      ? []
      : [{ commitmentId: c.id, name: c.name, amount: c.expected, dueDate: next.dueDate, ...aside }];
  });
  return { total: sumMoney(items.map((i) => i.perMonth)), items };
}
