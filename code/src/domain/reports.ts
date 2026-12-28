/**
 * Report contracts (Phase 4 Task 1; doc 25 §3 MetricsEngine result, doc 26 §8-§9). Pure types and two builders.
 * Every displayed figure is a `MetricResult`: a value only when its data state is ok, and a drill query that lists
 * exactly the rows that sum to it (doc 28 Phase 4 "Done when"). No platform type lives here.
 */
import type { AccountId, CategoryId, CommitmentId, PayeeId, TransactionId, TransactionKind } from './entities';
import type { Money } from './money';
import type { PeriodRange } from './periods';
import type { IsoDate } from './time';

/** A report month: the PeriodKey without 'all'. */
export type MonthKey = 'this' | 'last' | { readonly month: string };

/** G-30 seam (Awaiting owner 1): Overview shows the month view only until the owner settles R-05. */
export type OverviewTimeline = 'month';

/** PL4-9 (Awaiting owner 4): false = rows that touch only archived accounts are hidden, as in the Transactions list (P1-14, BD-54). */
export const ARCHIVED_ONLY_ROWS_IN_REPORTS = false;

export type InsufficientReason = 'noIncome' | 'noSpending' | 'noCategorised' | 'needMonths' | 'noAccounts' | 'noBills';

export type DataState = { kind: 'ok' } | { kind: 'insufficient'; reason: InsufficientReason } | { kind: 'suppressed' };

export type ExplainId =
  | 'notRecordedOut'
  | 'notRecordedIn'
  | 'kept'
  | 'keptPct'
  | 'topThree'
  // The Plan panels (PL5-14, PL5-31).
  | 'promised'
  | 'leftToSpend'
  | 'monthlyLoad'
  | 'setAside';

/** The Plan panels, served by the plan service (Task 14), never by `ReportService.explain`. */
export type PlanExplainId = 'promised' | 'leftToSpend' | 'monthlyLoad' | 'setAside';
/** The panels `ReportService.explain` serves. */
export type ReportExplainId = Exclude<ExplainId, PlanExplainId>;

/** The rows behind a figure. Serializable, because it travels as a navigation param. */
export interface DrillQuery {
  /** Inclusive dates: a period, or one day (the calendar). */
  readonly range: PeriodRange;
  /** spent = isSpendRow; received = isIncomeRow (doc 06 L217). */
  readonly scope: 'spent' | 'received';
  /** The row's own category, or the purchase's for a back: one id for a category row, the must-pay list for Must-pay. */
  readonly categoryIds?: readonly CategoryId[];
}

export interface MetricResult<V = Money> {
  /** Null unless `dataState` is ok: never a substitute (doc 26 §8). */
  readonly value: V | null;
  readonly basis: 'spending' | 'money';
  readonly period: PeriodRange;
  /** True for Promised and Left to spend (PL5-26): label it, and never add it to an actual (T-49, T-92). */
  readonly isEstimate: boolean;
  readonly dataState: DataState;
  /** Null only with an explain id (doc 08 §9). */
  readonly drillQuery: DrillQuery | null;
  readonly explain: ExplainId | null;
}

/** `percent` is a whole number from the share rounding in domain. */
export interface Ratio {
  readonly numerator: Money;
  readonly denominator: Money;
  readonly percent: number;
}

/** One row of a period read: only what the metrics need (Task 6 fills it). */
export interface ReportRow {
  readonly id: TransactionId;
  readonly kind: TransactionKind;
  readonly amount: Money;
  readonly date: IsoDate;
  readonly fromAccountId: AccountId | null;
  readonly toAccountId: AccountId | null;
  readonly categoryId: CategoryId | null;
  readonly payeeId: PayeeId | null;
  readonly essential: boolean | null;
  readonly backOfId: TransactionId | null;
  readonly parentCategoryId: CategoryId | null;
  readonly parentPayeeId: PayeeId | null;
}

/** The part of a row that Spent, the comparison and the reliability facts read: none of them needs a category. */
export type FigureRow = Pick<ReportRow, 'kind' | 'amount' | 'date' | 'fromAccountId' | 'toAccountId'>;

/** `key` is a data key (a category id, 'received', 'spent'), never display copy; the view model maps it to copy. */
export interface ExplanationPanel {
  readonly id: ExplainId;
  readonly period: PeriodRange;
  readonly lines: readonly {
    readonly key: string;
    readonly amount: Money | null;
    readonly drillQuery: DrillQuery | null;
    readonly date?: IsoDate;
    /** The bill of a Plan panel's bill or move line, for its name; `key` may also carry the due date. */
    readonly commitmentId?: CommitmentId;
    /** The plain bills on the Left to spend sheet's "bills" line (FX-07). */
    readonly count?: number;
    /** Plan panels only (PL5-14). */
    readonly status?: 'paid' | 'due' | 'dueNow' | 'overdue';
    readonly ref?: 'available' | 'bills' | 'bill' | 'move' | 'card' | 'buffer' | 'left';
  }[];
  readonly dataState: DataState;
}

/** A figure with a value. A null drill query needs an explain id (doc 08 §9). */
export function okMetric<V = Money>(
  value: V,
  period: PeriodRange,
  drillQuery: DrillQuery | null,
  options: { basis?: 'spending' | 'money'; explain?: ExplainId; estimate?: true } = {},
): MetricResult<V> {
  return {
    value,
    basis: options.basis ?? 'spending',
    period,
    isEstimate: options.estimate ?? false,
    dataState: { kind: 'ok' },
    drillQuery,
    explain: options.explain ?? null,
  };
}

/** A figure the data cannot support yet: no value, no drill (doc 26 §8). */
export function insufficientMetric<V = Money>(
  reason: InsufficientReason,
  period: PeriodRange,
  options: { basis?: 'spending' | 'money'; explain?: ExplainId } = {},
): MetricResult<V> {
  return {
    value: null,
    basis: options.basis ?? 'spending',
    period,
    isEstimate: false,
    dataState: { kind: 'insufficient', reason },
    drillQuery: null,
    explain: options.explain ?? null,
  };
}
