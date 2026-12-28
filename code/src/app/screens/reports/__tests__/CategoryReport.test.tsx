/// <reference types="node" />
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { ReportReadUnstableError, type CategoryReport } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId } from '../../../../domain/entities';
import { paise } from '../../../../domain/money';
import type { MonthKey } from '../../../../domain/reports';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { buildCategoryReportModel } from '../../../viewmodels/categoryReportModel';
import { CategoryReportScreen } from '../CategoryReportScreen';

jest.setTimeout(120000);

const FAILED = 'This could not be loaded. Try again.';
const NEGATIVE = 'More came back here than was spent in this period.';
const REVISED_NOTE = 'This month changed after it ended: money came back or an entry was added later.';
const JULY: MonthKey = { month: '2026-07' };

const opened: SqlDatabase[] = [];
let restore = () => {};
afterEach(async () => {
  restore();
  restore = () => {};
  while (opened.length > 0) await opened.pop()!.close();
});

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error.rule);
  return r.value;
}

async function world() {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const services = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('cat') }));
  const account = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(100000000) }));
  const list = await services.categories.list({ kind: 'out' });
  const category = list[0]!;
  return { services, account, category: category.id, name: category.name };
}

async function spend(s: AppServices, account: AccountId, category: CategoryId, date: string, rupees: number) {
  return unwrap(
    await s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date, accountId: account, categoryId: category }),
  );
}

function nav() {
  const listeners: (() => void)[] = [];
  return {
    navigate: jest.fn(),
    push: jest.fn(),
    goBack: jest.fn(),
    setOptions: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((_e: string, cb: () => void) => {
      listeners.push(cb);
      return () => {};
    }),
    focus: () => listeners.forEach((cb) => cb()),
  };
}

async function renderScreen(services: AppServices, categoryId: CategoryId, month: MonthKey = 'this', navigation = nav()) {
  let observed: AppServices | null = null;
  function Capture() {
    observed = useServices();
    return null;
  }
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Capture />
        <CategoryReportScreen navigation={navigation as never} route={{ params: { month, categoryId } }} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { navigation, app: () => observed! };
}

/** Signed paise of a row's spoken label: "₹1,200 spent, ..." adds, "₹200 came back, ..." takes away. */
function rowPaise(label: string): number {
  const match = /^₹([\d,]+)(?:\.(\d\d))? (spent|came back)/.exec(label);
  if (!match) throw new Error(`not a row label: ${label}`);
  const value = Number(match[1]!.replace(/,/g, '')) * 100 + Number(match[2] ?? 0);
  return match[3] === 'spent' ? value : -value;
}

const rowButtons = () => screen.queryAllByRole('button', { name: /^₹[\d,.]+ (spent|came back), / });

function heroPaise(): number {
  const text = String(screen.getByTestId('category-hero').props.children);
  const match = /^(−?)₹([\d,]+)(?:\.(\d\d))?$/.exec(text)!;
  const value = Number(match[2]!.replace(/,/g, '')) * 100 + Number(match[3] ?? 0);
  return match[1] ? -value : value;
}

/** Every row the list holds, mounted or not (the DrillList precedent): the FlatList mounts only its first window. */
const listed = (): { type: string; row?: { label: string; amount: string } }[] => screen.getByTestId('category-list').props.data;
const listedLabels = () => listed().filter((i) => i.type === 'row').map((i) => i.row!.label);
const listedSum = () => listedLabels().reduce((sum, label) => sum + rowPaise(label), 0);

/** The mounted rows are the list's first rows, in order: what is in `data` is what is rendered. */
function expectMountedRowsAreListed() {
  const mounted = rowButtons().map((b) => b.props.accessibilityLabel as string);
  expect(mounted.length).toBeGreaterThan(0);
  expect(mounted).toEqual(listedLabels().slice(0, mounted.length));
}

async function loadAll() {
  while (screen.queryByRole('button', { name: 'Load more' })) {
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
  }
}

