import { periodRange } from '../periods';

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
