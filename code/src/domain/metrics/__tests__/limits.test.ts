import { DEFAULT_CATEGORIES } from '../../defaultCategories';
import type { Category, CategoryId, LimitId } from '../../entities';
import { paise } from '../../money';
import { periodRange } from '../../periods';
import type { LimitRow, SpendingLimit } from '../../planning';
import { isBelowTypical, isLimitEligible, limitOptions, limitRow, onTrack, withoutLimitOrder } from '../limits';

const limit = (amount: number): SpendingLimit => ({
  id: 'l1' as LimitId,
  categoryId: 'c1',
  amount: paise(amount),
  isActive: true,
  createdAt: '2026-01-01T00:00:00+05:30',
  updatedAt: '2026-01-01T00:00:00+05:30',
});

const SEPTEMBER = periodRange({ month: '2026-09' }, '2026-09-15', 1); // 30 days
const on = (day: number) => `2026-09-${String(day).padStart(2, '0')}`;
const row = (amount: number, spent: number, day: number): LimitRow =>
  limitRow(limit(amount), paise(spent), SEPTEMBER, on(day));

describe('limit progress (M-14)', () => {
  test('carries the amounts, the signed remainder, the per cent and the fill', () => {
    expect(row(600_000, 450_000, 15)).toEqual({
      limitId: 'l1',
      categoryId: 'c1',
      limit: 600_000,
      spent: 450_000,
      remaining: 150_000,
      over: false,
      pace: 'ahead',
      percent: 75,
      fill: 0.75,
      markerAt: 0.5,
    });
  });

  test('the per cent rounds half up', () => {
    expect(row(20_000, 100, 15).percent).toBe(1);
    expect(row(20_000, 99, 15).percent).toBe(0);
  });

  test('over the limit: over is true, the fill stops at 1 and it is never ahead', () => {
    const r = row(600_000, 700_000, 16);
    expect(r).toMatchObject({ over: true, remaining: -100_000, percent: 117, fill: 1, pace: 'on' });
  });

  test('spending exactly the limit is not over', () => {
    expect(row(600_000, 600_000, 30)).toMatchObject({ over: false, remaining: 0, fill: 1 });
  });

  test('more money back than spent keeps the fill at 0', () => {
    expect(row(600_000, -5_000, 16)).toMatchObject({ fill: 0, over: false, pace: 'on', remaining: 605_000 });
  });
});

describe('limit pace (M-15, Q-7, PL5-18)', () => {
  test('T-44: no pace label and no marker before day 5', () => {
    expect(row(600_000, 300_000, 3)).toMatchObject({ pace: 'none', markerAt: null, percent: 50 });
    expect(row(600_000, 300_000, 4)).toMatchObject({ pace: 'none', markerAt: null });
  });

  test('T-44: a label and a marker from day 5', () => {
    expect(row(600_000, 100_000, 5)).toMatchObject({ pace: 'on', markerAt: 5 / 30 });
  });

  test('P1-15: pace 1.30 is not ahead up to day 10, and is from day 11', () => {
    expect(row(600_000, 208_000, 8).pace).toBe('on');
    expect(row(600_000, 260_000, 10).pace).toBe('on');
    expect(row(600_000, 286_000, 11).pace).toBe('ahead');
  });

  test('pace 1.20 on day 16 is on pace', () => {
    expect(row(600_000, 384_000, 16).pace).toBe('on');
  });

  test('ahead needs a pace above 1.25, not equal to it', () => {
    expect(row(400_000, 250_000, 15).pace).toBe('on');
    expect(row(400_000, 250_001, 15).pace).toBe('ahead');
  });

  test('day 11: a projected overrun of ₹300 is ahead, ₹299 is on pace', () => {
    // 48,400 paise by day 11 of 30 projects to 132,000.
    expect(row(102_000, 48_400, 11).pace).toBe('ahead');
    expect(row(102_100, 48_400, 11).pace).toBe('on');
  });

  test('the projected month rounds half up to the paisa', () => {
    // 52,001 paise by day 12 of 30 projects to 130,002.5, so 130,003.
    expect(row(100_003, 52_001, 12).pace).toBe('ahead');
    expect(row(100_004, 52_001, 12).pace).toBe('on');
  });

  test('a slow month has no behind label', () => {
    expect(row(600_000, 224_000, 16).pace).toBe('on');
  });

  test('a period that has not begun has no pace', () => {
    expect(limitRow(limit(600_000), paise(0), SEPTEMBER, '2026-08-31')).toMatchObject({ pace: 'none', markerAt: null });
  });
});

