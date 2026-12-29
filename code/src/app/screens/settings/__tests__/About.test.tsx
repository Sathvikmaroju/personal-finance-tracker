/// <reference types="node" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { LOAD_FAILED } from '../../../components/ScreenParts';
import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { AboutScreen } from '../AboutScreen';
import { LimitationsScreen } from '../LimitationsScreen';
import { SettingsScreen } from '../SettingsScreen';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** About and "What this cannot do" (phase-4 Task 21; BD-36, S-19, brief 5.9). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let services: AppServices;
const navigation = { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn((_event: string, _listener: () => void) => () => {}), isFocused: () => true, setOptions: jest.fn() };

beforeEach(async () => {
  navigation.navigate.mockReset();
  navigation.addListener.mockClear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('about-screen'),
    }),
  );
});
afterEach(() => jest.restoreAllMocks());

const renderIn = (children: ReactNode) =>
  render(
    <ThemeProvider>
      <ServicesProvider services={services}>{children}</ServicesProvider>
    </ThemeProvider>,
  );

const props = (name: string) => ({ navigation: navigation as never, route: { key: name, name } as never });

const completeMonths = (n: number) => jest.spyOn(services.reports, 'completeMonths').mockResolvedValue(n);

const SEASONS = 'No seasons or year-on-year yet';

