/**
 * The typical month of each category (doc 07 §2-§3, design doc 32 P0-15b, P5-1; Phase 5 PL5-19). Only what limits
 * need: the overall typical is Phase 6. Pure domain code: the caller decides which months qualify and which rows count.
 */
import type { CategoryId, TransactionId } from '../entities';
import { ZERO_MONEY, addMoney, compareMoney, paise, subtractMoney, type Money } from '../money';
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

export interface TypicalSpendRow {
  readonly id: TransactionId;
  readonly kind: 'out' | 'back';
  readonly amount: Money;
  /** For money back, the purchase's category. */
  readonly categoryId: CategoryId | null;
  /** For money back, the purchase's flag. */
  readonly excludeFromTypical: boolean;
  readonly backOfId: TransactionId | null;
}

/**
 * Spending less money back per category, without what no baseline counts (doc 07 §2, T-40): flagged purchases and the
 * payments of quarterly and yearly bills, each with its money back. `billPaymentIds` names those payments.
 */
export function categorySpend(
  rows: readonly TypicalSpendRow[],
  billPaymentIds: ReadonlySet<TransactionId>,
): Map<CategoryId, Money> {
  const spend = new Map<CategoryId, Money>();
  for (const row of rows) {
    const { categoryId } = row;
    if (categoryId === null || row.excludeFromTypical) continue;
    if (billPaymentIds.has(row.id) || (row.backOfId !== null && billPaymentIds.has(row.backOfId))) continue;
    const before = spend.get(categoryId) ?? ZERO_MONEY;
    spend.set(categoryId, row.kind === 'out' ? addMoney(before, row.amount) : subtractMoney(before, row.amount));
  }
  return spend;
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
