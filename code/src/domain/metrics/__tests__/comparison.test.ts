import type { TransactionId, TransactionKind } from '../../entities';
import { paise } from '../../money';
import { periodRange } from '../../periods';
import type { ReportRow } from '../../reports';
import {
  BASELINE_MONTHS,
  LAST_MONTH_FROM,
  baselineSpend,
  dayAlignedEnd,
  isQualifyingMonth,
  spendComparison,
} from '../comparison';

const TODAY = '2026-08-16';

const month = (entries: number, spent: number, correctionTotal = 0) => ({
  entries,
  spent: paise(spent),
  correctionTotal: paise(correctionTotal),
});

let nextId = 0;
function row(kind: TransactionKind, date: string, amount: number): ReportRow {
  nextId += 1;
  return {
    id: `r${nextId}` as TransactionId,
    kind,
    amount: paise(amount),
    date,
    fromAccountId: null,
    toAccountId: null,
    categoryId: null,
    payeeId: null,
    essential: null,
    backOfId: null,
    parentCategoryId: null,
    parentPayeeId: null,
  };
}

test('the gates come from BASELINE_MONTHS', () => {
  expect(BASELINE_MONTHS).toBe(3);
  expect(LAST_MONTH_FROM).toBe(BASELINE_MONTHS - 1);
});

describe('qualifying month (doc 07 §2)', () => {
  test('needs 10 entries', () => {
    expect(isQualifyingMonth(month(9, 100_000))).toBe(false);
    expect(isQualifyingMonth(month(10, 100_000))).toBe(true);
  });
  test('allows corrections up to 15 % of Spent and no more', () => {
    expect(isQualifyingMonth(month(12, 100_000, 15_000))).toBe(true);
    expect(isQualifyingMonth(month(12, 100_000, 15_010))).toBe(false);
  });
  test('counts an owed-less correction in the drift, although it is not in Spent', () => {
    // 8,000 paise of money-out corrections (inside Spent) plus 8,000 of owed-less corrections.
    expect(isQualifyingMonth(month(12, 100_000, 8_000))).toBe(true);
    expect(isQualifyingMonth(month(12, 100_000, 16_000))).toBe(false);
  });
  test('a month with Spent of 0 or below never qualifies', () => {
    expect(isQualifyingMonth(month(12, 0))).toBe(false);
    expect(isQualifyingMonth(month(12, -4_000))).toBe(false);
  });
});

test('baseline spend is out less back inside the dates, without corrections or other kinds', () => {
  const rows = [
    row('out', '2026-07-01', 50_000),
    row('out', '2026-07-16', 20_000),
    row('back', '2026-07-10', 5_000),
    row('correction', '2026-07-05', 9_000),
    row('in', '2026-07-02', 900_000),
    row('move', '2026-07-03', 70_000),
    row('start', '2026-07-01', 80_000),
    row('out', '2026-06-30', 1_000),
    row('out', '2026-07-17', 2_000),
  ];
  expect(baselineSpend(rows, '2026-07-01', '2026-07-16')).toBe(65_000);
});

describe('day-aligned window (INV-17)', () => {
  test('day d is start + d - 1', () => {
    expect(dayAlignedEnd(periodRange('last', TODAY, 1), 16)).toBe('2026-07-16');
    expect(dayAlignedEnd(periodRange('last', TODAY, 25), 23)).toBe('2026-07-17');
  });
  test('day 31 stops at the end of a 30-day month and of February', () => {
    expect(dayAlignedEnd(periodRange({ month: '2026-06' }, TODAY, 1), 31)).toBe('2026-06-30');
    expect(dayAlignedEnd(periodRange({ month: '2026-02' }, TODAY, 1), 31)).toBe('2026-02-28');
  });
  test('T-95: this month to day 16 is compared with last month to day 16, never the full month', () => {
    const rows = [
      row('out', '2026-07-03', 100_000),
      row('out', '2026-07-16', 20_000),
      row('out', '2026-07-28', 700_000),
      row('out', '2026-08-02', 150_000),
    ];
    const thisMonth = periodRange('this', TODAY, 1);
    const lastMonth = periodRange('last', TODAY, 1);
    const result = spendComparison({
      qualifying: 2,
      thisToDate: baselineSpend(rows, thisMonth.start, dayAlignedEnd(thisMonth, 16)),
      lastToSameDay: baselineSpend(rows, lastMonth.start, dayAlignedEnd(lastMonth, 16)),
      day: 16,
    });
    expect(result).toEqual({ kind: 'lastMonth', difference: 30_000, day: 16 });
  });
});

describe('spend comparison (PL4-4, FX-34, EX-10)', () => {
  const compare = (qualifying: number, baselineMonths?: number) =>
    spendComparison({ qualifying, thisToDate: paise(40_000), lastToSameDay: paise(55_000), day: 16 }, baselineMonths);

  test('counts the months to the first comparison', () => {
    expect(compare(0)).toEqual({ kind: 'needMonths', monthsToGo: 2 });
    expect(compare(1)).toEqual({ kind: 'needMonths', monthsToGo: 1 });
  });
  test('compares with last month at BASELINE_MONTHS - 1', () => {
    expect(compare(2)).toEqual({ kind: 'lastMonth', difference: -15_000, day: 16 });
  });
  test('shows no line from BASELINE_MONTHS on', () => {
    expect(compare(3)).toEqual({ kind: 'none' });
    expect(compare(6)).toEqual({ kind: 'none' });
  });
  test('every gate moves when the baseline changes', () => {
    expect(compare(0, 5)).toEqual({ kind: 'needMonths', monthsToGo: 4 });
    expect(compare(3, 5)).toEqual({ kind: 'needMonths', monthsToGo: 1 });
    expect(compare(4, 5).kind).toBe('lastMonth');
    expect(compare(5, 5)).toEqual({ kind: 'none' });
  });
});
