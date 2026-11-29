/** @jest-environment node */
/// <reference types="node" />
import { isValidHhMm, isValidIsoDate, isValidTimestamp } from '../../domain/time';
import { createSystemClock } from '../systemClock';

/** A Date whose local-time offset is fixed, in minutes behind UTC as `getTimezoneOffset` reports it (IST is -330). */
function withOffset(iso: string, offsetMinutes: number): Date {
  const d = new Date(iso);
  d.getTimezoneOffset = () => offsetMinutes;
  return d;
}

describe('createSystemClock reads the LOCAL calendar fields (Review Focus 2)', () => {
  test('00:30 IST is still the IST date, not the UTC date', () => {
    // 2026-08-15T19:00:00Z is 2026-08-16 00:30 in IST (+05:30).
    const c = createSystemClock(() => withOffset('2026-08-15T19:00:00Z', -330));
    expect(c.today()).toBe('2026-08-16');
    expect(c.nowTime()).toBe('00:30');
    expect(c.nowTimestamp()).toBe('2026-08-16T00:30:00+05:30');
  });

  test.each([
    ['UTC', 0, '2026-08-15T19:00:00Z', '2026-08-15', '19:00', '2026-08-15T19:00:00+00:00'],
    ['New York in summer (-04:00)', 240, '2026-08-16T02:15:09Z', '2026-08-15', '22:15', '2026-08-15T22:15:09-04:00'],
    ['Kathmandu (+05:45), over a year end', -345, '2026-12-31T18:30:00Z', '2027-01-01', '00:15', '2027-01-01T00:15:00+05:45'],
    ['Kiritimati (+14:00), over a month end', -840, '2026-02-28T10:00:00Z', '2026-03-01', '00:00', '2026-03-01T00:00:00+14:00'],
  ])('%s', (_name, offset, iso, date, time, stamp) => {
    const c = createSystemClock(() => withOffset(iso, offset));
    expect(c.today()).toBe(date);
    expect(c.nowTime()).toBe(time);
    expect(c.nowTimestamp()).toBe(stamp);
  });

  test('every reading is a valid date, time and timestamp', () => {
    const c = createSystemClock(() => withOffset('2026-08-15T19:00:00Z', -330));
    expect(isValidIsoDate(c.today())).toBe(true);
    expect(isValidHhMm(c.nowTime())).toBe(true);
    expect(isValidTimestamp(c.nowTimestamp())).toBe(true);
  });

  test('with no argument it reads the real clock', () => {
    const c = createSystemClock();
    expect(isValidIsoDate(c.today())).toBe(true);
    expect(isValidTimestamp(c.nowTimestamp())).toBe(true);
  });

  test('the real process time zone: TZ=Asia/Kolkata gives the IST date for a real Date', () => {
    const previous = process.env.TZ;
    process.env.TZ = 'Asia/Kolkata'; // Node re-reads TZ on assignment, also under Jest on Windows
    try {
      const instant = new Date('2026-08-15T19:00:00Z');
      expect(instant.getTimezoneOffset()).toBe(-330);
      const c = createSystemClock(() => instant);
      expect(c.today()).toBe('2026-08-16');
      expect(c.nowTime()).toBe('00:30');
      expect(c.nowTimestamp()).toBe('2026-08-16T00:30:00+05:30');
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});
