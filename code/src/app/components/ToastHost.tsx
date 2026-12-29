import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { storageError } from '../../domain/errors';
import { FAB_SIZE, fabBottomOffset, useTabBarHeight } from '../navigation/TabBarHeight';
import { useServices } from '../ServicesContext';
import { useTheme } from '../theme/ThemeProvider';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';

/** A plain notice hides after this long (prototype 1989). An Undo toast has no timer (D-02, C-21). */
const PLAIN_TOAST_MS = 5000;

export type ToastOptions = {
  undoable?: boolean;
  /** Runs once after Undo on this toast worked, so the screen that showed the row can read it again. A refused Undo does not run it. */
  onUndone?: () => void;
};

type Toast = { id: number; message: string; undoable: boolean; onUndone?: () => void };

/** The plain toast that the next host to mount shows. */
let afterReload: { message: string; untimed: boolean } | null = null;

/**
 * For an action that starts the app again (a restore, an erase): the reload unmounts the host on screen. `untimed` is
 * for a notice that asks the person to act: it stays until its Close button is pressed (D-C14, doc 19 §1).
 */
export function toastAfterReload(message: string, options?: { untimed?: boolean }): void {
  afterReload = { message, untimed: options?.untimed === true };
}

/** For a start that draws no toast host, so that the notice does not appear after a later, unrelated start. */
export function dropToastAfterReload(): void {
  afterReload = null;
}

type ToastApi = {
  /** Shows a toast and replaces any toast on screen. An undoable toast stays until the next action. */
  show: (message: string, options?: ToastOptions) => void;
  hide: () => void;
};

type Overlay = {
  /** True while at least one `BottomSheet` is open. The add button hides then (C-02). */
  sheetOpen: boolean;
  /** A sheet calls this while open; the returned function unregisters it. */
  registerSheet: () => () => void;
  /** Hides the toast only if it is an Undo toast (opening a sheet or dialog clears it, FX-03). */
  hideUndoable: () => void;
};

const ToastContext = createContext<ToastApi | null>(null);
// A sheet or button used without a host still renders; it just has no toast to hide.
const OverlayContext = createContext<Overlay>({
  sheetOpen: false,
  registerSheet: () => () => {},
  hideUndoable: () => {},
});

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (api === null) throw new Error('useToast must be used inside a ToastHost');
  return api;
}

/** For `BottomSheet` and `Fab`: whether a sheet is open, and the hooks a sheet needs to tell the host. */
export function useOverlay(): Overlay {
  return useContext(OverlayContext);
}

type Props = {
  children: ReactNode;
  /**
   * Distance of the toast from the bottom edge, above the safe-area inset. Defaults to just above the add button (138 at
   * rest), so a tap on "+" never lands on Undo. This overrides prototype 970, which puts the toast over the button.
   */
  bottomOffset?: number;
};

/**
 * C-21: the toast host. Mount it once above the tabs. It provides `useToast()`, draws the toast, and keeps the
 * open-sheet count the `Fab` reads.
 *
 * Undo toast: no timer; it stays until the next tap outside it, a replacement, or a sheet opening (D-02, FX-03).
 * Pressing Undo calls `undo.apply()` once; a refused undo (`stale_write`) or a rejected write shows its message as a plain toast.
 * Plain toast: hides after 5 s.
 * Untimed notice (after a reload only): no timer; it has a Close button, and it is drawn whenever no other toast is, so
 * a later toast cannot drop it.
 */
