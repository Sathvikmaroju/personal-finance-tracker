/**
 * Bill schedules (Phase 5 Task 4; G-45, PL5-2, PL5-3, P5-6, T-106, BD-01). Every expected date is a literal.
 */
import { periodRange } from '../../periods';
import type { Cadence } from '../../planning';
import { dayInPeriod, firstDateOnOrAfter, isDueNowWindow, scheduleDates, previousDueDate } from '../schedule';

const bill = (anchor: string, cadence: Cadence = 'monthly') => ({ anchor, cadence });
const made = (date: string) => ({ createdAt: `${date}T12:00:00+05:30` });

describe('scheduleDates (T-106)', () => {
  test('a monthly bill has 12 dates to 2027-08-04 and 13 to 2027-08-05, both ends included', () => {
    const c = bill('2026-08-05');
    const dates = scheduleDates(c, '2026-08-05', '2027-08-04');
    expect(dates).toEqual([
      '2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05', '2027-01-05',
      '2027-02-05', '2027-03-05', '2027-04-05', '2027-05-05', '2027-06-05', '2027-07-05',
    ]);
    expect(scheduleDates(c, '2026-08-05', '2027-08-05')).toEqual([...dates, '2027-08-05']);
  });

  test('G-45: quarterly is the due month and every third month after it, across the year end', () => {
    expect(scheduleDates(bill('2026-09-10', 'quarterly'), '2026-09-01', '2027-08-31')).toEqual([
      '2026-09-10', '2026-12-10', '2027-03-10', '2027-06-10',
    ]);
    expect(scheduleDates(bill('2026-11-15', 'quarterly'), '2027-01-01', '2027-05-31')).toEqual(['2027-02-15', '2027-05-15']);
  });

  test('a yearly bill has one date in twelve months', () => {
    expect(scheduleDates(bill('2026-09-10', 'annual'), '2026-09-01', '2027-08-31')).toEqual(['2026-09-10']);
  });

  test('nothing comes before the anchor, and an empty range is empty', () => {
    expect(scheduleDates(bill('2026-09-05'), '2026-01-01', '2026-10-31')).toEqual(['2026-09-05', '2026-10-05']);
    expect(scheduleDates(bill('2026-09-05'), '2026-01-01', '2026-09-04')).toEqual([]);
    expect(scheduleDates(bill('2026-09-05'), '2026-09-06', '2026-10-04')).toEqual([]);
  });

  test('a from date in the middle of the cycle starts at the next due date', () => {
    expect(scheduleDates(bill('2026-01-20', 'quarterly'), '2026-04-21', '2026-10-20')).toEqual(['2026-07-20', '2026-10-20']);
  });

  test('a leap year keeps the 28th: February 2028 is the 28th, never the 29th', () => {
    expect(scheduleDates(bill('2028-01-28'), '2028-02-01', '2028-03-31')).toEqual(['2028-02-28', '2028-03-28']);
    expect(scheduleDates(bill('2027-02-28', 'annual'), '2028-01-01', '2028-12-31')).toEqual(['2028-02-28']);
  });
});

describe('firstDateOnOrAfter', () => {
  test('the anchor for any earlier date, the date itself when it is due, else the next due date', () => {
    const c = bill('2026-08-05');
    expect(firstDateOnOrAfter(c, '2025-01-01')).toBe('2026-08-05');
    expect(firstDateOnOrAfter(c, '2026-09-05')).toBe('2026-09-05');
    expect(firstDateOnOrAfter(c, '2026-09-06')).toBe('2026-10-05');
    expect(firstDateOnOrAfter(c, '2026-12-06')).toBe('2027-01-05');
  });

  test('a yearly bill goes to the next year', () => {
    expect(firstDateOnOrAfter(bill('2026-03-10', 'annual'), '2026-03-11')).toBe('2027-03-10');
  });
});

describe('isDueNowWindow (P5-6, PL5-3)', () => {
  const c = made('2026-08-16');

  test('a date before creation is due now until the end of the creation period', () => {
    expect(isDueNowWindow(c, '2026-08-05', '2026-08-16', 1)).toBe(true);
    expect(isDueNowWindow(c, '2026-08-05', '2026-08-31', 1)).toBe(true);
    expect(isDueNowWindow(c, '2026-08-05', '2026-09-01', 1)).toBe(false);
  });

  test('a date on or after the creation date is never due now', () => {
    expect(isDueNowWindow(c, '2026-08-16', '2026-08-16', 1)).toBe(false);
    expect(isDueNowWindow(c, '2026-08-20', '2026-08-25', 1)).toBe(false);
  });

  test('month start day 25: the creation period ends on 24 August', () => {
    expect(isDueNowWindow(c, '2026-08-05', '2026-08-24', 25)).toBe(true);
    expect(isDueNowWindow(c, '2026-08-05', '2026-08-25', 25)).toBe(false);
  });

  test('a period over the year end', () => {
    const december = made('2026-12-28');
    expect(isDueNowWindow(december, '2026-12-26', '2027-01-24', 25)).toBe(true);
    expect(isDueNowWindow(december, '2026-12-26', '2027-01-25', 25)).toBe(false);
  });
});

describe('dayInPeriod (BD-01)', () => {
  test('days 29 to 31 clamp to the last day of the month', () => {
    const february = periodRange({ month: '2027-02' }, '2027-02-10', 1);
    expect(dayInPeriod(31, february)).toBe('2027-02-28');
    expect(dayInPeriod(29, periodRange({ month: '2028-02' }, '2028-02-10', 1))).toBe('2028-02-29');
    expect(dayInPeriod(31, periodRange({ month: '2026-09' }, '2026-09-10', 1))).toBe('2026-09-30');
  });

  test('month start day 25: the date falls in whichever month of the period holds it', () => {
    const period = { start: '2027-01-25', end: '2027-02-24' };
    expect(dayInPeriod(30, period)).toBe('2027-01-30');
    expect(dayInPeriod(25, period)).toBe('2027-01-25');
    expect(dayInPeriod(10, period)).toBe('2027-02-10');
    expect(dayInPeriod(24, period)).toBe('2027-02-24');
  });

  test('a period over the year end', () => {
    expect(dayInPeriod(5, { start: '2026-12-25', end: '2027-01-24' })).toBe('2027-01-05');
  });
});

test('previousDueDate: the month before, on the due day, clamped to a short month (BD-01)', () => {
  expect(previousDueDate('2026-09-30', 31)).toBe('2026-08-31');
  expect(previousDueDate('2026-03-30', 30)).toBe('2026-02-28');
  expect(previousDueDate('2027-01-10')).toBe('2026-12-10');
});
