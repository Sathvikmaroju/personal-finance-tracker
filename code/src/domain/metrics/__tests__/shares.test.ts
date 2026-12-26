import { MoneyIntegrityError, paise } from '../../money';
import type { CategoryNet } from '../periodMetrics';
import { categoryShares, ratio, topThree, wholePercents, widthRatios } from '../shares';

const nets = (...amounts: number[]): CategoryNet[] =>
  amounts.map((a, i) => ({ categoryId: `c${i}`, amount: paise(a), mustPay: false }));
const money = (...amounts: number[]) => amounts.map((a) => paise(a));
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe('wholePercents (INV-09, FX-45: largest remainder, exactly 100)', () => {
  it('gives the spare point to the first of equal remainders', () => {
    expect(wholePercents(money(100, 100, 100))).toEqual([34, 33, 33]);
  });

  it('gives the spare points to the largest remainders, wherever they are', () => {
    // exact shares 10.4, 20.7, 68.9
    expect(wholePercents(money(104, 207, 689))).toEqual([10, 21, 69]);
  });

  it('keeps signed shares for negative parts', () => {
    expect(wholePercents(money(3000, 3000, -1000))).toEqual([60, 60, -20]);
  });

  it('sums to 100 with negative fractions', () => {
    const percents = wholePercents(money(1000, 1000, 1000, -700));
    expect(percents).toEqual([44, 43, 43, -30]);
    expect(sum(percents)).toBe(100);
  });

  it('sums to 100 over many parts', () => {
    const percents = wholePercents(money(1, 1, 1, 1, 1, 1, 1));
    expect(percents).toEqual([15, 15, 14, 14, 14, 14, 14]);
    expect(sum(percents)).toBe(100);
  });

  it('refuses a sum of 0 or below', () => {
    expect(() => wholePercents(money(5, -5))).toThrow(MoneyIntegrityError);
    expect(() => wholePercents([])).toThrow(MoneyIntegrityError);
  });

  it('refuses a part too large to scale exactly (INV-15)', () => {
    expect(() => wholePercents([paise(Number.MAX_SAFE_INTEGER)])).toThrow(MoneyIntegrityError);
  });
});

describe('categoryShares (PL4-8)', () => {
  it('uses the sum of every net, negatives included, as the denominator', () => {
    expect(categoryShares(nets(3000, 3000, -1000))).toEqual({
      denominator: paise(5000),
      shares: [
        { categoryId: 'c0', amount: paise(3000), percent: 60 },
        { categoryId: 'c1', amount: paise(3000), percent: 60 },
        { categoryId: 'c2', amount: paise(-1000), percent: -20 },
      ],
    });
  });

  it('is null when the categories sum to 0 or below, or there are none', () => {
    expect(categoryShares(nets(1000, -1000))).toBeNull();
    expect(categoryShares(nets(1000, -3000))).toBeNull();
    expect(categoryShares([])).toBeNull();
  });
});

describe('topThree (M-11)', () => {
  it('takes the three largest amounts, whatever the input order', () => {
    expect(topThree(nets(100, 400, 200, 300))).toEqual({ numerator: paise(900), denominator: paise(1000), percent: 90 });
  });

  it('takes what there is when there are fewer than three', () => {
    expect(topThree(nets(700, 300))).toEqual({ numerator: paise(1000), denominator: paise(1000), percent: 100 });
  });

  it('is null when the denominator is 0 or below', () => {
    expect(topThree(nets(5, -5))).toBeNull();
  });

  it('keeps a negative category in the denominator: 8,000 of 7,000 is 114 % (PL4-8)', () => {
    expect(topThree(nets(3000, 3000, 2000, -1000))).toEqual({ numerator: paise(8000), denominator: paise(7000), percent: 114 });
    expect(topThree([])).toBeNull();
  });
});

describe('ratio', () => {
  it('rounds half up with integer maths', () => {
    expect(ratio(paise(1), paise(8)).percent).toBe(13); // 12.5
    expect(ratio(paise(1), paise(3)).percent).toBe(33);
    expect(ratio(paise(2), paise(3)).percent).toBe(67);
    expect(ratio(paise(-1), paise(8)).percent).toBe(-12); // -12.5
    expect(ratio(paise(3), paise(2)).percent).toBe(150);
  });

  it('needs a positive denominator', () => {
    expect(() => ratio(paise(1), paise(0))).toThrow(MoneyIntegrityError);
    expect(() => ratio(paise(1), paise(-1))).toThrow(MoneyIntegrityError);
  });
});

describe('widthRatios (bar widths)', () => {
  it('is relative to the largest positive amount, 0 for 0 and below', () => {
    expect(widthRatios(money(500, 1000, 0, -200))).toEqual([0.5, 1, 0, 0]);
  });

  it('is all zeros when nothing is positive, and empty for no amounts', () => {
    expect(widthRatios(money(0, -1))).toEqual([0, 0]);
    expect(widthRatios([])).toEqual([]);
  });
});
