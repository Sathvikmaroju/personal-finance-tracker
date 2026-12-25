import { daysInMonth, isValidIsoDate, isValidHhMm, isValidTimestamp, weekdayOf } from '../time';

test.each(['2026-08-16', '2024-02-29', '2000-02-29', '2026-12-31', '2026-04-30', '1900-01-01', '2999-12-31'])('%s is a valid date', (d) =>
  expect(isValidIsoDate(d)).toBe(true),
);
test.each(['2026-02-30', '2026-13-01', '2025-02-29', '1900-02-29', '2100-02-29', '2026-04-31', '2026-06-31', '2026-8-1', '2026-08-16T00:00', '1899-12-31', '3000-01-01', '', '2026-00-10'])(
  '%p is not a valid date',
  (d) => expect(isValidIsoDate(d)).toBe(false),
);
test.each(['00:00', '23:59', '09:30'])('%s is a valid time', (t) => expect(isValidHhMm(t)).toBe(true));
test.each(['24:00', '29:59', '9:30', '12:60', '12:5', ''])('%p is not a valid time', (t) =>
  expect(isValidHhMm(t)).toBe(false),
);
test.each(['2026-08-16T12:00:00+05:30', '2026-08-16T00:00:00Z', '2026-08-16T23:59:59.123+05:30'])('%s is a valid timestamp', (s) =>
  expect(isValidTimestamp(s)).toBe(true),
);
test.each(['2026-08-16', '2026-08-16T12:00', '2026-02-30T12:00:00+05:30', '2026-08-16T24:00:00+05:30', '2026-08-16 12:00:00+05:30', '2026-08-16T12:00:00+99:99', '2026-08-16T12:00:00+05:60'])(
  '%s is not a valid timestamp',
  (s) => expect(isValidTimestamp(s)).toBe(false),
);

describe('daysInMonth', () => {
  test.each([
    [2028, 2, 29],
    [2024, 2, 29],
    [2000, 2, 29],
    [2026, 2, 28],
    [2100, 2, 28],
    [2026, 4, 30],
    [2026, 8, 31],
    [2026, 12, 31],
  ])('%i-%i has %i days', (y, m, n) => expect(daysInMonth(y, m)).toBe(n));
});

describe('weekdayOf (1 = Monday to 7 = Sunday)', () => {
  test.each([
    ['2026-08-16', 7],
    ['2026-08-17', 1],
    ['2026-08-01', 6],
    ['2028-02-01', 2],
    ['2024-02-29', 4],
    ['2000-01-01', 6],
    ['1900-01-01', 1],
    ['2999-12-31', 2],
  ])('%s is weekday %i', (d, n) => expect(weekdayOf(d)).toBe(n));
});
