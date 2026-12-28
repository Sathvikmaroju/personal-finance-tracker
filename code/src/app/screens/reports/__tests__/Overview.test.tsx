/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { ReportReadUnstableError, type OverviewReport } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId, TransactionId } from '../../../../domain/entities';
import { paise } from '../../../../domain/money';
import type { ExplanationPanel, MonthKey } from '../../../../domain/reports';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { buildD09 } from '../../../../testfixtures/d09';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { ToastHost } from '../../../components/ToastHost';
import { formatMoneyRow } from '../../../format/money';
import * as overviewModel from '../../../viewmodels/overviewModel';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { OverviewScreen } from '../OverviewScreen';

jest.setTimeout(120000);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockOpen = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({ useAddSheet: () => ({ open: mockOpen, fabRef: { current: null } }) }));

const FAILED = 'This could not be loaded. Try again.';
const NO_ROWS = 'Nothing recorded in this period yet.';
const NEEDS_TWO = 'Keep recording — a comparison with last month starts after 2 more complete months of recording';
const BANNER_TITLE = 'Nothing recorded in this period yet';
const BANNER_BODY = 'Add a few expenses and this fills with your own categories, biggest first.';
const NO_PERCENTAGES = 'Percentages are not shown, because categorised spending in this period is ₹0 or less.';
const NEGATIVE_NOTE = 'More came back here than was spent in this period.';
const REVISED_NOTE = 'This month changed after it ended: money came back or an entry was added later.';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
beforeEach(() => {
  mockOpen.mockClear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(async () => {
  jest.restoreAllMocks();
  while (opened.length > 0) await opened.pop()!.close();
});

interface World {
  services: AppServices;
  clock: ReturnType<typeof testClock>;
  account: AccountId;
  category: (name: string) => CategoryId;
}

async function world(): Promise<World> {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const clock = testClock(ANCHOR_TIMESTAMP);
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('overview') }));
  const account = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
  const list = await services.categories.list({ kind: 'out' });
  return { services, clock, account, category: (name) => list.find((c) => c.name === name)!.id };
}

const spend = async (w: World, date: string, rupees: number, category = 'Food & Groceries', services = w.services): Promise<TransactionId> =>
  unwrap(
    await services.transactions.record({
      chip: 'Spent',
      amount: paise(rupees * 100),
      date,
      accountId: w.account,
      categoryId: w.category(category),
    }),
  );

const moneyBack = async (w: World, purchase: TransactionId, date: string, rupees: number) =>
  unwrap(await w.services.transactions.recordMoneyBack(purchase, paise(rupees * 100), date, w.account));

/** A balance check that reports `offBy` rupees away from the app balance: a correction. */
async function check(w: World, offBy: number) {
  const prompt = unwrap(await w.services.balanceChecks.prepare(w.account));
  unwrap(await w.services.balanceChecks.submit(w.account, paise(prompt.appBalance + offBy * 100), prompt.appBalance));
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

async function renderOverview(services: AppServices, month: MonthKey = 'this', navigation = nav()) {
  let observed: AppServices | null = null;
  function Capture() {
    observed = useServices();
    return null;
  }
  const route = { params: { month } };
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <Capture />
          <OverviewScreen route={route} navigation={navigation as never} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { navigation, app: () => observed! };
}

const money = (value: number) => formatMoneyRow(paise(value), value < 0 ? '−' : 'none');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const findButton = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await findButton(name));

