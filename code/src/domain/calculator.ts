/**
 * Amount calculator in exact integers (Q-5, Q-5a, FX-30, BD-39; design doc 32, doc 33).
 *
 * Pure domain code. Every value is an exact fraction of two bigints, so no
 * floating point touches a money path. × and ÷ bind before + and −, with no
 * brackets. The whole expression rounds once, half up, to the paisa. The
 * result is capped like typed input (9 rupee digits for Spent and Received,
 * 12 for Moved).
 */
import { negateMoney, paise, type Money } from './money';

/** The add-sheet chip: Spent, Received or Moved (prototype `kind`). */
export type AmountChip = 'out' | 'in' | 'move';

export type CalcResult =
  | { readonly ok: true; readonly amount: Money; readonly notice?: 'divide_by_zero_skipped' }
  | {
      readonly ok: false;
      readonly reason: 'below_zero' | 'over_cap' | 'empty';
    };

/** Rupee digits a user may type (and a result may reach): 9, or 12 for Moved. */
export function typedDigitCap(chip: AmountChip): 9 | 12 {
  return chip === 'move' ? 12 : 9;
}

const NUMBER_TEXT = /^(\d*)(?:\.(\d*))?$/;

/** Digits with at most one dot and 2 decimals to paise, by string slicing. `''` gives null. */
export function parseAmountInput(text: string): Money | null {
  const m = NUMBER_TEXT.exec(text);
  if (!m) return null;
  const whole = m[1] ?? '';
  const fraction = m[2] ?? '';
  if (whole === '' && fraction === '') return null;
  if (fraction.length > 2) return null;
  const digits = (whole === '' ? '0' : whole) + fraction.padEnd(2, '0');
  // Longer than any typed cap allows: not an amount (the UI cap makes this unreachable; never throw here).
  if (digits.length > 15) return null;
  const value = Number(digits);
  return paise(value);
}

/**
 * A typed balance, which may start with a minus (ASCII or U+2212) when the account can be overdrawn
 * (doc 30 P1-36: asset accounts). Otherwise the rules of `parseAmountInput`.
 */
export function parseSignedAmountInput(text: string, allowNegative: boolean): Money | null {
  if (!allowNegative || !(text.startsWith('-') || text.startsWith('\u2212'))) return parseAmountInput(text);
  const size = parseAmountInput(text.slice(1));
  return size === null ? null : negateMoney(size);
}

interface Fraction {
  readonly n: bigint;
  readonly d: bigint; // always > 0
}

type Op = '+' | '−' | '×' | '÷';

function fractionOf(text: string): Fraction | null {
  const m = NUMBER_TEXT.exec(text);
  if (!m) return null;
  const whole = m[1] ?? '';
  const fraction = m[2] ?? '';
  if (whole === '' && fraction === '') return null;
  return { n: BigInt((whole === '' ? '0' : whole) + fraction), d: 10n ** BigInt(fraction.length) };
}

/** Splits into numbers and operators. Null when the text is not a well-formed sum. */
function tokenize(text: string): { nums: Fraction[]; ops: Op[] } | null {
  const nums: Fraction[] = [];
  const ops: Op[] = [];
  let current = '';
  let expectNumber = true;
  const flush = (): boolean => {
    const f = fractionOf(current);
    if (!f) return false;
    nums.push(f);
    current = '';
    return true;
  };
  for (const ch of text) {
    if (ch === ' ') continue;
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      current += ch;
      expectNumber = false;
      continue;
    }
    const op: Op | null =
      ch === '+' ? '+' : ch === '−' || ch === '-' ? '−' : ch === '×' || ch === '*' ? '×' : ch === '÷' || ch === '/' ? '÷' : null;
    if (!op || expectNumber) return null;
    if (!flush()) return null;
    ops.push(op);
    expectNumber = true;
  }
  if (!expectNumber) {
    if (!flush()) return null;
  } else if (ops.length > 0) {
    ops.pop(); // a trailing operator is dropped (prototype line 2038)
  }
  if (nums.length === 0) return null;
  return { nums, ops };
}

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/** Evaluates a typed sum. Standard precedence, exact arithmetic, one half-up rounding. */
export function evaluateExpression(text: string, capRupeeDigits: 9 | 12): CalcResult {
  const parsed = tokenize(text);
  if (!parsed) return { ok: false, reason: 'empty' };
  const { nums, ops } = parsed;

  // First pass: × and ÷ fold into terms. Second pass: + and −.
  const terms: Fraction[] = [];
  const signs: ('+' | '−')[] = [];
  let cur = nums[0] as Fraction;
  let skipped = false;
  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i] as Op;
    const next = nums[i + 1] as Fraction;
    if (op === '×') {
      cur = { n: cur.n * next.n, d: cur.d * next.d };
    } else if (op === '÷') {
      // C-05, FX-30 b, BD-39: a divide by 0 is skipped; the rest of the sum stands and the caller says why.
      if (next.n === 0n) {
        skipped = true;
        continue;
      }
      cur = { n: cur.n * next.d, d: cur.d * next.n };
    } else {
      terms.push(cur);
      signs.push(op);
      cur = next;
    }
  }
  terms.push(cur);

  let total = terms[0] as Fraction;
  signs.forEach((sign, i) => {
    const t = terms[i + 1] as Fraction;
    const tn = sign === '+' ? t.n : -t.n;
    total = { n: total.n * t.d + tn * total.d, d: total.d * t.d };
  });

  // Paise = total × 100, rounded half up (toward +infinity on a tie).
  const scaledN = total.n * 100n;
  const rounded = floorDiv(2n * scaledN + total.d, 2n * total.d);
  if (rounded < 0n) return { ok: false, reason: 'below_zero' };
  if (rounded >= 10n ** BigInt(capRupeeDigits + 2)) return { ok: false, reason: 'over_cap' };
  const amount = paise(Number(rounded));
  return skipped ? { ok: true, amount, notice: 'divide_by_zero_skipped' } : { ok: true, amount };
}
