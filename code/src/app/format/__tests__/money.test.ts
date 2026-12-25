import { paise } from '../../../domain/money';
import { formatMoney } from '../money';

test.each([
  [0, '₹0.00'],
  [5, '₹0.05'],
  [99, '₹0.99'],
  [100, '₹1.00'],
  [34000, '₹340.00'],
  [99999, '₹999.99'],
  [100000, '₹1,000.00'],
  [1234500, '₹12,345.00'],
  [10000000, '₹1,00,000.00'],
  [123456789, '₹12,34,567.89'],
  [-0, '₹0.00'],
  [123456700, '₹12,34,567.00'],
  [-120000, '−₹1,200.00'],
  [-5, '−₹0.05'],
  [1234567890123, '₹12,34,56,78,901.23'],
  [Number.MAX_SAFE_INTEGER, '₹9,00,71,99,25,47,409.91'],
  [-Number.MAX_SAFE_INTEGER, '−₹9,00,71,99,25,47,409.91'],
])('formatMoney(%p) = %p', (p, s) => expect(formatMoney(paise(p))).toBe(s));

test('the minus sign is U+2212, never a hyphen', () => {
  const s = formatMoney(paise(-1));
  expect(s.codePointAt(0)).toBe(0x2212);
  expect(s).not.toContain('-');
});

test('a value that is not a safe integer fails loudly (INV-15)', () => {
  expect(() => formatMoney(1.5 as never)).toThrow(/INV-15/);
});
