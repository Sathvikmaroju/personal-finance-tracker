/**
 * Bill amounts (Phase 5 Task 4; G-46, P5-8, PL5-8, PL5-9, PL5-10). Every amount is a literal in paise.
 */
import { paise } from '../../money';
import type { Cadence } from '../../planning';
import { isPriceChange, monthlyLoad, presetAmounts, priceChange, setAside } from '../amounts';

const rs = (rupees: number) => paise(rupees * 100);
const bill = (rupees: number, cadence: Cadence = 'monthly') => ({ expected: rs(rupees), cadence });

describe('isPriceChange (G-46: at least 5 per cent and at least Rs 100)', () => {
  test('both bounds are inclusive', () => {
    expect(isPriceChange(rs(2_000), rs(2_100))).toBe(true);
    expect(isPriceChange(rs(2_000), rs(2_099))).toBe(false);
  });

  test('a fall counts as a rise does', () => {
    expect(isPriceChange(rs(649), rs(549))).toBe(true);
    expect(isPriceChange(rs(649), rs(599))).toBe(false);
  });

  test('5 per cent without Rs 100, or Rs 100 without 5 per cent, is not a change', () => {
    expect(isPriceChange(rs(1_000), rs(1_060))).toBe(false);
    expect(isPriceChange(rs(100_000), rs(104_000))).toBe(false);
  });

  test('refuses a value outside the safe integers (INV-15)', () => {
    expect(() => isPriceChange(paise(Number.MAX_SAFE_INTEGER), paise(1))).toThrow('INV-15');
  });
});

describe('priceChange', () => {
  test('gives the direction and the difference over a year', () => {
    expect(priceChange(rs(649), rs(549), 'monthly')).toEqual({ direction: 'down', perYear: rs(1_200) });
    expect(priceChange(rs(549), rs(649), 'monthly')).toEqual({ direction: 'up', perYear: rs(1_200) });
  });

  // BD-71: the prototype multiplies by 12 for every cadence; a year holds 4 quarterly and 1 yearly payment.
  test('a quarterly bill is paid 4 times a year', () => {
    expect(priceChange(rs(3_000), rs(3_300), 'quarterly')).toEqual({ direction: 'up', perYear: rs(1_200) });
  });

  test('a yearly bill is paid once a year', () => {
    expect(priceChange(rs(12_000), rs(13_000), 'annual')).toEqual({ direction: 'up', perYear: rs(1_000) });
  });
});

describe('presetAmounts (G-46: plus and minus 10 per cent, half up to the rupee)', () => {
  test('rounds to whole rupees', () => {
    expect(presetAmounts(rs(649))).toEqual({ up: rs(714), down: rs(584) });
    expect(presetAmounts(rs(2_000))).toEqual({ up: rs(2_200), down: rs(1_800) });
  });

  test('a half rupee rounds up', () => {
    expect(presetAmounts(rs(15))).toEqual({ up: rs(17), down: rs(14) });
  });
});

describe('monthlyLoad (PL5-8)', () => {
  test('monthly, yearly and quarterly terms add to one monthly figure', () => {
    expect(monthlyLoad([bill(22_000), bill(12_000, 'annual'), bill(900, 'quarterly')])).toBe(rs(23_300));
  });

  test('each term rounds half up to the paise before the sum', () => {
    // 100 paise a year = 8.33 (to 8); 6 paise a year = 0.5 (to 1); 200 paise a quarter = 66.67 (to 67)
    const terms: { expected: ReturnType<typeof paise>; cadence: Cadence }[] = [
      { expected: paise(100), cadence: 'annual' },
      { expected: paise(6), cadence: 'annual' },
      { expected: paise(200), cadence: 'quarterly' },
    ];
    expect(monthlyLoad(terms)).toBe(76);
  });

  test('no bills is zero', () => {
    expect(monthlyLoad([])).toBe(0);
  });
});

describe('setAside (P5-8, PL5-9)', () => {
  test('a monthly bill has none', () => {
    expect(setAside(bill(22_000), '2026-09-05', '2026-08-16', 1)).toBeNull();
  });

  test('spreads the amount over the months left', () => {
    expect(setAside(bill(12_000, 'annual'), '2026-12-10', '2026-08-16', 1)).toEqual({ months: 4, perMonth: rs(3_000) });
  });

  test('due in this period, or earlier, is one month', () => {
    expect(setAside(bill(12_000, 'annual'), '2026-08-28', '2026-08-16', 1)).toEqual({ months: 1, perMonth: rs(12_000) });
    expect(setAside(bill(12_000, 'annual'), '2026-07-28', '2026-08-16', 1)).toEqual({ months: 1, perMonth: rs(12_000) });
  });

  test('rounds up to the whole rupee', () => {
    expect(setAside(bill(1_000, 'quarterly'), '2026-11-10', '2026-08-16', 1)).toEqual({ months: 3, perMonth: rs(334) });
  });

  test('counts months over the year end', () => {
    expect(setAside(bill(12_000, 'annual'), '2027-02-05', '2026-12-27', 1)).toEqual({ months: 2, perMonth: rs(6_000) });
  });

  test('counts periods, not calendar months, with month start day 25', () => {
    // today is in the July period; 10 December is in the November period
    expect(setAside(bill(12_000, 'annual'), '2026-12-10', '2026-08-16', 25)).toEqual({ months: 4, perMonth: rs(3_000) });
    // 26 August is one period ahead of 16 August
    expect(setAside(bill(12_000, 'annual'), '2026-08-26', '2026-08-16', 25)).toEqual({ months: 1, perMonth: rs(12_000) });
    expect(setAside(bill(12_000, 'annual'), '2026-12-25', '2026-08-16', 25)).toEqual({ months: 5, perMonth: rs(2_400) });
  });
});
