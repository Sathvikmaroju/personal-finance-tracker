/**
 * Shares, ratios and bar widths (doc 06 M-07, M-10, M-11; PL4-8, INV-09, FX-45). Integer maths only for every
 * percent: no float share is stored or compared.
 */
import type { CategoryId } from '../entities';
import { MoneyIntegrityError, paise, sumMoney, type Money } from '../money';
import type { Ratio } from '../reports';
import type { CategoryNet } from './periodMetrics';

export interface Share {
  readonly categoryId: CategoryId;
  readonly amount: Money;
  /** Whole and signed; the percents of one result sum to exactly 100. */
  readonly percent: number;
}

/** `part × 100 = whole × denominator + remainder`, with `0 ≤ remainder < denominator`. */
function hundredths(part: Money, denominator: Money): { whole: number; remainder: number } {
  if (denominator <= 0) throw new MoneyIntegrityError('percent');
  const scaled = paise(part * 100);
  let remainder = scaled % denominator;
  if (remainder < 0) remainder += denominator;
  return { whole: (scaled - remainder) / denominator, remainder };
}

/**
 * Whole percents of signed parts with a positive sum, by largest remainder, so they sum to exactly 100. Equal
 * remainders go to the earlier part.
 */
export function wholePercents(parts: readonly Money[]): number[] {
  const total = sumMoney(parts);
  if (total <= 0) throw new MoneyIntegrityError('percent');
  const exact = parts.map((part, index) => ({ index, ...hundredths(part, total) }));
  const percents = exact.map((e) => e.whole);
  const spare = 100 - percents.reduce((sum, p) => sum + p, 0);
  const byRemainder = [...exact].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const e of byRemainder.slice(0, spare)) percents[e.index]! += 1;
  return percents;
}

/** Null when the nets sum to 0 or below: there is nothing to take a share of (PL4-8). */
export function categoryShares(categories: readonly CategoryNet[]): { shares: Share[]; denominator: Money } | null {
  const amounts = categories.map((c) => c.amount);
  const denominator = sumMoney(amounts);
  if (denominator <= 0) return null;
  const percents = wholePercents(amounts);
  return {
    denominator,
    shares: categories.map((c, i) => ({ categoryId: c.categoryId, amount: c.amount, percent: percents[i]! })),
  };
}

/** A ratio over a positive denominator; the percent rounds half up. */
export function ratio(numerator: Money, denominator: Money): Ratio {
  const { whole, remainder } = hundredths(numerator, denominator);
  return { numerator, denominator, percent: remainder * 2 >= denominator ? whole + 1 : whole };
}

/** M-11: the three largest nets over the sum of every net. Null when that sum is 0 or below. */
export function topThree(categories: readonly CategoryNet[]): Ratio | null {
  const amounts = categories.map((c) => c.amount).sort((a, b) => b - a);
  const denominator = sumMoney(amounts);
  return denominator <= 0 ? null : ratio(sumMoney(amounts.slice(0, 3)), denominator);
}

/** Bar widths for layout, 0 to 1 of the largest positive amount; 0 for an amount of 0 or below. Not money. */
export function widthRatios(amounts: readonly Money[]): number[] {
  const largest = amounts.reduce<number>((max, a) => (a > max ? a : max), 0);
  return amounts.map((a) => (a > 0 ? a / largest : 0));
}
