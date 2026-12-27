/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { transactionRepository } from '../../../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import { type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../../../testfixtures/load';
import { formatMoneyRow, MASKED, MASKED_LABEL } from '../../../format/money';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { summaryLine } from '../../../viewmodels/transactionListModel';
import { TransactionsScreen } from '../TransactionsScreen';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockOpenAdd = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({
  useAddSheet: () => ({ open: mockOpenAdd, fabRef: { current: null } }),
}));

jest.setTimeout(120000);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

function mockNavigation() {
  const focusHandlers: (() => void)[] = [];
  return {
    navigate: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((_event: string, handler: () => void) => {
      focusHandlers.push(handler);
      return () => {};
    }),
    /** The screen coming back into focus, as when a detail screen closes. */
    focus: async () => {
      await act(async () => {
        focusHandlers.forEach((h) => h());
      });
    },
  };
}

/** The write-observed services the screen itself gets, as the add sheet and the toast get them. */
let observed: AppServices | null = null;
function Grab() {
  observed = useServices();
  return null;
}

async function renderScreen(services: AppServices, filter?: Parameters<typeof TransactionsScreen>[0]['route'], navigation = mockNavigation()) {
  const utils = await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Grab />
        <TransactionsScreen navigation={navigation} route={filter} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { ...utils, navigation };
}

/** The loaded rows: the list's `data` is every loaded item, so the count does not depend on what the window has mounted. */
function loadedItems(): { type: string; key: string }[] {
  return screen.getByTestId('transaction-list').props.data;
}
const loadedRows = () => loadedItems().filter((i) => i.type === 'row');

beforeEach(() => mockOpenAdd.mockClear());

describe('TransactionsScreen over D-02 (doc 23)', () => {
  // All time: the 50th row's day holds one more row, so page 1 has 51; page 2 then ends on a day boundary at its 50th.
  const FIRST_PAGE = 51;
  const TWO_PAGES = 101;
  const spec = buildD02();
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded.db.close();
  });

  it('shows 50 rows and the rest of their last day, loads the next page at the end of the list, and keeps stable keys', async () => {
    await renderScreen(loaded.services, { params: { filter: { period: 'all' } } });
    await waitFor(() => expect(loadedRows()).toHaveLength(FIRST_PAGE));
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    await waitFor(() => expect(loadedRows()).toHaveLength(TWO_PAGES));
    const keys = loadedItems().map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('looks account names up from the accounts table: no balance read on load (doc 21, 3-4 GB phone)', async () => {
    const withBalances = jest.spyOn(loaded.services.accounts, 'listWithBalances');
    const names = jest.spyOn(loaded.services.accounts, 'listUser');
    await renderScreen(loaded.services, { params: { filter: { period: 'all' } } });
    await waitFor(() => expect(loadedRows()).toHaveLength(FIRST_PAGE));
    expect(withBalances).not.toHaveBeenCalled();
    expect(names).toHaveBeenCalledWith(true);
    withBalances.mockRestore();
    names.mockRestore();
  });

  it('does not ask for a page twice while one is on its way', async () => {
    const list = jest.spyOn(loaded.services.transactionQuery, 'list');
    await renderScreen(loaded.services, { params: { filter: { period: 'all' } } });
    await waitFor(() => expect(loadedRows()).toHaveLength(FIRST_PAGE));
    list.mockClear();
    const view = screen.getByTestId('transaction-list');
    // Two end-of-list signals in one frame, as a fast fling gives.
    await act(async () => {
      view.props.onEndReached();
      view.props.onEndReached();
    });
    await waitFor(() => expect(loadedRows()).toHaveLength(TWO_PAGES));
    expect(list).toHaveBeenCalledTimes(1);
    list.mockRestore();
  });

  it('the summary line is the service summary, asked once for the filter and not again while paging', async () => {
    const summary = jest.spyOn(loaded.services.transactionQuery, 'summary');
    const expected = await loaded.services.transactionQuery.summary({ period: 'all' });
    summary.mockClear();
    await renderScreen(loaded.services, { params: { filter: { period: 'all' } } });
    expect(await screen.findByText(summaryLine(expected))).toBeOnTheScreen();
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    await waitFor(() => expect(loadedRows()).toHaveLength(TWO_PAGES));
    expect(summary).toHaveBeenCalledTimes(1);
    summary.mockRestore();
  });

  // Every expected figure is derived from the dataset spec, not from the service under test.
  function monthLine(month: string): string {
    const rows = spec.transactions.filter((t) => t.date.startsWith(month));
    const sum = (kind: 'in' | 'back') => paise(rows.filter((t) => t.kind === kind).reduce((a, t) => a + t.amount, 0));
    const back = sum('back');
    const received = sum('in');
    expect(received).toBeGreaterThan(0);
    const net = back > 0 ? ` (net of ${formatMoneyRow(back, 'none')} came back)` : '';
    return `${rows.length} transactions · ${formatMoneyRow(spec.manifest.spentByMonth[month], 'none')} spent${net} · ${formatMoneyRow(received, 'none')} in`;
  }

  it('this month: the summary line equals the manifest count, spent and received (BD-40)', async () => {
    await renderScreen(loaded.services);
    expect(await screen.findByText(monthLine('2026-08'))).toBeOnTheScreen();
  });

  it('a chosen month with money back: the line shows "net of" and every figure equals the manifest rows', async () => {
    expect(monthLine('2026-07')).toContain('came back');
    await renderScreen(loaded.services, { params: { filter: { period: { month: '2026-07' } } } });
    expect(await screen.findByText(monthLine('2026-07'))).toBeOnTheScreen();
  });

  it('day headers read Today and Yesterday, each with the day total from the manifest rows (net of money back)', async () => {
    await renderScreen(loaded.services);
    const daySpent = (date: string) =>
      paise(spec.transactions.reduce((a, t) => (t.date !== date ? a : t.kind === 'out' ? a + t.amount : t.kind === 'back' ? a - t.amount : a), 0));
    for (const [label, date] of [
      ['Today', '2026-08-16'],
      ['Yesterday', '2026-08-15'],
    ] as const) {
      const header = await screen.findByRole('header', { name: label });
      const expected = daySpent(date);
      expect(expected).toBeGreaterThan(0);
      expect(within(header.parent!).getByText(formatMoneyRow(expected, 'none'))).toBeOnTheScreen();
    }
  });

  it('tapping a row opens its detail', async () => {
    const { navigation } = await renderScreen(loaded.services);
    await screen.findByText('Today');
    const first = loadedRows()[0] as unknown as { key: string; row: { label: string } };
    const id = first.key.replace('tx:', '');
    // The filter bar's controls come before the rows, so the row is found by its label.
    await fireEvent.press(screen.getByRole('button', { name: first.row.label }));
    expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', { id });
  });
});

