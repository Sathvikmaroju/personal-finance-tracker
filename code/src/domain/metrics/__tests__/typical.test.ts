import { paise } from '../../money';
import { categorySpend, categoryTypicals, median, type TypicalMonth } from '../typical';

const month = (key: string, spend: Record<string, number>, qualifies = true): TypicalMonth => ({
  month: key,
  qualifies,
  byCategory: new Map(Object.entries(spend).map(([id, amount]) => [id, paise(amount)] as const)),
});

describe('median', () => {
  const of = (...values: number[]) => median(values.map(paise));

  test('the middle of an odd count, in any order', () => {
    expect(of(900, 100, 500)).toBe(500);
  });

  test('an even count takes the mean of the two middles, rounded half up', () => {
    expect(of(1, 2, 3, 4)).toBe(3);
    expect(of(400, 100, 200, 300)).toBe(250);
  });

  test('leaves the input alone and gives 0 for nothing', () => {
    const values = [paise(3), paise(1)];
    median(values);
    expect(values).toEqual([3, 1]);
    expect(of()).toBe(0);
  });
});

describe('typical per category (doc 07 §2-§3, P0-15b, P5-1)', () => {
  test('nothing below 3 qualifying months', () => {
    const result = categoryTypicals([
      month('2026-07', { food: 100 }),
      month('2026-06', { food: 200 }),
      month('2026-05', { food: 300 }, false),
    ]);
    expect(result.qualifying).toBe(2);
    expect(result.typical.size).toBe(0);
  });

  test('a category needs spend in 3 of the months', () => {
    const result = categoryTypicals([
      month('2026-07', { food: 100, health: 900 }),
      month('2026-06', { food: 200, health: 800 }),
      month('2026-05', { food: 600 }),
    ]);
    expect(result.qualifying).toBe(3);
    expect([...result.typical]).toEqual([['food', 200]]);
  });

  test('only the newest 6 qualifying months count, whatever the order', () => {
    const result = categoryTypicals([
      month('2026-01', { food: 1_000_000 }),
      month('2026-07', { food: 100 }),
      month('2026-06', { food: 200 }),
      month('2026-05', { food: 300 }),
      month('2026-04', { food: 400 }),
      month('2026-03', { food: 500 }),
      month('2026-02', { food: 600 }),
    ]);
    expect(result.qualifying).toBe(7);
    expect(result.typical.get('food')).toBe(350);
  });

  // PL5-19 order: take the newest 6 qualifying months first, then keep the category's non-zero ones.
  test('a zero month still uses up one of the 6 places', () => {
    const result = categoryTypicals([
      month('2026-07', { food: 100 }),
      month('2026-06', { food: 200 }),
      month('2026-05', { food: 300 }),
      month('2026-04', {}),
      month('2026-03', {}),
      month('2026-02', {}),
      month('2026-01', { food: 10_000 }),
    ]);
    expect(result.typical.get('food')).toBe(200);
  });

  test('a month that does not qualify uses up no place', () => {
    const result = categoryTypicals([
      month('2026-07', { food: 50_000 }, false),
      month('2026-06', { food: 100 }),
      month('2026-05', { food: 200 }),
      month('2026-04', {}),
      month('2026-03', {}),
      month('2026-02', {}),
      month('2026-01', { food: 900 }),
    ]);
    expect(result.typical.get('food')).toBe(200);
  });

  test('a month that does not qualify is left out', () => {
    const result = categoryTypicals([
      month('2026-07', { food: 100 }),
      month('2026-06', { food: 9_000 }, false),
      month('2026-05', { food: 200 }),
      month('2026-04', { food: 300 }),
    ]);
    expect(result.typical.get('food')).toBe(200);
  });

  test('P0-15b: months without spending are left out of the median, also when money only came back', () => {
    const result = categoryTypicals([
      month('2026-07', { food: 100 }),
      month('2026-06', { food: 0 }),
      month('2026-05', { food: 300 }),
      month('2026-04', { food: -50 }),
      month('2026-03', { food: 500 }),
      month('2026-02', {}),
    ]);
    expect(result.typical.get('food')).toBe(300);
  });
});

describe('categorySpend (doc 07 §2, T-40)', () => {
  const row = (id: string, amount: number, over: Partial<Parameters<typeof categorySpend>[0][number]> = {}) => ({
    id,
    kind: 'out' as const,
    amount: paise(amount),
    categoryId: 'food',
    excludeFromTypical: false,
    backOfId: null,
    ...over,
  });

  test('money out less money back, by category', () => {
    const rows = [row('a', 500), row('b', 200), row('c', 100, { kind: 'back', backOfId: 'a' }), row('d', 40, { categoryId: 'health' })];
    expect([...categorySpend(rows, new Set())]).toEqual([['food', 600], ['health', 40]]);
  });

  test('leaves out flagged rows, bill payments and the money back on a bill payment', () => {
    const rows = [
      row('flagged', 900, { excludeFromTypical: true }),
      row('bill', 800),
      row('billBack', 300, { kind: 'back', backOfId: 'bill' }),
      row('plain', 100),
      row('none', 50, { categoryId: null }),
    ];
    expect([...categorySpend(rows, new Set(['bill']))]).toEqual([['food', 100]]);
  });
});
