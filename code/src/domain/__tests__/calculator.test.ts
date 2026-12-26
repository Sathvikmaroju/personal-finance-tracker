/** @jest-environment node */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { evaluateExpression, parseAmountInput, parseSignedAmountInput, typedDigitCap } from '../calculator';

function amountOf(text: string, cap: 9 | 12 = 9): number {
  const r = evaluateExpression(text, cap);
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r.amount;
}

describe('evaluateExpression (Q-5, Q-5a, FX-30)', () => {
  it('multiplies before adding (340+120×2 = ₹580)', () => {
    expect(amountOf('340+120×2')).toBe(58000);
  });
  it('divides before subtracting', () => {
    expect(amountOf('100−60÷2')).toBe(7000);
  });
  it('adds decimals exactly (0.1+0.2 = ₹0.30)', () => {
    expect(amountOf('0.1+0.2')).toBe(30);
  });
  it('rounds a division to the paisa (100÷3 = ₹33.33)', () => {
    expect(amountOf('100÷3')).toBe(3333);
  });
  it('rounds half up (2÷3 = ₹0.67; 0.005 = ₹0.01)', () => {
    expect(amountOf('2÷3')).toBe(67);
    expect(amountOf('0.005×1')).toBe(1);
    expect(amountOf('0.004×1')).toBe(0);
  });
  it('rounds the whole expression once, not each step', () => {
    expect(amountOf('100÷3×3')).toBe(10000);
  });
  it('drops a trailing operator (340+ = ₹340)', () => {
    expect(amountOf('340+')).toBe(34000);
  });
  it('accepts ASCII operators too', () => {
    expect(amountOf('340+120*2')).toBe(58000);
    expect(amountOf('10-4/2')).toBe(800);
  });
  it('reports below_zero for a negative result', () => {
    expect(evaluateExpression('10−20', 9)).toEqual({ ok: false, reason: 'below_zero' });
  });
  it('skips a divide by 0, keeps the rest of the sum and says why (C-05, FX-30 b, BD-39)', () => {
    expect(evaluateExpression('100÷0', 9)).toEqual({ ok: true, amount: 10000, notice: 'divide_by_zero_skipped' });
    expect(evaluateExpression('5+100÷0', 9)).toEqual({ ok: true, amount: 10500, notice: 'divide_by_zero_skipped' });
    expect(evaluateExpression('100÷0×2', 9)).toEqual({ ok: true, amount: 20000, notice: 'divide_by_zero_skipped' });
  });
  it('gives no notice when nothing was skipped', () => {
    expect(evaluateExpression('100÷4', 9)).toEqual({ ok: true, amount: 2500 });
  });
  it('evaluates a mixed chain with precedence', () => {
    expect(evaluateExpression('2+3×4−6÷2', 9)).toEqual({ ok: true, amount: 1100 });
  });
  it('parses a leading dot and rejects an over-long digit string without throwing', () => {
    expect(parseAmountInput('.5')).toBe(50);
    expect(parseAmountInput('9'.repeat(20))).toBeNull();
  });
  it('reports empty for no digits', () => {
    expect(evaluateExpression('', 9)).toEqual({ ok: false, reason: 'empty' });
    expect(evaluateExpression('+', 9)).toEqual({ ok: false, reason: 'empty' });
  });
  it('caps a result like typed input (FX-30 c, BD-39)', () => {
    expect(evaluateExpression('99999999×99999999', 9)).toEqual({ ok: false, reason: 'over_cap' });
    expect(amountOf('999999999×1', 9)).toBe(99999999900);
    expect(evaluateExpression('9999999999×1', 9)).toEqual({ ok: false, reason: 'over_cap' });
    expect(amountOf('9999999999×1', 12)).toBe(999999999900);
    expect(evaluateExpression('9999999999999×1', 12)).toEqual({ ok: false, reason: 'over_cap' });
  });
  it('caps a result that rounds up past the cap', () => {
    expect(evaluateExpression('999999999.999×1', 9)).toEqual({ ok: false, reason: 'over_cap' });
  });
  it('stays exact where floating point would not', () => {
    expect(amountOf('99999999.99×1')).toBe(9999999999);
    expect(amountOf('0.07×100')).toBe(700);
  });
});

describe('parseAmountInput', () => {
  it('parses digits to paise by string slicing', () => {
    expect(parseAmountInput('340')).toBe(34000);
    expect(parseAmountInput('34.5')).toBe(3450);
    expect(parseAmountInput('34.56')).toBe(3456);
    expect(parseAmountInput('0.07')).toBe(7);
  });
  it('treats a trailing dot as whole rupees (34. = 3400)', () => {
    expect(parseAmountInput('34.')).toBe(3400);
  });
  it('returns null for empty, 3 decimals, 2 dots or junk', () => {
    expect(parseAmountInput('')).toBeNull();
    expect(parseAmountInput('34.567')).toBeNull();
    expect(parseAmountInput('1.2.3')).toBeNull();
    expect(parseAmountInput('abc')).toBeNull();
    expect(parseAmountInput('.')).toBeNull();
  });
});

describe('parseSignedAmountInput (doc 30 P1-36: a leading minus on asset accounts)', () => {
  it('reads a leading minus, ASCII or U+2212, when negatives are allowed', () => {
    expect(parseSignedAmountInput('-1200', true)).toBe(-120000);
    expect(parseSignedAmountInput('\u22121200', true)).toBe(-120000);
    expect(parseSignedAmountInput('-0.50', true)).toBe(-50);
  });
  it('refuses a minus when negatives are not allowed', () => {
    expect(parseSignedAmountInput('-1200', false)).toBeNull();
    expect(parseSignedAmountInput('\u22121200', false)).toBeNull();
  });
  it('reads a plain amount like parseAmountInput', () => {
    expect(parseSignedAmountInput('1200', true)).toBe(120000);
    expect(parseSignedAmountInput('34.5', false)).toBe(3450);
    expect(Object.is(parseSignedAmountInput('-0', true), 0)).toBe(true);
  });
  it('returns null for a lone or doubled minus, a trailing minus or junk', () => {
    expect(parseSignedAmountInput('-', true)).toBeNull();
    expect(parseSignedAmountInput('--5', true)).toBeNull();
    expect(parseSignedAmountInput('5-', true)).toBeNull();
    expect(parseSignedAmountInput('-1.234', true)).toBeNull();
    expect(parseSignedAmountInput('', true)).toBeNull();
  });
});

describe('typedDigitCap', () => {
  it('is 9 for Spent and Received and 12 for Moved', () => {
    expect(typedDigitCap('out')).toBe(9);
    expect(typedDigitCap('in')).toBe(9);
    expect(typedDigitCap('move')).toBe(12);
  });
});

describe('calculator source', () => {
  it('uses no floating point on the money path', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'calculator.ts'), 'utf8');
    expect(src).not.toMatch(/parseFloat/);
    expect(src).not.toMatch(/\/\s*100\b/);
    expect(src).not.toMatch(/Math\.round/);
  });
});
