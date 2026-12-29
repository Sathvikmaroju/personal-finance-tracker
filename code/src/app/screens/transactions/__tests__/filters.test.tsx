/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import { type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../../../testfixtures/load';
import { formatMoneyRow, MASKED } from '../../../format/money';
import { ServicesProvider } from '../../../ServicesContext';
import { clearTransactionFilter, currentTransactionFilter, publishTransactionFilter } from '../../../state/currentTransactionFilter';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { TransactionsScreen } from '../TransactionsScreen';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('../../add/AddSheetHost', () => ({
  useAddSheet: () => ({ open: jest.fn(), fabRef: { current: null } }),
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
    focus: async () => {
      await act(async () => {
        focusHandlers.forEach((h) => h());
      });
    },
  };
}

async function renderScreen(services: AppServices, route?: Parameters<typeof TransactionsScreen>[0]['route']) {
  const navigation = mockNavigation();
  const utils = await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <TransactionsScreen navigation={navigation} route={route} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { ...utils, navigation };
}

type LoadedRow = { type: 'row'; key: string; row: { title: string; sub: string; amount: string } };
function loadedItems(): { type: string; key: string }[] {
  return screen.getByTestId('transaction-list').props.data;
}
const loadedRows = () => loadedItems().filter((i): i is LoadedRow => i.type === 'row');

/** The summary line starts with the count: "N transactions · ...". */
const countLine = (n: number) => new RegExp(`^${n} transaction${n === 1 ? '' : 's'} · `);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const ALL = { params: { filter: { period: 'all' as const } } };

describe('Filter and search over D-02 (S-10, G-65, BD-40)', () => {
  const spec = buildD02();
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded.db.close();
  });

  describe('period (BD-40)', () => {
    it('This month, Last month, All time and Choose month change the rows and the summary to the manifest figures', async () => {
      const month = (m: string) => spec.transactions.filter((t) => t.date.startsWith(m));
      await renderScreen(loaded.services);
      expect(await screen.findByText(countLine(month('2026-08').length))).toBeOnTheScreen();

      await press('Last month');
      expect(await screen.findByText(countLine(month('2026-07').length))).toBeOnTheScreen();
      const july = screen.getByText(countLine(month('2026-07').length));
      expect(july.props.children).toContain(`${formatMoneyRow(spec.manifest.spentByMonth['2026-07'], 'none')} spent`);

      await press('All time');
      expect(await screen.findByText(countLine(spec.manifest.transactionCount))).toBeOnTheScreen();

      // Choose month: a sheet of months, one pick, the chip then names the month.
      await press('Choose month');
      await fireEvent.press(await screen.findByRole('radio', { name: 'June 2026' }));
      expect(await screen.findByText(countLine(month('2026-06').length))).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'June 2026' }).props.accessibilityState.selected).toBe(true);
      expect(screen.getByRole('button', { name: 'All time' }).props.accessibilityState.selected).toBeFalsy();
    });

    it('marks the chosen period chip as selected', async () => {
      await renderScreen(loaded.services);
      await screen.findByText(/transactions · /);
      expect(screen.getByRole('button', { name: 'This month' }).props.accessibilityState.selected).toBe(true);
      await press('Last month');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Last month' }).props.accessibilityState.selected).toBe(true));
      expect(screen.getByRole('button', { name: 'This month' }).props.accessibilityState.selected).toBeFalsy();
    });
  });

  describe('kind chips', () => {
    it.each([
      ['Spent', 'out'],
      ['Received', 'in'],
      ['Moved', 'move'],
      ['Came back', 'back'],
    ] as const)('"%s" narrows the list and the summary to the %s rows', async (label, kind) => {
      await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      await press(label);
      // "Spent" is every spend row, so the money that came back is in it (prototype isSpendRow, doc 17 §2).
      const expected = spec.manifest.kindCounts[kind] + (kind === 'out' ? spec.manifest.kindCounts.back : 0);
      expect(expected).toBeGreaterThan(0);
      expect(await screen.findByText(countLine(expected))).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: label }).props.accessibilityState.selected).toBe(true);
    });

    it('"Came back" shows only back rows, and pressing the chip again restores the list', async () => {
      await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      await press('Came back');
      const backs = spec.manifest.kindCounts.back;
      await screen.findByText(countLine(backs));
      await waitFor(() => expect(loadedRows()).toHaveLength(backs));
      for (const r of loadedRows()) expect(r.row.sub.startsWith('Came back')).toBe(true);
      await press('Came back');
      expect(await screen.findByText(countLine(spec.manifest.transactionCount))).toBeOnTheScreen();
    });

    it('has the five kinds of the prototype and no amount-range control (G-65)', async () => {
      await renderScreen(loaded.services);
      await screen.findByText(/transactions · /);
      for (const label of ['Spent', 'Received', 'Moved', 'Came back', 'Balance fixes']) {
        expect(screen.getByRole('button', { name: label })).toBeOnTheScreen();
      }
      expect(screen.queryByLabelText(/range|minimum|maximum|at least|at most/i)).toBeNull();
      expect(screen.queryByText(/amount range|min amount|max amount/i)).toBeNull();
    });
  });

  describe('account, category and payee', () => {
    it('Filter by account lists Every account first; a pick narrows rows and summary, and its chip removes the filter', async () => {
      await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      await press('Filter by account');
      const sheet = await screen.findByTestId('sheet');
      expect(within(sheet).getAllByRole('radio')[0]).toHaveProp('accessibilityLabel', 'Every account');
      await fireEvent.press(within(sheet).getByRole('radio', { name: 'Cash' }));
      const cash = spec.transactions.filter((t) => t.from === 'Cash' || t.to === 'Cash').length;
      expect(await screen.findByText(countLine(cash))).toBeOnTheScreen();
      await press('Remove filter, Cash');
      expect(await screen.findByText(countLine(spec.manifest.transactionCount))).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Remove filter, Cash' })).toBeNull();
    });

    it('the category row opens Filter by category: Every category, spending A to Z, then money in; no Not recorded', async () => {
      await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Category filter, all categories' })).toBeOnTheScreen());
      await press('Category filter, all categories');
      const sheet = await screen.findByTestId('sheet');
      expect(within(sheet).getByRole('header', { name: 'Filter by category' })).toBeOnTheScreen();
      const names = within(sheet)
        .getAllByRole('radio')
        .map((r) => r.props.accessibilityLabel as string);
      expect(names[0]).toBe('Every category');
      expect(names).not.toContain('Not recorded');
      // A spending row reads "{name}, Must-pay|Flexible"; a money-in row is the bare name.
      const isSpending = (n: string) => /, (Must-pay|Flexible)$/.test(n);
      const spending = names.filter(isSpending).map((n) => n.replace(/, (Must-pay|Flexible)$/, ''));
      const moneyIn = names.slice(1).filter((n) => !isSpending(n));
      const az = (list: string[]) => [...list].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      expect(spending).toEqual(az(spending));
      expect(moneyIn).toEqual(az(moneyIn));
      expect(spending).toContain('Transport');
      expect(moneyIn).toContain('Salary');
      // Spending first, then money in.
      expect(names.slice(1, 1 + spending.length).every(isSpending)).toBe(true);
      expect(within(sheet).getByText('Spending')).toBeOnTheScreen();
      expect(within(sheet).getByText('Money in')).toBeOnTheScreen();

      await fireEvent.press(within(sheet).getByRole('radio', { name: /^Transport, / }));
      const transport = spec.transactions.filter((t) => t.category === 'Transport').length;
      expect(transport).toBeGreaterThan(0);
      expect(await screen.findByText(countLine(transport))).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Category filter, Transport' })).toBeOnTheScreen();

      // Every category clears the choice.
      await press('Category filter, Transport');
      await fireEvent.press(within(await screen.findByTestId('sheet')).getByRole('radio', { name: 'Every category' }));
      expect(await screen.findByText(countLine(spec.manifest.transactionCount))).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Category filter, all categories' })).toBeOnTheScreen();
    });

    it('Filter by payee lists Everyone, then payees with "{n} payments"; a pick narrows the list', async () => {
      const [first] = await loaded.services.payees.recent(12);
      const named = spec.transactions.filter((t) => t.payee === first.name).length;
      await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      await press('Filter by payee');
      const sheet = await screen.findByTestId('sheet');
      expect(within(sheet).getByRole('header', { name: 'Filter by payee' })).toBeOnTheScreen();
      await waitFor(() => expect(within(sheet).getByRole('radio', { name: new RegExp(`^${first.name}`) })).toBeOnTheScreen());
      expect(within(sheet).getAllByRole('radio')[0]).toHaveProp('accessibilityLabel', 'Everyone');
      // In that payee's row: `recent` breaks a shared last day by id, and another payee can have the same count.
      expect(
        within(within(sheet).getByRole('radio', { name: new RegExp(`^${first.name}`) })).getByText(`${first.timesUsed} payments`),
      ).toBeOnTheScreen();
      await fireEvent.press(within(sheet).getByRole('radio', { name: new RegExp(`^${first.name}`) }));
      expect(await screen.findByText(countLine(named))).toBeOnTheScreen();
      await press(`Remove filter, ${first.name}`);
      expect(await screen.findByText(countLine(spec.manifest.transactionCount))).toBeOnTheScreen();
    });

    it('a changed filter asks the service for the summary once', async () => {
      await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      const summary = jest.spyOn(loaded.services.transactionQuery, 'summary');
      const list = jest.spyOn(loaded.services.transactionQuery, 'list');
      await press('Came back');
      await screen.findByText(countLine(spec.manifest.kindCounts.back));
      expect(summary).toHaveBeenCalledTimes(1);
      expect(list).toHaveBeenCalledTimes(1);
      summary.mockRestore();
      list.mockRestore();
    });
  });

  describe('accessibility of the chips', () => {
    it('the chosen-month chip says it opens the month chooser; a removable chip says "Remove filter" and still reads "×"', async () => {
      const cash = Object.fromEntries((await loaded.services.accounts.listActive()).map((a) => [a.name, a.id])).Cash;
      await renderScreen(loaded.services, { params: { filter: { period: { month: '2026-06' }, accountId: cash } } });
      const month = await screen.findByRole('button', { name: 'June 2026' });
      expect(month.props.accessibilityHint).toBe('Opens the month chooser');
      const remove = screen.getByRole('button', { name: 'Remove filter, Cash' });
      expect(within(remove).getByText('Cash ×')).toBeOnTheScreen();
    });
  });

  describe('clear and state', () => {
    it('Clear all removes kind, category, account and the search text; the period stays', async () => {
      await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
      await press('Moved');
      await screen.findByText(countLine(spec.manifest.kindCounts.move));
      await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'zzzz');
      await screen.findByText('Nothing matches those filters. Try a wider period.', {}, { timeout: 3000 });
      await press('Clear all');
      expect(await screen.findByText(countLine(spec.manifest.transactionCount))).toBeOnTheScreen();
      expect(screen.getByLabelText('Search transactions').props.value).toBe('');
      expect(screen.getByRole('button', { name: 'All time' }).props.accessibilityState.selected).toBe(true);
      expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
    });

    it('the filter stays when the screen comes back into focus, and the list is not read again', async () => {
      const { navigation } = await renderScreen(loaded.services, ALL);
      await screen.findByText(countLine(spec.manifest.transactionCount));
      await press('Came back');
      await screen.findByText(countLine(spec.manifest.kindCounts.back));
      const list = jest.spyOn(loaded.services.transactionQuery, 'list');
      await navigation.focus();
      expect(screen.getByRole('button', { name: 'Came back' }).props.accessibilityState.selected).toBe(true);
      expect(screen.getByText(countLine(spec.manifest.kindCounts.back))).toBeOnTheScreen();
      expect(list).not.toHaveBeenCalled();
      list.mockRestore();
    });

    it('a drill-down starts from its own filter, and a change in it is not shared with the tab list (FX-01)', async () => {
      const cash = Object.fromEntries((await loaded.services.accounts.listActive()).map((a) => [a.name, a.id])).Cash;
      const inCash = spec.transactions.filter((t) => t.from === 'Cash' || t.to === 'Cash').length;
      const thisMonth = spec.transactions.filter((t) => t.date.startsWith('2026-08')).length;
      // One drill-down list and the tab list side by side, as the two screens sit in the app.
      const navigation = mockNavigation();
      await render(
        <ThemeProvider>
          <ServicesProvider services={loaded.services}>
            <TransactionsScreen navigation={navigation} route={{ params: { filter: { period: 'all', accountId: cash } } }} />
            <TransactionsScreen navigation={navigation} />
          </ServicesProvider>
        </ThemeProvider>,
      );
      const [drill, tab] = await screen.findAllByTestId('transaction-list');
      await within(drill).findByText(countLine(inCash));
      await within(tab).findByText(countLine(thisMonth));
      expect(within(drill).getByRole('button', { name: 'Remove filter, Cash' })).toBeOnTheScreen();
      expect(within(tab).queryByRole('button', { name: 'Remove filter, Cash' })).toBeNull();

      await fireEvent.press(within(drill).getByRole('button', { name: 'Moved' }));
      await waitFor(() => expect(within(drill).getByRole('button', { name: 'Moved' }).props.accessibilityState.selected).toBe(true));
      await waitFor(() => expect(within(drill).queryByText(countLine(inCash))).toBeNull());
      expect(within(tab).getByRole('button', { name: 'Moved' }).props.accessibilityState.selected).toBeFalsy();
      expect(within(tab).getByText(countLine(thisMonth))).toBeOnTheScreen();
    });
  });
});

