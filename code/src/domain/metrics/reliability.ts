/**
 * Reliability facts and state (doc 07 §11, doc 06 M-16, EX-04). G-40 (the "Just starting" and "Some gaps" triggers) is
 * undecided, so no threshold lives here: the triggers come in as a rule, and production has none.
 */
import type { Transaction } from '../entities';
import { isSpendRow } from '../listing';
import { ZERO_MONEY, addMoney, subtractMoney, type Money } from '../money';
import type { PeriodRange } from '../periods';
import type { ReportRow } from '../reports';
import type { IsoDate } from '../time';

export interface ReliabilityFacts {
  /** Days from the first non-start entry to today, both counted; 0 with no entry. */
  historyDays: number;
  /** Days of the period with at least one non-start row. */
  recordedDays: number;
  /** Days of the period up to today. */
  elapsedDays: number;
  daysSinceLastEntry: number | null;
  /** Every correction of the period, owed-less included (doc 04 §5 note). */
  correctionTotal: Money;
  /** M-04: out, less money back, plus corrections that took money out. */
  periodSpent: Money;
}

export type ReliabilityState = 'starting' | 'gaps' | 'ok';

export interface ReliabilityRule {
  isStarting(f: ReliabilityFacts): boolean;
  hasGaps(f: ReliabilityFacts): boolean;
}

/** G-40 is undecided (design doc 31 G-40; Awaiting owner 3). Null: no reliability surface renders. */
export const RELIABILITY_RULE: ReliabilityRule | null = null;

const DAY_MS = 86_400_000;

const dayNumber = (date: IsoDate): number => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / DAY_MS;
};

/** Calendar days from `from` to `to`, both counted; 0 when `to` is before `from`. */
const daysInclusive = (from: IsoDate, to: IsoDate): number => Math.max(0, dayNumber(to) - dayNumber(from) + 1);

/** `firstEntry` and `lastEntry` are the dates of the first and last non-start entries of all history. */
export function reliabilityFacts(
  rows: readonly ReportRow[],
  firstEntry: IsoDate | null,
  lastEntry: IsoDate | null,
  range: PeriodRange,
  today: IsoDate,
): ReliabilityFacts {
  const days = new Set<IsoDate>();
  let correctionTotal = ZERO_MONEY;
  let periodSpent = ZERO_MONEY;
  for (const row of rows) {
    if (row.kind === 'start' || row.date < range.start || row.date > range.end) continue;
    days.add(row.date);
    if (row.kind === 'correction') correctionTotal = addMoney(correctionTotal, row.amount);
    // isSpendRow reads only `kind` and `fromAccountId`, which a report row shares with a transaction.
    if (isSpendRow(row as unknown as Transaction)) {
      periodSpent = row.kind === 'back' ? subtractMoney(periodSpent, row.amount) : addMoney(periodSpent, row.amount);
    }
  }
  return {
    historyDays: firstEntry === null ? 0 : daysInclusive(firstEntry, today),
    recordedDays: days.size,
    elapsedDays: daysInclusive(range.start, today < range.end ? today : range.end),
    daysSinceLastEntry: lastEntry === null ? null : dayNumber(today) - dayNumber(lastEntry),
    correctionTotal,
    periodSpent,
  };
}

/** EX-04 order: Just starting, then Some gaps, then Reliable. Null without a rule. */
export function reliabilityState(f: ReliabilityFacts, rule: ReliabilityRule | null = RELIABILITY_RULE): ReliabilityState | null {
  if (rule === null) return null;
  if (rule.isStarting(f)) return 'starting';
  return rule.hasGaps(f) ? 'gaps' : 'ok';
}
