import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, type HostInstance } from 'react-native';
import type { AppServices } from '../../../application/createServices';
import { constraintViolation, storageError } from '../../../domain/errors';
import { err, ok } from '../../../domain/result';
import { TabBarHeightProvider, FAB_SIZE, useReportTabBarHeight } from '../../navigation/TabBarHeight';
import { space } from '../../theme/tokens';
import { ServicesProvider } from '../../ServicesContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { BottomSheet } from '../BottomSheet';
import { Fab } from '../Fab';
import { ToastHost, toastAfterReload, useToast } from '../ToastHost';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const undo = {
  apply: jest.fn(),
  clear: jest.fn(),
  register: jest.fn(),
  current: jest.fn(),
};
const services = { undo } as unknown as AppServices;

let toastApi: ReturnType<typeof useToast>;
function Probe() {
  toastApi = useToast();
  return null;
}

function Kit({ children }: { children?: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <Probe />
          {children}
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );
}

const show = (message: string, undoable = false, onUndone?: () => void) =>
  act(() => toastApi.show(message, onUndone === undefined ? { undoable } : { undoable, onUndone }));
const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  undo.apply.mockReset().mockResolvedValue(ok(undefined));
  undo.clear.mockReset();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('ToastHost and useToast (C-21)', () => {
  it('keeps an undoable toast after 60 seconds (no timer, D-02)', async () => {
    await render(<Kit />);
    await show('Spent ₹340 on Food & Groceries', true);
    await advance(60_000);
    expect(screen.getByText('Spent ₹340 on Food & Groceries')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeOnTheScreen();
  });

  it('hides a plain toast after 5 seconds, not before', async () => {
    await render(<Kit />);
    await show('Renamed to Groceries');
    await advance(4_999);
    expect(screen.getByText('Renamed to Groceries')).toBeOnTheScreen();
    await advance(1);
    expect(screen.queryByText('Renamed to Groceries')).toBeNull();
  });

  it('replaces the old toast with a new one', async () => {
    await render(<Kit />);
    await show('First', true);
    await show('Second');
    expect(screen.queryByText('First')).toBeNull();
    expect(screen.getByText('Second')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('does not let the timer of a replaced plain toast hide the new undoable toast', async () => {
    await render(<Kit />);
    await show('Plain');
    await advance(3_000);
    await show('Undoable', true);
    await advance(10_000);
    expect(screen.getByText('Undoable')).toBeOnTheScreen();
  });

  it('announces assertively: a label ending "Undo available" only for an undoable toast', async () => {
    await render(<Kit />);
    await show('Spent ₹340 on Food & Groceries', true);
    const alert = screen.getByRole('alert');
    expect(alert.props.accessibilityLiveRegion).toBe('assertive');
    expect(screen.getByLabelText('Spent ₹340 on Food & Groceries. Undo available')).toBeOnTheScreen();
    await show('Saved');
    expect(screen.getByRole('alert').props.accessibilityLiveRegion).toBe('assertive');
    expect(screen.queryByLabelText(/Undo available$/)).toBeNull();
  });

  it('calls undo.apply() once when Undo is pressed twice, and hides the toast', async () => {
    await render(<Kit />);
    await show('Spent ₹340 on Food & Groceries', true);
    const button = screen.getByRole('button', { name: 'Undo' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    expect(undo.apply).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Spent ₹340 on Food & Groceries')).toBeNull();
  });

  it('calls onUndone once after an Undo that worked, and not after a refused one (Task 43)', async () => {
    const onUndone = jest.fn();
    await render(<Kit />);
    await show('Spent ₹340 on Food & Groceries', true, onUndone);
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndone).toHaveBeenCalledTimes(1);

    undo.apply.mockResolvedValue(err(constraintViolation('stale_write')));
    const refused = jest.fn();
    await show('Again', true, refused);
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(refused).not.toHaveBeenCalled();
  });

  it('shows the message of a stale_write result as a plain toast', async () => {
    undo.apply.mockResolvedValue(err(constraintViolation('stale_write')));
    await render(<Kit />);
    await show('Spent ₹340 on Food & Groceries', true);
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    const message = constraintViolation('stale_write').message;
    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    await advance(5_000);
    expect(screen.queryByText(message)).toBeNull();
  });

  it('shows the write_failed message as a plain toast when undo.apply rejects, and does not throw', async () => {
    undo.apply.mockRejectedValue(new Error('SQLITE_BUSY: database is locked'));
    await render(<Kit />);
    await show('Spent ₹340 on Food & Groceries', true);
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText(storageError('write_failed').message)).toBeOnTheScreen();
    expect(screen.queryByText(/SQLITE_BUSY/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    // The guard is released: a later Undo still reaches undo.apply().
    undo.apply.mockResolvedValue(ok(undefined));
    await show('Again', true);
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(undo.apply).toHaveBeenCalledTimes(2);
  });

  it('hides an undoable toast on the next tap outside it and clears the undo slot (C-21)', async () => {
    await render(<Kit />);
    await show('Undoable', true);
    await fireEvent(screen.getByTestId('toast-host-content'), 'startShouldSetResponderCapture', {});
    expect(screen.queryByText('Undoable')).toBeNull();
    expect(undo.clear).toHaveBeenCalledTimes(1);
  });

  it('leaves a plain toast to its timer on a tap outside, and does not clear the undo slot', async () => {
    await render(<Kit />);
    await show('Plain');
    await fireEvent(screen.getByTestId('toast-host-content'), 'startShouldSetResponderCapture', {});
    expect(screen.getByText('Plain')).toBeOnTheScreen();
    expect(undo.clear).not.toHaveBeenCalled();
  });

  it('throws a clear error when useToast is used outside a ToastHost', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    function Orphan() {
      useToast();
      return null;
    }
    await expect(render(<Orphan />)).rejects.toThrow('useToast must be used inside a ToastHost');
  });
});

describe('the notice after a reload (D-C14)', () => {
  const NOTICE = 'An older copy is still here';
  const close = () => screen.queryByRole('button', { name: 'Close' });

  it('a plain reload toast still hides after 5 seconds, and has no Close button', async () => {
    toastAfterReload('Backup restored');
    await render(<Kit />);
    expect(screen.getByText('Backup restored')).toBeOnTheScreen();
    expect(close()).toBeNull();
    await advance(5_000);
    expect(screen.queryByText('Backup restored')).toBeNull();
  });

  it('an untimed one stays, through a tap outside it, until its Close button is pressed', async () => {
    toastAfterReload(NOTICE, { untimed: true });
    await render(<Kit />);
    expect(screen.getByRole('alert')).toHaveTextContent(NOTICE);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    await advance(60_000);
    await fireEvent(screen.getByTestId('toast-host-content'), 'startShouldSetResponderCapture', {});
    expect(screen.getByText(NOTICE)).toBeOnTheScreen();
    expect(undo.clear).not.toHaveBeenCalled();
    await fireEvent.press(close()!);
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('a later toast is shown in its place and does not drop it', async () => {
    toastAfterReload(NOTICE, { untimed: true });
    await render(<Kit />);
    await show('Spent ₹340 on Food & Groceries', true);
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeOnTheScreen();
    expect(close()).toBeNull();
    await fireEvent(screen.getByTestId('toast-host-content'), 'startShouldSetResponderCapture', {});
    expect(screen.getByText(NOTICE)).toBeOnTheScreen();
    await show('Renamed to Groceries');
    expect(screen.queryByText(NOTICE)).toBeNull();
    await advance(5_000);
    expect(screen.getByText(NOTICE)).toBeOnTheScreen();
  });

  it('is shown by the first host to mount only', async () => {
    toastAfterReload(NOTICE, { untimed: true });
    const first = await render(<Kit />);
    await first.unmount();
    await render(<Kit />);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});

describe('BottomSheet (C-19)', () => {
  it('renders its title and children only while visible', async () => {
    const { rerender } = await render(
      <Kit>
        <BottomSheet visible title="Record something" onRequestClose={() => {}}>
          <Text>Sheet body</Text>
        </BottomSheet>
      </Kit>,
    );
    expect(screen.getByText('Record something')).toBeOnTheScreen();
    expect(screen.getByText('Sheet body')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Record something' })).toBeOnTheScreen();
    await rerender(
      <Kit>
        <BottomSheet visible={false} title="Record something" onRequestClose={() => {}}>
          <Text>Sheet body</Text>
        </BottomSheet>
      </Kit>,
    );
    expect(screen.queryByText('Sheet body')).toBeNull();
  });

  it('calls onRequestClose from the close button, the backdrop and Android back', async () => {
    const onRequestClose = jest.fn();
    await render(
      <Kit>
        <BottomSheet visible title="Choose a month" onRequestClose={onRequestClose}>
          <Text>Body</Text>
        </BottomSheet>
      </Kit>,
    );
    const closers = screen.getAllByRole('button', { name: 'Close' });
    expect(closers).toHaveLength(2); // backdrop, then the title-row close button
    await fireEvent.press(closers[0]);
    await fireEvent.press(closers[1]);
    expect(onRequestClose).toHaveBeenCalledTimes(2);
    await fireEvent(screen.getByTestId('sheet-modal', { includeHiddenElements: true }), 'requestClose');
    expect(onRequestClose).toHaveBeenCalledTimes(3);
  });

  function drag(handle: ReturnType<typeof screen.getByTestId>, dy: number) {
    const bank = (y: number, t: number) => ({
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: t,
      numberActiveTouches: 1,
      touchBank: [
        {
          touchActive: true,
          startPageX: 0,
          startPageY: 0,
          startTimeStamp: 0,
          currentPageX: 0,
          currentPageY: y,
          currentTimeStamp: t,
          previousPageX: 0,
          previousPageY: 0,
          previousTimeStamp: 0,
        },
      ],
    });
    const ev = (y: number, t: number) => ({
      nativeEvent: { touches: [{ pageX: 0, pageY: y, identifier: 0 }], changedTouches: [], timestamp: t },
      touchHistory: bank(y, t),
    });
    return (async () => {
      await fireEvent(handle, 'responderGrant', ev(0, 0));
      await fireEvent(handle, 'responderMove', ev(dy, 400));
      await fireEvent(handle, 'responderRelease', ev(dy, 800));
    })();
  }

  it('closes on a swipe down of the handle and ignores a short drag (FX-48)', async () => {
    const onRequestClose = jest.fn();
    await render(
      <Kit>
        <BottomSheet visible title="Choose a month" onRequestClose={onRequestClose}>
          <Text>Body</Text>
        </BottomSheet>
      </Kit>,
    );
    const handle = screen.getByTestId('sheet-handle', { includeHiddenElements: true });
    await drag(handle, 20);
    expect(onRequestClose).not.toHaveBeenCalled();
    await drag(handle, 160);
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  it('slides in over 250 ms normally and shows instantly when reduce motion is on (doc 19 §7)', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    const sheet = (
      <Kit>
        <BottomSheet visible title="Choose a month" onRequestClose={() => {}}>
          <Text>Body</Text>
        </BottomSheet>
      </Kit>
    );
    await render(sheet);
    await act(async () => {});
    expect(timing.mock.calls.some(([, config]) => config.duration === 250)).toBe(true);
    await screen.unmount();

    timing.mockClear();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await render(sheet);
    await act(async () => {});
    expect(timing).not.toHaveBeenCalled();
    expect(screen.getByText('Body')).toBeOnTheScreen();
  });

  it('keeps the sheet hidden until the reduce-motion setting is known (no flash of the start frame)', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(new Promise(() => {}));
    await render(
      <Kit>
        <BottomSheet visible title="Choose a month" onRequestClose={() => {}}>
          <Text>Body</Text>
        </BottomSheet>
      </Kit>,
    );
    expect(screen.getByTestId('sheet')).toHaveStyle({ opacity: 0 });
  });

  it('hides an undoable toast and clears the undo slot when it opens, once (FX-03)', async () => {
    function Page({ open }: { open: boolean }) {
      return (
        <Kit>
          <BottomSheet visible={open} title="Choose a month" onRequestClose={() => {}}>
            <Text>Body</Text>
          </BottomSheet>
        </Kit>
      );
    }
    const { rerender } = await render(<Page open={false} />);
    await show('Spent ₹340 on Food & Groceries', true);
    expect(undo.clear).not.toHaveBeenCalled();
    await rerender(<Page open />);
    expect(undo.clear).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Spent ₹340 on Food & Groceries')).toBeNull();
    await rerender(<Page open />);
    expect(undo.clear).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the title on open and returns it to the opener on dismiss (doc 25 §8)', async () => {
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const openerRef = React.createRef<HostInstance>();
    function Page({ open }: { open: boolean }) {
      return (
        <Kit>
          <Pressable ref={openerRef} accessibilityRole="button" accessibilityLabel="Opener" />
          <BottomSheet visible={open} title="Choose a month" returnFocusTo={openerRef} onRequestClose={() => {}}>
            <Text>Body</Text>
          </BottomSheet>
        </Kit>
      );
    }
    const { rerender } = await render(<Page open />);
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    expect(send).toHaveBeenCalledWith(expect.anything(), 'focus');
    send.mockClear();
    await rerender(<Page open={false} />);
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    expect(send).toHaveBeenCalledWith(openerRef.current, 'focus');
  });
});

describe('BottomSheet scroll cue (FX-16, D-11a)', () => {
  const body = () => screen.getByTestId('sheet-body');
  const cue = () => screen.queryByTestId('sheet-scroll-cue', { includeHiddenElements: true });
  const measure = async (viewport: number, content: number) => {
    await fireEvent(body(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: viewport } } });
    await fireEvent(body(), 'contentSizeChange', 320, content);
  };
  const scrollTo = (y: number) =>
    fireEvent.scroll(body(), {
      nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 320, height: 900 }, layoutMeasurement: { width: 320, height: 400 } },
    });
  const renderSheet = () =>
    render(
      <Kit>
        <BottomSheet visible title="Record something" onRequestClose={() => {}} footer={<Text>Pinned</Text>}>
          <Text>Sheet body</Text>
        </BottomSheet>
      </Kit>,
    );

  it('shows a cue when the content runs below the visible area, hidden from screen readers', async () => {
    await renderSheet();
    await measure(400, 900);
    expect(cue()).toBeOnTheScreen();
    expect(cue()!.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(cue()!.props.accessibilityElementsHidden).toBe(true);
  });

  it('removes the cue once the body is scrolled to its end', async () => {
    await renderSheet();
    await measure(400, 900);
    await scrollTo(200);
    expect(cue()).toBeOnTheScreen();
    await scrollTo(500);
    expect(cue()).toBeNull();
  });

  it('shows no cue when the content fits', async () => {
    await renderSheet();
    await measure(400, 380);
    expect(cue()).toBeNull();
  });
});

describe('Fab (C-02)', () => {
  it('is a button labelled "Add a transaction" that calls onPress', async () => {
    const onPress = jest.fn();
    await render(
      <Kit>
        <Fab onPress={onPress} />
      </Kit>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Add a transaction' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('hides while a sheet is open and returns when it closes', async () => {
    function Page({ open }: { open: boolean }) {
      return (
        <Kit>
          <Fab onPress={() => {}} />
          <BottomSheet visible={open} title="Record something" onRequestClose={() => {}}>
            <Text>Body</Text>
          </BottomSheet>
        </Kit>
      );
    }
    const { rerender } = await render(<Page open={false} />);
    expect(screen.getByRole('button', { name: 'Add a transaction' })).toBeOnTheScreen();
    await rerender(<Page open />);
    expect(screen.queryByRole('button', { name: 'Add a transaction' })).toBeNull();
    await rerender(<Page open={false} />);
    expect(screen.getByRole('button', { name: 'Add a transaction' })).toBeOnTheScreen();
  });
});

describe('Measured tab bar height (brief §2.3, FX-25)', () => {
  function Reporter({ height }: { height: number }) {
    const report = useReportTabBarHeight();
    React.useEffect(() => report(height), [report, height]);
    return null;
  }
  const bottomOf = (element: { props: { style?: unknown } }) =>
    (StyleSheet.flatten(element.props.style as never) as { bottom: number }).bottom;

  it('keeps the resting offsets before the bar is measured: add button 74, toast above it at 138', async () => {
    await render(
      <TabBarHeightProvider>
        <Kit>
          <Fab onPress={() => {}} />
        </Kit>
      </TabBarHeightProvider>,
    );
    await show('Saved');
    expect(bottomOf(screen.getByRole('button', { name: 'Add a transaction' }))).toBe(74);
    expect(bottomOf(screen.getByTestId('toast'))).toBe(138);
  });

  it('moves the add button and the toast up when the tab bar reports a taller layout', async () => {
    function Page({ height }: { height: number }) {
      return (
        <TabBarHeightProvider>
          <Reporter height={height} />
          <Kit>
            <Fab onPress={() => {}} />
          </Kit>
        </TabBarHeightProvider>
      );
    }
    await render(<Page height={120} />);
    await show('Saved');
    expect(bottomOf(screen.getByRole('button', { name: 'Add a transaction' }))).toBe(120 + 8);
    expect(bottomOf(screen.getByTestId('toast'))).toBe(120 + 72);
  });

  it('keeps the Undo toast clear of the add button, so a tap on "+" never hits Undo', async () => {
    await render(
      <Kit>
        <Fab onPress={() => {}} />
      </Kit>,
    );
    await show('Saved', true);
    const fabTop = bottomOf(screen.getByRole('button', { name: 'Add a transaction' })) + FAB_SIZE;
    expect(bottomOf(screen.getByTestId('toast'))).toBe(fabTop + space[8]);
  });
});
