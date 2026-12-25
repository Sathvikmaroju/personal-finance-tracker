/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import { type Result } from '../../../../domain/result';
import type { IsoTimestamp } from '../../../../domain/time';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { RootNavigator } from '../../../navigation/RootNavigator';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// The Phase 1 harness is not under test here.
jest.mock('../../../harness/HarnessScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { HarnessScreen: () => <MockText>Harness screen</MockText> };
});

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

async function seed(at: IsoTimestamp = ANCHOR_TIMESTAMP): Promise<AppServices> {
  const services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(at),
      newId: seededIdGenerator('date-time'),
    }),
  );
  unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(1000000) }));
  return services;
}

async function renderApp(services: AppServices) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <RootNavigator />
      </ServicesProvider>
    </ThemeProvider>,
  );
}

const MORE = /^More: payee, note/;
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

async function openMore() {
  await fireEvent.press(screen.getByRole('button', { name: 'Add a transaction' }));
  await screen.findByText('Cash');
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  await press(MORE);
}
/** The sheet on top is the last one rendered, so its Close button is the last. */
const closeTop = () => {
  const closes = screen.getAllByRole('button', { name: 'Close' });
  return fireEvent.press(closes[closes.length - 1]!);
};
const openDate = (label = 'Date, Today. Change') => press(label);
const openTime = (label = 'Time, 12:00 pm. Change') => press(label);

/** Types 500, picks Food & Groceries and saves. Returns the stored entry. */
async function saveFive(services: AppServices) {
  for (const k of ['5', '0', '0']) await press(k);
  await press(/^Food & Groceries/);
  await press('Save');
  await waitFor(async () => expect((await services.transactionQuery.list({})).rows).toHaveLength(1));
  return (await services.transactionQuery.list({})).rows[0]!;
}

async function setTime(hour: string, minute: string, period: 'AM' | 'PM') {
  await fireEvent.changeText(screen.getByLabelText('Hour, 1 to 12'), hour);
  await fireEvent.changeText(screen.getByLabelText('Minute, 0 to 59'), minute);
  await fireEvent.press(screen.getByRole('radio', { name: period }));
}