describe('TransactionsScreen rows', () => {
  async function seeded() {
    const s = unwrap(
      await createServices({
        db: openNodeSqliteDatabase(':memory:'),
        clock: testClock(ANCHOR_TIMESTAMP),
        newId: seededIdGenerator('tx-screen'),
      }),
    );
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(5000000) }));
    const cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const wallet = unwrap(await s.accounts.create({ name: 'PhonePe', subtype: 'upi_wallet', openingBalance: paise(0), isPrivate: true }));
    const cats = await s.categories.list();
    const food = cats.find((c) => c.name === 'Food & Groceries')!;
    const salary = cats.find((c) => c.name === 'Salary')!;
    return { s, bank, cash, wallet, food, salary };
  }

  it('a Spent row reads −₹340, a Received row +₹…, and a move has no sign and says Moved (BD-12, D-13)', async () => {
    const { s, bank, cash, food, salary } = await seeded();
    unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(34000), date: '2026-08-16', accountId: bank, categoryId: food.id, payeeName: 'Fresh Mart' }));
    unwrap(await s.transactions.record({ chip: 'Received', amount: paise(7500000), date: '2026-08-16', accountId: bank, categoryId: salary.id, payeeName: 'Employer' }));
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(250000), date: '2026-08-16', accountId: bank, destinationAccountId: cash }));
    await renderScreen(s);
    expect(await screen.findByText('−₹340')).toBeOnTheScreen();
    expect(screen.getByText('+₹75,000')).toBeOnTheScreen();
    expect(screen.getByText('₹2,500')).toBeOnTheScreen();
    expect(screen.queryByText('−₹2,500')).toBeNull();
    expect(screen.queryByText('+₹2,500')).toBeNull();
    expect(screen.getByText('Moved · HDFC Bank → Cash')).toBeOnTheScreen();
    expect(screen.getByText('Fresh Mart')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '₹340 spent, Fresh Mart, Food & Groceries, HDFC Bank, Today' })).toBeOnTheScreen();
  });

  it('a Received row into a private account shows ₹••••• and its label says "Amount hidden" with no figure', async () => {
    const { s, wallet, salary } = await seeded();
    unwrap(await s.transactions.record({ chip: 'Received', amount: paise(34050), date: '2026-08-16', accountId: wallet, categoryId: salary.id, payeeName: 'Friend' }));
    await renderScreen(s);
    expect(await screen.findByText(MASKED)).toBeOnTheScreen();
    const row = screen.getByRole('button', { name: new RegExp(MASKED_LABEL) });
    const label = row.props.accessibilityLabel as string;
    expect(label.startsWith(`${MASKED_LABEL} received`)).toBe(true);
    expect(label).not.toContain('₹');
    expect(label).not.toContain('340');
    expect(screen.queryByText('+₹340.50')).toBeNull();
    // The summary stays exact (D-05e).
    expect(screen.getByText('1 transaction · ₹0 spent · ₹340.50 in')).toBeOnTheScreen();
  });

  it('a drill-down by account gives a move the sign of that account', async () => {
    const { s, bank, cash } = await seeded();
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(250000), date: '2026-08-16', accountId: bank, destinationAccountId: cash }));
    await renderScreen(s, { params: { filter: { period: 'this', accountId: cash } } });
    expect(await screen.findByText('+₹2,500')).toBeOnTheScreen();
  });
});