test('on track counts the rows that are neither over nor ahead', () => {
  const fine = row(600_000, 100_000, 16);
  const over = row(600_000, 700_000, 16);
  const ahead = row(600_000, 450_000, 16);
  expect(onTrack([fine, fine, over, fine, fine])).toEqual({ ok: 4, total: 5, over: 1 });
  expect(onTrack([fine, ahead, over])).toEqual({ ok: 1, total: 3, over: 1 });
  expect(onTrack([])).toEqual({ ok: 0, total: 0, over: 0 });
});

const seeded: Category[] = DEFAULT_CATEGORIES.map((c, i) => ({
  ...c,
  id: c.name,
  isSystem: false,
  sortOrder: i,
  createdAt: '2026-01-01T00:00:00+05:30',
  updatedAt: '2026-01-01T00:00:00+05:30',
}));
const named = (name: string) => seeded.find((c) => c.name === name)!;
const interest: Category = { ...named('Other'), id: 'interest', name: 'Interest & charges', isSystem: true };

describe('eligibility (P5-3, PL5-17)', () => {
  test('any non-repeating spending category, Must-pay included', () => {
    expect(isLimitEligible(named('Food & Groceries'))).toBe(true);
    expect(isLimitEligible(named('Eating Out'))).toBe(true);
  });

  test('not a repeating, system or money-in category', () => {
    expect(isLimitEligible(named('Home & Rent'))).toBe(false);
    expect(isLimitEligible(interest)).toBe(false);
    expect(isLimitEligible(named('Salary'))).toBe(false);
  });

  test('without a limit: every eligible category, Flexible first, then Must-pay, A to Z', () => {
    const limited = new Set<CategoryId>(['Shopping']);
    expect(withoutLimitOrder([...seeded, interest], limited).map((c) => c.name)).toEqual([
      'Eating Out',
      'Entertainment',
      'Family & Gifts',
      'Other',
      'Transport',
      'Food & Groceries',
      'Health',
    ]);
  });
});

describe('suggested amounts (G-47)', () => {
  const amounts = (typical: number | null) =>
    limitOptions(typical === null ? null : paise(typical), null).options.map((o) => o.amount);

  test('without a typical month: ₹5,000 and ₹10,000', () => {
    expect(limitOptions(null, null)).toEqual({
      options: [
        { amount: 500_000, isTypical: false },
        { amount: 1_000_000, isTypical: false },
      ],
      customCurrent: null,
    });
  });

  test('typical first, then 1.2 × typical to the nearest ₹500, without repeats', () => {
    expect(limitOptions(paise(420_000), null).options).toEqual([
      { amount: 420_000, isTypical: true },
      { amount: 500_000, isTypical: false },
      { amount: 1_000_000, isTypical: false },
    ]);
    expect(amounts(800_000)).toEqual([800_000, 950_000, 500_000, 1_000_000]);
    expect(amounts(500_000)).toEqual([500_000, 600_000, 1_000_000]);
  });

  // Prototype 2555: `Math.round(med * 1.2 / 50000) * 50000 || 100000`. The ₹1,000 applies only when rounding gives ₹0.
  test('1.2 × typical becomes ₹1,000 only when it rounds to ₹0', () => {
    // 1.2 × ₹200 = ₹240, which rounds to ₹0.
    expect(amounts(20_000)).toEqual([20_000, 100_000, 500_000, 1_000_000]);
  });

  test('1.2 × typical that rounds to ₹500 stays ₹500', () => {
    // 1.2 × ₹600 = ₹720, which rounds to ₹500.
    expect(amounts(60_000)).toEqual([60_000, 50_000, 500_000, 1_000_000]);
  });

  test('a half step of ₹500 rounds up', () => {
    // 1.2 × ₹1,875 = ₹2,250.
    expect(amounts(187_500)[1]).toBe(250_000);
  });

  test('a current amount that is not offered is returned as the custom one', () => {
    expect(limitOptions(null, paise(300_000)).customCurrent).toBe(300_000);
    expect(limitOptions(null, paise(500_000)).customCurrent).toBeNull();
    expect(limitOptions(paise(420_000), paise(420_000)).customCurrent).toBeNull();
  });

  test('below typical only when a typical month exists', () => {
    expect(isBelowTypical(paise(300_000), paise(420_000))).toBe(true);
    expect(isBelowTypical(paise(420_000), paise(420_000))).toBe(false);
    expect(isBelowTypical(paise(300_000), null)).toBe(false);
  });
});
