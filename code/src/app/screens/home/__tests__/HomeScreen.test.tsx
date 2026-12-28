/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { createReportService, ReportReadUnstableError, type HomeReport } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { SYSTEM_IDS } from '../../../../domain/entities';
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
import { buildLeftToSpendModel } from '../../../viewmodels/homeModel';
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

/** The Money available button. The bare amount can also be on the Left to spend card. */
const hero = (rupees: string) => ({ name: `Money available, ${rupees}. Opens your accounts.` });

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
  it('shows the D-02 figures from the service, with Left to spend as an estimate', async () => {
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
      expect(screen.getByText('Left to spend \u00B7 estimate')).toBeOnTheScreen();
    } finally {
      await db.close();
    }
  });

  it('shows and speaks the minus of a negative Money available (doc 13 §9)', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(10000) }));
    await spend(s, id, 600);
    await renderHome(s);
    expect(await screen.findByRole('button', hero('−₹500'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', hero('₹500'))).toBeNull();
  });

  it('keeps hero and Owed visible when Hide all is on (D-05e)', async () => {
    const s = await emptyServices();
    await seedBankAndCard(s);
    unwrap(await s.preferences.setHideAll(true));
    await renderHome(s);
    expect(await screen.findByRole('button', hero('₹42,500'))).toBeOnTheScreen();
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
    expect(await screen.findByRole('button', hero('₹900'))).toBeOnTheScreen();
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
    expect(await screen.findByRole('button', hero('₹1,000'))).toBeOnTheScreen();
  });

  it('reads balances once per load: plan.home() lists them once and hands the list to the summary (FX-28)', async () => {
    const s = await emptyServices();
    await seedBankAndCard(s);
    const all = jest.spyOn(s.accounts, 'listWithBalances');
    const summary = jest.spyOn(s.accounts, 'summary');
    const home = jest.spyOn(s.plan, 'home');
    await renderHome(s);
    expect(await screen.findByRole('button', { name: 'Money available, ₹42,500. Opens your accounts.' })).toBeOnTheScreen();
    expect(home).toHaveBeenCalledTimes(1);
    expect(all).toHaveBeenCalledTimes(1);
    expect(summary).toHaveBeenCalledTimes(1);
    expect(summary.mock.calls[0]![0]).toBeDefined();
  });

  it('reloads on focus only when data was written', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const spy = jest.spyOn(s.accounts, 'summary');
    const n = await renderHome(s);
    expect(await screen.findByRole('button', hero('₹1,000'))).toBeOnTheScreen();
    const calls = spy.mock.calls.length;
    await act(async () => n.focus());
    expect(spy.mock.calls.length).toBe(calls); // quiet: nothing was written
    await spend(s, id, 400);
    await act(async () => n.focus());
    expect(await screen.findByRole('button', hero('₹600'))).toBeOnTheScreen();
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
      expect(await screen.findByRole('button', hero('₹1,000'))).toBeOnTheScreen();
      await spendObserved(id, 340);
      expect(await screen.findByRole('button', hero('₹660'))).toBeOnTheScreen();
    });

    it('two quick writes: an older load that resolves last never overwrites the newer one', async () => {
      const s = await emptyServices();
      const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
      const { spend: spendObserved } = await renderObserved(s);
      expect(await screen.findByRole('button', hero('₹1,000'))).toBeOnTheScreen();
      const real = s.plan.home.bind(s.plan);
      let releaseFirst: () => void = () => {};
      const gate = new Promise<void>((resolve) => (releaseFirst = resolve));
      // The load after the first write reads ₹600 and is held back; the load after the second write reads ₹500 at once.
      jest.spyOn(s.plan, 'home').mockImplementationOnce(async () => {
        const stale = await real();
        await gate;
        return stale;
      });
      await spendObserved(id, 400);
      await spendObserved(id, 100);
      // By the hero's own label: the Left to spend and Spent cards show ₹500 too.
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
      expect(await screen.findByRole('button', hero('₹1,000'))).toBeOnTheScreen();
      const spy = jest.spyOn(s.accounts, 'summary');
      await spendObserved(id, 340);
      expect(spy).not.toHaveBeenCalled();
      expect(screen.getByRole('button', hero('₹1,000'))).toBeOnTheScreen();
      n.isFocused.mockReturnValue(true);
      await act(async () => n.focus());
      expect(await screen.findByRole('button', hero('₹660'))).toBeOnTheScreen();
    });
  });

  it('decides the first-use state with the cheap hasAny read, never a full summary (Task 44a, doc 21 Home budget)', async () => {
    const s = await emptyServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await spend(s, id, 400);
    const summary = jest.spyOn(s.transactionQuery, 'summary');
    const hasAny = jest.spyOn(s.transactionQuery, 'hasAny');
    await renderHome(s);
    expect(await screen.findByRole('button', hero('₹600'))).toBeOnTheScreen();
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

describe('HomeScreen: Left to spend and its sheet (Phase 5 T17, BD-63, M-13, FX-28, T-49)', () => {
  const UNKNOWN = 'I don\u2019t know your bills yet \u2014 add them for a better picture';
  const BODY =
    'A rough guide, not a rule. Bills, regular moves and card dues still to come are estimates, at the amounts you gave me, so this figure is never added to your actual spending anywhere. A bill paid by card is counted once, when the card is due.';
  const DEFINITION =
    'An estimate of what is still to pay before this period ends: bills, regular moves and card dues. Overdue ones are included, except earlier months\u2019 bills paid by card and regular payments into a card. A bill paid by card counts when the card is due.';
  const card = (about: string, sub: string) => `Left to spend, ${about}, an estimate. ${sub}. Opens how it is worked out.`;
  const maths = (available: string, promised: string, buffer: string) =>
    `${available} available, ${promised} of bills and dues still to come, ${buffer} buffer kept back`;

  /** A clock on 1 Aug, so that bills made now have dates that have passed by 16 Aug. */
  async function planServices() {
    const clock = testClock('2026-08-01T09:00:00+05:30');
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('home-plan') }));
    const bank = async (rupees: number) =>
      unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(rupees * 100) }));
    const bill = async (name: string, rupees: number, day: string, accountId: string, over: { move?: true } = {}) => {
      const other = (await s.categories.list({ kind: 'out' }))[0]!;
      unwrap(
        await s.commitments.create({
          name,
          accountId,
          expected: paise(rupees * 100),
          cadence: 'monthly',
          nextDue: `2026-08-${day}`,
          ...(over.move ? { kind: 'move' as const, toAccountId: SYSTEM_IDS.outside } : { kind: 'out' as const, categoryId: other.id }),
        }),
      );
    };
    return { s, db, clock, bank, bill, today: () => clock.set(ANCHOR_TIMESTAMP) };
  }

  /** Bank 42,500, a card owing 18,400 due on the 20th, rent 10,000 due on the 25th, a SIP of 5,000 unpaid since the 10th. */
  async function month(options: { isPrivateCard?: boolean } = {}) {
    const p = await planServices();
    const bankId = await p.bank(42500);
    const cardId = unwrap(
      await p.s.accounts.create({
        name: 'Axis card',
        subtype: 'card',
        openingBalance: paise(1840000),
        dueDay: 20,
        isPrivate: options.isPrivateCard ?? false,
      }),
    );
    await p.bill('Rent', 10000, '25', bankId);
    await p.bill('SIP', 5000, '10', bankId, { move: true });
    unwrap(await p.s.preferences.setBuffer(paise(200000)));
    p.today();
    return { ...p, bankId, cardId };
  }

  const LEFT_CARD = card('about ₹7,100', maths('₹42,500', '₹33,400', '₹2,000'));
  const openSheet = async () => fireEvent.press(await screen.findByRole('button', { name: LEFT_CARD }));
  const openPromised = async () =>
    fireEvent.press(await screen.findByRole('button', { name: 'Bills still to come, 1 left this month, −₹10,000, an estimate' }));

  it('shows the figure as an estimate with the maths sentence, and no overdue text (T-49, P5-5)', async () => {
    const { s } = await month();
    await renderHome(s);
    expect(await screen.findByRole('button', { name: LEFT_CARD })).toBeOnTheScreen();
    expect(screen.getByText('Left to spend \u00B7 estimate')).toBeOnTheScreen();
    expect(screen.getByText('₹7,100')).toBeOnTheScreen();
    expect(screen.getByText(maths('₹42,500', '₹33,400', '₹2,000'))).toBeOnTheScreen();
    expect(screen.queryByText(/overdue/i)).toBeNull();
  });

  it('keeps Left to spend visible under Hide all (D-05e)', async () => {
    const { s } = await month();
    unwrap(await s.preferences.setHideAll(true));
    await renderHome(s);
    expect(await screen.findByRole('button', { name: LEFT_CARD })).toBeOnTheScreen();
  });

  it('below zero: the minus sign, and "short by" when spoken', async () => {
    const p = await planServices();
    const bankId = await p.bank(1000);
    await p.bill('Rent', 10000, '25', bankId);
    p.today();
    await renderHome(p.s);
    expect(
      await screen.findByRole('button', { name: card('short by about ₹9,000', maths('₹1,000', '₹10,000', '₹0')) }),
    ).toBeOnTheScreen();
    expect(screen.getByText('−₹9,000')).toBeOnTheScreen();
  });

  it('with no bills: says so, shows available less the buffer, and the sheet has no bill lines (PL5-16)', async () => {
    const p = await planServices();
    await p.bank(42500);
    unwrap(await p.s.preferences.setBuffer(paise(200000)));
    p.today();
    await renderHome(p.s);
    const button = await screen.findByRole('button', { name: card('about ₹40,500', UNKNOWN) });
    expect(screen.getByText(UNKNOWN)).toBeOnTheScreen();
    await fireEvent.press(button);
    expect(await screen.findByRole('header', { name: 'Left to spend' })).toBeOnTheScreen();
    expect(await screen.findByLabelText('Buffer kept back, −₹2,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Money available, ₹42,500')).toBeOnTheScreen();
    expect(screen.getByLabelText('Left to spend, about ₹40,500, an estimate')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/Bills still to come/)).toBeNull();
    // The sentence is on the card and above the box of the sheet.
    expect(screen.getAllByText(UNKNOWN)).toHaveLength(2);
  });

  it('has no Left to spend card with no account (FX-28)', async () => {
    const s = await emptyServices();
    await renderHome(s);
    expect(await screen.findByRole('button', { name: 'Add an account' })).toBeOnTheScreen();
    expect(screen.queryByText(/Left to spend/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Left to spend/ })).toBeNull();
  });

  it('the sheet: every line with its name, BD-09\u2019s card sentence and no loan word', async () => {
    const { s } = await month();
    await renderHome(s);
    await openSheet();
    expect(await screen.findByRole('header', { name: 'Left to spend' })).toBeOnTheScreen();
    expect(screen.getByText(BODY)).toBeOnTheScreen();
    expect(await screen.findByLabelText('Money available, ₹42,500')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Bills still to come, 1 left this month, −₹10,000, an estimate' })).toBeOnTheScreen();
    expect(screen.getByLabelText('SIP \u00B7 was due 10 Aug, −₹5,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Axis card \u00B7 due 20 Aug, −₹18,400')).toBeOnTheScreen();
    expect(screen.getByLabelText('Buffer kept back, −₹2,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Left to spend, about ₹7,100, an estimate')).toBeOnTheScreen();
    expect(screen.getByLabelText('Period, Aug 2026')).toBeOnTheScreen();
    expect(screen.getByText('An estimate, from your balances and bills.')).toBeOnTheScreen();
    expect(screen.queryByText(/loan|lent|borrow|EMI\b/i)).toBeNull();
  });

  it('the sheet lines add up to the figure on the card (raw values through the model)', async () => {
    const { s } = await month();
    const model = buildLeftToSpendModel({
      panel: await s.plan.panel('leftToSpend'),
      names: new Map(),
      masked: new Set(),
      today: '2026-08-16',
    });
    const of = (ref: string) => model.lines.filter((l) => l.ref === ref).reduce((sum, l) => sum + l.amount, 0);
    const out = of('bills') + of('bill') + of('move') + of('card') + of('buffer');
    expect(of('available') - out).toBe(of('left'));
    expect(of('left')).toBe((await s.plan.home()).leftToSpend.value);
    expect(of('left')).toBe(710000);
  });

  it('a card with no due day: its card-paid date is a line of its own, and the sheet still adds up (BD-76)', async () => {
    const p = await planServices();
    await p.bank(50000);
    const cardId = unwrap(
      await p.s.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(800000), dueDay: 20 }),
    );
    // A card from before due days were required.
    await p.db.run('UPDATE accounts SET due_day = NULL WHERE id = ?', [cardId]);
    await p.bill('Internet', 1000, '05', cardId);
    p.today();
    await renderHome(p.s);
    await fireEvent.press(await screen.findByRole('button', { name: /^Left to spend, about ₹49,000,/ }));
    expect(await screen.findByLabelText('Internet \u00B7 was due 5 Aug, −₹1,000')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Bills still to come, 0 left this month, ₹0, an estimate' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Left to spend, about ₹49,000, an estimate')).toBeOnTheScreen();
  });

  it('"Bills still to come" opens the itemised list in the same sheet, with its total (PL5-14)', async () => {
    const { s } = await month();
    await renderHome(s);
    await openSheet();
    await openPromised();
    expect(await screen.findByRole('header', { name: 'Bills and dues still to come' })).toBeOnTheScreen();
    expect(await screen.findByText(DEFINITION)).toBeOnTheScreen();
    expect(screen.getByLabelText('SIP \u00B7 was due 10 Aug, ₹5,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Rent \u00B7 due 25 Aug, ₹10,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Axis card \u00B7 due 20 Aug, ₹18,400')).toBeOnTheScreen();
    expect(screen.getByLabelText('Bills and dues still to come, ₹33,400, an estimate')).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Left to spend' })).toBeNull();
    expect(screen.getAllByTestId('sheet')).toHaveLength(1);
  });

  it.each([
    ['a private card', { isPrivateCard: true }, false],
    ['Hide all', {}, true],
  ])('masks a card due line for %s, and keeps the totals (D-05, OQ5-1)', async (_name, options, hideAll) => {
    const { s } = await month(options);
    unwrap(await s.preferences.setHideAll(hideAll));
    await renderHome(s);
    await openSheet();
    expect(await screen.findByLabelText('Axis card \u00B7 due 20 Aug, Amount hidden')).toBeOnTheScreen();
    for (const shown of ['₹18,400', '−₹18,400']) expect(screen.queryByText(shown)).toBeNull();
    expect(screen.getByLabelText('Left to spend, about ₹7,100, an estimate')).toBeOnTheScreen();
    await openPromised();
    expect(await screen.findByLabelText('Axis card \u00B7 due 20 Aug, Amount hidden')).toBeOnTheScreen();
    for (const shown of ['₹18,400', '−₹18,400']) expect(screen.queryByText(shown)).toBeNull();
    expect(screen.getByLabelText('Bills and dues still to come, ₹33,400, an estimate')).toBeOnTheScreen();
  });

  it('a failed sheet read shows Retry in the sheet, and Retry loads it', async () => {
    const { s } = await month();
    const failing = jest.spyOn(s.plan, 'panel').mockRejectedValueOnce(new ReportReadUnstableError());
    await renderHome(s);
    await openSheet();
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText('Left to spend, about ₹7,100, an estimate')).toBeOnTheScreen();
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it('Close closes the sheet, and it opens on the maths again', async () => {
    const { s } = await month();
    await renderHome(s);
    await openSheet();
    await openPromised();
    await screen.findByRole('header', { name: 'Bills and dues still to come' });
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    expect(screen.queryByRole('header', { name: 'Bills and dues still to come' })).toBeNull();
    await openSheet();
    expect(await screen.findByRole('header', { name: 'Left to spend' })).toBeOnTheScreen();
  });

  it('a save updates the card without leaving Home, and closes a sheet of older figures', async () => {
    const { s, bankId } = await month();
    const observed = await renderObserved(s);
    await openSheet();
    expect(await screen.findByLabelText('Left to spend, about ₹7,100, an estimate')).toBeOnTheScreen();
    await observed.spend(bankId, 100);
    expect(
      await screen.findByRole('button', { name: card('about ₹7,000', maths('₹42,400', '₹33,400', '₹2,000')) }),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText('Left to spend, about ₹7,100, an estimate')).toBeNull();
    expect(screen.queryByRole('header', { name: 'Left to spend' })).toBeNull();
  });
});
