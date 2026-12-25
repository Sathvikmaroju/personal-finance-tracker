/// <reference types="node" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { storageError } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { formatMoneyRow } from '../../../format/money';
import { TabBarHeightProvider, useReportTabBarHeight } from '../../../navigation/TabBarHeight';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { HomeScreen } from '../HomeScreen';

jest.setTimeout(120000);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockOpen = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({ useAddSheet: () => ({ open: mockOpen, fabRef: { current: null } }) }));

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

async function emptyServices(): Promise<AppServices> {
  return unwrap(
    await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('home') }),
  );
}

function nav() {
  const listeners: (() => void)[] = [];
  return {
    navigate: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((_e: string, cb: () => void) => {
      listeners.push(cb);
      return () => {};
    }),
    focus: () => listeners.forEach((cb) => cb()),
  };
}

async function renderHome(services: AppServices, navigation = nav()) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <HomeScreen navigation={navigation as never} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return navigation;
}

async function seedBankAndCard(s: AppServices) {
  unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
  unwrap(await s.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));
}

async function spend(s: AppServices, accountId: string, rupees: number) {
  const category = (await s.categories.list({ kind: 'out' }))[0];
  if (category === undefined) throw new Error('no expense category');
  unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date: '2026-08-16', accountId, categoryId: category.id }));
}

function ReportHeight({ height }: { height: number }) {
  const report = useReportTabBarHeight();
  useEffect(() => report(height), [report, height]);
  return null;
}

beforeEach(() => mockOpen.mockClear());

describe('HomeScreen bottom clearance (brief §2.3, FX-25)', () => {
  it('pads the content by the measured tab bar height, so the last row clears the bar and the add button', async () => {
    const services = await emptyServices();
    await render(
      <ThemeProvider>
        <ServicesProvider services={services}>
          <TabBarHeightProvider>
            <ReportHeight height={120} />
            <HomeScreen navigation={nav() as never} />
          </TabBarHeightProvider>
        </ServicesProvider>
      </ThemeProvider>,
    );
    await screen.findByText('Add an account to see your money.');
    const scroll = screen.getByTestId('home-scroll');
    const content = scroll.props.contentContainerStyle;
    expect((StyleSheet.flatten(content) as { paddingBottom: number }).paddingBottom).toBe(120 + 56 + 16 + 16);
  });
});

