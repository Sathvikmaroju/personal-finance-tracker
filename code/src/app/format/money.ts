/**
 * The single money-formatting utility (doc 13 §9, doc 25 §7). No other module formats money
 * (boundary rule 5, enforced by the B-FORMAT scan).
 *
 * Base form: "₹" with no space, Indian digit grouping, always two decimals, and a negative
 * shown as U+2212 before "₹". Phase 2 adds the D-13 signed row and detail forms, owed display
 * (BD-11) and the masked text. There is no "show paise" switch (G-60 is undecided): a list row
 * drops a trailing ".00" (doc 13 §9), a detail view keeps two decimals.
 *
 * Works on the integer digits only: no floating-point division and no Intl.
 */
import { absMoney, isNegative, isZero, type Money } from '../../domain/money';
import { SYSTEM_IDS, type AccountClass, type Transaction } from '../../domain/entities';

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

export type RowSignChar = '+' | '−' | 'none';

function signed(amount: Money, sign: RowSignChar, dropZeroPaise: boolean): string {
  const abs = absMoney(amount);
  let body = formatMoney(abs);
  if (dropZeroPaise && body.endsWith('.00')) body = body.slice(0, -3);
  // Zero never carries a sign: no "−₹0" or "+₹0" (prototype line 1299).
  if (isZero(abs) || sign === 'none') return body;
  return `${sign}${body}`;
}

/** A list row: a trailing ".00" is dropped. The sign is given by `rowSign` (D-13). */
export function formatMoneyRow(amount: Money, sign: RowSignChar): string {
  return signed(amount, sign, true);
}

/** A detail view: always two decimals. */
export function formatMoneyDetail(amount: Money, sign: RowSignChar): string {
  return signed(amount, sign, false);
}

/** `owed ₹18,400` (word first, prototype line 3928): absolute value, no sign (BD-11). */
export function formatOwed(amountOwed: Money): string {
  return `owed ${signed(amountOwed, 'none', true)}`;
}

/**
 * An account balance: an overdrawn asset shows `−₹1,200` with the label. An owed account stores the amount owed as a
 * negative balance and reads `owed ₹X` (BD-11); a positive balance is prepaid and reads `₹X in credit` (doc 02, "Owed").
 */
export function formatBalance(
  accountClass: AccountClass,
  balance: Money,
): { text: string; label: 'overdrawn' | null } {
  if (accountClass === 'owed') {
    if (isNegative(balance) || isZero(balance)) return { text: formatOwed(balance), label: null };
    return { text: `${signed(balance, 'none', true)} in credit`, label: null };
  }
  const overdrawn = isNegative(balance);
  return { text: signed(balance, overdrawn ? MINUS : 'none', true), label: overdrawn ? 'overdrawn' : null };
}

/**
 * The keypad display (FX-30 a): the raw typed text with grouping, so "34." stays "₹34." and
 * "1200." shows "₹1,200.". Empty input shows "₹0". The text is never parsed to a number here.
 */
export function formatTypedAmount(typed: string): string {
  const dot = typed.indexOf('.');
  const whole = dot === -1 ? typed : typed.slice(0, dot);
  const rest = dot === -1 ? '' : typed.slice(dot);
  const rupees = whole.replace(/^0+(?=\d)/, '');
  return `₹${groupIndian(rupees === '' ? '0' : rupees)}${rest}`;
}

export const MASKED = '₹•••••';
export const MASKED_LABEL = 'Amount hidden';

/** The D-13 sign of a transaction row. A move shows no sign when no account is in view (BD-12). */
export function rowSign(
  row: Pick<Transaction, 'kind' | 'fromAccountId' | 'toAccountId'>,
  accountInView?: string,
): RowSignChar {
  switch (row.kind) {
    case 'out':
      return '−';
    case 'in':
    case 'back':
      return '+';
    case 'start':
      // Doc 04 §4: the account is the to side for a balance >= 0, the from side for a negative one.
      if (accountInView !== undefined) return row.toAccountId === accountInView ? '+' : '−';
      return row.fromAccountId === SYSTEM_IDS.startingBalance ? '+' : '−';
    case 'correction':
      return row.toAccountId !== null ? '+' : '−';
    case 'move':
      if (accountInView === undefined) return 'none';
      if (row.fromAccountId === accountInView) return '−';
      if (row.toAccountId === accountInView) return '+';
      return 'none';
  }
}
