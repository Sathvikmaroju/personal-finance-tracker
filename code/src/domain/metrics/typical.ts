/**
 * The typical month of each category (doc 07 §2-§3, design doc 32 P0-15b, P5-1; Phase 5 PL5-19). Only what limits
 * need: the overall typical is Phase 6. Pure domain code: the caller decides which months qualify and which rows count.
 */
import type { CategoryId } from '../entities';
import { ZERO_MONEY, addMoney, compareMoney, paise, type Money } from '../money';
import { TYPICAL_MIN_MONTHS, TYPICAL_MONTHS } from '../planning';

/** The middle value; for an even count the mean of the two middles, rounded half up (prototype 1577-1581). 0 for none. */
export function median(values: readonly Money[]): Money {
  if (values.length === 0) return ZERO_MONEY;
  const sorted = [...values].sort(compareMoney);
  const half = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[half]!;
  const sum = addMoney(sorted[half - 1]!, sorted[half]!);
  const odd = Math.abs(sum % 2);
  return paise((sum - odd) / 2 + odd);
}

export interface TypicalMonth {
  /** `YYYY-MM` of the period's start. */
  readonly month: string;
  readonly qualifies: boolean;
  /** Spending less money back; rows that no baseline counts are already left out. */
  readonly byCategory: ReadonlyMap<CategoryId, Money>;
}

/**
 * Medians over the newest 6 qualifying months, using only the months with spending in the category. A category needs 3
 * such months, so nothing shows below 3 qualifying months. `qualifying` counts every qualifying month given.
 */
export function categoryTypicals(months: readonly TypicalMonth[]): {
  qualifying: number;
  typical: ReadonlyMap<CategoryId, Money>;
} {
  const qualifying = months.filter((m) => m.qualifies);
  const newest = [...qualifying].sort((a, b) => b.month.localeCompare(a.month)).slice(0, TYPICAL_MONTHS);
  const spends = new Map<CategoryId, Money[]>();
  for (const { byCategory } of newest) {
    for (const [id, amount] of byCategory) {
      if (amount <= 0) continue;
      const list = spends.get(id);
      if (list === undefined) spends.set(id, [amount]);
      else list.push(amount);
    }
  }
  const typical = new Map<CategoryId, Money>();
  for (const [id, list] of spends) if (list.length >= TYPICAL_MIN_MONTHS) typical.set(id, median(list));
  return { qualifying: qualifying.length, typical };
}