describe('HomeScreen (S-01, BD-38)', () => {
  it('shows the D-02 figures from the service and leaves out Left to spend and Spent this month', async () => {
    const { services, db } = await loadDataset(buildD02());
    try {
      const summary = await services.accounts.summary();
      const available = formatMoneyRow(summary.available, 'none');
      await renderHome(services);
      expect(await screen.findByText(available)).toBeOnTheScreen();
      expect(available).not.toMatch(/\.00$/);
      expect(screen.getByRole('button', { name: `Money available, ${available}. Opens your accounts.` })).toBeOnTheScreen();
      expect(screen.getByText('Money available')).toBeOnTheScreen();
      expect(screen.getByText('16 Aug · Aug 2026')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: /^Separately, you owe |^You owe nothing\.$/ })).toBeOnTheScreen();
      expect(screen.queryByText('Left to spend')).toBeNull();
      expect(screen.queryByText('Spent this month')).toBeNull();
    } finally {
      await db.close();
    }
  });

  it('keeps hero and Owed visible when Hide all is on (D-05e)', async () => {
    const s = await emptyServices();
    await seedBankAndCard(s);
    unwrap(await s.preferences.setHideAll(true));
    await renderHome(s);
    expect(await screen.findByText('₹42,500')).toBeOnTheScreen();
    expect(screen.getByText('You owe ₹18,400')).toBeOnTheScreen();
  });

  it('hero and Owed are separate buttons and each opens Accounts', async () => {
    const s = await emptyServices();
    await seedBankAndCard(s);
    const n = await renderHome(s);
    await fireEvent.press(await screen.findByRole('button', { name: 'Separately, you owe ₹18,400. Opens your accounts.' }));
    expect(n.navigate).toHaveBeenLastCalledWith('Accounts');
    await fireEvent.press(screen.getByRole('button', { name: 'Money available, ₹42,500. Opens your accounts.' }));
    expect(n.navigate).toHaveBeenCalledTimes(2);
    expect(n.navigate).toHaveBeenLastCalledWith('Accounts');
  });

  it('says "You owe nothing" with no card balance', async () => {
    const s = await emptyServices();
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await renderHome(s);
    expect(await screen.findByRole('button', { name: 'You owe nothing.' })).toBeOnTheScreen();
    expect(screen.getByText('You owe nothing')).toBeOnTheScreen();
  });

  it('first use (accounts, no entries): the prompt button opens the add sheet', async () => {
    const s = await emptyServices();
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await renderHome(s);
    expect(await screen.findByText('Add your first expense to see where your money goes.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Record something' }));
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it('no accounts: "Add an account" opens the editor, with no figure and no first-use prompt', async () => {
    const s = await emptyServices();
    const n = await renderHome(s);
    await fireEvent.press(await screen.findByRole('button', { name: 'Add an account' }));
    expect(n.navigate).toHaveBeenCalledWith('AccountEditor');
    expect(screen.queryByText(/₹/)).toBeNull();
    expect(screen.queryByText('Add your first expense to see where your money goes.')).toBeNull();
  });

  it('drops the first-use prompt once an entry exists', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await spend(s, id, 100);
    await renderHome(s);
    expect(await screen.findByText('₹900')).toBeOnTheScreen();
    expect(screen.queryByText('Add your first expense to see where your money goes.')).toBeNull();
  });

  it('shows an inline error with Retry, and Retry loads the figures', async () => {
    const s = await emptyServices();
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const real = s.accounts.summary.bind(s.accounts);
    const failing = jest.spyOn(s.accounts, 'summary').mockRejectedValueOnce(storageError('write_failed'));
    await renderHome(s);
    expect(await screen.findByText('Home could not be loaded.')).toBeOnTheScreen();
    failing.mockImplementation(real);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('₹1,000')).toBeOnTheScreen();
  });

  it('reads balances once per load: the account count comes from the accounts table, the totals from summary', async () => {
    const s = await emptyServices();
    await seedBankAndCard(s);
    const all = jest.spyOn(s.accounts, 'listWithBalances');
    const summary = jest.spyOn(s.accounts, 'summary');
    await renderHome(s);
    expect(await screen.findByText('₹42,500')).toBeOnTheScreen();
    expect(all).not.toHaveBeenCalled();
    expect(summary).toHaveBeenCalledTimes(1);
  });

  it('reloads on focus only when data was written', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const spy = jest.spyOn(s.accounts, 'summary');
    const n = await renderHome(s);
    expect(await screen.findByText('₹1,000')).toBeOnTheScreen();
    const calls = spy.mock.calls.length;
    await act(async () => n.focus());
    expect(spy.mock.calls.length).toBe(calls); // quiet: nothing was written
    await spend(s, id, 400);
    await act(async () => n.focus());
    expect(await screen.findByText('₹600')).toBeOnTheScreen();
  });

  describe('a write while the screen stays open (Phase 2 close fix: no focus event)', () => {
    /** Hands the screen's own (write-observed) services to the test, as the add sheet and the toast get them. */
    let observed: AppServices | null = null;
    function Grab() {
      observed = useServices();
      return null;
    }
    async function renderWithGrab(s: AppServices, navigation = nav()) {
      await render(
        <ThemeProvider>
          <ServicesProvider services={s}>
            <Grab />
            <HomeScreen navigation={navigation as never} />
          </ServicesProvider>
        </ThemeProvider>,
      );
      return navigation;
    }
    const spendObserved = async (accountId: string, rupees: number) => {
      const category = (await observed!.categories.list({ kind: 'out' }))[0]!;
      await act(async () => {
        unwrap(await observed!.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date: '2026-08-16', accountId, categoryId: category.id }));
      });
    };

    it('refreshes Money available after a save, without a focus event', async () => {
      const s = await emptyServices();
      const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
      await renderWithGrab(s);
      expect(await screen.findByText('₹1,000')).toBeOnTheScreen();
      await spendObserved(id, 340);
      expect(await screen.findByText('₹660')).toBeOnTheScreen();
    });

    it('two quick writes: an older load that resolves last never overwrites the newer one', async () => {
      const s = await emptyServices();
      const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
      await renderWithGrab(s);
      expect(await screen.findByText('₹1,000')).toBeOnTheScreen();
      const real = s.accounts.summary.bind(s.accounts);
      let releaseFirst: () => void = () => {};
      const gate = new Promise<void>((resolve) => (releaseFirst = resolve));
      // The load after the first write reads ₹600 and is held back; the load after the second write reads ₹500 at once.
      jest.spyOn(s.accounts, 'summary').mockImplementationOnce(async () => {
        const stale = await real();
        await gate;
        return stale;
      });
      await spendObserved(id, 400);
      await spendObserved(id, 100);
      expect(await screen.findByText('₹500')).toBeOnTheScreen();
      await act(async () => releaseFirst());
      expect(screen.getByText('₹500')).toBeOnTheScreen();
      expect(screen.queryByText('₹600')).toBeNull();
    });

    it('does not reload on a write while unfocused; it reloads on the next focus', async () => {
      const s = await emptyServices();
      const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
      const n = nav();
      n.isFocused.mockReturnValue(false);
      await renderWithGrab(s, n);
      expect(await screen.findByText('₹1,000')).toBeOnTheScreen();
      const spy = jest.spyOn(s.accounts, 'summary');
      await spendObserved(id, 340);
      expect(spy).not.toHaveBeenCalled();
      expect(screen.getByText('₹1,000')).toBeOnTheScreen();
      n.isFocused.mockReturnValue(true);
      await act(async () => n.focus());
      expect(await screen.findByText('₹660')).toBeOnTheScreen();
    });
  });

  it('decides the first-use state with the cheap hasAny read, never a full summary (Task 44a, doc 21 Home budget)', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await spend(s, id, 400);
    const summary = jest.spyOn(s.transactionQuery, 'summary');
    const hasAny = jest.spyOn(s.transactionQuery, 'hasAny');
    await renderHome(s);
    expect(await screen.findByText('₹600')).toBeOnTheScreen();
    expect(hasAny).toHaveBeenCalled();
    expect(summary).not.toHaveBeenCalled();
  });
});
