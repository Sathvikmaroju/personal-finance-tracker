/**
 * The upper bound on every entered amount (Phase 7 Task 2; OQ7-2: the keypad's caps, `typedDigitCap`).
 * A restore does not apply it (PL7-20). Pure domain code.
 */
import { absMoney, paise, type Money } from './money';

/** 99,99,99,999.99 rupees: every entered amount but the two below. */
export const MAX_ENTRY_PAISE: Money = paise(99_999_999_999);

/** 9,99,99,99,99,999.99 rupees: a move, and an opening or checked balance. */
export const MAX_BALANCE_PAISE: Money = paise(99_999_999_999_999);

/** True when the size of `amount` is within the cap. A balance may be negative, so the sign is ignored. */
export function withinEntryBound(amount: Money, kind: 'entry' | 'balance'): boolean {
  return absMoney(amount) <= (kind === 'entry' ? MAX_ENTRY_PAISE : MAX_BALANCE_PAISE);
}
