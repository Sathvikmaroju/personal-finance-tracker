/**
 * Spending limits: progress, pace, eligibility and suggested amounts (doc 06 M-14 and M-15, doc 07 §10, design doc 32
 * Q-7, G-47, P5-3; Phase 5 PL5-17 to PL5-19). Pure domain code: a row's spend is passed in, and every test is in
 * whole paise.
 */
import type { Category, CategoryId } from '../entities';
import { ZERO_MONEY, paise, subtractMoney, type Money } from '../money';
import { daysInRange, elapsedDays, type PeriodRange } from '../periods';
import {
  PACE_FROM_DAY,
  SUGGESTED_FIXED_PAISE,
  WARN_AFTER_DAY,
  WARN_OVERRUN_PAISE,
  WARN_PACE_PCT,
  type LimitOption,
  type LimitRow,
  type PaceLabel,
  type SpendingLimit,
} from '../planning';
import type { IsoDate } from '../time';
import { ratio } from './shares';

/** P5-3: any spending category that does not repeat, Must-pay included; never a system one. */
export function isLimitEligible(c: Category): boolean {
  return c.kind === 'out' && !c.repeatingDefault && !c.isSystem;
}

/**
 * Q-7, not for a row that is over: after day 10, more than 25 % above a straight-line pace, and on course to end at
 * least Rs 300 over.
 */
function isAhead(spent: Money, limit: Money, elapsed: number, days: number): boolean {
  if (elapsed <= WARN_AFTER_DAY) return false;
  const aboveLine = paise(spent * days * 100) > paise(limit * elapsed * WARN_PACE_PCT);
  // round half up(spent × days ÷ elapsed) ≥ limit + overrun, without the division.
  const overrun = paise(spent * days * 2) >= paise((2 * (limit + WARN_OVERRUN_PAISE) - 1) * elapsed);
  return aboveLine && overrun;
}

export function limitRow(l: SpendingLimit, spent: Money, range: PeriodRange, today: IsoDate): LimitRow {
  const limit = l.amount;
  const elapsed = elapsedDays(range, today);
  const days = daysInRange(range);
  const paced = elapsed >= PACE_FROM_DAY;
  const over = spent > limit;
  const pace: PaceLabel = !paced ? 'none' : !over && isAhead(spent, limit, elapsed, days) ? 'ahead' : 'on';
  return {
    limitId: l.id,
    categoryId: l.categoryId,
    limit,
    spent,
    remaining: subtractMoney(limit, spent),
    over,
    pace,
    percent: ratio(spent, limit).percent,
    fill: Math.max(0, Math.min(spent / limit, 1)),
    markerAt: paced ? elapsed / days : null,
  };
}

/** On track: neither over nor ahead of pace (prototype line 3419). */
export function onTrack(rows: readonly LimitRow[]): { ok: number; total: number; over: number } {
  return {
    ok: rows.filter((r) => !r.over && r.pace !== 'ahead').length,
    total: rows.length,
    over: rows.filter((r) => r.over).length,
  };
}

/** 1.2 × typical to the nearest Rs 500 (half up); Rs 1,000 only if it rounds to Rs 0 (prototype 2555). */
const STEP_PAISE = 50_000;
const FLOOR_PAISE = 100_000;

function aboveTypical(typical: Money): Money {
  // 1.2 × typical ÷ step = typical × 6 ÷ (step × 5), in whole numbers.
  const scaled = paise(typical * 6);
  const divisor = STEP_PAISE * 5;
  const rest = scaled % divisor;
  const steps = (scaled - rest) / divisor + (rest * 2 >= divisor ? 1 : 0);
  // Prototype 2555: the floor applies only when the rounded value is Rs 0.
  return paise(steps === 0 ? FLOOR_PAISE : steps * STEP_PAISE);
}

/** Typical, 1.2 × typical, Rs 5,000 and Rs 10,000, each amount once; the custom amount is the caller's own row. */
export function limitOptions(
  typical: Money | null,
  current: Money | null,
): { options: LimitOption[]; customCurrent: Money | null } {
  const suggested = typical !== null && typical > ZERO_MONEY ? [typical, aboveTypical(typical)] : [];
  const amounts = [...new Set([...suggested, ...SUGGESTED_FIXED_PAISE.map((n) => paise(n))])];
  return {
    options: amounts.map((amount) => ({ amount, isTypical: amount === typical })),
    customCurrent: current !== null && !amounts.includes(current) ? current : null,
  };
}

/** S-26 warns about this: such a limit reads as over pace in most months. */
export function isBelowTypical(amount: Money, typical: Money | null): boolean {
  return typical !== null && amount < typical;
}

/** Eligible categories with no limit: Flexible first, then Must-pay, A to Z within each (P5-3, BD-47). */
export function withoutLimitOrder(categories: readonly Category[], limited: ReadonlySet<CategoryId>): Category[] {
  return categories
    .filter((c) => isLimitEligible(c) && !limited.has(c.id))
    .sort(
      (a, b) =>
        Number(a.essentialDefault) - Number(b.essentialDefault) ||
        a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
}
