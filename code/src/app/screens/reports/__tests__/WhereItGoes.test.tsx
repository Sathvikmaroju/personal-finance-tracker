/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { useState, type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { ReportReadUnstableError, type SplitReport, type WhereItGoesReport } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId, TransactionId } from '../../../../domain/entities';
import { topThree } from '../../../../domain/metrics/shares';
import { paise } from '../../../../domain/money';
import type { MonthKey } from '../../../../domain/reports';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { buildD09 } from '../../../../testfixtures/d09';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { ToastHost } from '../../../components/ToastHost';
import { formatMoneyRow } from '../../../format/money';
import * as whereModel from '../../../viewmodels/whereItGoesModel';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { SplitScreen } from '../SplitScreen';
import { WhereItGoesScreen } from '../WhereItGoesScreen';

jest.setTimeout(120000);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockOpen = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({ useAddSheet: () => ({ open: mockOpen, fabRef: { current: null } }) }));

const FAILED = 'This could not be loaded. Try again.';
const NO_PERCENTAGES = 'Percentages are not shown, because categorised spending in this period is ₹0 or less.';
const NEGATIVE_NOTE = 'More came back here than was spent in this period.';
const FOOTER = 'Shares are of categorised spending. Anything found by a balance check is shown hatched and left out of the percentages.';
const BANNER_TITLE = 'No spending in this period';
const BANNER_BODY = 'Pick another month above, or record something to start the breakdown.';
const REVISED_NOTE = 'This month changed after it ended: money came back or an entry was added later.';
const MUST_PAY_NOTE =
  'The things you would struggle to skip. You can change what counts as must-pay for each category in Settings.';
const FLEXIBLE_NOTE = 'What you choose month to month.';
const CAPTION = 'Compare categories to see where the money went.';
const JULY: MonthKey = { month: '2026-07' };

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
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('where') }));
  const account = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(100000000) }));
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
    setParams: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((_e: string, cb: () => void) => {
      listeners.push(cb);
      return () => {};
    }),
    focus: () => listeners.forEach((cb) => cb()),
  };
}

async function mount(services: AppServices, children: ReactNode) {
  let observed: AppServices | null = null;
  function Capture() {
    observed = useServices();
    return null;
  }
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <Capture />
          {children}
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return () => observed!;
}

/** The route's params live here, so `setParams` replaces the month in place as the navigator does. */
function WhereHarness({ initial, navigation }: { initial: MonthKey; navigation: ReturnType<typeof nav> }) {
  const [params, setParams] = useState<{ month: MonthKey }>({ month: initial });
  navigation.setParams.mockImplementation((next: { month: MonthKey }) => setParams(next));
  return <WhereItGoesScreen navigation={navigation as never} route={{ params }} />;
}

async function renderWhere(services: AppServices, month: MonthKey = 'this') {
  const navigation = nav();
  const app = await mount(services, <WhereHarness initial={month} navigation={navigation} />);
  return { navigation, app };
}

async function renderSplit(services: AppServices, essential: boolean, month: MonthKey = 'this') {
  const navigation = nav();
  const params = { month, essential };
  const app = await mount(services, <SplitScreen navigation={navigation as never} route={{ params }} />);
  return { navigation, app };
}

const money = (value: number) => formatMoneyRow(paise(value), value < 0 ? '−' : 'none');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const findButton = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await findButton(name));
const radioNames = () => screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel as string);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const chipLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

async function loaded(spec: ReturnType<typeof buildD02>) {
  const { services, db } = await loadDataset(spec);
  opened.push(db);
  const categories = await services.categories.list({ includeSystem: true });
  const nameOf = (id: CategoryId) => categories.find((c) => c.id === id)!.name;
  return { services, nameOf };
}

