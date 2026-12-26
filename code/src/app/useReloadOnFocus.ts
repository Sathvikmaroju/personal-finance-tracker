import { useCallback, useEffect, useRef } from 'react';
import type { IsoDate } from '../domain/time';
import { useServices } from './ServicesContext';

type Navigation = { addListener: (type: 'focus', callback: () => void) => () => void };

/**
 * One read of the screen. It returns false when the read failed (it shows its own Error state and does not throw).
 * `isLatest` turns false once a newer read has started: a stale answer must not be put on screen.
 */
type Load = (isLatest: () => boolean) => Promise<boolean>;

/** What the figures on screen were read at. */
type Stamp = { version: number; today: IsoDate };

/**
 * Loads a screen at mount and again on focus, but only when there is a reason. A focus is skipped while a load is in
 * flight (React Navigation also sends one to a newly pushed route), and when the last load worked and neither the data
 * version nor the date has moved (the date: a midnight rollover changes "today" and "to day n" with no write).
 *
 * Returns `reload`, which always loads: for Retry and `useReloadOnWrite`.
 */
export function useReloadOnFocus(navigation: Navigation, load: Load): () => Promise<void> {
  const { transactionQuery, clock } = useServices();
  /** Null before the first load has worked and after a failed one. */
  const loaded = useRef<Stamp | null>(null);
  const inFlight = useRef(false);
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++generation.current;
    const isLatest = () => mine === generation.current;
    inFlight.current = true;
    // Both are read before the load: a write that lands mid-load leaves the stamp behind, so the next focus reloads.
    const today = clock.today();
    const version = await transactionQuery.dataVersion().catch(() => null);
    if (!isLatest()) return;
    let worked = false;
    try {
      worked = await load(isLatest);
    } finally {
      if (isLatest()) {
        inFlight.current = false;
        loaded.current = worked && version !== null ? { version, today } : null;
      }
    }
  }, [load, transactionQuery, clock]);

  useEffect(() => {
    void reload();
    return navigation.addListener('focus', () => {
      if (inFlight.current) return;
      const stamp = loaded.current;
      if (stamp === null) {
        void reload();
        return;
      }
      void (async () => {
        let version: number;
        try {
          version = await transactionQuery.dataVersion();
        } catch {
          // The version could not be read: what is on screen stays.
          return;
        }
        if (!inFlight.current && (version !== stamp.version || clock.today() !== stamp.today)) await reload();
      })();
    });
  }, [reload, navigation, transactionQuery, clock]);

  return reload;
}