describe('OverviewScreen on D-02', () => {
  async function july() {
    const { services, db } = await loadDataset(buildD02());
    opened.push(db);
    const report = await services.reports.overview({ month: '2026-07' });
    const categories = await services.categories.list({ includeSystem: true });
    const rendered = await renderOverview(services, { month: '2026-07' });
    await screen.findByText('Spent in Jul 2026');
    return { services, report, categories, ...rendered };
  }

  it('shows the hero, the summary rows and every category of the report', async () => {
    const { report, categories } = await july();
    expect(screen.getByText('Across Jul 2026.')).toBeOnTheScreen();
    expect(button(`Money received, ${money(report.received.value!)}`)).toBeOnTheScreen();
    expect(button(`Money spent, ${money(report.spent.value!)}`)).toBeOnTheScreen();
    expect(button(/^Kept, /)).toBeOnTheScreen();
    for (const title of ['Jul 2026', 'Every category', 'Must-pay and flexible', 'Daily spending']) {
      expect(screen.getAllByRole('header', { name: title }).length).toBeGreaterThan(0);
    }
    for (const c of report.categories) {
      const name = categories.find((k) => k.id === c.categoryId)!.name;
      const group = c.mustPay ? 'Must-pay' : 'Flexible';
      expect(button(`${name}, ${money(c.amount.value!)}, ${c.share}% of spending, ${group}`)).toBeOnTheScreen();
    }
    expect(screen.getByText('Compare categories to see where the money went.')).toBeOnTheScreen();
    expect(screen.getByText('See which days cost the most.')).toBeOnTheScreen();
  });

  it('opens the drill lists, the category, the split pages and Where it goes', async () => {
    const { report, categories, navigation } = await july();
    await press(`Money spent, ${money(report.spent.value!)}`);
    expect(navigation.navigate).toHaveBeenLastCalledWith('DrillList', { query: report.spent.drillQuery, title: 'Money spent' });
    expect(report.spent.drillQuery!.scope).toBe('spent');
    await press(`Money received, ${money(report.received.value!)}`);
    expect(navigation.navigate).toHaveBeenLastCalledWith('DrillList', { query: report.received.drillQuery, title: 'Money received' });
    await press(/^Money spent, These lines add up to it, /);
    expect(navigation.navigate).toHaveBeenLastCalledWith('DrillList', { query: report.spent.drillQuery, title: 'Money spent' });

    const first = report.categories[0]!;
    await press(new RegExp(`^${categories.find((k) => k.id === first.categoryId)!.name}, `));
    expect(navigation.navigate).toHaveBeenLastCalledWith('CategoryReport', {
      month: { month: '2026-07' },
      categoryId: first.categoryId,
    });
    await press('Where it goes, The categories that take the biggest share');
    expect(navigation.navigate).toHaveBeenLastCalledWith('WhereItGoes', { month: { month: '2026-07' } });
    await press(`Must-pay, Rent, food, bills, health, ${money(report.mustPay.value!)}`);
    expect(navigation.navigate).toHaveBeenLastCalledWith('Split', { month: { month: '2026-07' }, essential: true });
    await press(`Flexible, Everything you choose month to month, ${money(report.flexible.value!)}`);
    expect(navigation.navigate).toHaveBeenLastCalledWith('Split', { month: { month: '2026-07' }, essential: false });
  });

  it('offers no multi-month view and no trend (G-30)', async () => {
    await july();
    for (const text of [/Last 3 Months/, /Last 6 Months/, /1 Year/, /All Time/, /Income vs expense trend/, /Each point is one day/]) {
      expect(screen.queryByText(text)).toBeNull();
      expect(screen.queryByLabelText(text)).toBeNull();
    }
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByText(/PDF/)).toBeNull();
  });
});

