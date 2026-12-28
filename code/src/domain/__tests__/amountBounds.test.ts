/**
 * The upper bound on every entered amount (Phase 7 Task 2; OQ7-2: the keypad's caps).
 */
import { MAX_BALANCE_PAISE, MAX_ENTRY_PAISE, withinEntryBound } from '../amountBounds';
import { evaluateExpression, parseAmountInput, typedDigitCap } from '../calculator';
import { paise } from '../money';

test('the caps are ₹99,99,99,999.99 and, for moves and balances, ₹9,99,99,99,99,999.99', () => {
  expect(MAX_ENTRY_PAISE).toBe(99_999_999_999);
  expect(MAX_BALANCE_PAISE).toBe(99_999_999_999_999);
});

test.each([
  ['entry', 'out', MAX_ENTRY_PAISE],
  ['balance', 'move', MAX_BALANCE_PAISE],
] as const)('the %s cap is the largest value the keypad takes for %s', (_kind, chip, cap) => {
  const largest = `${'9'.repeat(typedDigitCap(chip))}.99`;
  expect(parseAmountInput(largest)).toBe(cap);
  expect(evaluateExpression(largest, typedDigitCap(chip))).toEqual({ ok: true, amount: cap });
  expect(evaluateExpression(`${largest}+0.01`, typedDigitCap(chip))).toEqual({ ok: false, reason: 'over_cap' });
});

test('withinEntryBound accepts the cap and refuses one paisa more, for either sign', () => {
  expect(withinEntryBound(paise(99_999_999_999), 'entry')).toBe(true);
  expect(withinEntryBound(paise(100_000_000_000), 'entry')).toBe(false);
  expect(withinEntryBound(paise(99_999_999_999_999), 'balance')).toBe(true);
  expect(withinEntryBound(paise(100_000_000_000_000), 'balance')).toBe(false);
  // A balance may be negative: an overdrawn account, or an amount owed.
  expect(withinEntryBound(paise(-99_999_999_999_999), 'balance')).toBe(true);
  expect(withinEntryBound(paise(-100_000_000_000_000), 'balance')).toBe(false);
});