describe('WhereItGoesScreen on D-02', () => {
  async function july() {
    const { services, nameOf } = await loaded(buildD02());
    const report = await services.reports.whereItGoes(JULY);
    const rendered = await renderWhere(services, JULY);
    await screen.findByText('Top three categories in Jul 2026');
    return { services, nameOf, report, ...rendered };
  }

  it('lists the months with data, newest first, and a chip switches the report in place', async () => {
    const { services, navigation } = await july();
    const months = await services.reports.monthsWithData();
    expect(months.length).toBeGreaterThan(3);
    expect(screen.getByLabelText('Period')).toBeOnTheScreen();
    expect(radioNames()).toEqual(['This month', ...months.slice(1).map(chipLabel)]);
    expect([...months].sort().reverse()).toEqual(months);
    expect(screen.getByRole('radio', { name: 'Jul 2026' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'This month' })).not.toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: 'Jun 2026' }));
    expect(navigation.setParams).toHaveBeenLastCalledWith({ month: { month: '2026-06' } });
    expect(await screen.findByText('Top three categories in Jun 2026')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Jun 2026' })).toBeChecked();
    const june = await services.reports.whereItGoes({ month: '2026-06' });
    expect(button(`Money spent, These lines add up to it, ${money(june.spent.value!)}`)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('radio', { name: 'This month' }));
    expect(navigation.setParams).toHaveBeenLastCalledWith({ month: 'this' });
    expect(await screen.findByText('Top three categories in Aug 2026')).toBeOnTheScreen();
    expect(screen.getByText('to day 16')).toBeOnTheScreen();
  });

  it('reads the months once while the chips change and nothing is written', async () => {
    const { services } = await loaded(buildD02());
    const months = jest.spyOn(services.reports, 'monthsWithData');
    await renderWhere(services, JULY);
    await screen.findByText('Top three categories in Jul 2026');
    for (const [chip, title] of [['Jun 2026', 'Jun 2026'], ['May 2026', 'May 2026'], ['This month', 'Aug 2026']]) {
      await fireEvent.press(screen.getByRole('radio', { name: chip }));
      await screen.findByText(`Top three categories in ${title}`);
    }
    expect(months).toHaveBeenCalledTimes(1);
  });

  it('reads the months again after a write and after midnight', async () => {
    const w = await world();
    await spend(w, '2026-08-05', 100);
    const months = jest.spyOn(w.services.reports, 'monthsWithData');
    const { app, navigation } = await renderWhere(w.services);
    await screen.findByText('Top three categories in Aug 2026');
    await act(async () => {
      await spend(w, '2026-06-05', 100, 'Food & Groceries', app());
    });
    expect(await screen.findByRole('radio', { name: 'Jun 2026' })).toBeOnTheScreen();
    expect(months).toHaveBeenCalledTimes(2);
    w.clock.set('2026-09-01T00:05:00+05:30');
    await act(async () => navigation.focus());
    await waitFor(() => expect(months).toHaveBeenCalledTimes(3));
  });

  it('shows the top-three percent and what it is made of', async () => {
    const { report, nameOf } = await july();
    const top = report.topThree.value!;
    const own = topThree(report.categories.map((c) => ({ categoryId: c.categoryId, amount: c.amount.value!, mustPay: c.mustPay })));
    expect(top.percent).toBe(own!.percent);
    expect(button(`Top three categories in Jul 2026, ${top.percent}%`)).toBeOnTheScreen();
    const names = report.topThreeIds.map(nameOf).join(', ');
    const fixes = report.notRecordedOut.value!;
    const tail = fixes === 0 ? '.' : ` (${money(report.spent.value!)} spent in all, with ${money(fixes)} found by a balance check).`;
    expect(
      screen.getByText(`${names} make up ${money(top.numerator)} of ${money(top.denominator)} categorised spending${tail}`),
    ).toBeOnTheScreen();
  });

  it('opens a panel that lists the three categories, each with its drill', async () => {
    const { report, nameOf, navigation } = await july();
    const top = report.topThree.value!;
    const amountOf = (id: CategoryId) => report.categories.find((c) => c.categoryId === id)!.amount.value!;
    expect(sum(report.topThreeIds.map(amountOf))).toBe(top.numerator);
    for (const id of report.topThreeIds) {
      await press(`Top three categories in Jul 2026, ${top.percent}%`);
      const sheet = within(screen.getByTestId('sheet'));
      expect(sheet.getByText('Your three biggest categories, out of categorised spending.')).toBeOnTheScreen();
      const line = await sheet.findByRole('button', { name: `${nameOf(id)}, ${money(amountOf(id))}` });
      const lines = sheet.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
      expect(lines.filter((l) => l !== 'Close')).toEqual(report.topThreeIds.map((c) => `${nameOf(c)}, ${money(amountOf(c))}`));
      expect(sheet.getByLabelText(`Categorised spending, ${money(top.denominator)}`)).toBeOnTheScreen();
      expect(sheet.getByLabelText(`Share of the top three, ${top.percent}%`)).toBeOnTheScreen();
      await fireEvent.press(line);
      expect(screen.queryByTestId('sheet')).toBeNull();
      expect(navigation.navigate).toHaveBeenLastCalledWith('DrillList', {
        query: { range: report.period, scope: 'spent', categoryIds: [id] },
        title: nameOf(id),
      });
    }
  });

  it('lets the old month be picked again while the new one is still being read', async () => {
    const { services } = await loaded(buildD02());
    const june = await services.reports.whereItGoes({ month: '2026-06' });
    let resolveJune!: (r: WhereItGoesReport) => void;
    const whereItGoes = jest.fn((month: MonthKey) =>
      typeof month === 'object' && month.month === '2026-06'
        ? new Promise<WhereItGoesReport>((resolve) => (resolveJune = resolve))
        : services.reports.whereItGoes(month),
    );
    const { navigation } = await renderWhere({ ...services, reports: { ...services.reports, whereItGoes } }, JULY);
    await screen.findByText('Top three categories in Jul 2026');
    await fireEvent.press(screen.getByRole('radio', { name: 'Jun 2026' }));
    // The chips follow the month asked for; the July figures stay until June answers.
    expect(screen.getByRole('radio', { name: 'Jun 2026' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Jul 2026' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Jul 2026' }));
    expect(navigation.setParams).toHaveBeenLastCalledWith({ month: JULY });
    await waitFor(() => expect(whereItGoes).toHaveBeenCalledTimes(3));
    await act(async () => resolveJune(june));
    expect(screen.getByRole('radio', { name: 'Jul 2026' })).toBeChecked();
    expect(screen.getByText('Top three categories in Jul 2026')).toBeOnTheScreen();
    expect(screen.queryByText('Top three categories in Jun 2026')).toBeNull();
  });

  it('shows every category, opens it, and opens the split pages and the Spent drill', async () => {
    const { report, nameOf, navigation } = await july();
    for (const title of ['Every category', 'Must-pay and flexible']) {
      expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
    }
    expect(screen.getByText('full month')).toBeOnTheScreen();
    expect(screen.getByText(CAPTION)).toBeOnTheScreen();
    expect(screen.getByText(FOOTER)).toBeOnTheScreen();
    expect(screen.queryByText(BANNER_TITLE)).toBeNull();
    for (const c of report.categories) {
      const group = c.mustPay ? 'Must-pay' : 'Flexible';
      expect(button(`${nameOf(c.categoryId)}, ${money(c.amount.value!)}, ${c.share}% of spending, ${group}`)).toBeOnTheScreen();
    }
    const first = report.categories[0]!;
    await press(new RegExp(`^${nameOf(first.categoryId)}, `));
    expect(navigation.navigate).toHaveBeenLastCalledWith('CategoryReport', { month: JULY, categoryId: first.categoryId });
    await press(`Must-pay, Rent, food, bills, health, ${money(report.mustPay.value!)}`);
    expect(navigation.navigate).toHaveBeenLastCalledWith('Split', { month: JULY, essential: true });
    await press(`Flexible, Everything you choose month to month, ${money(report.flexible.value!)}`);
    expect(navigation.navigate).toHaveBeenLastCalledWith('Split', { month: JULY, essential: false });
    await press(`Money spent, These lines add up to it, ${money(report.spent.value!)}`);
    expect(navigation.navigate).toHaveBeenLastCalledWith('DrillList', { query: report.spent.drillQuery, title: 'Money spent' });
  });

  it('has no stacked bar and no toggle (G-54)', async () => {
    await july();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);
    for (const name of radioNames()) expect(name).not.toMatch(/must-pay|flexible/i);
  });
});