describe('the daily calendar', () => {
  it('disables the days still to come and selects a day before it opens its entries', async () => {
    const w = await world();
    await spend(w, '2026-08-10', 300);
    const { navigation } = await renderOverview(w.services);
    expect(await screen.findByText('Tap a day to see what was spent.')).toBeOnTheScreen();
    expect(button('17 Aug, not yet')).toBeDisabled();
    await fireEvent.press(button('17 Aug, not yet'));
    expect(screen.getByText('Tap a day to see what was spent.')).toBeOnTheScreen();

    await fireEvent.press(button('10 Aug, ₹300 spent'));
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(button('10 Aug, ₹300 spent')).toBeSelected();
    await fireEvent.press(button('10 Aug: ₹300 spent'));
    expect(navigation.navigate).toHaveBeenCalledWith('DrillList', {
      query: { range: { start: '2026-08-10', end: '2026-08-10' }, scope: 'spent' },
      title: '10 Aug',
    });

    await fireEvent.press(button('11 Aug, nothing spent'));
    expect(screen.getByText('11 Aug: nothing spent')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: '11 Aug: nothing spent' })).toBeNull();
    expect(screen.queryByRole('button', { name: '10 Aug: ₹300 spent' })).toBeNull();
  });

  it('keeps the minus on a day where more came back than was spent', async () => {
    const w = await world();
    const purchase = await spend(w, '2026-07-20', 500);
    await moneyBack(w, purchase, '2026-08-12', 200);
    await renderOverview(w.services);
    expect(await findButton('12 Aug, −₹200 spent')).toBeOnTheScreen();
  });

  it('has a table of the same days', async () => {
    const w = await world();
    await spend(w, '2026-08-10', 300);
    await renderOverview(w.services);
    expect(screen.queryByLabelText('10 Aug, ₹300')).toBeNull();
    await press('View as table');
    expect(screen.getByText('Day')).toBeOnTheScreen();
    expect(screen.getByLabelText('10 Aug, ₹300')).toBeOnTheScreen();
    expect(screen.getByLabelText('16 Aug, ₹0')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^17 Aug, ₹/)).toBeNull();
    await press('Hide the table');
    expect(screen.queryByLabelText('10 Aug, ₹300')).toBeNull();
  });
});

describe('explanation panels', () => {
  it('"Spent but not recorded" opens the panel with each check date, not a list (T-69)', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    await check(w, -500);
    const { navigation } = await renderOverview(w.services);
    const sheetOpens = async (name: string | RegExp) => {
      await press(name);
      const sheet = within(screen.getByTestId('sheet'));
      expect(sheet.getByText(/Money left an account without an entry for it/)).toBeOnTheScreen();
      expect(await sheet.findByLabelText('Found on 16 Aug, ₹500')).toBeOnTheScreen();
      expect(sheet.getByLabelText('Spent but not recorded, ₹500')).toBeOnTheScreen();
      await fireEvent.press(sheet.getByRole('button', { name: 'Close' }));
      expect(screen.queryByTestId('sheet')).toBeNull();
    };
    await sheetOpens('Spent but not recorded, Found by a balance check, ₹500');
    await sheetOpens('Not recorded, ₹500, Spending found by a balance check');
    await sheetOpens('Balance fixes, Spent but not recorded, found by a balance check, ₹500');
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('"Received but not recorded" opens its panel', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    await check(w, 250);
    await renderOverview(w.services);
    await press('Received but not recorded, Found by a balance check, ₹250');
    const sheet = within(screen.getByTestId('sheet'));
    expect(await sheet.findByLabelText('Found on 16 Aug, ₹250')).toBeOnTheScreen();
    expect(sheet.getByLabelText('Received but not recorded, ₹250')).toBeOnTheScreen();
  });

  it('"Kept" opens its panel, whose lines drill', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    const { navigation } = await renderOverview(w.services);
    await press('Kept, No income recorded, −₹100');
    const sheet = within(screen.getByTestId('sheet'));
    expect(sheet.getByText('No income recorded, so there is no percentage.')).toBeOnTheScreen();
    await fireEvent.press(await sheet.findByRole('button', { name: 'Money spent, ₹100' }));
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(navigation.navigate).toHaveBeenCalledWith('DrillList', {
      query: { range: { start: '2026-08-01', end: '2026-08-31' }, scope: 'spent' },
      title: 'Money spent',
    });
  });

  it('opening and closing a panel does not render the calendar again', async () => {
    const { services, db } = await loadDataset(buildD02());
    opened.push(db);
    // The calendar reads `periodText` once in each render, so the reads count its renders.
    let renders = 0;
    const build = overviewModel.buildOverviewModel;
    jest.spyOn(overviewModel, 'buildOverviewModel').mockImplementation((input) => {
      const model = build(input);
      const { periodText } = model.calendar;
      Object.defineProperty(model.calendar, 'periodText', {
        get: () => {
          renders += 1;
          return periodText;
        },
      });
      return model;
    });
    await renderOverview(services, { month: '2026-07' });
    await screen.findByText('Spent in Jul 2026');
    const before = renders;
    expect(before).toBeGreaterThan(0);
    await press(/^Kept, /);
    await within(screen.getByTestId('sheet')).findByRole('button', { name: /^Money received/ });
    await fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(renders).toBe(before);
  });

  it('shows the error inside the sheet when the lines cannot be read, and Retry reads again', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    const explain = jest.fn().mockRejectedValueOnce(new ReportReadUnstableError()).mockImplementation(w.services.reports.explain);
    await renderOverview({ ...w.services, reports: { ...w.services.reports, explain } });
    await press(/^Kept, /);
    const sheet = within(screen.getByTestId('sheet'));
    expect(await sheet.findByText(FAILED)).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: 'Retry' }));
    expect(await sheet.findByRole('button', { name: 'Money spent, ₹100' })).toBeOnTheScreen();
  });
});