describe('TransactionsScreen states', () => {
  it('first use: the empty text, and "Record something" opens the add sheet', async () => {
    const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('tx-empty') }));
    await renderScreen(s);
    expect(await screen.findByText('No transactions in this period yet.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Record something' }));
    expect(mockOpenAdd).toHaveBeenCalledTimes(1);
  });

  it('a filter that matches nothing: the filtered text and "Clear filters", which shows the unfiltered list', async () => {
    const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('tx-filtered') }));
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100000) }));
    unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }));
    const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(10000), date: '2026-08-16', accountId: bank, categoryId: food.id }));
    const cash = (await s.accounts.listActive()).find((a) => a.name === 'Cash')!;
    await renderScreen(s, { params: { filter: { period: 'this', accountId: cash.id } } });
    expect(await screen.findByText('Nothing matches those filters. Try a wider period.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('1 transaction · ₹100 spent · ₹0 in')).toBeOnTheScreen();
    expect(screen.queryByText('Nothing matches those filters. Try a wider period.')).toBeNull();
  });

  it('a failed first read shows an inline error with Retry, and Retry loads the list; nothing throws', async () => {
    const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('tx-error') }));
    const real = s.transactionQuery.list.bind(s.transactionQuery);
    const list = jest.spyOn(s.transactionQuery, 'list').mockRejectedValueOnce(new Error('disk'));
    await renderScreen(s);
    expect(await screen.findByText('Your transactions could not be loaded.')).toBeOnTheScreen();
    expect(screen.queryByText(/disk/)).toBeNull();
    list.mockImplementation(real);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No transactions in this period yet.')).toBeOnTheScreen();
    expect(screen.queryByText('Your transactions could not be loaded.')).toBeNull();
  });

  it('a failed next page keeps the rows, says so, and Retry loads the page', async () => {
    const loaded = await loadDataset(buildD02());
    const s = loaded.services;
    const real = s.transactionQuery.list.bind(s.transactionQuery);
    const list = jest.spyOn(s.transactionQuery, 'list');
    await renderScreen(s, { params: { filter: { period: 'all' } } });
    await waitFor(() => expect(loadedRows()).toHaveLength(51));
    list.mockRejectedValueOnce(new Error('disk'));
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    expect(await screen.findByText('More transactions could not be loaded.')).toBeOnTheScreen();
    expect(loadedRows()).toHaveLength(51);
    // The list is still at its end: it must not ask again by itself while the failure stands.
    list.mockClear();
    list.mockImplementation(real);
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    expect(list).not.toHaveBeenCalled();
    expect(loadedRows()).toHaveLength(51);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(loadedRows()).toHaveLength(101));
    expect(screen.queryByText('More transactions could not be loaded.')).toBeNull();
    await loaded.db.close();
  });

  it('a back row on page 2 still shows its purchase title, and the purchase its badge (T24)', async () => {
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('tx-page-back') }));
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(5000000) }));
    const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    const spend = async (date: string, payeeName?: string) =>
      unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(30000), date, accountId: bank, categoryId: food.id, payeeName }));
    // The oldest two rows, after 55 newer ones, so both land on the second page.
    const parentId = await spend('2026-07-01', 'Udupi Cafe');
    const parent = unwrap(await s.transactions.get(parentId));
    await transactionRepository(db).insert({ ...parent, id: 'back-old', kind: 'back', date: '2026-07-02', amount: paise(10000), fromAccountId: null, toAccountId: bank, categoryId: null, payeeId: null, essential: null, repeating: null, backOfId: parentId });
    for (let i = 0; i < 55; i += 1) await spend('2026-08-10');

    await renderScreen(s, { params: { filter: { period: 'all' } } });
    // All 55 rows of 10 Aug come on page 1.
    await waitFor(() => expect(loadedRows()).toHaveLength(55));
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    await waitFor(() => expect(loadedRows()).toHaveLength(57));
    const model = (id: string) => (loadedRows().find((i) => i.key === `tx:${id}`) as unknown as { row: { title: string; badge?: string } }).row;
    expect(model('back-old').title).toBe('Udupi Cafe');
    expect(model(parentId).badge).toBe('Came back in part');
  });

  it('F1: the day header total is exact when one day holds more rows than a page', async () => {
    const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('tx-day-total') }));
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(5000000) }));
    const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    const spend = async (rupees: number, date: string) =>
      unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date, accountId: bank, categoryId: food.id }));
    for (let i = 0; i < 56; i += 1) await spend(1, '2026-08-16');
    for (let i = 0; i < 11; i += 1) await spend(10, '2026-08-10');

    await renderScreen(s);
    // No "Load more" yet: the first page already says what the whole day spent.
    await waitFor(() => expect(loadedRows()).toHaveLength(56));
    expect(loadedItems().filter((i) => i.type === 'day')).toEqual([{ type: 'day', key: 'day:2026-08-16', label: 'Today', total: '₹56' }]);
    expect(screen.getByText('₹56')).toBeOnTheScreen();
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    await waitFor(() => expect(loadedRows()).toHaveLength(67));
    expect(loadedItems().filter((i) => i.type === 'day').map((i) => (i as unknown as { total: string }).total)).toEqual(['₹56', '₹110']);
  });

  it('pages the month it loaded, even after that month has ended', async () => {
    const clock = testClock('2026-08-31T12:00:00+05:30');
    const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock, newId: seededIdGenerator('tx-month-end') }));
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(5000000) }));
    const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    const spend = async (date: string) =>
      unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(100), date, accountId: bank, categoryId: food.id }));
    for (let i = 0; i < 56; i += 1) await spend('2026-08-16');
    for (let i = 0; i < 3; i += 1) await spend('2026-08-10');

    await renderScreen(s);
    await waitFor(() => expect(loadedRows()).toHaveLength(56));
    clock.set('2026-09-01T00:05:00+05:30');
    await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
    await waitFor(() => expect(loadedRows()).toHaveLength(59));
  });

  describe('returning to the screen', () => {
    async function withOneEntry(clock = testClock(ANCHOR_TIMESTAMP)) {
      const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock, newId: seededIdGenerator('tx-focus') }));
      const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100000) }));
      const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
      const spend = async (rupees: number, payee: string) =>
        unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date: '2026-08-16', accountId: bank, categoryId: food.id, payeeName: payee }));
      await spend(100, 'Fresh Mart');
      return { s, spend };
    }

    it('with nothing written, a return makes no list or summary read and keeps the loaded rows', async () => {
      const { s } = await withOneEntry();
      const { navigation } = await renderScreen(s);
      expect(await screen.findByText('Fresh Mart')).toBeOnTheScreen();
      await screen.findByText('1 transaction · ₹100 spent · ₹0 in');
      const list = jest.spyOn(s.transactionQuery, 'list');
      const summary = jest.spyOn(s.transactionQuery, 'summary');
      const before = loadedItems();
      await navigation.focus();
      await navigation.focus();
      expect(list).not.toHaveBeenCalled();
      expect(summary).not.toHaveBeenCalled();
      expect(loadedItems()).toBe(before);
    });

    it('a return after the month rolls over, with no write, reads the new month', async () => {
      const clock = testClock('2026-08-31T12:00:00+05:30');
      const { s } = await withOneEntry(clock);
      const { navigation } = await renderScreen(s);
      expect(await screen.findByText('Fresh Mart')).toBeOnTheScreen();
      await screen.findByText('1 transaction · ₹100 spent · ₹0 in');
      const list = jest.spyOn(s.transactionQuery, 'list');
      clock.set('2026-09-01T00:05:00+05:30');
      await navigation.focus();
      await waitFor(() => expect(screen.queryByText('Fresh Mart')).toBeNull());
      expect(list).toHaveBeenCalledTimes(1);
    });

    it('a save and then an Undo update the list without a focus event (Phase 2 close fix)', async () => {
      const { s } = await withOneEntry();
      await renderScreen(s);
      await screen.findByText('1 transaction · ₹100 spent · ₹0 in');
      const bank = (await s.accounts.listActive())[0]!;
      const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
      await act(async () => {
        unwrap(await observed!.transactions.record({ chip: 'Spent', amount: paise(25000), date: '2026-08-16', accountId: bank.id, categoryId: food.id, payeeName: 'Udupi Cafe' }));
      });
      expect(await screen.findByText('Udupi Cafe')).toBeOnTheScreen();
      expect(await screen.findByText('2 transactions · ₹350 spent · ₹0 in')).toBeOnTheScreen();
      await act(async () => {
        unwrap(await observed!.undo.apply());
      });
      await waitFor(() => expect(screen.queryByText('Udupi Cafe')).toBeNull());
      expect(await screen.findByText('1 transaction · ₹100 spent · ₹0 in')).toBeOnTheScreen();
    });

    it('a delete elsewhere and then its Undo bring the row back without a focus event (Phase 2 close fix)', async () => {
      const { s, spend } = await withOneEntry();
      const id = await spend(250, 'Udupi Cafe');
      await renderScreen(s);
      expect(await screen.findByText('Udupi Cafe')).toBeOnTheScreen();
      await act(async () => {
        unwrap(await observed!.transactions.delete(id as never, false));
      });
      await waitFor(() => expect(screen.queryByText('Udupi Cafe')).toBeNull());
      await act(async () => {
        unwrap(await observed!.undo.apply());
      });
      expect(await screen.findByText('Udupi Cafe')).toBeOnTheScreen();
    });

    it('a write while unfocused does not reload; the next focus does', async () => {
      const { s, spend } = await withOneEntry();
      const navigation = mockNavigation();
      navigation.isFocused.mockReturnValue(false);
      await renderScreen(s, undefined, navigation);
      await screen.findByText('1 transaction · ₹100 spent · ₹0 in');
      const list = jest.spyOn(s.transactionQuery, 'list');
      const bank = (await s.accounts.listActive())[0]!;
      const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
      await act(async () => {
        unwrap(await observed!.transactions.record({ chip: 'Spent', amount: paise(25000), date: '2026-08-16', accountId: bank.id, categoryId: food.id, payeeName: 'Udupi Cafe' }));
      });
      expect(list).not.toHaveBeenCalled();
      expect(screen.queryByText('Udupi Cafe')).toBeNull();
      navigation.isFocused.mockReturnValue(true);
      await navigation.focus();
      expect(await screen.findByText('Udupi Cafe')).toBeOnTheScreen();
      void spend;
    });

    it('after a write, a return reloads the list and the summary', async () => {
      const { s, spend } = await withOneEntry();
      const { navigation } = await renderScreen(s);
      await screen.findByText('1 transaction · ₹100 spent · ₹0 in');
      await spend(250, 'Udupi Cafe');
      const list = jest.spyOn(s.transactionQuery, 'list');
      const summary = jest.spyOn(s.transactionQuery, 'summary');
      await navigation.focus();
      expect(await screen.findByText('Udupi Cafe')).toBeOnTheScreen();
      expect(await screen.findByText('2 transactions · ₹350 spent · ₹0 in')).toBeOnTheScreen();
      expect(list).toHaveBeenCalledTimes(1);
      expect(summary).toHaveBeenCalledTimes(1);
      // And once reloaded, the next return is quiet again.
      list.mockClear();
      await navigation.focus();
      expect(list).not.toHaveBeenCalled();
    });
  });
});