const focused = (send: jest.SpyInstance) =>
  send.mock.calls
    .filter(([, event]) => event === 'focus')
    .map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel);

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('the When row in More (S-06)', () => {
  it('shows Today and the current time, and names both buttons', async () => {
    await renderApp(await seed());
    await openMore();
    expect(screen.getByRole('button', { name: 'Date, Today. Change' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Time, 12:00 pm. Change' })).toBeOnTheScreen();
  });
});

describe('date sheet (S-06, C-09, FX-30 d)', () => {
  it('opens as "When was it?" on the month of the chosen date with Monday-first weekday letters', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    expect(screen.getByRole('header', { name: 'When was it?' })).toBeOnTheScreen();
    expect(screen.getByText('Aug 2026')).toBeOnTheScreen();
    expect(screen.getAllByTestId('weekday-letter', { includeHiddenElements: true }).map((n) => n.props.children).join('')).toBe('MTWTFSS');
    // 1 August 2026 is a Saturday: five blanks before it.
    expect(screen.getAllByTestId('day-blank')).toHaveLength(5);
    expect(screen.getByRole('button', { name: '31 August 2026, not available' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^32 August/ })).toBeNull();
  });

  it('labels today and the selected day on every cell', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    expect(screen.getByRole('button', { name: '16 August 2026, today, selected' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '15 August 2026' })).toBeOnTheScreen();
  });

  it('disables 17 August on 16 August; pressing it shows the message and keeps the date', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    const future = screen.getByRole('button', { name: '17 August 2026, not available' });
    expect(future.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(future);
    expect(screen.getByText('Choose today or an earlier date')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'When was it?' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '16 August 2026, today, selected' })).toBeOnTheScreen();
  });

  it('Yesterday sets 15 Aug, closes the sheet, and the row and the More label say so', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    await press('Yesterday');
    expect(screen.queryByRole('header', { name: 'When was it?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Date, Yesterday. Change' })).toBeOnTheScreen();
    await press('Hide payee, note, date and time');
    expect(screen.getByRole('button', { name: 'More: payee, note, date, time (Yesterday)' })).toBeOnTheScreen();
  });

  it('choosing an older day shows it as "14 Aug"', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    await press('14 August 2026');
    expect(screen.getByRole('button', { name: 'Date, 14 Aug. Change' })).toBeOnTheScreen();
  });

  it('Today sets today again', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    await press('Yesterday');
    await openDate('Date, Yesterday. Change');
    await press('Today');
    expect(screen.getByRole('button', { name: 'Date, Today. Change' })).toBeOnTheScreen();
  });

  it('stops the next-month arrow at the current month', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    const next = screen.getByRole('button', { name: 'Next month' });
    expect(next.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(next);
    expect(screen.getByText('Aug 2026')).toBeOnTheScreen();
    expect(screen.getByText('Choose today or an earlier date')).toBeOnTheScreen();
  });

  it('steps back through months, across a year, and forward again', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    for (let i = 0; i < 8; i++) await press('Previous month');
    expect(screen.getByText('Dec 2025')).toBeOnTheScreen();
    const next = screen.getByRole('button', { name: 'Next month' });
    expect(next.props.accessibilityState?.disabled).toBeFalsy();
    await fireEvent.press(next);
    expect(screen.getByText('Jan 2026')).toBeOnTheScreen();
  });

  it('draws 28 days for February 2026 with six blanks', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    for (let i = 0; i < 6; i++) await press('Previous month');
    expect(screen.getByText('Feb 2026')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '28 February 2026' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^29 February 2026/ })).toBeNull();
    // 1 February 2026 is a Sunday.
    expect(screen.getAllByTestId('day-blank')).toHaveLength(6);
  });

  it('draws leap February 2028 with 29 days and one blank', async () => {
    await renderApp(await seed('2028-03-10T12:00:00+05:30'));
    await openMore();
    await openDate();
    await press('Previous month');
    expect(screen.getByText('Feb 2028')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '29 February 2028' })).toBeOnTheScreen();
    expect(screen.getAllByTestId('day-blank')).toHaveLength(1);
  });

  it.each(['Today', '16 August 2026, today'])('clamps a later time to now when %s is chosen, so Save succeeds', async (choice) => {
    const services = await seed('2026-08-16T10:00:00+05:30');
    await renderApp(services);
    await openMore();
    await openDate();
    await press('Yesterday');
    await openTime('Time, 10:00 am. Change');
    await setTime('11', '30', 'PM');
    await press('Set 11:30 pm');
    await openDate('Date, Yesterday. Change');
    await press(choice === 'Today' ? 'Today' : /^16 August 2026, today/);
    expect(screen.getByRole('button', { name: 'Time, 10:00 am. Change' })).toBeOnTheScreen();
    const saved = await saveFive(services);
    expect(saved.date).toBe('2026-08-16');
    expect(saved.time).toBe('10:00');
  });

  it('keeps an earlier time when today is chosen', async () => {
    await renderApp(await seed('2026-08-16T10:00:00+05:30'));
    await openMore();
    await openDate();
    await press('Yesterday');
    await openTime('Time, 10:00 am. Change');
    await setTime('9', '15', 'AM');
    await press('Set 9:15 am');
    await openDate('Date, Yesterday. Change');
    await press('Today');
    expect(screen.getByRole('button', { name: 'Time, 9:15 am. Change' })).toBeOnTheScreen();
  });

  it('returns focus to the date row when the sheet closes', async () => {
    await renderApp(await seed());
    await openMore();
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    await openDate();
    send.mockClear();
    await press('Yesterday');
    await waitFor(() => expect(focused(send)).toContain('Date, Yesterday. Change'));
  });
});