describe('Settings About row', () => {
  it('opens About from the App group', async () => {
    await renderIn(<SettingsScreen {...props('Settings')} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'About, Version 1.0 · offline only' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('About');
  });
});

describe('AboutScreen', () => {
  it('shows the intro, the four principles as plain rows, and the version line', async () => {
    await renderIn(<AboutScreen {...props('About')} />);
    expect(
      screen.getByText(
        'A manual, offline money tracker. You record what you spend; it reads the numbers back to you honestly.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Principles' })).toBeTruthy();
    for (const label of [
      'No bank connection, Nothing leaves this device',
      'No advice, It reports what happened, it never tells you what to do',
      'No judgement, A high month is described, not scolded',
      'Honest about gaps, If the record is thin, comparisons stay hidden',
    ]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByText('Version 1.0 · Built for Android')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('says that only a backup file can recover the data, that files are readable, and that there is no sync', async () => {
    const view = await renderIn(<AboutScreen {...props('About')} />);
    const note =
      'If you lose this device, only a backup file kept somewhere else can recover your data. ' +
      'Backup files and CSV files are readable, so keep them somewhere private. ' +
      'There is no sign-up and no sync.';
    expect(screen.getAllByText(note)).toHaveLength(1);
    // The note block sits above the version line.
    const tree = JSON.stringify(view.toJSON());
    expect(tree.indexOf(note)).toBeGreaterThan(tree.indexOf('What this cannot do'));
    expect(tree.indexOf(note)).toBeLessThan(tree.indexOf('Built for Android'));
  });

  it('opens the known limits from its button', async () => {
    await renderIn(<AboutScreen {...props('About')} />);
    await fireEvent.press(screen.getByRole('button', { name: 'What this cannot do' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Limitations');
  });
});

/** The live region that announces `node`: its own or the nearest ancestor's. */
function liveRegionOf(node: ReturnType<typeof screen.getByText> | null): unknown {
  let at = node;
  while (at !== null && at.props.accessibilityLiveRegion === undefined) at = at.parent;
  return at?.props.accessibilityLiveRegion;
}

describe('LimitationsScreen', () => {
  const rows = (toGo: number) => [
    'One currency, Rupees only',
    'Money sent somewhere untracked is never valued, It is recorded at what you put in, not what it is worth now',
    'Comparisons need three good months, Before that you get facts, not comparisons',
    `${SEASONS}, That needs 24 complete months — ${toGo} to go.`,
    'App lock is not encryption, It keeps people out of the app, not out of the file. The app cannot recover access.',
    "A private balance is hidden on screen only, It still counts in every total. Turn the account's private switch, or Hide all, off to see the value again. Backups and CSV files hold the exact values.",
    'Completeness depends on you, Which is exactly what the balance check is for',
  ];

  it('shows seven plain rows in order with 22 months to go, and no loan row (D-03c)', async () => {
    completeMonths(2);
    await renderIn(<LimitationsScreen {...props('Limitations')} />);
    expect(await screen.findByRole('header', { name: 'Known limits' })).toBeTruthy();
    expect(screen.getByText('What this app cannot do. Stated here rather than discovered later.')).toBeTruthy();
    expect(screen.getAllByLabelText(/, /).map((n) => n.props.accessibilityLabel)).toEqual(rows(22));
    expect(screen.queryByText(/loan|interest/i)).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('keeps the seasons row at 23 complete months', async () => {
    completeMonths(23);
    await renderIn(<LimitationsScreen {...props('Limitations')} />);
    expect(await screen.findByText('That needs 24 complete months — 1 to go.')).toBeTruthy();
  });

  it('drops the seasons row at 24 complete months', async () => {
    completeMonths(24);
    await renderIn(<LimitationsScreen {...props('Limitations')} />);
    expect(await screen.findByText('One currency')).toBeTruthy();
    expect(screen.queryByText(SEASONS)).toBeNull();
    expect(screen.getAllByLabelText(/, /)).toHaveLength(6);
  });

  it('shows the error state when the read is rejected, and Retry reads again', async () => {
    const read = jest.spyOn(services.reports, 'completeMonths').mockRejectedValueOnce(new Error('disk'));
    await renderIn(<LimitationsScreen {...props('Limitations')} />);
    expect(await screen.findByText(LOAD_FAILED)).toBeTruthy();
    expect(screen.queryByText(/disk/)).toBeNull();
    expect(liveRegionOf(screen.getByText(LOAD_FAILED))).toBe('assertive');
    read.mockResolvedValue(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(SEASONS)).toBeTruthy();
  });
});

describe('LimitationsScreen reloads and loading', () => {
  const toGo = (n: number) => `That needs 24 complete months — ${n} to go.`;

  const deferred = () => {
    let resolve!: (n: number) => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<number>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  /** Fires the screen's focus listener, as a return to the screen does. */
  const focus = () =>
    act(async () => {
      for (const [event, listener] of navigation.addListener.mock.calls) if (event === 'focus') listener();
    });

  it('reads again on focus', async () => {
    const read = completeMonths(2);
    await renderIn(<LimitationsScreen {...props('Limitations')} />);
    expect(await screen.findByText(toGo(22))).toBeTruthy();
    read.mockResolvedValue(3);
    await focus();
    expect(screen.getByText(toGo(21))).toBeTruthy();
  });

  it('reads again after a write made while it stays open (a save from the add button)', async () => {
    const read = completeMonths(2);
    let observed: AppServices | null = null;
    const Probe = () => {
      observed = useServices();
      return null;
    };
    await renderIn(
      <>
        <Probe />
        <LimitationsScreen {...props('Limitations')} />
      </>,
    );
    expect(await screen.findByText(toGo(22))).toBeTruthy();
    read.mockResolvedValue(3);
    await act(async () => {
      unwrap(await observed!.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100) }));
    });
    expect(await screen.findByText(toGo(21))).toBeTruthy();
  });

  it('ignores an older read that resolves after a newer one', async () => {
    const first = deferred();
    jest.spyOn(services.reports, 'completeMonths').mockReturnValueOnce(first.promise).mockResolvedValue(3);
    await renderIn(<LimitationsScreen {...props('Limitations')} />);
    await focus();
    expect(screen.getByText(toGo(21))).toBeTruthy();
    await act(async () => first.resolve(2));
    expect(screen.getByText(toGo(21))).toBeTruthy();
    expect(screen.queryByText(toGo(22))).toBeNull();
  });

  it('ignores an older read that fails after a newer one', async () => {
    const first = deferred();
    jest.spyOn(services.reports, 'completeMonths').mockReturnValueOnce(first.promise).mockResolvedValue(3);
    await renderIn(<LimitationsScreen {...props('Limitations')} />);
    await focus();
    await act(async () => first.reject(new Error('disk')));
    expect(screen.getByText(toGo(21))).toBeTruthy();
    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
  });

  describe('a slow read', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('shows nothing, then a skeleton labelled "Loading" after the delay', async () => {
      jest.spyOn(services.reports, 'completeMonths').mockReturnValue(deferred().promise);
      await renderIn(<LimitationsScreen {...props('Limitations')} />);
      await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(screen.queryByText('Known limits')).toBeNull();
      await act(() => jest.advanceTimersByTime(1));
      expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    });
  });
});