describe('CategoryReportScreen (S-32)', () => {
  it('D-02: the hero equals the sum of every listed row', async () => {
    const { services, db } = await loadDataset(buildD02());
    opened.push(db);
    const food = (await services.categories.list({ kind: 'out' })).find((c) => c.name === 'Food & Groceries')!;
    const { navigation } = await renderScreen(services, food.id, JULY);
    expect(await screen.findByRole('header', { name: 'Food & Groceries in Jul 2026' })).toBeOnTheScreen();
    await loadAll();
    expect(listedLabels().length).toBeGreaterThan(5);
    expect(listedSum()).toBe(heroPaise());
    expect(screen.getByRole('header', { name: `${listedLabels().length} transactions` })).toBeOnTheScreen();
    expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Food & Groceries' });
    expect(screen.queryByText(/₹[\d,.]+\s?k\b/i)).toBeNull();
    expect(screen.queryByLabelText(/₹[\d,.]+\s?k\b/i)).toBeNull();
    // The two queries above see mounted rows only; this covers every row.
    for (const { row } of listed().filter((i) => i.type === 'row')) {
      expect(`${row!.label} ${row!.amount}`).not.toMatch(/\dk\b|\d\s?k\b/i);
    }
    expectMountedRowsAreListed();
  });

  it('pages with "Load more": all 60 rows sum to the hero', async () => {
    const w = await world();
    for (let i = 0; i < 60; i += 1) await spend(w.services, w.account, w.category, `2026-08-${String((i % 6) + 1).padStart(2, '0')}`, 10 + i);
    await renderScreen(w.services, w.category);
    expect(await screen.findByRole('header', { name: '60 transactions' })).toBeOnTheScreen();
    expect(listedLabels()).toHaveLength(50);
    await loadAll();
    expect(listedLabels()).toHaveLength(60);
    expect(listedSum()).toBe(heroPaise());
    expectMountedRowsAreListed();
  });

  it('a failed page keeps the rows and Retry loads it', async () => {
    const w = await world();
    for (let i = 0; i < 50; i += 1) await spend(w.services, w.account, w.category, '2026-08-02', 10);
    await spend(w.services, w.account, w.category, '2026-08-01', 10);
    const drillDown = jest.fn(w.services.reports.drillDown).mockRejectedValueOnce(new Error('gone'));
    await renderScreen({ ...w.services, reports: { ...w.services.reports, drillDown } }, w.category);
    await fireEvent.press(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('More transactions could not be loaded.')).toBeOnTheScreen();
    expect(listedLabels()).toHaveLength(50);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(listedLabels()).toHaveLength(51);
    expectMountedRowsAreListed();
  });

  it('money back in July on a June purchase appears under its category, negative with its note', async () => {
    const w = await world();
    const purchase = await spend(w.services, w.account, w.category, '2026-06-20', 900);
    unwrap(await w.services.transactions.recordMoneyBack(purchase, paise(20000), '2026-07-05', w.account));
    await renderScreen(w.services, w.category, JULY);
    expect(await screen.findByRole('button', { name: new RegExp(`^₹200 came back, .*${w.name}.*5 Jul`) })).toBeOnTheScreen();
    expect(screen.getByTestId('category-hero')).toHaveTextContent('−₹200');
    expect(screen.getByText(NEGATIVE)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: '1 transaction' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'July 2026: −₹200' })).toBeOnTheScreen();
  });

  it('a row opens its detail', async () => {
    const w = await world();
    const id = await spend(w.services, w.account, w.category, '2026-08-02', 120);
    const { navigation } = await renderScreen(w.services, w.category);
    await fireEvent.press(await screen.findByRole('button', { name: /^₹120 spent/ }));
    expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', { id });
  });

  it('columns end at the current month, skip months before the first entry, and a tap pushes that month', async () => {
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-06-10', 500);
    await spend(w.services, w.account, w.category, '2026-08-02', 700);
    const { navigation } = await renderScreen(w.services, w.category, JULY);
    const june = await screen.findByRole('button', { name: 'June 2026: ₹500' });
    expect(screen.getAllByRole('button', { name: /^\w+ \d{4}: / }).map((b) => b.props.accessibilityLabel)).toEqual([
      'June 2026: ₹500',
      'July 2026: ₹0',
      'August 2026: ₹700',
    ]);
    expect(screen.getByRole('button', { name: 'July 2026: ₹0' })).toBeSelected();
    expect(june).not.toBeSelected();
    expect(screen.getByText('Jun')).toBeOnTheScreen();
    expect(screen.getByText('Compare this category month by month.')).toBeOnTheScreen();
    await fireEvent.press(june);
    expect(navigation.push).toHaveBeenCalledWith('CategoryReport', { month: { month: '2026-06' }, categoryId: w.category });
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('the table toggle lists every column value', async () => {
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-07-10', 12500);
    await renderScreen(w.services, w.category);
    const toggle = await screen.findByRole('button', { name: 'View as table' });
    expect(screen.queryByRole('header', { name: 'Month' })).toBeNull();
    await fireEvent.press(toggle);
    expect(screen.getByRole('header', { name: 'Month' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Spent' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Jul 2026, ₹12,500')).toBeOnTheScreen();
    expect(screen.getByLabelText('Aug 2026, ₹0')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide the table' }));
    expect(screen.queryByLabelText('Jul 2026, ₹12,500')).toBeNull();
  });

  it('empty month: ₹0, "0 transactions" and the invitation line', async () => {
    const w = await world();
    await renderScreen(w.services, w.category, JULY);
    expect(await screen.findByText(`Nothing recorded under ${w.name} in Jul 2026.`)).toBeOnTheScreen();
    expect(screen.getByTestId('category-hero')).toHaveTextContent('₹0');
    expect(screen.getByRole('header', { name: '0 transactions' })).toBeOnTheScreen();
    expect(rowButtons()).toHaveLength(0);
    expect(screen.queryByText(NEGATIVE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revised' })).toBeNull();
  });

  it('an entry added to a past month shows the new figure and "Revised" on the write', async () => {
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-06-10', 100);
    const { app } = await renderScreen(w.services, w.category, JULY);
    await screen.findByRole('header', { name: '0 transactions' });
    await act(async () => {
      await spend(app(), w.account, w.category, '2026-07-09', 250);
    });
    expect(await screen.findByRole('button', { name: /^₹250 spent/ })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Revised' }));
    expect(screen.getByText(REVISED_NOTE)).toBeOnTheScreen();
  });

  it('reads again on focus', async () => {
    const w = await world();
    const { navigation } = await renderScreen(w.services, w.category);
    await screen.findByRole('header', { name: '0 transactions' });
    await spend(w.services, w.account, w.category, '2026-08-16', 90);
    await act(async () => navigation.focus());
    expect(await screen.findByRole('header', { name: '1 transaction' })).toBeOnTheScreen();
  });

  it.each([
    ['resolves', (settle: { resolve: (r: CategoryReport) => void; reject: (e: Error) => void }, older: CategoryReport) => settle.resolve(older)],
    ['fails', (settle: { resolve: (r: CategoryReport) => void; reject: (e: Error) => void }) => settle.reject(new Error('late'))],
  ])('an older first load that %s last never overwrites a newer one', async (_name, finish) => {
    const w = await world();
    const older = (await w.services.reports.category('this', w.category))!;
    await spend(w.services, w.account, w.category, '2026-08-16', 400);
    const newer = (await w.services.reports.category('this', w.category))!;
    const settle = {} as { resolve: (r: CategoryReport) => void; reject: (e: Error) => void };
    const category = jest
      .fn<Promise<CategoryReport | null>, []>()
      .mockImplementationOnce(() => new Promise((resolve, reject) => Object.assign(settle, { resolve, reject })))
      .mockResolvedValue(newer);
    const { app } = await renderScreen({ ...w.services, reports: { ...w.services.reports, category } }, w.category);
    await act(async () => {
      await spend(app(), w.account, w.category, '2026-08-16', 1);
    });
    await screen.findByRole('header', { name: '1 transaction' });
    await act(async () => finish(settle, older));
    expect(screen.getByRole('header', { name: '1 transaction' })).toBeOnTheScreen();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other failure', new TypeError('boom')],
  ])('%s shows the error state, and Retry reads again', async (_name, failure) => {
    const w = await world();
    const report = await w.services.reports.category('this', w.category);
    const category = jest.fn<Promise<CategoryReport | null>, []>().mockRejectedValueOnce(failure).mockResolvedValue(report);
    await renderScreen({ ...w.services, reports: { ...w.services.reports, category } }, w.category);
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(/boom|report_read_unstable/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('header', { name: '0 transactions' })).toBeOnTheScreen();
  });

  it('a failed reload drops the stale figure', async () => {
    const w = await world();
    const report = await w.services.reports.category('this', w.category);
    const category = jest.fn<Promise<CategoryReport | null>, []>().mockResolvedValueOnce(report).mockRejectedValue(new Error('gone'));
    const { app } = await renderScreen({ ...w.services, reports: { ...w.services.reports, category } }, w.category);
    await screen.findByTestId('category-hero');
    await act(async () => {
      await spend(app(), w.account, w.category, '2026-08-16', 1);
    });
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByTestId('category-hero')).toBeNull();
  });

  it('shows a Loading state only when the read takes longer than 300 ms', async () => {
    const w = await world();
    const category = jest.fn<Promise<CategoryReport | null>, []>(() => new Promise<CategoryReport | null>(() => {}));
    await renderScreen({ ...w.services, reports: { ...w.services.reports, category } }, w.category);
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(await screen.findByLabelText('Loading')).toBeOnTheScreen();
  });

  it('ignores "Load more" while a reload is in flight: no stale page is appended', async () => {
    const w = await world();
    for (let i = 0; i < 50; i += 1) await spend(w.services, w.account, w.category, '2026-08-02', 10 + i);
    await spend(w.services, w.account, w.category, '2026-08-01', 60);
    const older = (await w.services.reports.category('this', w.category))!;
    await spend(w.services, w.account, w.category, '2026-08-16', 500);
    const newer = (await w.services.reports.category('this', w.category))!;
    const stale = await w.services.reports.drillDown(older.spent.drillQuery!, older.rows.nextCursor!);
    let resolveReload!: (r: CategoryReport) => void;
    let resolvePage!: (p: typeof stale) => void;
    const category = jest
      .fn<Promise<CategoryReport | null>, []>()
      .mockResolvedValueOnce(older)
      .mockImplementationOnce(() => new Promise((resolve) => (resolveReload = resolve)));
    const drillDown = jest.fn(() => new Promise<typeof stale>((resolve) => (resolvePage = resolve)));
    const { app } = await renderScreen(
      { ...w.services, reports: { ...w.services.reports, category, drillDown } },
      w.category,
    );
    const button = await screen.findByRole('button', { name: 'Load more' });
    await act(async () => {
      await spend(app(), w.account, w.category, '2026-08-16', 1);
    });
    await fireEvent.press(button);
    await act(async () => resolveReload(newer));
    await act(async () => resolvePage?.(stale));
    expect(drillDown).not.toHaveBeenCalled();
    const labels = listedLabels();
    // The reloaded page 1: today's row and the whole of 2 Aug.
    expect(labels).toHaveLength(51);
    expect(new Set(labels).size).toBe(51);
    expectMountedRowsAreListed();
  });

  it('a day header shows its date only, no total', async () => {
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-08-02', 100);
    await spend(w.services, w.account, w.category, '2026-08-02', 20);
    await spend(w.services, w.account, w.category, '2026-08-03', 5);
    await renderScreen(w.services, w.category);
    expect(await screen.findByRole('header', { name: '2 Aug' })).toBeOnTheScreen();
    expect(screen.queryByText('₹120')).toBeNull();
  });

  it('a tap on the month already shown pushes nothing', async () => {
    const w = await world();
    const { navigation } = await renderScreen(w.services, w.category);
    await fireEvent.press(await screen.findByRole('button', { name: 'August 2026: ₹0' }));
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('shows a 7-character amount above its column', async () => {
    // Jest's React Native window reports font scale 2.
    const window = Dimensions.get('window');
    Dimensions.set({ window: { ...window, fontScale: 1 } });
    restore = () => Dimensions.set({ window });
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-07-10', 12450);
    await renderScreen(w.services, w.category);
    await screen.findByRole('button', { name: 'July 2026: ₹12,450' });
    expect(screen.getByText('₹12,450')).toBeOnTheScreen();
  });

  it.each([
    [1, '₹12,450'],
    [2, null],
  ])('at font scale %s the column amount is %s', async (fontScale, top) => {
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-08-02', 12450);
    const report = (await w.services.reports.category('this', w.category))!;
    const model = buildCategoryReportModel(report, w.name, 1, '2026-08-16', fontScale);
    expect(model.columns[model.columns.length - 1]!.top).toBe(top);
    expect(model.columns[model.columns.length - 1]!.amount).toBe('₹12,450');
  });

  it('a category that no longer exists goes back, with no error', async () => {
    const w = await world();
    const category = jest.fn<Promise<CategoryReport | null>, []>().mockResolvedValue(null);
    const { navigation } = await renderScreen({ ...w.services, reports: { ...w.services.reports, category } }, w.category);
    await act(async () => {});
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('opening reads the report once, and returning with no write reads nothing', async () => {
    const w = await world();
    const category = jest.fn(w.services.reports.category);
    const { navigation } = await renderScreen({ ...w.services, reports: { ...w.services.reports, category } }, w.category);
    // React Navigation also fires focus on the first mount.
    await act(async () => navigation.focus());
    await screen.findByRole('header', { name: '0 transactions' });
    await act(async () => navigation.focus());
    expect(category).toHaveBeenCalledTimes(1);
  });

  it('200 rows: they sit in a FlatList that mounts only its first window', async () => {
    const w = await world();
    for (let i = 0; i < 200; i += 1) await spend(w.services, w.account, w.category, `2026-08-${String((i % 6) + 1).padStart(2, '0')}`, 1);
    await renderScreen(w.services, w.category);
    await screen.findByRole('header', { name: '200 transactions' });
    await loadAll();
    expect(listedLabels()).toHaveLength(200);
    expect(rowButtons().length).toBeGreaterThan(0);
    expect(rowButtons().length).toBeLessThanOrEqual(12);
    expect(screen.getByTestId('category-list').props).toMatchObject({ initialNumToRender: 12, maxToRenderPerBatch: 10, windowSize: 7 });
  });

  it('the end of the list asks for the next page; after a failed page only Retry asks again', async () => {
    const w = await world();
    // Ten a day over twelve days, so a page of 50 ends where a day ends (as in DrillList).
    for (let i = 0; i < 120; i += 1) await spend(w.services, w.account, w.category, `2026-08-${String((i % 12) + 1).padStart(2, '0')}`, 1);
    const drillDown = jest.fn(w.services.reports.drillDown);
    await renderScreen({ ...w.services, reports: { ...w.services.reports, drillDown } }, w.category);
    await screen.findByRole('header', { name: '120 transactions' });
    const endReached = () => fireEvent(screen.getByTestId('category-list'), 'endReached');
    await endReached();
    expect(listedLabels()).toHaveLength(100);
    drillDown.mockRejectedValueOnce(new Error('gone'));
    await endReached();
    expect(await screen.findByText('More transactions could not be loaded.')).toBeOnTheScreen();
    await endReached();
    expect(drillDown).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(listedLabels()).toHaveLength(120);
  });

  it('asks for the next page once when the end is reached twice before it arrives', async () => {
    const w = await world();
    for (let i = 0; i < 120; i += 1) await spend(w.services, w.account, w.category, `2026-08-${String((i % 12) + 1).padStart(2, '0')}`, 1);
    const drillDown = jest.fn(w.services.reports.drillDown);
    await renderScreen({ ...w.services, reports: { ...w.services.reports, drillDown } }, w.category);
    await screen.findByRole('header', { name: '120 transactions' });
    const view = screen.getByTestId('category-list');
    await act(async () => {
      view.props.onEndReached();
      view.props.onEndReached();
    });
    expect(listedLabels()).toHaveLength(100);
    expect(drillDown).toHaveBeenCalledTimes(1);
  });

  const BAR = /, ₹[\d,.]+ of ₹/;

  it.each([
    ['under', 1000, '₹300 left', '₹700 of ₹1,000, 70 per cent'],
    ['over', 500, '₹200 over', '₹700 of ₹500, 140 per cent, ₹200 over'],
  ])('a category %s its limit shows the limit section, with the hero as its spent', async (_name, limit, sub, spoken) => {
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-08-02', 700);
    unwrap(await w.services.limits.set(w.category, paise(limit * 100)));
    await renderScreen(w.services, w.category);
    const bar = await screen.findByLabelText(`${w.name}, ${spoken}`);
    expect(screen.getByText(`Limit ₹${limit.toLocaleString('en-IN')}`)).toBeOnTheScreen();
    expect(screen.getByText(sub)).toBeOnTheScreen();
    expect(within(bar).getByText('₹700')).toBeOnTheScreen();
    expect(screen.getByTestId('category-hero')).toHaveTextContent('₹700');
    expect(screen.getByTestId('limit-marker', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: BAR })).toBeNull();
    const headers = screen.getAllByRole('header').map((h) => h.props.children);
    expect(headers.indexOf('Limit')).toBe(headers.indexOf(`${w.name} in Aug 2026`) + 1);
  });

  it('money back comes off the limit section as it does off the hero', async () => {
    const w = await world();
    const purchase = await spend(w.services, w.account, w.category, '2026-08-02', 700);
    unwrap(await w.services.transactions.recordMoneyBack(purchase, paise(20000), '2026-08-05', w.account));
    unwrap(await w.services.limits.set(w.category, paise(100000)));
    await renderScreen(w.services, w.category);
    const bar = await screen.findByLabelText(`${w.name}, ₹500 of ₹1,000, 50 per cent`);
    expect(within(bar).getByText('₹500')).toBeOnTheScreen();
    expect(screen.getByTestId('category-hero')).toHaveTextContent('₹500');
    expect(screen.getByText('₹500 left')).toBeOnTheScreen();
  });

  it('a category with no limit has no limit section', async () => {
    const w = await world();
    await spend(w.services, w.account, w.category, '2026-08-02', 700);
    await renderScreen(w.services, w.category);
    await screen.findByTestId('category-hero');
    expect(screen.queryByRole('header', { name: 'Limit' })).toBeNull();
    expect(screen.queryByLabelText(BAR)).toBeNull();
    expect(screen.queryByTestId('limit-marker', { includeHiddenElements: true })).toBeNull();
  });
});