describe('a panel read that is still out', () => {
  /** "Kept" panel reads that resolve only when the test says so. */
  async function held() {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    const panel = await w.services.reports.explain('kept', 'this');
    const resolvers: ((value: ExplanationPanel) => void)[] = [];
    const explain = jest.fn(() => new Promise<ExplanationPanel>((resolve) => resolvers.push(resolve)));
    await renderOverview({ ...w.services, reports: { ...w.services.reports, explain } });
    const close = () => fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Close' }));
    return { panel, resolvers, close };
  }

  it('opens no sheet when it answers after Close', async () => {
    const { panel, resolvers, close } = await held();
    await press(/^Kept, /);
    await close();
    await act(async () => resolvers[0]!(panel));
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('never replaces the answer of a newer one', async () => {
    const { panel, resolvers, close } = await held();
    await press(/^Kept, /);
    await close();
    await press(/^Kept, /);
    await act(async () => resolvers[1]!(panel));
    const sheet = within(screen.getByTestId('sheet'));
    expect(await sheet.findByRole('button', { name: 'Money spent, ₹100' })).toBeOnTheScreen();
    // The older answer arrives last, with another figure.
    const older = { ...panel, lines: panel.lines.map((line) => ({ ...line, amount: paise(999900) })) };
    await act(async () => resolvers[0]!(older));
    expect(sheet.getByRole('button', { name: 'Money spent, ₹100' })).toBeOnTheScreen();
    expect(sheet.queryByRole('button', { name: 'Money spent, ₹9,999' })).toBeNull();
  });
});

describe('months that need a note', () => {
  it('shows a negative category with its note and a negative share', async () => {
    const w = await world();
    const purchase = await spend(w, '2026-07-10', 1000);
    await moneyBack(w, purchase, '2026-08-03', 800);
    await spend(w, '2026-08-04', 100);
    await spend(w, '2026-08-05', 5000, 'Shopping');
    await renderOverview(w.services);
    expect(await findButton(/^Food & Groceries, −₹700, −16% of spending, Must-pay, More came back/)).toBeOnTheScreen();
    expect(button(/^Shopping, ₹5,000, 116% of spending/)).toBeOnTheScreen();
    expect(screen.getByText(NEGATIVE_NOTE)).toBeOnTheScreen();
  });

  it('D-09 July shows the no-shares line, a negative hero and the money-back Kept line', async () => {
    const { services, db } = await loadDataset(buildD09());
    opened.push(db);
    await renderOverview(services, { month: '2026-07' });
    expect(await screen.findByText(NO_PERCENTAGES)).toBeOnTheScreen();
    expect(screen.queryByText(/% of spending/)).toBeNull();
    expect(screen.getAllByText('−₹4,000').length).toBeGreaterThan(0);
    expect(button(/^Kept, .+% of what came in — money came back, so spending is lower than what you paid out, \+₹/)).toBeOnTheScreen();
  });

  it('marks a past month that was changed in this session as revised, and no other', async () => {
    const w = await world();
    await spend(w, '2026-07-10', 100);
    await renderOverview(w.services, { month: '2026-07' });
    await press('Revised');
    expect(screen.getByText(REVISED_NOTE)).toBeOnTheScreen();
  });

  it.each<[string, MonthKey]>([
    ['the current month', 'this'],
    ['an untouched past month', { month: '2026-06' }],
  ])('shows no revised chip for %s', async (_name, month) => {
    const w = await world();
    await spend(w, '2026-07-10', 100);
    await renderOverview(w.services, month);
    await screen.findByText('Daily spending');
    expect(screen.queryByRole('button', { name: 'Revised' })).toBeNull();
  });
});

describe('screen states', () => {
  it('first use: a ₹0 hero, the invitation to record and the calendar', async () => {
    const w = await world();
    await renderOverview(w.services);
    expect(await screen.findByText('Spent so far in Aug 2026')).toBeOnTheScreen();
    expect(screen.getByText(NO_ROWS)).toBeOnTheScreen();
    expect(screen.getByText(BANNER_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(BANNER_BODY)).toBeOnTheScreen();
    expect(screen.getByText('Daily spending')).toBeOnTheScreen();
    expect(screen.queryByText('Every category')).toBeNull();
    expect(screen.queryByText('Must-pay and flexible')).toBeNull();
    await press('Record something');
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it('empty: history elsewhere, nothing in this month', async () => {
    const w = await world();
    await spend(w, '2026-07-10', 100);
    await renderOverview(w.services);
    expect(await screen.findByText(BANNER_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(NO_ROWS)).toBeOnTheScreen();
    expect(button('Money spent, ₹0')).toBeOnTheScreen();
  });

  it('partial: no income and too little history to compare', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    await renderOverview(w.services);
    expect(await screen.findByText(NEEDS_TWO)).toBeOnTheScreen();
    expect(button('Kept, No income recorded, −₹100')).toBeOnTheScreen();
    expect(screen.queryByText(BANNER_TITLE)).toBeNull();
  });

  it('shows a Loading state only when the read takes longer than 300 ms', async () => {
    const w = await world();
    const overview = jest.fn(() => new Promise<OverviewReport>(() => {}));
    await renderOverview({ ...w.services, reports: { ...w.services.reports, overview } });
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(await screen.findByLabelText('Loading')).toBeOnTheScreen();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other failure', new TypeError('boom')],
  ])('%s shows the error state, and Retry reads again', async (_name, failure) => {
    const w = await world();
    const report = await w.services.reports.overview('this');
    const overview = jest.fn<Promise<OverviewReport>, []>().mockRejectedValueOnce(failure).mockResolvedValue(report);
    await renderOverview({ ...w.services, reports: { ...w.services.reports, overview } });
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(/boom|report_read_unstable/)).toBeNull();
    await press('Retry');
    expect(await screen.findByText('Spent so far in Aug 2026')).toBeOnTheScreen();
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});

describe('reloading', () => {
  it('a write while focused reloads', async () => {
    const w = await world();
    const { app } = await renderOverview(w.services);
    await findButton('Money spent, ₹0');
    await act(async () => {
      await spend(w, '2026-08-16', 250, 'Food & Groceries', app());
    });
    expect(await findButton('Money spent, ₹250')).toBeOnTheScreen();
  });

  it('reads once when a new route gets its focus event, and not on a return with nothing changed', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    const overview = jest.fn(w.services.reports.overview);
    const { navigation } = await renderOverview({ ...w.services, reports: { ...w.services.reports, overview } });
    await act(async () => navigation.focus());
    await findButton('Money spent, ₹100');
    await press(/^Kept, /);
    await act(async () => navigation.focus());
    expect(overview).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('sheet')).toBeOnTheScreen();
  });

  it('reads again on focus after midnight, so the new day is no longer still to come', async () => {
    const w = await world();
    const { navigation } = await renderOverview(w.services);
    expect(await findButton('17 Aug, not yet')).toBeDisabled();
    w.clock.set('2026-08-17T00:05:00+05:30');
    await act(async () => navigation.focus());
    expect(await findButton('17 Aug, nothing spent')).toBeEnabled();
  });

  it('reads again on focus', async () => {
    const w = await world();
    const { navigation } = await renderOverview(w.services);
    await findButton('Money spent, ₹0');
    // A write the context did not see (made on the unobserved services).
    await spend(w, '2026-08-16', 90);
    await act(async () => navigation.focus());
    expect(await findButton('Money spent, ₹90')).toBeOnTheScreen();
  });

  it('an older load that resolves last never overwrites a newer one', async () => {
    const w = await world();
    const older = await w.services.reports.overview('this');
    await spend(w, '2026-08-16', 400);
    const newer = await w.services.reports.overview('this');
    let resolveOlder!: (r: OverviewReport) => void;
    const overview = jest
      .fn<Promise<OverviewReport>, []>()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOlder = resolve)))
      .mockResolvedValue(newer);
    const { app } = await renderOverview({ ...w.services, reports: { ...w.services.reports, overview } });
    await waitFor(() => expect(overview).toHaveBeenCalledTimes(1));
    // A write while the first read is still out starts the second read.
    await act(async () => {
      await spend(w, '2026-08-16', 1, 'Food & Groceries', app());
    });
    expect(await findButton('Money spent, ₹400')).toBeOnTheScreen();
    await act(async () => resolveOlder(older));
    expect(button('Money spent, ₹400')).toBeOnTheScreen();
  });

  it('an older load that fails last leaves the newer figures on screen', async () => {
    const w = await world();
    const newer = await w.services.reports.overview('this');
    let rejectOlder!: (e: Error) => void;
    const overview = jest
      .fn<Promise<OverviewReport>, []>()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (rejectOlder = reject)))
      .mockResolvedValue(newer);
    const { app } = await renderOverview({ ...w.services, reports: { ...w.services.reports, overview } });
    await waitFor(() => expect(overview).toHaveBeenCalledTimes(1));
    await act(async () => {
      await spend(w, '2026-08-16', 1, 'Food & Groceries', app());
    });
    await findButton('Money spent, ₹0');
    await act(async () => rejectOlder(new Error('late')));
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(button('Money spent, ₹0')).toBeOnTheScreen();
  });

  it('a failed reload drops the stale figure', async () => {
    const w = await world();
    const report = await w.services.reports.overview('this');
    const overview = jest.fn<Promise<OverviewReport>, []>().mockResolvedValueOnce(report).mockRejectedValue(new Error('gone'));
    const { navigation } = await renderOverview({ ...w.services, reports: { ...w.services.reports, overview } });
    await findButton('Money spent, ₹0');
    await spend(w, '2026-08-16', 90);
    await act(async () => navigation.focus());
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Money spent, ₹0' })).toBeNull();
  });
});

describe('a date change under an open Overview', () => {
  it('opens the panel and the child pages of the month on screen, not of the new month', async () => {
    const w = await world();
    w.clock.set('2026-08-31T12:00:00+05:30');
    await spend(w, '2026-08-10', 300);
    const explain = jest.spyOn(w.services.reports, 'explain');
    const { navigation } = await renderOverview(w.services);
    await screen.findByText('Spent so far in Aug 2026');
    w.clock.set('2026-09-01T00:05:00+05:30');
    const month = { month: '2026-08' };
    await press(/^Food & Groceries, /);
    expect(navigation.navigate).toHaveBeenLastCalledWith('CategoryReport', { month, categoryId: w.category('Food & Groceries') });
    await press('Where it goes, The categories that take the biggest share');
    expect(navigation.navigate).toHaveBeenLastCalledWith('WhereItGoes', { month });
    await press(/^Must-pay, /);
    expect(navigation.navigate).toHaveBeenLastCalledWith('Split', { month, essential: true });
    await press(/^Kept, /);
    expect(explain).toHaveBeenLastCalledWith('kept', month);
  });
});
