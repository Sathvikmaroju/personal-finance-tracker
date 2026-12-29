/** Entity types (engineering doc 03, doc 25 §3): immutable plain values. */
import type { Money } from './money';
import type { HhMm, IsoDate, IsoTimestamp } from './time';

export type AccountId = string;
export type CategoryId = string;
export type TransactionId = string;
export type PayeeId = string;
export type CommitmentId = string & { readonly __brand: 'CommitmentId' };
export type OccurrenceId = string & { readonly __brand: 'OccurrenceId' };
export type LimitId = string & { readonly __brand: 'LimitId' };

export type AccountClass = 'asset' | 'owed' | 'system';
/** `loan` stays in the schema but is rejected in P0 (D-03c, EX-07). */
export type AccountSubtype = 'cash' | 'bank' | 'upi_wallet' | 'savings' | 'card' | 'loan' | 'system';

export interface Account {
  readonly id: AccountId;
  readonly name: string;
  readonly icon: string;
  readonly class: AccountClass;
  readonly subtype: AccountSubtype;
  readonly countsAsAvailable: boolean;
  readonly dueDay: number | null;
  readonly isSystem: boolean;
  readonly isArchived: boolean;
  readonly isPrivate: boolean;
  readonly sortOrder: number;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export type CategoryKind = 'in' | 'out';

export interface Category {
  readonly id: CategoryId;
  readonly name: string;
  readonly icon: string;
  readonly kind: CategoryKind;
  readonly essentialDefault: boolean;
  readonly repeatingDefault: boolean;
  readonly isSystem: boolean;
  readonly sortOrder: number;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export type TransactionKind = 'out' | 'in' | 'move' | 'back' | 'correction' | 'start';

export interface Transaction {
  readonly id: TransactionId;
  readonly kind: TransactionKind;
  readonly amount: Money;
  readonly date: IsoDate;
  readonly time: HhMm | null;
  readonly fromAccountId: AccountId | null;
  readonly toAccountId: AccountId | null;
  readonly categoryId: CategoryId | null;
  readonly payeeId: PayeeId | null;
  readonly note: string | null;
  readonly essential: boolean | null;
  readonly repeating: boolean | null;
  readonly backOfId: TransactionId | null;
  readonly commitmentId: string | null;
  readonly groupId: string | null;
  readonly outsideLabel: string | null;
  readonly excludeFromTypical: boolean;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

/** A row of `balance_checks` (doc 03 §9). Amounts are signed as the derived balance: negative means owed. */
export interface BalanceCheck {
  readonly id: string;
  readonly accountId: AccountId;
  readonly checkedAt: IsoTimestamp;
  readonly userReported: Money;
  readonly appBalance: Money;
  /** Negative: more money gone than recorded. Positive: more money present, or a card owing less (INV-16). */
  readonly difference: Money;
  readonly outcome: 'corrected' | 'ignored';
  readonly resultingTransactionId: TransactionId | null;
  readonly undoneAt: IsoTimestamp | null;
}

export type Theme = 'system' | 'light' | 'dark';
export type Palette = 'sage' | 'warm' | 'sophisticated' | 'emerald' | 'midnight' | 'berry' | 'ink' | 'slate';

/** The preferences row (doc 03 §10): only the columns the app reads. Show paise and follow-system wait for G-60. */
export interface Preferences {
  readonly hideAll: boolean;
  readonly theme: Theme;
  readonly palette: Palette;
  readonly monthStartDay: number;
  readonly yearStartMonth: number;
  readonly showNotes: boolean;
  readonly decimals: number;
  readonly onboardingDone: boolean;
  /** Kept back from Left to spend (doc 06 M-13, PL5-13). */
  readonly bufferPaise: Money;
  /** When the last verified backup was written on this device, or null (PL7-23). A device fact: a restore keeps it. */
  readonly lastBackupAt: IsoTimestamp | null;
}

/** Fixed IDs of the system rows seeded in schema v1 (doc 03 §14). */
export const SYSTEM_IDS = {
  startingBalance: 'starting_balance',
  outside: 'outside',
  interest: 'interest',
  notRecorded: 'not_recorded',
} as const;
