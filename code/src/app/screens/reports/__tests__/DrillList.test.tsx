/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { ReportReadUnstableError, type DrillTotal } from '../../../../application/reportService';
import type { TransactionPage } from '../../../../application/transactionQueryService';
import { accountRepository } from '../../../../data/repositories/accountRepository';
import { categoryRepository } from '../../../../data/repositories/categoryRepository';
import { transactionRepository } from '../../../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId } from '../../../../domain/entities';
import { periodFigures } from '../../../../domain/metrics/periodMetrics';
import { paise } from '../../../../domain/money';
import type { DrillQuery } from '../../../../domain/reports';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { formatMoneyRow, MASKED, MASKED_LABEL } from '../../../format/money';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { DrillListScreen } from '../DrillListScreen';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockOpenAdd = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({
  useAddSheet: () => ({ open: mockOpenAdd, fabRef: { current: null } }),
}));

jest.setTimeout(120000);

const FAILED = 'This could not be loaded. Try again.';
const EMPTY = 'No transactions in this period yet.';
const PAGE_FAILED = 'More transactions could not be loaded.';
const AUGUST = { start: '2026-08-01', end: '2026-08-31' };
const SPENT: DrillQuery = { range: AUGUST, scope: 'spent' };

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
afterEach(async () => {
  while (opened.length > 0) await opened.pop()!.close();
});
beforeEach(() => mockOpenAdd.mockClear());

interface World {
  db: SqlDatabase;
  services: AppServices;
  bank: AccountId;
  food: CategoryId;
}

async function world(): Promise<World> {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const services = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('drill') }));
  const bank = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
  const food = (await services.categories.list({ kind: 'out' })).find((c) => c.name === 'Food & Groceries')!.id;
  return { db, services, bank, food };
}

async function spend(w: World, rupees: number, date = '2026-08-16', payeeName?: string) {
  return unwrap(
    await w.services.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date, accountId: w.bank, categoryId: w.food, payeeName }),
  );
}

function nav() {
  const listeners: (() => void)[] = [];
  return {
    navigate: jest.fn(),
    setOptions: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((_e: string, cb: () => void) => {
      listeners.push(cb);
      return () => {};
    }),
    focus: () => listeners.forEach((cb) => cb()),
  };
}

async function renderDrill(services: AppServices, query: DrillQuery = SPENT, navigation = nav(), title = 'Money spent') {
  let observed: AppServices | null = null;
  function Capture() {
    observed = useServices();
    return null;
  }
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Capture />
        <DrillListScreen navigation={navigation as never} route={{ params: { query, title } }} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { navigation, app: () => observed! };
}

const items = (): { type: string; key: string }[] => screen.getByTestId('drill-list').props.data;
const rows = () => items().filter((i) => i.type === 'row');
const model = (id: string): { title: string; badge?: string } =>
  (items().find((i) => i.key === `tx:${id}`) as unknown as { row: { title: string; badge?: string } }).row;
const endReached = () => fireEvent(screen.getByTestId('drill-list'), 'endReached');
const withReports = (s: AppServices, patch: Partial<AppServices['reports']>): AppServices => ({ ...s, reports: { ...s.reports, ...patch } });

/** 120 purchases in August, ₹1 to ₹120, ten a day over twelve days, so a page of 50 ends where a day ends. */
async function seed120(w: World): Promise<void> {
  for (let i = 1; i <= 120; i += 1) await spend(w, i, `2026-08-${String((i % 12) + 1).padStart(2, '0')}`);
}

