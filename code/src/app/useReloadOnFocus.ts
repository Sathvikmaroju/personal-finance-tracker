import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { IsoDate } from '../domain/time';
import { useServices } from './ServicesContext';

type Navigation = { addListener: (type: 'focus', callback: () => void) => () => void; isFocused: () => boolean };

/**
 * One read of the screen. It returns false when the read failed (it shows its own Error state and does not throw), or
 * when its answer must be read again on the next focus.
 * `isLatest` turns false once a newer read has started: a stale answer must not be put on screen.
 */
type Load = (isLatest: () => boolean) => Promise<boolean>;

/** What the figures on screen were read at. */
type Stamp = { version: number; today: IsoDate };

/** Always loads. `forget` drops the stamp, so the next focus loads too: for a change that is not a write. */
type Reload = (() => Promise<void>) & { forget: () => void };

/**
 * Loads a screen at mount and again on focus, but only when there is a reason. A return of the app to the foreground
 * counts as a focus of the focused screen (React Navigation sends no `focus` then). A focus is skipped while a load is in
 * flight (React Navigation also sends one to a newly pushed route), and when the last load worked and neither the data
 * version nor the date has moved (the date: a midnight rollover changes "today" and "to day n" with no write).
 *
 * Returns `reload`, which always loads: for Retry and `useReloadOnWrite`.
 */
export function useReloadOnFocus(navigation: Navigation, load: Load): Reload {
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
    const reloadIfStale = () => {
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
    };
    const unsubscribeFocus = navigation.addListener('focus', reloadIfStale);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active' && navigation.isFocused()) reloadIfStale();
    });
    return () => {
      unsubscribeFocus();
      appState.remove();
    };
  }, [reload, navigation, transactionQuery, clock]);

  return Object.assign(reload, {
    forget: () => {
      loaded.current = null;
    },
  });
}
