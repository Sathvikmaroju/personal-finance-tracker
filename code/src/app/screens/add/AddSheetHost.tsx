import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { HostInstance } from 'react-native';
import { usePrewarm } from '../../ServicesContext';
import type { AddPreset } from '../../viewmodels/addSheetModel';
import { AddSheet, type AddSheetSession } from './AddSheet';

type AddSheetApi = {
  /**
   * Opens the add sheet, Spent unless `preset` says otherwise. A fresh entry each time. Ignored while a save is in flight.
   * `onSaved` runs once if this entry is saved, and never after a refused or failed save (the onboarding step uses it).
   */
  open: (preset?: AddPreset, options?: { onSaved?: () => void }) => void;
  /** The add button's node: focus returns to it when the sheet closes (doc 19 §6). */
  fabRef: RefObject<HostInstance | null>;
};

const AddSheetContext = createContext<AddSheetApi | null>(null);

export function useAddSheet(): AddSheetApi {
  const api = useContext(AddSheetContext);
  if (api === null) throw new Error('useAddSheet must be used inside an AddSheetHost');
  return api;
}

/**
 * Mounts the add sheet once above the tabs (brief §5; phase-2 Task 26) and provides `useAddSheet().open()`.
 * It must sit inside `ToastHost` and `ServicesProvider`. The sheet component is built at the first open and then
 * stays mounted. Each `open` gives it a new session, which resets its entry to a fresh one from the pre-warm cache.
 * An open while a save is in flight is ignored, so a failed entry is not replaced. An open while the pre-warm read
 * has failed reads it again.
 */
export function AddSheetHost({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AddSheetSession>({ id: 0 });
  const [visible, setVisible] = useState(false);
  const fabRef = useRef<HostInstance>(null);
  const saving = useRef(false);
  const prewarm = usePrewarm();
  const prewarmRef = useRef(prewarm);
  prewarmRef.current = prewarm;

  const open = useCallback((preset?: AddPreset, options?: { onSaved?: () => void }) => {
    if (saving.current) return;
    if (prewarmRef.current.error) prewarmRef.current.retry();
    setSession((s) => ({ id: s.id + 1, preset, onSaved: options?.onSaved }));
    setVisible(true);
  }, []);
  const close = useCallback(() => setVisible(false), []);
  const reopen = useCallback(() => setVisible(true), []);

  const api = useMemo<AddSheetApi>(() => ({ open, fabRef }), [open]);

  return (
    <AddSheetContext.Provider value={api}>
      {children}
      {session.id > 0 ? (
        <AddSheet visible={visible} session={session} saving={saving} onClose={close} onReopen={reopen} returnFocusTo={fabRef} />
      ) : null}
    </AddSheetContext.Provider>
  );
}
