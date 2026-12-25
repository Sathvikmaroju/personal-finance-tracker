/**
 * The single money-formatting utility (doc 13 §9, doc 25 §7). No other module formats money
 * (boundary rule 5, enforced by the B-FORMAT scan).
 *
 * Phase 1 form: "₹" with no space, Indian digit grouping, always two decimals, and a negative
 * shown as U+2212 before "₹". Owed display, D-13 row signs, the decimals preference and
 * abbreviations arrive in Phase 2 (G-60 is undecided).
 *
 * Works on the integer digits only: no floating-point division and no Intl.
 */
import { absMoney, isNegative, type Money } from '../../domain/money';

const MINUS = '−';

/** Indian grouping: the last three digits form one group, the rest form pairs. */
function groupIndian(rupees: string): string {
  if (rupees.length <= 3) return rupees;
  const last3 = rupees.slice(-3);
  let rest = rupees.slice(0, -3);
  const pairs: string[] = [];
  while (rest.length > 2) {
    pairs.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length > 0) pairs.unshift(rest);
  return `${pairs.join(',')},${last3}`;
}

export function formatMoney(amount: Money): string {
  // absMoney and isNegative assert INV-15, so a non-integer fails loudly here.
  const negative = isNegative(amount);
  const digits = String(absMoney(amount)).padStart(3, '0');
  const rupees = digits.slice(0, -2);
  const paiseDigits = digits.slice(-2);
  return `${negative ? MINUS : ''}₹${groupIndian(rupees)}.${paiseDigits}`;
}
