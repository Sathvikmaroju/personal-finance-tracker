/**
 * Payee rules (doc 03 §3, FX-44, G-33). Pure domain code: no framework, no I/O.
 */
import type { CategoryId, PayeeId } from './entities';
import { validationError, type ValidationError } from './errors';
import type { IsoTimestamp } from './time';
import { charLength } from './validation/accountRules';

export const PAYEE_NAME_MAX = 60;
/** Payee chips on an empty payee field (G-33). */
export const PAYEE_CHIP_LIMIT = 6;
/** Fewer characters than this give no suggestions (doc 26 §4, C-08). */
export const PAYEE_SUGGEST_MIN_CHARS = 3;

export interface Payee {
  readonly id: PayeeId;
  /** As typed. */
  readonly name: string;
  readonly normalizedName: string;
  readonly usualCategoryId: CategoryId | null;
  readonly timesUsed: number;
  readonly firstSeen: IsoTimestamp;
  readonly lastSeen: IsoTimestamp;
}

/**
 * The match key (doc 03 §3): lowercase (`toLowerCase`), strip punctuation, collapse whitespace, trim.
 * Punctuation is ASCII punctuation and the Unicode General Punctuation block U+2000-U+206F; letters and digits
 * of any script stay. No accent fold. A name of only punctuation falls back to its lowercased, collapsed form,
 * so the key is never empty (`ck_payees_normalized_name`).
 */
export function normalizePayeeName(name: string): string {
  const collapse = (t: string) => t.replace(/\s+/g, ' ').trim();
  const lower = name.toLowerCase();
  const stripped = collapse(lower.replace(/[!-/:-@[-`{-~\u2000-\u206f]/g, ''));
  return stripped === '' ? collapse(lower) : stripped;
}

/** 1 to 60 characters (code points) after trimming. */
export function validatePayeeName(name: string): ValidationError | null {
  const n = charLength(name.trim());
  return n < 1 || n > PAYEE_NAME_MAX ? validationError('payeeName', 'payee_name_length') : null;
}