describe('Where it goes: months that need a note', () => {
  it('D-09 July shows "—", says why, and opens a panel that says why', async () => {
    const { services } = await loaded(buildD09());
    await renderWhere(services, JULY);
    await press('Top three categories in Jul 2026, —');
    const sheet = within(screen.getByTestId('sheet'));
    expect(await sheet.findByText(NO_PERCENTAGES)).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: 'Close' }));
    expect(screen.getByText(NO_PERCENTAGES)).toBeOnTheScreen();
    expect(screen.queryByText(/% of spending/)).toBeNull();
    expect(screen.getByText(CAPTION)).toBeOnTheScreen();
  });

  it('names one category in the singular', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 300);
    await renderWhere(w.services);
    expect(await screen.findByText('Food & Groceries makes up ₹300 of ₹300 categorised spending.')).toBeOnTheScreen();
    expect(button('Top three categories in Aug 2026, 100%')).toBeOnTheScreen();
  });

  it('keeps the minus of a negative category, with its note and a negative share', async () => {
    const w = await world();
    const purchase = await spend(w, '2026-07-10', 1000);
    await moneyBack(w, purchase, '2026-08-03', 800);
    await spend(w, '2026-08-04', 100);
    await spend(w, '2026-08-05', 5000, 'Shopping');
    await renderWhere(w.services);
    expect(await findButton(/^Food & Groceries, −₹700, −16% of spending, Must-pay, More came back/)).toBeOnTheScreen();
    expect(screen.getByText(NEGATIVE_NOTE)).toBeOnTheScreen();
  });

  it('reads "under 1%" for a share that rounds to nothing', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100000, 'Shopping');
    await spend(w, '2026-08-03', 1);
    await renderWhere(w.services);
    expect(await findButton('Food & Groceries, ₹1, under 1% of spending, Must-pay')).toBeOnTheScreen();
  });

  it('with a balance fix: says it in the note, and its bar and row open the panel, not a list', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    await check(w, -500);
    const { navigation } = await renderWhere(w.services);
    expect(
      await screen.findByText(
        'Food & Groceries makes up ₹100 of ₹100 categorised spending (₹600 spent in all, with ₹500 found by a balance check).',
      ),
    ).toBeOnTheScreen();
    for (const name of [
      'Not recorded, ₹500, Spending found by a balance check',
      'Balance fixes, Spent but not recorded, found by a balance check, ₹500',
    ]) {
      await press(name);
      const sheet = within(screen.getByTestId('sheet'));
      expect(await sheet.findByLabelText('Found on 16 Aug, ₹500')).toBeOnTheScreen();
      expect(sheet.getByLabelText('Spent but not recorded, ₹500')).toBeOnTheScreen();
      await fireEvent.press(sheet.getByRole('button', { name: 'Close' }));
    }
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('opens the panel a row names', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    // The screen's own rows all name one panel, so the model is given a second row that names another.
    const build = whereModel.buildWhereItGoesModel;
    jest.spyOn(whereModel, 'buildWhereItGoesModel').mockImplementation((input) => {
      const model = build(input);
      return {
        ...model,
        split: [...model.split, { title: 'Second panel row', amount: '₹1', tone: 'plain', action: { kind: 'panel', id: 'kept' } }],
        panels: { ...model.panels, kept: { total: paise(100), percent: null } },
      };
    });
    await renderWhere(w.services);
    await press('Second panel row, ₹1');
    const sheet = within(screen.getByTestId('sheet'));
    expect(await sheet.findByLabelText('Kept, +₹1')).toBeOnTheScreen();
    expect(sheet.queryByText(/Money left an account without an entry for it/)).toBeNull();
  });

  it('shows the panel error inside the sheet, and Retry reads again', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    const explain = jest.fn().mockRejectedValueOnce(new ReportReadUnstableError()).mockImplementation(w.services.reports.explain);
    await renderWhere({ ...w.services, reports: { ...w.services.reports, explain } });
    await press('Top three categories in Aug 2026, 100%');
    const sheet = within(screen.getByTestId('sheet'));
    expect(await sheet.findByText(FAILED)).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: 'Retry' }));
    expect(await sheet.findByRole('button', { name: 'Food & Groceries, ₹100' })).toBeOnTheScreen();
  });

  it('marks a past month changed in this session as revised, and closes the note with the month', async () => {
    const w = await world();
    await spend(w, '2026-06-10', 50);
    await spend(w, '2026-07-10', 100);
    await renderWhere(w.services, JULY);
    await press('Revised');
    expect(screen.getByText(REVISED_NOTE)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Jun 2026' }));
    await screen.findByText('Top three categories in Jun 2026');
    expect(screen.queryByText(REVISED_NOTE)).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'This month' }));
    await screen.findByText('Top three categories in Aug 2026');
    expect(screen.queryByRole('button', { name: 'Revised' })).toBeNull();
  });

  it('a month with no spending shows "—", the banner and the must-pay rows', async () => {
    const w = await world();
    await spend(w, '2026-07-10', 100);
    await renderWhere(w.services);
    expect(await screen.findByText(BANNER_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(BANNER_BODY)).toBeOnTheScreen();
    expect(screen.getByText('Nothing recorded yet.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Top three categories in Aug 2026, —')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Top three categories/ })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Every category' })).toBeNull();
    expect(button('Must-pay, Rent, food, bills, health, ₹0')).toBeOnTheScreen();
    expect(screen.getByText(FOOTER)).toBeOnTheScreen();
    await press('Record something');
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });
});

