/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { createReportService, ReportReadUnstableError, type HomeReport } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { storageError } from '../../../../domain/errors';
import type { ReliabilityRule } from '../../../../domain/metrics/reliability';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import type { DatasetSpec } from '../../../../testfixtures/dataset';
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

async function emptyServices(db: SqlDatabase = openNodeSqliteDatabase(':memory:')): Promise<AppServices> {
  return unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('home') }));
}

/** Services whose report service has a stub reliability rule that always finds gaps (G-40 has no rule in production). */
async function gapsServices(): Promise<AppServices> {
  const db = openNodeSqliteDatabase(':memory:');
  const s = await emptyServices(db);
  const gaps: ReliabilityRule = { isStarting: () => false, hasGaps: () => true };
  const reports = createReportService(
    { db, clock: s.clock, tracker: { isRevised: () => false }, balanceChecks: s.balanceChecks },
    { reliabilityRule: gaps },
  );
  return { ...s, reports };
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

/** Renders Home and hands back its own (write-observed) services, as the add sheet gets them. */
async function renderObserved(s: AppServices, navigation = nav()) {
  let observed: AppServices | null = null;
  function Grab() {
    observed = useServices();
    return null;
  }
  await render(
    <ThemeProvider>
      <ServicesProvider services={s}>
        <Grab />
        <HomeScreen navigation={navigation as never} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return {
    async spend(accountId: string, rupees: number) {
      const category = (await observed!.categories.list({ kind: 'out' }))[0]!;
      await act(async () => {
        unwrap(await observed!.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date: '2026-08-16', accountId, categoryId: category.id }));
      });
    },
    navigation,
  };
}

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
  it('shows the D-02 figures from the service and leaves out Left to spend', async () => {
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
    expect(screen.queryByText('Spent this month')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Spent this month/ })).toBeNull();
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

  it('reads again on focus after the month rolls over, with no write', async () => {
    const clock = testClock('2026-08-31T12:00:00+05:30');
    const s = unwrap(
      await createServices({ db: openNodeSqliteDatabase(':memory:'), clock, newId: seededIdGenerator('home-rollover') }),
    );
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const report = jest.spyOn(s.reports, 'home');
    const n = await renderHome(s);
    expect(await screen.findByText('31 Aug · Aug 2026')).toBeOnTheScreen();
    clock.set('2026-09-01T00:05:00+05:30');
    // Before any reload the card still shows August, so it opens August.
    await fireEvent.press(screen.getByRole('button', { name: /^Spent this month/ }));
    expect(n.navigate).toHaveBeenLastCalledWith('Overview', { month: { month: '2026-08' } });
    await act(async () => n.focus());
    expect(await screen.findByText('1 Sep · Sep 2026')).toBeOnTheScreen();
    expect(report).toHaveBeenCalledTimes(2);
  });

  describe('a write while the screen stays open (Phase 2 close fix: no focus event)', () => {
    it('refreshes Money available after a save, without a focus event', async () => {
      const s = await emptyServices();
      const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
      const { spend: spendObserved } = await renderObserved(s);
      expect(await screen.findByText('₹1,000')).toBeOnTheScreen();
      await spendObserved(id, 340);
      expect(await screen.findByText('₹660')).toBeOnTheScreen();
    });

    it('two quick writes: an older load that resolves last never overwrites the newer one', async () => {
      const s = await emptyServices();
      const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
      const { spend: spendObserved } = await renderObserved(s);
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
      // By the hero's own label: the Spent card shows ₹500 too.
      const hero = (rupees: string) => ({ name: `Money available, ${rupees}. Opens your accounts.` });
      expect(await screen.findByRole('button', hero('₹500'))).toBeOnTheScreen();
      await act(async () => releaseFirst());
      expect(screen.getByRole('button', hero('₹500'))).toBeOnTheScreen();
      expect(screen.queryByText('₹600')).toBeNull();
    });

    it('does not reload on a write while unfocused; it reloads on the next focus', async () => {
      const s = await emptyServices();
      const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
      const n = nav();
      n.isFocused.mockReturnValue(false);
      const { spend: spendObserved } = await renderObserved(s, n);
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

const NEEDS_TWO = 'Keep recording — a comparison with last month starts after 2 more complete months of recording';
const NEEDS_ONE = 'Keep recording — a comparison with last month starts after 1 more complete month of recording';
const GAPS_LINE = 'A few things may be missing — check your balance?';
const ANY_COMPARISON = /than last month|same as last month|Keep recording/;

/** D-02 with only the rows from `start` on: fewer complete months to compare. */
const from = (spec: DatasetSpec, start: string): DatasetSpec => ({ ...spec, transactions: spec.transactions.filter((t) => t.date >= start) });

/** Spent of the dataset rows between two dates (money out less money back; D-02 has no correction), summed here. */
const spentIn = (spec: DatasetSpec, start: string, end: string): number =>
  spec.transactions
    .filter((t) => t.date >= start && t.date <= end)
    .reduce((sum, t) => sum + (t.kind === 'out' ? t.amount : t.kind === 'back' ? -t.amount : 0), 0);

describe('HomeScreen: Spent this month (S-01, BD-38, phase-4 brief §5.1)', () => {
  const card = (rupees: string, line: string | null) =>
    `Spent this month, ${rupees}. ${line === null ? '' : `${line}. `}Opens the month.`;

  it('shows the month figure and opens Overview for this month on the Home stack (FX-14)', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await spend(s, id, 340);
    const n = await renderHome(s);
    const button = await screen.findByRole('button', { name: card('₹340', NEEDS_TWO) });
    expect(screen.getByText('Spent this month')).toBeOnTheScreen();
    expect(screen.getByText('₹340')).toBeOnTheScreen();
    expect(screen.getByText(NEEDS_TWO)).toBeOnTheScreen();
    await fireEvent.press(button);
    expect(n.navigate).toHaveBeenCalledWith('Overview', { month: { month: '2026-08' } });
  });

  it('first use: ₹0 with "2 more complete months", never "3" or "0" (FX-34)', async () => {
    const s = await emptyServices();
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await renderHome(s);
    expect(await screen.findByRole('button', { name: card('₹0', NEEDS_TWO) })).toBeOnTheScreen();
    expect(screen.getByText(NEEDS_TWO)).toBeOnTheScreen();
    expect(screen.queryByText(/after (0|3) more/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Record something' })).toBeOnTheScreen();
  });

  it('one qualifying month (D-02 from July): "1 more complete month"', async () => {
    const spec = from(buildD02(), '2026-07-01');
    const { services, db } = await loadDataset(spec);
    try {
      await renderHome(services);
      const spent = formatMoneyRow(paise(spentIn(spec, '2026-08-01', '2026-08-16')), 'none');
      expect(await screen.findByRole('button', { name: card(spent, NEEDS_ONE) })).toBeOnTheScreen();
      expect(screen.getByText(NEEDS_ONE)).toBeOnTheScreen();
    } finally {
      await db.close();
    }
  });

  it('two qualifying months (D-02 from June): the difference with last month to the same day', async () => {
    const spec = from(buildD02(), '2026-06-01');
    const { services, db } = await loadDataset(spec);
    try {
      await renderHome(services);
      const now = spentIn(spec, '2026-08-01', '2026-08-16');
      const difference = now - spentIn(spec, '2026-07-01', '2026-07-16');
      expect(difference).not.toBe(0);
      const line = `${formatMoneyRow(paise(Math.abs(difference)), 'none')} ${difference > 0 ? 'more' : 'less'} than last month by day 16`;
      expect(await screen.findByText(line)).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: card(formatMoneyRow(paise(now), 'none'), line) })).toBeOnTheScreen();
    } finally {
      await db.close();
    }
  });

  it('three or more qualifying months (full D-02): the figure and no comparison line (EX-10)', async () => {
    const spec = buildD02();
    const { services, db } = await loadDataset(spec);
    try {
      await renderHome(services);
      const spent = formatMoneyRow(paise(spentIn(spec, '2026-08-01', '2026-08-16')), 'none');
      expect(await screen.findByRole('button', { name: card(spent, null) })).toBeOnTheScreen();
      expect(screen.queryByText(ANY_COMPARISON)).toBeNull();
    } finally {
      await db.close();
    }
  });

  it('labels the date line with the period of the report, so the label and the card are one snapshot (D-15)', async () => {
    const s = await emptyServices();
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const real = await s.reports.home();
    jest.spyOn(s.reports, 'home').mockResolvedValue({ ...real, period: { start: '2026-08-05', end: '2026-09-04' } });
    await renderHome(s);
    expect(await screen.findByText('16 Aug · 5 Aug – 4 Sep')).toBeOnTheScreen();
  });

  it('updates Spent after a save while Home stays open (write tick)', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const observed = await renderObserved(s);
    expect(await screen.findByRole('button', { name: card('₹0', NEEDS_TWO) })).toBeOnTheScreen();
    await observed.spend(id, 340);
    expect(await screen.findByRole('button', { name: card('₹340', NEEDS_TWO) })).toBeOnTheScreen();
  });

  it('an older report load that resolves last never overwrites the newer Spent figure', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const observed = await renderObserved(s);
    expect(await screen.findByRole('button', { name: card('₹0', NEEDS_TWO) })).toBeOnTheScreen();
    const real = s.reports.home.bind(s.reports);
    let releaseFirst: () => void = () => {};
    const gate = new Promise<void>((resolve) => (releaseFirst = resolve));
    // The load after the first write reads ₹400 and is held back; the load after the second write reads ₹500 at once.
    const held = jest.spyOn(s.reports, 'home').mockImplementationOnce(async () => {
      const stale = await real();
      await gate;
      return stale;
    });
    await observed.spend(id, 400);
    await observed.spend(id, 100);
    expect(await screen.findByRole('button', { name: card('₹500', NEEDS_TWO) })).toBeOnTheScreen();
    expect(held).toHaveBeenCalledTimes(2);
    await act(async () => releaseFirst());
    expect(screen.getByRole('button', { name: card('₹500', NEEDS_TWO) })).toBeOnTheScreen();
    expect(screen.queryByText('₹400')).toBeNull();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other rejection', new TypeError('unexpected')],
  ])('%s of the report shows the error with Retry, and Retry loads', async (_name, error) => {
    const s = await emptyServices();
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    jest.spyOn(s.reports, 'home').mockRejectedValueOnce(error);
    await renderHome(s);
    expect(await screen.findByText('Home could not be loaded.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: card('₹0', NEEDS_TWO) })).toBeOnTheScreen();
  });

  it('a failed reload after a save shows the error, not the old figure', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const observed = await renderObserved(s);
    expect(await screen.findByRole('button', { name: card('₹0', NEEDS_TWO) })).toBeOnTheScreen();
    jest.spyOn(s.reports, 'home').mockRejectedValueOnce(new ReportReadUnstableError());
    await observed.spend(id, 340);
    expect(await screen.findByText('Home could not be loaded.')).toBeOnTheScreen();
    expect(screen.queryByText('Spent this month')).toBeNull();
  });
});

describe('HomeScreen: reliability behind the G-40 seam', () => {
  it('shows no reliability text and no prompt with the production rule', async () => {
    const s = await emptyServices();
    await seedBankAndCard(s);
    await renderHome(s);
    expect(await screen.findByText('Spent this month')).toBeOnTheScreen();
    expect(screen.queryByText(/may be missing|Just starting|looks reliable/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check a balance' })).toBeNull();
  });

  it('with a gaps rule: the line and the prompt; pressing opens Accounts and the prompt is gone on the next load that day', async () => {
    const s = await gapsServices();
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
    unwrap(await s.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));
    const noted = jest.spyOn(s.reports, 'noteHomePrompt');
    const n = await renderHome(s);
    expect(await screen.findByText(GAPS_LINE)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Check a balance' }));
    expect(n.navigate).toHaveBeenCalledWith('Accounts');
    // Only asset accounts have a balance the prompt asks about (T-68).
    expect(noted).toHaveBeenCalledWith([bank]);
    await act(async () => n.focus());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Check a balance' })).toBeNull());
    expect(screen.getByText(GAPS_LINE)).toBeOnTheScreen();
  });

  it('a load in flight at the press cannot bring the prompt back', async () => {
    const s = await gapsServices();
    const id = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100000) }));
    const observed = await renderObserved(s);
    expect(await screen.findByRole('button', { name: 'Check a balance' })).toBeOnTheScreen();
    const real = s.reports.home.bind(s.reports);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held: HomeReport | null = null;
    jest.spyOn(s.reports, 'home').mockImplementationOnce(async () => {
      held = await real();
      await gate;
      return held;
    });
    await observed.spend(id, 340);
    // The held load asked before the press, so its answer still wants the prompt.
    expect(held).toMatchObject({ promptCheck: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Check a balance' }));
    expect(screen.queryByRole('button', { name: 'Check a balance' })).toBeNull();
    await act(async () => release());
    // The held load did land (its new figure shows), without the prompt.
    expect(await screen.findByText('₹340')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Check a balance' })).toBeNull();
  });
});
