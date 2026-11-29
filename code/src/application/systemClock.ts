/**
 * The real Clock (engineering doc 25 §3, phase-1 Review Focus 2).
 *
 * "Today" is the device's LOCAL calendar date. At 00:30 in India the UTC date is still yesterday,
 * so reading the UTC date would reject every entry between 00:00 and 05:30 IST as a future date.
 *
 * The local wall time is the instant shifted by `getTimezoneOffset()` (minutes behind UTC, at that
 * instant, so daylight saving is honoured), read through the UTC getters. This equals the local
 * getters, and it lets a test fix the offset without changing the process time zone.
 */
import type { Clock, HhMm, IsoDate, IsoTimestamp } from '../domain/time';

const two = (n: number): string => String(n).padStart(2, '0');

interface LocalReading {
  date: IsoDate;
  time: HhMm;
  seconds: string;
  offset: string;
}

function read(now: () => Date): LocalReading {
  const instant = now();
  const behindUtc = instant.getTimezoneOffset(); // minutes; IST is -330
  const local = new Date(instant.getTime() - behindUtc * 60_000);
  const east = -behindUtc;
  const absolute = Math.abs(east);
  return {
    date: `${String(local.getUTCFullYear()).padStart(4, '0')}-${two(local.getUTCMonth() + 1)}-${two(local.getUTCDate())}`,
    time: `${two(local.getUTCHours())}:${two(local.getUTCMinutes())}`,
    seconds: two(local.getUTCSeconds()),
    offset: `${east < 0 ? '-' : '+'}${two(Math.floor(absolute / 60))}:${two(absolute % 60)}`,
  };
}

/** Each call reads the clock once, so the date, time and timestamp it returns never straddle midnight. */
export function createSystemClock(now: () => Date = () => new Date()): Clock {
  return {
    today: (): IsoDate => read(now).date,
    nowTime: (): HhMm => read(now).time,
    nowTimestamp: (): IsoTimestamp => {
      const r = read(now);
      return `${r.date}T${r.time}:${r.seconds}${r.offset}`;
    },
  };
}