describe('SplitScreen', () => {
  it.each<[string, boolean, string]>([
    ['Must-pay', true, MUST_PAY_NOTE],
    ['Flexible', false, FLEXIBLE_NOTE],
  ])('%s on D-02 July: the rows sum to the figure and each opens its category', async (name, essential, note) => {
    const { services, nameOf } = await loaded(buildD02());
    const report = await services.reports.split(JULY, essential);
    const whole = await services.reports.whereItGoes(JULY);
    const { navigation } = await renderSplit(services, essential, JULY);
    expect(await screen.findByText(`${name} in Jul 2026`)).toBeOnTheScreen();
    expect(screen.getByText(note)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Categories' })).toBeOnTheScreen();
    expect(screen.getByText(CAPTION)).toBeOnTheScreen();
    expect(report.total.value).toBe(essential ? whole.mustPay.value : whole.flexible.value);
    expect(screen.getByText(money(report.total.value!))).toBeOnTheScreen();
    expect(report.categories.length).toBeGreaterThan(0);
    expect(sum(report.categories.map((c) => c.amount.value!))).toBe(report.total.value);
    expect(screen.getAllByRole('button')).toHaveLength(report.categories.length);
    for (const c of report.categories) {
      const share = whole.categories.find((w) => w.categoryId === c.categoryId)!.share;
      await press(`${nameOf(c.categoryId)}, ${money(c.amount.value!)}, ${share}% of all spending`);
      expect(navigation.navigate).toHaveBeenLastCalledWith('CategoryReport', { month: JULY, categoryId: c.categoryId });
    }
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('says so when the group has no category', async () => {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    await renderSplit(w.services, false);
    expect(await screen.findByText('Nothing in this group in Aug 2026.')).toBeOnTheScreen();
    expect(screen.getByText('₹0')).toBeOnTheScreen();
    expect(screen.queryByText(CAPTION)).toBeNull();
    expect(screen.queryByText(NO_PERCENTAGES)).toBeNull();
  });

  it('with no percentages: says so once, keeps the minus and the negative note', async () => {
    const w = await world();
    const purchase = await spend(w, '2026-07-10', 1000);
    await moneyBack(w, purchase, '2026-08-03', 800);
    await spend(w, '2026-08-04', 100);
    await renderSplit(w.services, true);
    expect(await findButton(/^Food & Groceries, −₹700, More came back/)).toBeOnTheScreen();
    expect(screen.getByText(NO_PERCENTAGES)).toBeOnTheScreen();
    expect(screen.getByText(NEGATIVE_NOTE)).toBeOnTheScreen();
    expect(screen.queryByText(/% of all spending/)).toBeNull();
  });
});

type Kind = 'whereItGoes' | 'split';

/** Both screens: the report read is swapped, and `shown` is a control that carries the Spent figure. */
const SCREENS: [string, Kind, (s: AppServices) => Promise<unknown>, (rupees: number) => string][] = [
  [
    'Where it goes',
    'whereItGoes',
    (s) => renderWhere(s),
    (rupees) => `Money spent, These lines add up to it, ${money(rupees * 100)}`,
  ],
  ['the Must-pay page', 'split', (s) => renderSplit(s, true), (rupees) => `Food & Groceries, ${money(rupees * 100)}, 100% of all spending`],
];

const read = (s: AppServices, kind: Kind): Promise<WhereItGoesReport | SplitReport> =>
  kind === 'split' ? s.reports.split('this', true) : s.reports.whereItGoes('this');

const withRead = (s: AppServices, kind: Kind, fn: jest.Mock): AppServices => ({
  ...s,
  reports: { ...s.reports, [kind]: fn },
});

describe.each(SCREENS)('%s: loading, errors and reloading', (_name, kind, show, shown) => {
  async function start() {
    const w = await world();
    await spend(w, '2026-08-02', 100);
    return w;
  }

  it('shows a Loading state only when the read takes longer than 300 ms', async () => {
    const w = await start();
    await show(withRead(w.services, kind, jest.fn(() => new Promise(() => {}))));
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(await screen.findByLabelText('Loading')).toBeOnTheScreen();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other failure', new TypeError('boom')],
  ])('%s shows the error state, and Retry reads again', async (_case, failure) => {
    const w = await start();
    const report = await read(w.services, kind);
    const fn = jest.fn().mockRejectedValueOnce(failure).mockResolvedValue(report);
    await show(withRead(w.services, kind, fn));
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(/boom|report_read_unstable/)).toBeNull();
    await press('Retry');
    expect(await findButton(shown(100))).toBeOnTheScreen();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('a write while focused reloads', async () => {
    const w = await start();
    const rendered = (await show(w.services)) as { app: () => AppServices };
    await findButton(shown(100));
    await act(async () => {
      await spend(w, '2026-08-16', 250, 'Food & Groceries', rendered.app());
    });
    expect(await findButton(shown(350))).toBeOnTheScreen();
  });

  it('reads again on a focus only when something moved', async () => {
    const w = await start();
    const fn = jest.fn(() => read(w.services, kind));
    const rendered = (await show(withRead(w.services, kind, fn))) as { navigation: ReturnType<typeof nav> };
    await findButton(shown(100));
    await act(async () => rendered.navigation.focus());
    expect(fn).toHaveBeenCalledTimes(1);
    // A write the context did not see (made on the unobserved services).
    await spend(w, '2026-08-16', 90);
    await act(async () => rendered.navigation.focus());
    expect(await findButton(shown(190))).toBeOnTheScreen();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('a failed reload drops the stale figure', async () => {
    const w = await start();
    const report = await read(w.services, kind);
    const fn = jest.fn().mockResolvedValueOnce(report).mockRejectedValue(new Error('gone'));
    const rendered = (await show(withRead(w.services, kind, fn))) as { navigation: ReturnType<typeof nav> };
    await findButton(shown(100));
    await spend(w, '2026-08-16', 90);
    await act(async () => rendered.navigation.focus());
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: shown(100) })).toBeNull();
  });

  it('an older load that resolves last never overwrites a newer one', async () => {
    const w = await start();
    const older = await read(w.services, kind);
    await spend(w, '2026-08-16', 400);
    const newer = await read(w.services, kind);
    let resolveOlder!: (r: unknown) => void;
    const fn = jest
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOlder = resolve)))
      .mockResolvedValue(newer);
    const rendered = (await show(withRead(w.services, kind, fn))) as { app: () => AppServices };
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    // A write while the first read is still out starts the second read.
    await act(async () => {
      await spend(w, '2026-08-16', 1, 'Food & Groceries', rendered.app());
    });
    expect(await findButton(shown(500))).toBeOnTheScreen();
    await act(async () => resolveOlder(older));
    expect(button(shown(500))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: shown(100) })).toBeNull();
  });
});

describe('a date change under an open Where it goes', () => {
  it('opens the panel and the child pages of the month on screen, not of the new month', async () => {
    const w = await world();
    w.clock.set('2026-08-31T12:00:00+05:30');
    await spend(w, '2026-08-10', 300);
    const explain = jest.spyOn(w.services.reports, 'explain');
    const { navigation } = await renderWhere(w.services);
    await screen.findByText('Top three categories in Aug 2026');
    w.clock.set('2026-09-01T00:05:00+05:30');
    const month = { month: '2026-08' };
    await press(/^Food & Groceries, /);
    expect(navigation.navigate).toHaveBeenLastCalledWith('CategoryReport', { month, categoryId: w.category('Food & Groceries') });
    await press(/^Must-pay, /);
    expect(navigation.navigate).toHaveBeenLastCalledWith('Split', { month, essential: true });
    await press(/^Top three categories in Aug 2026, /);
    expect(explain).toHaveBeenLastCalledWith('topThree', month);
  });
});
