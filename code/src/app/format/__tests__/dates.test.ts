import { formatDate, formatTime } from '../dates';

const TODAY = '2026-08-16';

test.each([
  ['2026-08-16', '16 Aug'],
  ['2026-01-05', '5 Jan'],
  ['2025-12-31', '31 Dec 2025'],
  ['2027-01-01', '1 Jan 2027'],
])('formatDate(%p) without relative = %p', (iso, s) => expect(formatDate(iso, TODAY, { relative: false })).toBe(s));

test('relative labels', () => {
  expect(formatDate('2026-08-16', TODAY, { relative: true })).toBe('Today');
  expect(formatDate('2026-08-15', TODAY, { relative: true })).toBe('Yesterday');
  expect(formatDate('2026-08-14', TODAY, { relative: true })).toBe('14 Aug');
  expect(formatDate('2026-08-16', TODAY, { relative: false })).toBe('16 Aug');
});

test('Yesterday across month and year boundaries', () => {
  expect(formatDate('2026-02-28', '2026-03-01', { relative: true })).toBe('Yesterday');
  expect(formatDate('2024-02-29', '2024-03-01', { relative: true })).toBe('Yesterday');
  expect(formatDate('2025-12-31', '2026-01-01', { relative: true })).toBe('Yesterday');
  expect(formatDate('2025-12-30', '2026-01-01', { relative: true })).toBe('30 Dec 2025');
});

test.each([
  ['00:05', '12:05 am'],
  ['09:07', '9:07 am'],
  ['12:00', '12:00 pm'],
  ['21:07', '9:07 pm'],
  ['23:59', '11:59 pm'],
])('formatTime(%p) = %p', (hm, s) => expect(formatTime(hm)).toBe(s));

test('invalid input fails loudly', () => {
  expect(() => formatDate('2026-13-01', TODAY, { relative: false })).toThrow();
  expect(() => formatTime('24:00')).toThrow();
});