describe('DrillListScreen (brief §5.7)', () => {
  it('sets the title, and shows the sentence and the total line from drillTotal', async () => {
    const w = await world();
    const purchase = await spend(w, 900, '2026-08-02');
    await spend(w, 300);
    unwrap(await w.services.transactions.recordMoneyBack(purchase, paise(20000), '2026-08-03', w.bank));
    const total = await w.services.reports.drillTotal(SPENT);
    const { navigation } = await renderDrill(w.services);
    expect(
      await screen.findByText(`${total.count} transactions · ${formatMoneyRow(total.value!, 'none')} spent (net of ${formatMoneyRow(total.cameBack, 'none')} came back)`),
    ).toBeOnTheScreen();
    expect(screen.getByText('3 transactions · ₹1,000 spent (net of ₹200 came back)')).toBeOnTheScreen();
    expect(screen.getByText('The entries that add up to this figure: Aug 2026.')).toBeOnTheScreen();
    expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Money spent' });
    expect(screen.getByRole('header', { name: 'Today' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('one entry, one day: singular, and the date as the period; a negative total keeps its minus', async () => {
    const w = await world();
    const purchase = await spend(w, 500, '2026-07-10');
    unwrap(await w.services.transactions.recordMoneyBack(purchase, paise(20000), '2026-08-03', w.bank));
    await renderDrill(w.services, { range: { start: '2026-08-03', end: '2026-08-03' }, scope: 'spent' }, nav(), '3 Aug');
    expect(await screen.findByText('1 transaction · −₹200 spent (net of ₹200 came back)')).toBeOnTheScreen();
    expect(screen.getByText('The entries that add up to this figure: 3 Aug.')).toBeOnTheScreen();
  });

  it('a back row is titled by its purchase, and a row opens its detail', async () => {
    const w = await world();
    const purchase = await spend(w, 500, '2026-07-10', 'Udupi Cafe');
    const back = unwrap(await w.services.transactions.recordMoneyBack(purchase, paise(10000), '2026-08-03', w.bank));
    const { navigation } = await renderDrill(w.services);
    await fireEvent.press(await screen.findByRole('button', { name: /came back, Udupi Cafe/ }));
    expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', { id: back });
  });

  it('120 rows load in three pages, with no row twice or missing, and their sum equals the header', async () => {
    const w = await world();
    await seed120(w);
    // All dated on the oldest day, so they sit past row 50: their lookups arrive only with a further page.
    const payee = await spend(w, 500, '2026-08-01', 'Chai Point');
    const refunded = await spend(w, 600, '2026-08-01');
    unwrap(await w.services.transactions.recordMoneyBack(refunded, paise(10000), '2026-08-01', w.bank));
    const july = await spend(w, 200, '2026-07-10', 'Udupi Cafe');
    const back = unwrap(await w.services.transactions.recordMoneyBack(july, paise(5000), '2026-08-01', w.bank));
    const drillDown = jest.fn(w.services.reports.drillDown);
    await renderDrill(withReports(w.services, { drillDown }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    // 1 + 2 + ... + 120 = 7260, plus 500 + 600, less 100 and 50 that came back.
    const header = '124 transactions · ₹8,210 spent (net of ₹150 came back)';
    expect(screen.getByText(header)).toBeOnTheScreen();
    for (const id of [payee, refunded, back]) expect(rows().map((r) => r.key)).not.toContain(`tx:${id}`);
    await endReached();
    await waitFor(() => expect(rows()).toHaveLength(100));
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(rows()).toHaveLength(124));
    expect(model(payee).title).toBe('Chai Point');
    expect(model(back).title).toBe('Udupi Cafe');
    expect(model(refunded).badge).toBe('Came back in part');
    await endReached();
    expect(drillDown).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    const keys = items().map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    const listed = new Set(rows().map((r) => r.key.slice('tx:'.length)));
    expect(listed.size).toBe(124);
    const read = await transactionRepository(w.db).reportRows(AUGUST.start, AUGUST.end, []);
    const figures = periodFigures(
      read.filter((r) => listed.has(r.id)),
      await accountRepository(w.db).listAll(),
      await categoryRepository(w.db).listAll(),
    );
    expect(figures.spent).toBe(821000);
  });

  it('does not ask for a page twice while one is on its way', async () => {
    const w = await world();
    await seed120(w);
    const drillDown = jest.fn(w.services.reports.drillDown);
    await renderDrill(withReports(w.services, { drillDown }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    drillDown.mockClear();
    const view = screen.getByTestId('drill-list');
    await act(async () => {
      view.props.onEndReached();
      view.props.onEndReached();
    });
    await waitFor(() => expect(rows()).toHaveLength(100));
    expect(drillDown).toHaveBeenCalledTimes(1);
  });

  it('asks for no page while a reload is under way, and the reload restarts at page 1', async () => {
    const w = await world();
    await seed120(w);
    const drillDown = jest.fn(w.services.reports.drillDown);
    const { app } = await renderDrill(withReports(w.services, { drillDown }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    await endReached();
    await waitFor(() => expect(rows()).toHaveLength(100));
    drillDown.mockClear();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    drillDown.mockImplementationOnce(async (q) => {
      await gate;
      return w.services.reports.drillDown(q);
    });
    await act(async () => {
      await spend({ ...w, services: app() }, 1);
    });
    await endReached();
    expect(drillDown).toHaveBeenCalledTimes(1);
    await act(async () => release());
    // Page 1 again: today's new row, then the five whole days that reach 50.
    await waitFor(() => expect(rows()).toHaveLength(51));
  });

  it('a page still on its way when a reload starts is dropped, and Load more works after', async () => {
    const w = await world();
    await seed120(w);
    const drillDown = jest.fn(w.services.reports.drillDown);
    const { app } = await renderDrill(withReports(w.services, { drillDown }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    drillDown.mockImplementationOnce(async (q, cursor) => {
      const page = await w.services.reports.drillDown(q, cursor);
      await gate;
      return page;
    });
    await endReached();
    await act(async () => {
      await spend({ ...w, services: app() }, 1);
    });
    expect(await screen.findByText(/^121 transactions/)).toBeOnTheScreen();
    await act(async () => release());
    // The reloaded page 1 only (today's row and five whole days): the stale page is not appended.
    expect(rows()).toHaveLength(51);
    expect(new Set(rows().map((r) => r.key)).size).toBe(51);
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(rows()).toHaveLength(101));
    expect(new Set(rows().map((r) => r.key)).size).toBe(101);
  });

  it('an end-reached between a page arriving and the re-render asks for the following page, not the same one', async () => {
    const w = await world();
    await seed120(w);
    const drillDown = jest.fn(w.services.reports.drillDown);
    await renderDrill(withReports(w.services, { drillDown }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    const onEndReached = screen.getByTestId('drill-list').props.onEndReached as () => void;
    let arrived!: () => void;
    const second = new Promise<void>((resolve) => (arrived = resolve));
    drillDown.mockImplementationOnce(async (q, cursor) => {
      const page = await w.services.reports.drillDown(q, cursor);
      setTimeout(arrived, 0);
      return page;
    });
    // One act: React renders nothing until it ends, so the second signal comes before the re-render.
    await act(async () => {
      onEndReached();
      await second;
      onEndReached();
    });
    await waitFor(() => expect(rows()).toHaveLength(120));
    expect(new Set(rows().map((r) => r.key)).size).toBe(120);
  });

  it('a focus with no write makes no new read and keeps the loaded pages', async () => {
    const w = await world();
    await seed120(w);
    const drillDown = jest.fn(w.services.reports.drillDown);
    const drillTotal = jest.fn(w.services.reports.drillTotal);
    const { navigation } = await renderDrill(withReports(w.services, { drillDown, drillTotal }));
    // React Navigation also fires focus on the first mount.
    await act(async () => navigation.focus());
    await waitFor(() => expect(rows()).toHaveLength(50));
    expect(drillTotal).toHaveBeenCalledTimes(1);
    await endReached();
    await waitFor(() => expect(rows()).toHaveLength(100));
    await act(async () => navigation.focus());
    expect(drillTotal).toHaveBeenCalledTimes(1);
    expect(drillDown).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(100);
  });

  it('a failed next page keeps the rows, asks no more by itself, and Retry loads it', async () => {
    const w = await world();
    await seed120(w);
    const drillDown = jest.fn(w.services.reports.drillDown);
    await renderDrill(withReports(w.services, { drillDown }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    drillDown.mockClear();
    drillDown.mockRejectedValueOnce(new Error('disk'));
    await endReached();
    expect(await screen.findByText(PAGE_FAILED)).toBeOnTheScreen();
    await endReached();
    expect(drillDown).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(50);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(rows()).toHaveLength(100));
    expect(screen.queryByText(PAGE_FAILED)).toBeNull();
  });

  it('a private account’s Received rows show dots while the header total stays exact (D-05e)', async () => {
    const w = await world();
    const wallet = unwrap(await w.services.accounts.create({ name: 'PhonePe', subtype: 'upi_wallet', openingBalance: paise(0), isPrivate: true }));
    const salary = (await w.services.categories.list({ kind: 'in' }))[0]!;
    unwrap(await w.services.transactions.record({ chip: 'Received', amount: paise(34050), date: '2026-08-16', accountId: wallet, categoryId: salary.id }));
    await renderDrill(w.services, { range: AUGUST, scope: 'received' }, nav(), 'Money received');
    expect(await screen.findByText('1 transaction · ₹340.50 in')).toBeOnTheScreen();
    expect(screen.getByText(MASKED)).toBeOnTheScreen();
    const label = screen.getByRole('button', { name: new RegExp(MASKED_LABEL) }).props.accessibilityLabel as string;
    expect(label).not.toContain('340');
    expect(screen.queryByText('+₹340.50')).toBeNull();
  });

  it('after a delete on the detail screen, coming back shows the new total', async () => {
    const w = await world();
    await spend(w, 300);
    const doomed = await spend(w, 200);
    const { navigation, app } = await renderDrill(w.services);
    expect(await screen.findByText('2 transactions · ₹500 spent')).toBeOnTheScreen();
    navigation.isFocused.mockReturnValue(false);
    await act(async () => {
      unwrap(await app().transactions.delete(doomed, true));
    });
    expect(screen.getByText('2 transactions · ₹500 spent')).toBeOnTheScreen();
    navigation.isFocused.mockReturnValue(true);
    await act(async () => navigation.focus());
    expect(await screen.findByText('1 transaction · ₹300 spent')).toBeOnTheScreen();
    expect(rows()).toHaveLength(1);
  });

  it('reads again after a write while focused', async () => {
    const w = await world();
    const { app } = await renderDrill(w.services);
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    await act(async () => {
      await spend({ ...w, services: app() }, 250);
    });
    expect(await screen.findByText('1 transaction · ₹250 spent')).toBeOnTheScreen();
  });

  it.each([
    ['a period with nothing', SPENT, false],
    ['an empty category list', { ...SPENT, categoryIds: [] } as DrillQuery, true],
  ])('%s shows the empty state, and "Record something" opens the add sheet', async (_name, query, seeded) => {
    const w = await world();
    if (seeded) await spend(w, 300);
    await renderDrill(w.services, query);
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    expect(screen.getByText('0 transactions · ₹0 spent')).toBeOnTheScreen();
    expect(rows()).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Record something' }));
    expect(mockOpenAdd).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an unstable read', 'drillTotal', new ReportReadUnstableError()],
    ['any other failure', 'drillDown', new TypeError('boom')],
  ] as const)('%s shows the error state, and Retry reads again', async (_name, method, failure) => {
    const w = await world();
    await spend(w, 300);
    const failing = jest.fn(w.services.reports[method] as (q: DrillQuery) => Promise<never>).mockRejectedValueOnce(failure);
    await renderDrill(withReports(w.services, { [method]: failing }));
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(/boom|report_read_unstable/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('1 transaction · ₹300 spent')).toBeOnTheScreen();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('a failed reload drops the stale figure', async () => {
    const w = await world();
    await spend(w, 300);
    const drillTotal = jest.fn(w.services.reports.drillTotal);
    const { app } = await renderDrill(withReports(w.services, { drillTotal }));
    expect(await screen.findByText('1 transaction · ₹300 spent')).toBeOnTheScreen();
    drillTotal.mockRejectedValueOnce(new Error('gone'));
    await act(async () => {
      await spend({ ...w, services: app() }, 1);
    });
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText('1 transaction · ₹300 spent')).toBeNull();
  });

  it('an older load that resolves last never overwrites a newer one', async () => {
    const w = await world();
    await spend(w, 300);
    const older = await w.services.reports.drillTotal(SPENT);
    let resolveOlder!: (t: DrillTotal) => void;
    const drillTotal = jest
      .fn(w.services.reports.drillTotal)
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOlder = resolve)));
    const { app } = await renderDrill(withReports(w.services, { drillTotal }));
    await act(async () => {
      await spend({ ...w, services: app() }, 100);
    });
    expect(await screen.findByText('2 transactions · ₹400 spent')).toBeOnTheScreen();
    await act(async () => resolveOlder(older));
    expect(screen.getByText('2 transactions · ₹400 spent')).toBeOnTheScreen();
  });

  it('an older load that fails last leaves the newer figures on screen', async () => {
    const w = await world();
    await spend(w, 300);
    let rejectOlder!: (e: Error) => void;
    const drillDown = jest
      .fn(w.services.reports.drillDown)
      .mockImplementationOnce(() => new Promise<TransactionPage>((_resolve, reject) => (rejectOlder = reject)));
    const { app } = await renderDrill(withReports(w.services, { drillDown }));
    await act(async () => {
      await spend({ ...w, services: app() }, 100);
    });
    expect(await screen.findByText('2 transactions · ₹400 spent')).toBeOnTheScreen();
    await act(async () => rejectOlder(new Error('late')));
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(screen.getByText('2 transactions · ₹400 spent')).toBeOnTheScreen();
  });

  it('shows a Loading state only when the read takes longer than 300 ms', async () => {
    const w = await world();
    await renderDrill(withReports(w.services, { drillTotal: () => new Promise<DrillTotal>(() => {}) }));
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(await screen.findByLabelText('Loading')).toBeOnTheScreen();
  });

  it('opening reads the report once, and returning with no write reads nothing', async () => {
    const w = await world();
    await spend(w, 300);
    const drillTotal = jest.fn(w.services.reports.drillTotal);
    const { navigation } = await renderDrill(withReports(w.services, { drillTotal }));
    // React Navigation also fires focus on the first mount.
    await act(async () => navigation.focus());
    await screen.findByText('1 transaction · ₹300 spent');
    await act(async () => navigation.focus());
    expect(drillTotal).toHaveBeenCalledTimes(1);
  });
});
