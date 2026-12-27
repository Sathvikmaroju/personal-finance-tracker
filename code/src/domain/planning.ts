/**
 * Phase 5 contracts and constants (Phase 5 Task 2; doc 03 §5-§8, doc 07 §3 and §7, design doc 32 G-45 to G-47, P5-1 to
 * P5-12). Types and constants only: no platform type and no logic. Ratios are compared in integers, so the
 * percentages here are whole numbers.
 */
import type { AccountId, CategoryId, CommitmentId, LimitId, OccurrenceId, PayeeId, TransactionId } from './entities';
import type { Money } from './money';
import type { IsoDate, IsoTimestamp } from './time';

/** G-45. The schema's 'custom_days' is never written. */
export type Cadence = 'monthly' | 'quarterly' | 'annual';
export const CADENCE_MONTHS: Readonly<Record<Cadence, 1 | 3 | 12>> = { monthly: 1, quarterly: 3, annual: 12 };
/** G-45. */
export const MAX_DUE_DAY = 28;
/** T-106. */
export const HORIZON_MONTHS = 12;
/** doc 07 §7, Q-4. */
export const MATCH_WINDOW_DAYS = 7,
  MATCH_TOLERANCE_PCT = 20;
/** P1-12a. */
export const CARD_WINDOW_BEFORE_DAYS = 5,
  CARD_WINDOW_AFTER_DAYS = 7;
/** G-46: a change is recorded only when both are reached. */
export const PRICE_CHANGE_MIN_PCT = 5,
  PRICE_CHANGE_MIN_PAISE = 10_000;
/** PL5-23. */
export const LINK_LOOKBACK_DAYS = 31,
  LINK_MAX = 20;
/** Q-7. */
export const PACE_FROM_DAY = 5,
  WARN_AFTER_DAY = 10,
  WARN_PACE_PCT = 125,
  WARN_OVERRUN_PAISE = 30_000;
/** doc 07 §3, PL5-19. */
export const TYPICAL_MONTHS = 6,
  TYPICAL_LOOKBACK_MONTHS = 12,
  TYPICAL_MIN_MONTHS = 3;
/** G-47. */
export const SUGGESTED_FIXED_PAISE = [500_000, 1_000_000] as const;
/** Prototype line 2526. */
export const BUFFER_PRESETS_PAISE = [0, 100_000, 200_000, 500_000, 1_000_000] as const;
/** PL5-29, Awaiting owner 2. */
export const MOVE_TO_CARD_USES_CARD_TEST = true;

export interface Commitment {
  id: CommitmentId;
  name: string;
  kind: 'out' | 'move';
  payeeId: PayeeId | null;
  /** Set only for `out`. */
  categoryId: CategoryId | null;
  accountId: AccountId | null;
  /** Set only for `move`. */
  toAccountId: AccountId | null;
  expected: Money;
  cadence: Cadence;
  /** `commitments.next_due` (PL5-2). */
  anchor: IsoDate;
  isActive: boolean;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface AmountChange {
  id: string;
  commitmentId: CommitmentId;
  amount: Money;
  effectiveFrom: IsoDate;
  createdAt: IsoTimestamp;
}

/** Only user facts and frozen outcomes are stored (PL5-1). */
export interface StoredOccurrence {
  id: OccurrenceId;
  commitmentId: CommitmentId;
  dueDate: IsoDate;
  expected: Money;
  /** 'upcoming' is an open date of an earlier schedule; 'overdue' is never written. */
  status: 'matched' | 'skipped' | 'upcoming';
  transactionId: TransactionId | null;
  matchedAt: IsoTimestamp | null;
}

export type OccurrenceStatus = 'upcoming' | 'dueNow' | 'overdue' | 'matched' | 'skipped';

export interface OccurrenceView {
  commitmentId: CommitmentId;
  dueDate: IsoDate;
  expected: Money;
  status: OccurrenceStatus;
  transactionId: TransactionId | null;
  paidAmount: Money | null;
  paidOn: IsoDate | null;
  stored: boolean;
  manual: boolean;
  cardPaid: boolean;
}

export interface MatchCandidate {
  id: TransactionId;
  kind: 'out' | 'move';
  date: IsoDate;
  amount: Money;
  payeeId: PayeeId | null;
  categoryId: CategoryId | null;
  fromAccountId: AccountId | null;
  toAccountId: AccountId | null;
}

export interface CardDue {
  accountId: AccountId;
  dueDate: IsoDate;
  amountDue: Money;
  paid: { transactionId: TransactionId; date: IsoDate } | null;
  counted: Money;
}

export type PromisedItem =
  | {
      kind: 'bill' | 'move';
      commitmentId: CommitmentId;
      dueDate: IsoDate;
      status: 'upcoming' | 'dueNow' | 'overdue';
      amount: Money;
    }
  | { kind: 'card'; accountId: AccountId; dueDate: IsoDate; amount: Money };

export interface Promised {
  total: Money;
  items: PromisedItem[];
  /** False: M-12 has too little data (PL5-16). */
  known: boolean;
}

export interface LeftToSpend {
  available: Money;
  promised: Money;
  buffer: Money;
  left: Money;
}

/** No 'behind' (PL5-18). */
export type PaceLabel = 'none' | 'on' | 'ahead';

export interface LimitRow {
  limitId: LimitId;
  categoryId: CategoryId;
  limit: Money;
  spent: Money;
  remaining: Money;
  over: boolean;
  pace: PaceLabel;
  /** round(spent × 100 ÷ limit), for "X of Y, Z per cent" (L2). */
  percent: number;
  /** Layout number from 0 to 1. */
  fill: number;
  /** Layout number from 0 to 1: elapsed ÷ days. Null before day 5. */
  markerAt: number | null;
}

export interface LimitOption {
  amount: Money;
  isTypical: boolean;
}

export interface SpendingLimit {
  id: LimitId;
  categoryId: CategoryId;
  amount: Money;
  isActive: boolean;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}