describe('time sheet (S-06, C-09, P1-04, FX-30 d)', () => {
  it('opens as "What time?" with the current time typed in and the hint', async () => {
    await renderApp(await seed());
    await openMore();
    await openTime();
    expect(screen.getByRole('header', { name: 'What time?' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Hour, 1 to 12').props.value).toBe('12');
    expect(screen.getByLabelText('Minute, 0 to 59').props.value).toBe('00');
    expect(screen.getByRole('radio', { name: 'PM' }).props.accessibilityState?.checked).toBe(true);
    expect(screen.getByText('Type the hour and minute. The time is optional.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Set 12:00 pm' })).toBeOnTheScreen();
  });

  it('9, 07, pm on yesterday sets 21:07 and the saved entry stores 15 Aug at 21:07', async () => {
    const services = await seed();
    await renderApp(services);
    await openMore();
    await openDate();
    await press('Yesterday');
    await openTime();
    await setTime('9', '07', 'PM');
    await press('Set 9:07 pm');
    expect(screen.getByRole('button', { name: 'Time, 9:07 pm. Change' })).toBeOnTheScreen();
    const saved = await saveFive(services);
    expect(saved.date).toBe('2026-08-15');
    expect(saved.time).toBe('21:07');
  });

  it('stores today and the current time when neither is changed', async () => {
    const services = await seed();
    await renderApp(services);
    await openMore();
    const saved = await saveFive(services);
    expect(saved.date).toBe('2026-08-16');
    expect(saved.time).toBe('12:00');
  });

  it('refuses 11:30 pm on today at 12:00 and keeps the time', async () => {
    await renderApp(await seed());
    await openMore();
    await openTime();
    await setTime('11', '30', 'PM');
    expect(screen.getByText('Choose a time that is not later than now')).toBeOnTheScreen();
    await press('Enter a valid time');
    expect(screen.getByRole('header', { name: 'What time?' })).toBeOnTheScreen();
    await closeTop();
    expect(screen.getByRole('button', { name: 'Time, 12:00 pm. Change' })).toBeOnTheScreen();
  });

  it('accepts exactly the current time on today and refuses one minute later', async () => {
    await renderApp(await seed());
    await openMore();
    await openTime();
    await setTime('12', '01', 'PM');
    expect(screen.getByText('Choose a time that is not later than now')).toBeOnTheScreen();
    await setTime('12', '00', 'PM');
    expect(screen.queryByText('Choose a time that is not later than now')).toBeNull();
    expect(screen.getByRole('button', { name: 'Set 12:00 pm' })).toBeOnTheScreen();
  });

  it('allows 11:30 pm on an earlier day', async () => {
    await renderApp(await seed());
    await openMore();
    await openDate();
    await press('Yesterday');
    await openTime();
    await setTime('11', '30', 'PM');
    await press('Set 11:30 pm');
    expect(screen.getByRole('button', { name: 'Time, 11:30 pm. Change' })).toBeOnTheScreen();
  });

  it('says what is wrong for an hour or minute out of range', async () => {
    await renderApp(await seed());
    await openMore();
    await openTime();
    await setTime('13', '00', 'AM');
    expect(screen.getByText('Enter an hour from 1 to 12 and a minute from 0 to 59')).toBeOnTheScreen();
    await setTime('1', '60', 'AM');
    expect(screen.getByText('Enter an hour from 1 to 12 and a minute from 0 to 59')).toBeOnTheScreen();
    await setTime('12', '05', 'AM');
    expect(screen.getByRole('button', { name: 'Set 12:05 am' })).toBeOnTheScreen();
  });

  it('keeps only digits and at most two of them in each field', async () => {
    await renderApp(await seed());
    await openMore();
    await openTime();
    await fireEvent.changeText(screen.getByLabelText('Hour, 1 to 12'), '1a2b3');
    expect(screen.getByLabelText('Hour, 1 to 12').props.value).toBe('12');
  });

  it('returns focus to the time row when the sheet closes', async () => {
    await renderApp(await seed());
    await openMore();
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    await openTime();
    send.mockClear();
    await closeTop();
    await waitFor(() => expect(focused(send)).toContain('Time, 12:00 pm. Change'));
  });
});
