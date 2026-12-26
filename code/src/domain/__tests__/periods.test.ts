import { completeMonthsBefore, daysInRange, elapsedDays, monthKeyOf, periodKeysOf, periodRange, periodsThrough } from '../periods';

const TODAY = '2026-08-16';

test('this month, start day 1, on 2026-08-16', () => {
  expect(periodRange('this', TODAY, 1)).toEqual({ start: '2026-08-01', end: '2026-08-31' });
});
test('last month, start day 1', () => {
  expect(periodRange('last', TODAY, 1)).toEqual({ start: '2026-07-01', end: '2026-07-31' });
});
test('this month, start day 25: 16 Aug is still in the period that began 25 Jul', () => {
  expect(periodRange('this', TODAY, 25)).toEqual({ start: '2026-07-25', end: '2026-08-24' });
  expect(periodRange('last', TODAY, 25)).toEqual({ start: '2026-06-25', end: '2026-07-24' });
  expect(periodRange('this', '2026-08-25', 25)).toEqual({ start: '2026-08-25', end: '2026-09-24' });
});
test('a chosen month is labelled by the month it starts in', () => {
  expect(periodRange({ month: '2026-07' }, TODAY, 1)).toEqual({ start: '2026-07-01', end: '2026-07-31' });
  expect(periodRange({ month: '2026-07' }, TODAY, 25)).toEqual({ start: '2026-07-25', end: '2026-08-24' });
});
test('January and December wrap the year', () => {
  expect(periodRange('this', '2026-01-10', 15)).toEqual({ start: '2025-12-15', end: '2026-01-14' });
  expect(periodRange('last', '2026-01-20', 1)).toEqual({ start: '2025-12-01', end: '2025-12-31' });
});
test('BD-01: a start day past the month length follows the last day of that month', () => {
  expect(periodRange({ month: '2026-02' }, TODAY, 31)).toEqual({ start: '2026-02-28', end: '2026-03-30' });
  expect(periodRange({ month: '2028-02' }, TODAY, 31)).toEqual({ start: '2028-02-29', end: '2028-03-30' });
  expect(periodRange({ month: '2026-01' }, TODAY, 31)).toEqual({ start: '2026-01-31', end: '2026-02-27' });
});
test('all time covers every valid date', () => {
  expect(periodRange('all', TODAY, 1)).toEqual({ start: '1900-01-01', end: '2999-12-31' });
});

test('days in a period, including a leap February and a start day of 25', () => {
  expect(daysInRange(periodRange({ month: '2026-02' }, TODAY, 1))).toBe(28);
  expect(daysInRange(periodRange({ month: '2028-02' }, TODAY, 1))).toBe(29);
  expect(daysInRange(periodRange({ month: '2026-07' }, TODAY, 25))).toBe(31);
});
test('elapsed days are 1-based and stop at the period length once it has ended', () => {
  const august = periodRange('this', TODAY, 1);
  expect(elapsedDays(august, '2026-08-01')).toBe(1);
  expect(elapsedDays(august, TODAY)).toBe(16);
  expect(elapsedDays(august, '2026-08-31')).toBe(31);
  expect(elapsedDays(august, '2026-10-02')).toBe(31);
});
test('elapsed days of a period that has not begun are 0', () => {
  expect(elapsedDays(periodRange({ month: '2026-09' }, TODAY, 1), TODAY)).toBe(0);
});
test('D-15: elapsed days count from start day 25 across the month end', () => {
  const range = periodRange('this', TODAY, 25);
  expect(elapsedDays(range, '2026-07-25')).toBe(1);
  expect(elapsedDays(range, TODAY)).toBe(23);
  expect(elapsedDays(range, '2026-09-01')).toBe(31);
});
test('the month key of a period is the month it starts in', () => {
  expect(monthKeyOf(periodRange('this', TODAY, 25))).toBe('2026-07');
});

test('complete months are newest first and never include the current period', () => {
  expect(completeMonthsBefore(TODAY, 1, 3, '2025-01-01')).toEqual([
    { month: '2026-07', range: { start: '2026-07-01', end: '2026-07-31' } },
    { month: '2026-06', range: { start: '2026-06-01', end: '2026-06-30' } },
    { month: '2026-05', range: { start: '2026-05-01', end: '2026-05-31' } },
  ]);
});
test('complete months cross the year end', () => {
  expect(completeMonthsBefore('2026-02-10', 1, 3, '2025-01-01').map((p) => p.month)).toEqual(['2026-01', '2025-12', '2025-11']);
});
test('FX-20: the part first period does not count', () => {
  expect(completeMonthsBefore(TODAY, 1, 6, '2026-05-20').map((p) => p.month)).toEqual(['2026-07', '2026-06']);
});
test('FX-20: a first entry on the first day of its period counts that period', () => {
  expect(completeMonthsBefore(TODAY, 1, 6, '2026-05-01').map((p) => p.month)).toEqual(['2026-07', '2026-06', '2026-05']);
});
test('no complete month with no entry, or a first entry in the current period', () => {
  expect(completeMonthsBefore(TODAY, 1, 6, null)).toEqual([]);
  expect(completeMonthsBefore(TODAY, 1, 6, '2026-08-01')).toEqual([]);
});
test('complete months honour start day 25', () => {
  expect(completeMonthsBefore(TODAY, 25, 6, '2026-05-25')).toEqual([
    { month: '2026-06', range: { start: '2026-06-25', end: '2026-07-24' } },
    { month: '2026-05', range: { start: '2026-05-25', end: '2026-06-24' } },
  ]);
});

describe('periodsThrough (MT4-7, prototype monthKeys 1340-1352, P1-16)', () => {
  test('up to `count` periods ending with the current one, oldest first', () => {
    expect(periodsThrough(TODAY, 1, 6, '2025-01-01').map((p) => p.month)).toEqual(['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08']);
    expect(periodsThrough(TODAY, 1, 2, '2025-01-01')).toEqual([
      { month: '2026-07', range: { start: '2026-07-01', end: '2026-07-31' } },
      { month: '2026-08', range: { start: '2026-08-01', end: '2026-08-31' } },
    ]);
  });
  test('the period that holds the first entry counts even when it is a part period; earlier ones do not', () => {
    expect(periodsThrough(TODAY, 1, 6, '2026-05-20').map((p) => p.month)).toEqual(['2026-05', '2026-06', '2026-07', '2026-08']);
  });
  test('no entry, or a first entry after today: the current period only', () => {
    expect(periodsThrough(TODAY, 1, 6, null).map((p) => p.month)).toEqual(['2026-08']);
    expect(periodsThrough(TODAY, 1, 6, '2026-09-03').map((p) => p.month)).toEqual(['2026-08']);
  });
  test('start day 25 names each period by the month it starts in', () => {
    expect(periodsThrough(TODAY, 25, 3, '2025-01-01').map((p) => p.month)).toEqual(['2026-05', '2026-06', '2026-07']);
  });
});

describe('periodKeysOf (R-02 chips, review G1)', () => {
  test('the unique period keys of the dates, in their order', () => {
    expect(periodKeysOf(['2026-08-20', '2026-08-03', '2026-06-10', '2026-06-01'], 1)).toEqual(['2026-08', '2026-06']);
  });
  test('start day 25 names a date by the period that holds it', () => {
    expect(periodKeysOf(['2026-08-20', '2026-07-26', '2026-07-24'], 25)).toEqual(['2026-07', '2026-06']);
  });
});
