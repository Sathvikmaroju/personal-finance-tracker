/**
 * Money: an integer number of paise (engineering doc 25 §2, doc 30 §4).
 *
 * The brand stops a raw number from entering the money path at compile time.
 * Every constructor and operation also asserts Number.isSafeInteger at run time
 * (INV-15), so a fraction, NaN, Infinity or an overflow fails loudly instead of
 * rounding silently.
 */
export type Money = number & { readonly __brand: 'Money' };

/** Thrown when a value would break INV-15. The message never contains the value (doc 20 §3). */
export class MoneyIntegrityError extends Error {
  readonly rule = 'INV-15';

  constructor(operation: string) {
    super(`INV-15: ${operation} produced a value that is not a safe whole number of paise`);
    this.name = 'MoneyIntegrityError';
  }
}

function checked(value: number, operation: string): Money {
  if (!Number.isSafeInteger(value)) throw new MoneyIntegrityError(operation);
  // Normalise -0 to 0 so equality and display never see a negative zero.
  return (value === 0 ? 0 : value) as Money;
}

export function paise(n: number): Money {
  return checked(n, 'paise');
}

export const ZERO_MONEY: Money = paise(0);

export function addMoney(a: Money, b: Money): Money {
  return checked(checked(a, 'add') + checked(b, 'add'), 'add');
}

export function subtractMoney(a: Money, b: Money): Money {
  return checked(checked(a, 'subtract') - checked(b, 'subtract'), 'subtract');
}

export function negateMoney(a: Money): Money {
  return checked(-checked(a, 'negate'), 'negate');
}

export function absMoney(a: Money): Money {
  return checked(Math.abs(checked(a, 'abs')), 'abs');
}

export function sumMoney(xs: readonly Money[]): Money {
  let total = ZERO_MONEY;
  for (const x of xs) total = addMoney(total, x);
  return total;
}

export function compareMoney(a: Money, b: Money): -1 | 0 | 1 {
  const x = checked(a, 'compare');
  const y = checked(b, 'compare');
  return x < y ? -1 : x > y ? 1 : 0;
}

export function isNegative(a: Money): boolean {
  return checked(a, 'isNegative') < 0;
}

export function isZero(a: Money): boolean {
  return checked(a, 'isZero') === 0;
}
