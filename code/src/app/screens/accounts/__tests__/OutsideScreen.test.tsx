/// <reference types="node" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { SYSTEM_IDS } from '../../../../domain/entities';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { AddSheetHost } from '../../add/AddSheetHost';
import { OutsideScreen } from '../OutsideScreen';

import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

async function realServices(): Promise<AppServices> {
  return unwrap(
    await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('outside-screen') }),
  );
}

const createBank = async (s: AppServices) =>
  unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));

async function move(s: AppServices, from: string, to: string, rupees: number, date: string, label?: string) {
  unwrap(
    await s.transactions.record({
      chip: 'Moved',
      amount: paise(rupees * 100),
      date,
      accountId: from,
      destinationAccountId: to,
      ...(label === undefined ? {} : { outsideLabel: label }),
    }),
  );
}

/** Mutual fund: ₹5,000 put in. Savings elsewhere: ₹3,000. Test fund: ₹300 in and ₹300 back (fully withdrawn). */
async function seed(s: AppServices) {
  const bank = await createBank(s);
  await move(s, bank, SYSTEM_IDS.outside, 5000, '2026-08-10', 'Mutual fund');
  await move(s, bank, SYSTEM_IDS.outside, 3000, '2026-08-11', 'Savings elsewhere');
  await move(s, bank, SYSTEM_IDS.outside, 300, '2026-08-12', 'Test fund');
  await move(s, SYSTEM_IDS.outside, bank, 300, '2026-08-16', 'Test fund');
  return bank;
}

function mockNavigation() {
  return { navigate: jest.fn(), isFocused: jest.fn(() => true), addListener: jest.fn(() => () => {}) };
}

let observed: AppServices | null = null;
function Grab() {
  observed = useServices();
  return null;
}

async function renderScreen(services: AppServices, navigation = mockNavigation()) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <AddSheetHost>
            <Grab />
            <OutsideScreen navigation={navigation} />
          </AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return navigation;
}

const HEADING = 'Put in, somewhere untracked';
const NOTE = 'What you put in, not what it is worth now. This app never values anything.';
const CLOSING = 'Money sent here is never spending and never income. Taking it back out is not income either.';
const BUTTON = 'Put money somewhere untracked';

describe('OutsideScreen (EX-06, P1-34)', () => {
  it('shows one section per label, largest first and withdrawn last, with no total across labels (MT-5)', async () => {
    const s = await realServices();
    await seed(s);
    await renderScreen(s);
    expect(await screen.findByText('₹5,000 put in')).toBeOnTheScreen();
    expect(screen.getByText('₹3,000 put in')).toBeOnTheScreen();
    expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual(['Put in, somewhere untracked', 'Mutual fund', 'Savings elsewhere', 'Test fund']);
    expect(screen.getByText(HEADING)).toBeOnTheScreen();
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    expect(screen.getByText(CLOSING)).toBeOnTheScreen();
    expect(screen.queryByText(/8,000|8,300|8,600/)).toBeNull();
  });

  it('shows "fully withdrawn" and no amount beside a withdrawn label; its rows keep theirs (T-85)', async () => {
    const s = await realServices();
    await seed(s);
    await renderScreen(s);
    expect(await screen.findByText('fully withdrawn')).toBeOnTheScreen();
    expect(screen.queryByText('₹0 put in')).toBeNull();
    expect(screen.queryByText('₹300 put in')).toBeNull();
    expect(screen.getAllByText('₹300')).toHaveLength(2);
  });

  it('titles the rows "Put in" and "Taken back out" with the date and the tracked account, as one spoken button', async () => {
    const s = await realServices();
    await seed(s);
    await renderScreen(s);
    expect(await screen.findByRole('button', { name: 'Put in, Moved, ₹5,000, 10 Aug, HDFC Bank' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Taken back out, Moved, ₹300, 16 Aug, HDFC Bank' })).toBeOnTheScreen();
    expect(screen.getByText('Moved · 10 Aug · HDFC Bank')).toBeOnTheScreen();
    expect(screen.getByText('Taken back out')).toBeOnTheScreen();
  });

  it('opens the transaction detail from a row', async () => {
    const s = await realServices();
    await seed(s);
    const [fund] = await s.transactionQuery.outsideLabels();
    const navigation = await renderScreen(s);
    await fireEvent.press(await screen.findByRole('button', { name: 'Put in, Moved, ₹5,000, 10 Aug, HDFC Bank' }));
    expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', { id: fund!.rows[0]!.id });
  });

  it('keeps moves visible under Hide all (D-05c)', async () => {
    const s = await realServices();
    await seed(s);
    unwrap(await s.preferences.setHideAll(true));
    await renderScreen(s);
    expect(await screen.findByText('₹5,000 put in')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Put in, Moved, ₹5,000, 10 Aug, HDFC Bank' })).toBeOnTheScreen();
  });

  it('opens the add sheet on Moved with To = Outside from the button', async () => {
    const s = await realServices();
    await createBank(s);
    await renderScreen(s);
    await fireEvent.press(await screen.findByRole('button', { name: BUTTON }));
    expect(await screen.findByRole('radio', { name: 'Moved', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'To, Somewhere else (not tracked)' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'From, HDFC Bank' })).toBeOnTheScreen();
  });

  it('shows the empty line with the heading, note, button and closing note when nothing was put in', async () => {
    const s = await realServices();
    await createBank(s);
    await renderScreen(s);
    expect(await screen.findByText('Nothing has been put somewhere untracked yet.')).toBeOnTheScreen();
    expect(screen.getByText(HEADING)).toBeOnTheScreen();
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: BUTTON })).toBeOnTheScreen();
    expect(screen.getByText(CLOSING)).toBeOnTheScreen();
    expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual(['Put in, somewhere untracked']);
  });

  it('reloads after a save while it stays open', async () => {
    const s = await realServices();
    const bank = await createBank(s);
    await renderScreen(s);
    await screen.findByText('Nothing has been put somewhere untracked yet.');
    await act(async () => {
      await move(observed!, bank, SYSTEM_IDS.outside, 700, '2026-08-16', 'Mutual fund');
    });
    expect(await screen.findByText('₹700 put in')).toBeOnTheScreen();
  });

  it('shows an error with Retry when the read fails', async () => {
    const s = await realServices();
    await seed(s);
    const outsideLabels = jest.fn().mockRejectedValueOnce(new Error('disk')).mockImplementation(s.transactionQuery.outsideLabels);
    await renderScreen({ ...s, transactionQuery: { ...s.transactionQuery, outsideLabels } });
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('₹5,000 put in')).toBeOnTheScreen();
  });
});

describe('OutsideScreen while loading', () => {
  afterEach(() => jest.useRealTimers());

  it('shows nothing for 300 ms, then a skeleton labelled "Loading"', async () => {
    const real = await realServices();
    jest.useFakeTimers();
    await renderScreen({ ...real, transactionQuery: { ...real.transactionQuery, outsideLabels: () => new Promise<never>(() => {}) } });
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });
});