describe('Search and filters over a small ledger', () => {
  async function seeded() {
    const s = unwrap(
      await createServices({
        db: openNodeSqliteDatabase(':memory:'),
        clock: testClock(ANCHOR_TIMESTAMP),
        newId: seededIdGenerator('tx-filters'),
      }),
    );
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(5000000) }));
    const wallet = unwrap(await s.accounts.create({ name: 'PhonePe', subtype: 'upi_wallet', openingBalance: paise(0), isPrivate: true }));
    const cats = await s.categories.list();
    const food = cats.find((c) => c.name === 'Food & Groceries')!;
    const transport = cats.find((c) => c.name === 'Transport')!;
    const salary = cats.find((c) => c.name === 'Salary')!;
    const spend = (rupees: number, extra: { payeeName?: string; note?: string; categoryId?: string } = {}) =>
      s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date: '2026-08-16', accountId: bank, categoryId: food.id, ...extra });
    return { s, bank, wallet, food, transport, salary, spend };
  }

  it('finds a row by payee and by note, case-insensitively', async () => {
    const { s, spend } = await seeded();
    unwrap(await spend(120, { payeeName: 'Fresh Mart' }));
    unwrap(await spend(450, { payeeName: 'Udupi Cafe', note: 'Cab to the airport' }));
    await renderScreen(s);
    await screen.findByText('2 transactions · ₹570 spent · ₹0 in');
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'FRESH');
    expect(await screen.findByText('1 transaction · ₹120 spent · ₹0 in')).toBeOnTheScreen();
    expect(screen.getByText('Fresh Mart')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'airport');
    expect(await screen.findByText('1 transaction · ₹450 spent · ₹0 in')).toBeOnTheScreen();
    expect(screen.getByText('Udupi Cafe')).toBeOnTheScreen();
  });

  it('a search by digits finds the unhidden amount and never the masked one (D-05c, BD-46)', async () => {
    const { s, wallet, salary, spend } = await seeded();
    unwrap(await spend(340, { payeeName: 'Fresh Mart' }));
    unwrap(await s.transactions.record({ chip: 'Received', amount: paise(34050), date: '2026-08-16', accountId: wallet, categoryId: salary.id, payeeName: 'Friend' }));
    await renderScreen(s);
    expect(await screen.findByText(MASKED)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), '340');
    expect(await screen.findByText('1 transaction · ₹340 spent · ₹0 in')).toBeOnTheScreen();
    expect(screen.queryByText(MASKED)).toBeNull();
    expect(screen.getByText('Fresh Mart')).toBeOnTheScreen();
    // Only the masked amount holds "340.50": the search finds nothing.
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), '340.50');
    expect(await screen.findByText('Nothing matches those filters. Try a wider period.')).toBeOnTheScreen();
    expect(screen.queryByText(MASKED)).toBeNull();
  });

  it('a search with no match shows the filtered empty state; its button clears the filters and the search text', async () => {
    const { s, spend } = await seeded();
    unwrap(await spend(120, { payeeName: 'Fresh Mart' }));
    await renderScreen(s);
    await screen.findByText('1 transaction · ₹120 spent · ₹0 in');
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'nothing like this');
    expect(await screen.findByText('Nothing matches those filters. Try a wider period.')).toBeOnTheScreen();
    await press('Clear filters');
    expect(await screen.findByText('1 transaction · ₹120 spent · ₹0 in')).toBeOnTheScreen();
    expect(screen.getByLabelText('Search transactions').props.value).toBe('');
  });

  it('the search field has a clear button that restores the list at once', async () => {
    const { s, spend } = await seeded();
    unwrap(await spend(120, { payeeName: 'Fresh Mart' }));
    unwrap(await spend(450, { payeeName: 'Udupi Cafe' }));
    await renderScreen(s);
    await screen.findByText('2 transactions · ₹570 spent · ₹0 in');
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'udupi');
    await screen.findByText('1 transaction · ₹450 spent · ₹0 in');
    await press('Clear search');
    expect(await screen.findByText('2 transactions · ₹570 spent · ₹0 in')).toBeOnTheScreen();
    expect(screen.getByLabelText('Search transactions').props.value).toBe('');
  });

  it('a failed read keeps the filter bar, so a filtered user can clear the filters and recover', async () => {
    const { s, spend } = await seeded();
    unwrap(await spend(120, { payeeName: 'Fresh Mart' }));
    const real = s.transactionQuery.list.bind(s.transactionQuery);
    const list = jest.spyOn(s.transactionQuery, 'list').mockImplementation((filter, cursor) =>
      filter.kind === 'back' ? Promise.reject(new Error('disk')) : real(filter, cursor),
    );
    await renderScreen(s);
    await screen.findByText('1 transaction · ₹120 spent · ₹0 in');
    await press('Came back');
    expect(await screen.findByText('Your transactions could not be loaded.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Search transactions')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Came back' }).props.accessibilityState.selected).toBe(true);
    await press('Clear all');
    expect(await screen.findByText('1 transaction · ₹120 spent · ₹0 in')).toBeOnTheScreen();
    expect(screen.queryByText('Your transactions could not be loaded.')).toBeNull();
    list.mockRestore();
  });

  it('shows no "Include archived" switch while no account is archived', async () => {
    const { s, spend } = await seeded();
    unwrap(await spend(120, { payeeName: 'Fresh Mart' }));
    await renderScreen(s);
    await screen.findByText('1 transaction · ₹120 spent · ₹0 in');
    expect(screen.queryByRole('switch', { name: 'Include archived' })).toBeNull();
  });

  it('with an archived account, "Include archived" shows and brings back the rows of that account', async () => {
    const { s, food, salary, spend } = await seeded();
    const old = unwrap(await s.accounts.create({ name: 'Old Savings', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await spend(120, { payeeName: 'Fresh Mart' }));
    // Two rows that touch only the old account, ending at a zero balance so it can be archived.
    unwrap(await s.transactions.record({ chip: 'Received', amount: paise(50000), date: '2026-08-16', accountId: old, categoryId: salary.id }));
    unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(50000), date: '2026-08-16', accountId: old, categoryId: food.id }));
    unwrap(await s.accounts.archive(old));
    await renderScreen(s);
    await screen.findByText('1 transaction · ₹120 spent · ₹0 in');
    await fireEvent.press(screen.getByRole('switch', { name: 'Include archived' }));
    expect(await screen.findByText('3 transactions · ₹620 spent · ₹500 in')).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: 'Include archived' }).props.accessibilityState.checked).toBe(true);
  });
});

