import { paise } from '../../../domain/money';
import { SYSTEM_IDS, type Transaction } from '../../../domain/entities';
import {
  formatBalance,
  formatMoney,
  formatMoneyDetail,
  formatMoneyRow,
  formatOwed,
  formatTypedAmount,
  MASKED,
  MASKED_LABEL,
  rowSign,
} from '../money';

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

describe('Phase 2 T12 forms', () => {
  const row = (
    kind: Transaction['kind'],
    from: string | null,
    to: string | null,
  ): Pick<Transaction, 'kind' | 'fromAccountId' | 'toAccountId'> => ({ kind, fromAccountId: from, toAccountId: to });
  const SB = SYSTEM_IDS.startingBalance;

  test('row form drops a trailing .00 and keeps paise', () => {
    expect(formatMoneyRow(paise(34000), '−')).toBe('−₹340');
    expect(formatMoneyRow(paise(34050), '+')).toBe('+₹340.50');
    expect(formatMoneyRow(paise(34000), 'none')).toBe('₹340');
    expect(formatMoneyRow(paise(10000000), '+')).toBe('+₹1,00,000');
  });
  test('detail form always has two decimals', () => {
    expect(formatMoneyDetail(paise(34000), '−')).toBe('−₹340.00');
    expect(formatMoneyDetail(paise(34050), '+')).toBe('+₹340.50');
    expect(formatMoneyDetail(paise(34000), 'none')).toBe('₹340.00');
    expect(formatMoneyDetail(paise(12345600), '+')).toBe('+₹1,23,456.00');
  });
  test('zero gets no sign', () => {
    expect(formatMoneyRow(paise(0), '−')).toBe('₹0');
    expect(formatMoneyRow(paise(0), '+')).toBe('₹0');
    expect(formatMoneyDetail(paise(0), '−')).toBe('₹0.00');
  });
  test('the sign uses U+2212', () => {
    expect(formatMoneyRow(paise(100), '−').codePointAt(0)).toBe(0x2212);
  });
  test('owed shows the absolute value and the word owed', () => {
    // BD-11 (highest source) adopts prototype line 3928: the word comes first. Source-precedence
    // correction of the earlier "₹18,400 owed", not a weakened assertion.
    expect(formatOwed(paise(1840000))).toBe('owed ₹18,400');
    expect(formatOwed(paise(-1840000))).toBe('owed ₹18,400');
    expect(formatOwed(paise(1840050))).toBe('owed ₹18,400.50');
    expect(formatOwed(paise(12345600))).toBe('owed ₹1,23,456');
  });
  test('formatBalance', () => {
    expect(formatBalance('asset', paise(4250000))).toEqual({ text: '₹42,500', label: null });
    expect(formatBalance('asset', paise(-120000))).toEqual({ text: '−₹1,200', label: 'overdrawn' });
    // An owed account stores the amount owed as a negative balance (doc 02 "Owed"): negative reads "owed",
    // positive is prepaid and reads "in credit" (doc 02 line 28), zero reads "owed ₹0" (prototype 3928).
    expect(formatBalance('owed', paise(-1840000))).toEqual({ text: 'owed ₹18,400', label: null });
    expect(formatBalance('owed', paise(240000))).toEqual({ text: '₹2,400 in credit', label: null });
    expect(formatBalance('owed', paise(240050))).toEqual({ text: '₹2,400.50 in credit', label: null });
    expect(formatBalance('owed', paise(0))).toEqual({ text: 'owed ₹0', label: null });
  });
  test('masked constants', () => {
    expect(MASKED).toBe('₹•••••');
    expect(MASKED_LABEL).toBe('Amount hidden');
  });
  test('rowSign (D-13, BD-12)', () => {
    expect(rowSign(row('out', 'a', null))).toBe('−');
    expect(rowSign(row('in', null, 'a'))).toBe('+');
    expect(rowSign(row('back', null, 'a'))).toBe('+');
    expect(rowSign(row('correction', null, 'a'))).toBe('+');
    expect(rowSign(row('correction', 'a', null))).toBe('−');
    expect(rowSign(row('move', 'a', 'b'), 'a')).toBe('−');
    expect(rowSign(row('move', 'a', 'b'), 'b')).toBe('+');
    expect(rowSign(row('move', 'a', 'b'))).toBe('none');
    expect(rowSign(row('move', 'a', 'b'), 'c')).toBe('none');
  });
  test('rowSign for start rows (doc 04 §4)', () => {
    // Opening balance >= 0: starting_balance -> account.
    expect(rowSign(row('start', SB, 'a'), 'a')).toBe('+');
    expect(rowSign(row('start', SB, 'a'))).toBe('+');
    // Opening balance < 0: account -> starting_balance.
    expect(rowSign(row('start', 'a', SB), 'a')).toBe('−');
    expect(rowSign(row('start', 'a', SB))).toBe('−');
  });
});

describe('formatTypedAmount (FX-30 a)', () => {
  test.each([
    ['', '₹0'],
    ['0', '₹0'],
    ['5', '₹5'],
    ['34', '₹34'],
    ['34.', '₹34.'],
    ['34.5', '₹34.5'],
    ['340.50', '₹340.50'],
    ['1200', '₹1,200'],
    ['1200.', '₹1,200.'],
    ['123456789', '₹12,34,56,789'],
    ['0.', '₹0.'],
    ['0.05', '₹0.05'],
    ['.5', '₹0.5'],
    ['.', '₹0.'],
  ])('%j shows %j', (typed, shown) => {
    expect(formatTypedAmount(typed)).toBe(shown);
  });
});