export function ToastHost({ children, bottomOffset }: Props) {
  const { undo } = useServices();
  const tabBarHeight = useTabBarHeight();
  const { colors, type, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<Toast | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sheets, setSheets] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextId = useRef(0);
  const undoing = useRef(false);
  // The toast on screen, for the tap-outside handler (it must read it without a state updater).
  const current = useRef<Toast | null>(null);
  useEffect(() => {
    current.current = toast;
  }, [toast]);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const show = useCallback(
    (message: string, options?: ToastOptions) => {
      clearTimer();
      const undoable = options?.undoable === true;
      const id = (nextId.current += 1);
      setToast({ id, message, undoable, ...(options?.onUndone === undefined ? {} : { onUndone: options.onUndone }) });
      if (!undoable) {
        timer.current = setTimeout(() => {
          timer.current = null;
          setToast((current) => (current?.id === id ? null : current));
        }, PLAIN_TOAST_MS);
      }
    },
    [clearTimer],
  );

  const hideUndoable = useCallback(() => setToast((current) => (current?.undoable ? null : current)), []);

  useEffect(() => clearTimer, [clearTimer]);

  useEffect(() => {
    if (afterReload === null) return;
    if (afterReload.untimed) setNotice(afterReload.message);
    else show(afterReload.message);
    afterReload = null;
  }, [show]);

  const registerSheet = useCallback(() => {
    setSheets((n) => n + 1);
    return () => setSheets((n) => n - 1);
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, hide }), [show, hide]);
  const overlay = useMemo<Overlay>(
    () => ({ sheetOpen: sheets > 0, registerSheet, hideUndoable }),
    [sheets, registerSheet, hideUndoable],
  );

  const onUndo = async () => {
    if (undoing.current) return;
    undoing.current = true;
    const onUndone = toast?.onUndone;
    hide();
    try {
      const result = await undo.apply();
      if (result.ok) onUndone?.();
      else show(result.error.message);
    } catch {
      // The write layer rejected (not a refused result). Show the plain message, never the raw error.
      show(storageError('write_failed').message);
    } finally {
      undoing.current = false;
    }
  };

  const drawn = toast ?? (notice === null ? null : { message: notice, undoable: false });

  return (
    <ToastContext.Provider value={api}>
      <OverlayContext.Provider value={overlay}>
        <View style={styles.fill}>
          {/* Prototype 1243: the next press anywhere outside the toast hides an Undo toast. This capture handler only
              observes the touch (it returns false), so it never steals a press from the control underneath. */}
          <View
            testID="toast-host-content"
            style={styles.fill}
            onStartShouldSetResponderCapture={() => {
              // C-21: the next tap outside is the next action. A hidden toast must not leave a live undo slot.
              if (current.current?.undoable) {
                hide();
                undo.clear();
              }
              return false;
            }}
          >
            {children}
          </View>
          {drawn !== null ? (
            <View
              testID="toast"
              style={[
                styles.toast,
                {
                  left: space[16],
                  right: space[16],
                  bottom: (bottomOffset ?? fabBottomOffset(tabBarHeight) + FAB_SIZE + space[8]) + insets.bottom,
                  backgroundColor: colors.n900,
                  borderRadius: radius.sm,
                  paddingLeft: space[16],
                  paddingVertical: space[4],
                  paddingRight: space[4],
                  gap: space[8],
                },
              ]}
            >
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
                accessibilityLabel={drawn.undoable ? `${drawn.message}. Undo available` : drawn.message}
                style={{
                  flex: 1,
                  paddingVertical: space[8],
                  color: colors.n0,
                  fontSize: type.caption.size,
                  lineHeight: type.caption.lineHeight,
                }}
              >
                {drawn.message}
              </Text>
              {toast === null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  onPress={() => setNotice(null)}
                  style={[styles.close, { borderRadius: radius.sm }]}
                >
                  {({ pressed }) => (
                    <>
                      <PressOverlay pressed={pressed} radius={radius.sm} />
                      <Icon name="close" size={20} color={colors.n0} strokeWidth={1.8} />
                    </>
                  )}
                </Pressable>
              ) : null}
              {drawn.undoable ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Undo"
                  onPress={onUndo}
                  style={[styles.undo, { paddingHorizontal: space[12], borderRadius: radius.sm }]}
                >
                  {({ pressed }) => (
                    <>
                      <PressOverlay pressed={pressed} radius={radius.sm} />
                      <Text
                        style={{
                          color: colors.toastAction,
                          fontSize: type.body.size,
                          lineHeight: type.body.lineHeight,
                          fontWeight: '600',
                        }}
                      >
                        Undo
                      </Text>
                    </>
                  )}
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      </OverlayContext.Provider>
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  toast: {
    position: 'absolute',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 8,
  },
  undo: { minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  close: { height: 48, width: 48, alignItems: 'center', justifyContent: 'center' },
});