describe('Search debounce (doc 21, C-26)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('typing "fresh" queries once, 250 ms after the last key; one character is never searched', async () => {
    const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('tx-debounce') }));
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100000) }));
    const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(12000), date: '2026-08-16', accountId: bank, categoryId: food.id, payeeName: 'Fresh Mart' }));
    await renderScreen(s);
    await screen.findByText('1 transaction · ₹120 spent · ₹0 in');
    const list = jest.spyOn(s.transactionQuery, 'list');
    const summary = jest.spyOn(s.transactionQuery, 'summary');
    const field = screen.getByLabelText('Search transactions');

    for (const text of ['f', 'fr', 'fre', 'fres', 'fresh']) {
      await fireEvent.changeText(field, text);
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
    }
    // 100 ms after the last key: nothing yet; one character was ignored.
    expect(list).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(149);
    });
    expect(list).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    expect(list.mock.calls[0][0]).toMatchObject({ query: 'fresh' });
    expect(summary).toHaveBeenCalledTimes(1);
    expect(summary.mock.calls[0][0]).toMatchObject({ query: 'fresh' });
  });
});

/** MT7-12: what the export sheet's "Current filter" reads. */
describe('the published filter (Phase 7 Task 22)', () => {
  const spec = buildD02();
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded.db.close();
  });
  beforeEach(() => clearTransactionFilter());

  const published = () => currentTransactionFilter();

  it('is This month by default, empty only for All time alone, and This month again when the screen goes', async () => {
    const view = await renderScreen(loaded.services);
    await screen.findByText(/transactions · /);
    expect(published()).toEqual({ period: 'this' });

    await press('Last month');
    expect(published()).toEqual({ period: 'last' });
    await press('All time');
    expect(published()).toEqual({});
    await press('Spent');
    expect(published()).toEqual({ period: 'all', kind: 'out' });
    await press('Spent');
    expect(published()).toEqual({});
    await press('This month');
    expect(published()).toEqual({ period: 'this' });

    await press('All time');
    await view.unmount();
    expect(published()).toEqual({ period: 'this' });
  });

  it('holds a search once it has 2 characters', async () => {
    await renderScreen(loaded.services);
    await screen.findByText(/transactions · /);
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'a');
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(published()).toMatchObject({ period: 'this' });
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'ab');
    await waitFor(() => expect(published()).toEqual({ period: 'this', query: 'ab' }));
  });

  it('is not changed by a drill-down list, which holds its own filter (FX-01)', async () => {
    publishTransactionFilter({ period: 'all', kind: 'out' });
    const view = await renderScreen(loaded.services, { params: { filter: { period: 'this', kind: 'out' } } });
    await screen.findByText(/transactions · /);
    await press('Last month');
    expect(published()).toEqual({ period: 'all', kind: 'out' });
    await view.unmount();
    expect(published()).toEqual({ period: 'all', kind: 'out' });
  });
});
