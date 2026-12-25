import type { Clock, IsoDate, IsoTimestamp } from '../domain/time';

/** Doc 23: the seed and the anchor date shared by every dataset. */
export const DATASET_SEED = 'pf-tracker-v1';
export const ANCHOR_DATE: IsoDate = '2026-08-16';
export const ANCHOR_TIMESTAMP: IsoTimestamp = '2026-08-16T12:00:00+05:30';

/** A clock fixed at `at` until `set` moves it. `at` is `YYYY-MM-DDTHH:MM:SS+05:30`. */
export function testClock(at: IsoTimestamp): Clock & { set(at: IsoTimestamp): void } {
  let now = at;
  return {
    today: () => now.slice(0, 10),
    nowTime: () => now.slice(11, 16),
    nowTimestamp: () => now,
    set(next) {
      now = next;
    },
  };
}
