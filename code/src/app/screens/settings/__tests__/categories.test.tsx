/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { ReportReadUnstableError } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { Category, CategoryId } from '../../../../domain/entities';
import { paise, type Money } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { CategoriesScreen } from '../CategoriesScreen';
import { CategoryEditorScreen } from '../CategoryEditorScreen';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** Categories list, new category, editor and rename (phase-2 Task 28; S-20, S-21, S-47; BD-15, BD-47, BD-51, BD-53). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let services: AppServices;
const navigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn((_event: string, _listener: () => void) => () => {}),
  setOptions: jest.fn(),
  isFocused: () => true,
};

beforeEach(async () => {
  navigation.navigate.mockReset();
  navigation.goBack.mockReset();
  navigation.addListener.mockClear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('categories-screens'),
    }),
  );
});
afterEach(() => jest.restoreAllMocks());

/** The services as a screen sees them, so a write made through them moves the write tick. */
let screenServices: AppServices;
function Spy() {
  screenServices = useServices();
  return null;
}

/** A write through the screen's services: the write tick starts a second load while the first is in flight. */
async function writeAgain(): Promise<void> {
  const shopping = await categoryNamed('Shopping');
  await act(async () => {
    unwrap(await screenServices.categories.update(shopping.id, { expectedUpdatedAt: shopping.updatedAt, icon: 'health' }));
  });
}

/** A pushed route also gets `focus` on its first mount: call the listener as soon as it is registered. */
function focusOnMount(): void {
  navigation.addListener.mockImplementationOnce((event, listener) => {
    if (event === 'focus') listener();
    return () => {};
  });
}

/** Replaces `reports.categoryTotals` with calls the test settles by hand, in any order. */
function heldTotals() {
  const calls: { resolve: (v: ReadonlyMap<CategoryId, Money>) => void; reject: (e: Error) => void }[] = [];
  services = {
    ...services,
    reports: {
      ...services.reports,
      categoryTotals: () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
    },
  };
  return calls;
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Spy />
        <ToastHost>{children}</ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );
}

const nav = navigation as never;
const renderList = () =>
  render(
    <Frame>
      <CategoriesScreen navigation={nav} route={{ key: 'c', name: 'Categories' } as never} />
    </Frame>,
  );
const renderEditor = (categoryId?: string) =>
  render(
    <Frame>
      <CategoryEditorScreen
        navigation={nav}
        route={{ key: 'e', name: 'CategoryEditor', params: categoryId === undefined ? undefined : { categoryId } } as never}
      />
    </Frame>,
  );

async function categoryNamed(name: string): Promise<Category & { usageCount: number }> {
  const found = (await services.categories.list({ includeSystem: true })).find((c) => c.name === name);
  if (!found) throw new Error(`no category named ${name}`);
  return found;
}

/** Records `count` Spent entries in a category, so it has usage. */
async function spendIn(categoryName: string, count: number): Promise<void> {
  const account = unwrap(await services.accounts.create({ name: 'Wallet', subtype: 'cash', openingBalance: paise(100000) }));
  const category = await categoryNamed(categoryName);
  for (let i = 0; i < count; i++) {
    unwrap(
      await services.transactions.record({
        chip: 'Spent',
        amount: paise(10000),
        date: services.clock.today(),
        accountId: account,
        categoryId: category.id,
      }),
    );
  }
}

const az = (names: string[]) => [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

describe('CategoriesScreen (S-20)', () => {
  it('lists spending and money-in categories A to Z, with system categories absent', async () => {
    await renderList();
    await screen.findByRole('button', { name: /^Food & Groceries,/ });

    const out = (await services.categories.list({ kind: 'out' })).map((c) => c.name);
    const income = (await services.categories.list({ kind: 'in' })).map((c) => c.name);
    const labels = screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel ?? ''));
    const namesOf = (names: string[]) => labels.map((l) => l.split(', ')[0]).filter((n) => names.includes(n));

    expect(namesOf(out)).toEqual(az(out));
    expect(namesOf(income)).toEqual(az(income));
    // Money out rows come before Money in rows.
    expect(labels.findIndex((l) => l.startsWith('Transport,'))).toBeLessThan(labels.findIndex((l) => l.startsWith('Salary,')));

    expect(screen.queryByText('Interest & charges')).toBeNull();
    expect(screen.queryByText('Not recorded')).toBeNull();
    expect(screen.getByRole('header', { name: /Money out/ })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: /Money in/ })).toBeOnTheScreen();
  });

  it("shows this month's spent on a spending row, spoken as NC4-32, and nothing on a money-in row", async () => {
    await spendIn('Food & Groceries', 2);
    await renderList();
    expect(
      await screen.findByRole('button', { name: 'Food & Groceries, Must-pay, ₹200 spent this month' }),
    ).toHaveTextContent(/₹200$/);
    expect(screen.getByRole('button', { name: 'Transport, Flexible, ₹0 spent this month' })).toHaveTextContent(/₹0$/);
    expect(screen.getByRole('button', { name: 'Salary, Money in' })).not.toHaveTextContent(/₹/);
    expect(screen.queryByText(/transactions?$/)).toBeNull();
  });

  it("leaves last month's spending out of this month's figure", async () => {
    await spendIn('Shopping', 1);
    const account = (await services.accounts.listUser(false))[0]!.id;
    const shopping = await categoryNamed('Shopping');
    unwrap(
      await services.transactions.record({
        chip: 'Spent',
        amount: paise(70000),
        date: '2026-07-10' as never,
        accountId: account,
        categoryId: shopping.id,
      }),
    );
    await renderList();
    expect(await screen.findByRole('button', { name: 'Shopping, Flexible, ₹100 spent this month' })).toBeOnTheScreen();
  });

  it('keeps the minus of a negative figure', async () => {
    const shopping = await categoryNamed('Shopping');
    services = {
      ...services,
      reports: { ...services.reports, categoryTotals: async () => new Map([[shopping.id, paise(-5000)]]) },
    };
    await renderList();
    expect(await screen.findByRole('button', { name: 'Shopping, Flexible, −₹50 spent this month' })).toHaveTextContent(
      /−₹50$/,
    );
  });

  it('reads the figures once on open, the first focus included', async () => {
    const spy = jest.spyOn(services.reports, 'categoryTotals');
    focusOnMount();
    await renderList();
    await screen.findByRole('button', { name: /^Shopping,/ });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('reads the figures again after a write', async () => {
    await spendIn('Shopping', 1);
    await renderList();
    await screen.findByRole('button', { name: 'Shopping, Flexible, ₹100 spent this month' });
    const account = (await services.accounts.listUser(false))[0]!.id;
    const shopping = await categoryNamed('Shopping');
    await act(async () => {
      await screenServices.transactions.record({
        chip: 'Spent',
        amount: paise(10000),
        date: services.clock.today(),
        accountId: account,
        categoryId: shopping.id,
      });
    });
    expect(await screen.findByRole('button', { name: 'Shopping, Flexible, ₹200 spent this month' })).toBeOnTheScreen();
  });

  it.each([
    ['answers', 'success'],
    ['fails', 'failure'],
  ])('ignores an older read that %s after a newer one', async (_verb, outcome) => {
    const calls = heldTotals();
    const shopping = await categoryNamed('Shopping');
    await renderList();
    await waitFor(() => expect(calls).toHaveLength(1));
    await writeAgain();
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1]!.resolve(new Map([[shopping.id, paise(30000)]])));
    await screen.findByRole('button', { name: 'Shopping, Flexible, ₹300 spent this month' });
    await act(async () => {
      if (outcome === 'success') calls[0]!.resolve(new Map([[shopping.id, paise(10000)]]));
      else calls[0]!.reject(new Error('disk gone'));
    });
    expect(screen.getByRole('button', { name: 'Shopping, Flexible, ₹300 spent this month' })).toBeOnTheScreen();
    expect(screen.queryByText('This could not be loaded. Try again.')).toBeNull();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other rejection', new Error('disk gone')],
  ])('shows Error with Retry for %s of the figures', async (_what, error) => {
    const spy = jest.spyOn(services.reports, 'categoryTotals').mockRejectedValueOnce(error);
    await renderList();
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Shopping,/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /^Shopping,/ })).toBeOnTheScreen();
    expect(spy).toHaveBeenCalledWith('this');
  });

  it('shows the must-pay and repeats subs from the prototype and speaks both forms', async () => {
    await renderList();
    expect(
      await screen.findByRole('button', { name: 'Home & Rent, Must-pay, repeats, ₹0 spent this month' }),
    ).toHaveTextContent(/Must-pay · repeats/);
    expect(screen.getByRole('button', { name: 'Shopping, Flexible, ₹0 spent this month' })).toBeOnTheScreen();
  });

  it('opens the editor for a row and the new-category screen from the button', async () => {
    await renderList();
    const shopping = await categoryNamed('Shopping');
    await fireEvent.press(await screen.findByRole('button', { name: /^Shopping,/ }));
    expect(navigation.navigate).toHaveBeenCalledWith('CategoryEditor', { categoryId: shopping.id });
    await fireEvent.press(screen.getByRole('button', { name: 'Create a category' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('CategoryEditor');
  });
});

describe('CategoryEditorScreen, new category (S-21)', () => {
  it('creates a category with the chosen icon and no Undo', async () => {
    await renderEditor();
    expect(screen.getByRole('button', { name: /^Pick a name first/ })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Category name'), '  Pets ');
    await fireEvent.press(screen.getByRole('radio', { name: 'Family & Gifts' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create Pets' }));

    expect(await screen.findByText('Pets created — ready to use')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(navigation.goBack).toHaveBeenCalled();
    const pets = await categoryNamed('Pets');
    expect(pets.icon).toBe('family');
    expect(pets.kind).toBe('out');
    expect(pets.isSystem).toBe(false);
  });

  it('creates a Money in category without the behaviour switches', async () => {
    await renderEditor();
    expect(screen.getByRole('switch', { name: /^Must-pay/ })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: /^Money in/ }));
    expect(screen.queryByRole('switch')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Category name'), 'Refunds');
    await fireEvent.press(screen.getByRole('button', { name: 'Create Refunds' }));
    await waitFor(async () => expect((await categoryNamed('Refunds')).kind).toBe('in'));
  });

  it('names each icon tile after the default category that uses the glyph', async () => {
    await renderEditor();
    const tiles = screen.getAllByRole('radio').slice(2); // after the two kind options
    const names = tiles.map((t) => String(t.props.accessibilityLabel));
    expect(names).toEqual([
      'Food & Groceries',
      'Eating Out',
      'Transport',
      'Home & Rent',
      'Bills & Utilities',
      'Health',
      'Shopping',
      'Entertainment',
      'Subscriptions',
      'Family & Gifts',
      'EMI & Loans',
      'Other',
    ]);
  });

  it('saves the behaviour defaults chosen for a Money out category', async () => {
    await renderEditor();
    await fireEvent.changeText(screen.getByLabelText('Category name'), 'Rent share');
    await fireEvent.press(screen.getByRole('switch', { name: /^Must-pay/ }));
    await fireEvent.press(screen.getByRole('switch', { name: /^Repeats every month/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create Rent share' }));
    await waitFor(async () => expect((await categoryNamed('Rent share')).essentialDefault).toBe(true));
    expect((await categoryNamed('Rent share')).repeatingDefault).toBe(true);
  });

  it('has three button states: pick a name, create, and name taken', async () => {
    await renderEditor();
    expect(screen.getByRole('button', { name: 'Pick a name first' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Category name'), 'Pets');
    expect(screen.getByRole('button', { name: 'Create Pets' })).toBeEnabled();
    await fireEvent.changeText(screen.getByLabelText('Category name'), ' food & GROCERIES ');
    expect(await screen.findByRole('button', { name: 'That name is taken' })).toBeDisabled();
    // A built-in category's name is taken too.
    await fireEvent.changeText(screen.getByLabelText('Category name'), 'not recorded');
    expect(screen.getByRole('button', { name: 'That name is taken' })).toBeDisabled();
  });

  it('shows the service message as an alert when the name was taken after the list was read', async () => {
    const real = services.categories;
    // A stale list: the screen sees no names, so the button is enabled and the service is the backstop.
    services = { ...services, categories: { ...real, list: async () => [] } };
    await renderEditor();
    await fireEvent.changeText(screen.getByLabelText('Category name'), 'food & groceries');
    await fireEvent.press(await screen.findByRole('button', { name: 'Create food & groceries' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That name is already used');
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('shows a name of 41 characters as a length alert and saves nothing', async () => {
    await renderEditor();
    await fireEvent.changeText(screen.getByLabelText('Category name'), 'x'.repeat(41));
    await fireEvent.press(screen.getByRole('button', { name: /^Create / }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a shorter category name');
    expect(await services.categories.list()).toHaveLength(14);
  });
});

describe('CategoryEditorScreen, existing category (S-21)', () => {
  it('shows the transaction count under the name and the defaults for Money out', async () => {
    await spendIn('Shopping', 2);
    const shopping = await categoryNamed('Shopping');
    await renderEditor(shopping.id);
    expect(
      await screen.findByRole('button', { name: /^Shopping, 2 transactions keep this category when you rename it/ }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: /^Must-pay by default/ })).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: /^Repeats by default/ })).toBeOnTheScreen();
  });

  it('shows no must-pay or repeating switch for a Money in category', async () => {
    const salary = await categoryNamed('Salary');
    await renderEditor(salary.id);
    await screen.findByRole('button', { name: /^Salary,/ });
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('saves a defaults change and an icon change', async () => {
    await spendIn('Shopping', 1);
    const shopping = await categoryNamed('Shopping');
    await renderEditor(shopping.id);
    await fireEvent.press(await screen.findByRole('switch', { name: /^Must-pay by default/ }));
    await waitFor(async () => expect((await categoryNamed('Shopping')).essentialDefault).toBe(true));
    await fireEvent.press(screen.getByRole('radio', { name: 'Health' }));
    await waitFor(async () => expect((await categoryNamed('Shopping')).icon).toBe('health'));
    await waitFor(() => expect(screen.getByRole('switch', { name: /^Must-pay by default/ })).toBeChecked());
  });

  it('loads the category once per edit: the write tick reloads, not the screen as well', async () => {
    const shopping = await categoryNamed('Shopping');
    // Only the editor's load asks for merge targets (`categories.list` is also read by the add sheet's cache).
    const loads = jest.spyOn(services.categories, 'mergeTargets');
    await renderEditor(shopping.id);
    const mustPay = () => screen.getByRole('switch', { name: /^Must-pay by default/ });
    await screen.findByRole('switch', { name: /^Must-pay by default/ });
    expect(loads).toHaveBeenCalledTimes(1);
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

    await fireEvent.press(mustPay());
    await waitFor(() => expect(mustPay()).toBeChecked());
    await settle();
    expect(loads).toHaveBeenCalledTimes(2);

    await fireEvent.press(screen.getByRole('radio', { name: 'Health' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Health' })).toBeChecked());
    await settle();
    expect(loads).toHaveBeenCalledTimes(3);

    await fireEvent.press(screen.getByRole('button', { name: /^Shopping,/ }));
    await fireEvent.changeText(screen.getByDisplayValue('Shopping'), 'Errands');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: /^Errands,/ });
    await settle();
    expect(loads).toHaveBeenCalledTimes(4);
  });

  it.each([
    [
      'refused',
      () =>
        jest.spyOn(services.categories, 'update').mockResolvedValueOnce({
          ok: false,
          error: { type: 'Validation', rule: 'stale', message: 'Changed elsewhere' },
        } as never),
    ],
    ['thrown', () => jest.spyOn(services.categories, 'update').mockRejectedValueOnce(new Error('disk gone'))],
  ])('reads the category again once after a %s save, which moves no write tick', async (_how, failNext) => {
    const shopping = await categoryNamed('Shopping');
    const loads = jest.spyOn(services.categories, 'mergeTargets');
    await renderEditor(shopping.id);
    await screen.findByRole('switch', { name: /^Must-pay by default/ });
    // Another writer got there first, outside the screen: no write tick, and the screen's `updatedAt` is stale.
    unwrap(await services.categories.update(shopping.id, { expectedUpdatedAt: shopping.updatedAt, icon: 'health' }));
    expect(screen.getByRole('radio', { name: 'Health' })).not.toBeChecked();
    failNext();
    await fireEvent.press(screen.getByRole('switch', { name: /^Must-pay by default/ }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Health' })).toBeChecked());
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it('reports a category that no longer exists', async () => {
    await renderEditor('missing-id');
    expect(await screen.findByText('That category could not be found')).toBeOnTheScreen();
  });
});

describe('CategoryEditorScreen, This month (brief 5.10)', () => {
  const spentRow = (amount: string) => screen.findByRole('button', { name: `Spent, ${amount}` });

  it("shows this month's spent and opens the category screen", async () => {
    await spendIn('Shopping', 2);
    const shopping = await categoryNamed('Shopping');
    await renderEditor(shopping.id);
    const row = await spentRow('₹200');
    expect(screen.getByRole('header', { name: 'This month' })).toBeOnTheScreen();
    expect(screen.queryByText('A typical month')).toBeNull();
    await fireEvent.press(row);
    expect(navigation.navigate).toHaveBeenCalledWith('CategoryReport', { month: { month: '2026-08' }, categoryId: shopping.id });
  });

  it('opens the month the figure was read for, even after that month has ended', async () => {
    const clock = testClock('2026-08-31T12:00:00+05:30');
    services = unwrap(
      await createServices({ db: openNodeSqliteDatabase(':memory:'), clock, newId: seededIdGenerator('categories-month-end') }),
    );
    const shopping = await categoryNamed('Shopping');
    await renderEditor(shopping.id);
    const row = await spentRow('₹0');
    clock.set('2026-09-01T00:05:00+05:30');
    await fireEvent.press(row);
    expect(navigation.navigate).toHaveBeenCalledWith('CategoryReport', { month: { month: '2026-08' }, categoryId: shopping.id });
  });

  it('reads the figure once on open, the first focus included', async () => {
    const spy = jest.spyOn(services.reports, 'categoryTotals');
    const shopping = await categoryNamed('Shopping');
    focusOnMount();
    await renderEditor(shopping.id);
    await spentRow('₹0');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('has no This month section for a Money in category', async () => {
    const salary = await categoryNamed('Salary');
    await renderEditor(salary.id);
    await screen.findByRole('button', { name: /^Salary,/ });
    expect(screen.queryByRole('header', { name: 'This month' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Spent,/ })).toBeNull();
  });

  it('reads the figure again after a write', async () => {
    await spendIn('Shopping', 1);
    const shopping = await categoryNamed('Shopping');
    await renderEditor(shopping.id);
    await spentRow('₹100');
    const account = (await services.accounts.listUser(false))[0]!.id;
    await act(async () => {
      await screenServices.transactions.record({
        chip: 'Spent',
        amount: paise(10000),
        date: services.clock.today(),
        accountId: account,
        categoryId: shopping.id,
      });
    });
    expect(await spentRow('₹200')).toBeOnTheScreen();
  });

  it.each([
    ['answers', 'success'],
    ['fails', 'failure'],
  ])('ignores an older read that %s after a newer one', async (_verb, outcome) => {
    const calls = heldTotals();
    const shopping = await categoryNamed('Shopping');
    await renderEditor(shopping.id);
    await waitFor(() => expect(calls).toHaveLength(1));
    await writeAgain();
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1]!.resolve(new Map([[shopping.id, paise(30000)]])));
    await spentRow('₹300');
    await act(async () => {
      if (outcome === 'success') calls[0]!.resolve(new Map([[shopping.id, paise(10000)]]));
      else calls[0]!.reject(new Error('disk gone'));
    });
    expect(await spentRow('₹300')).toBeOnTheScreen();
    expect(screen.queryByText('This could not be loaded. Try again.')).toBeNull();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other rejection', new Error('disk gone')],
  ])('shows Error with Retry for %s of the figure', async (_what, error) => {
    const shopping = await categoryNamed('Shopping');
    jest.spyOn(services.reports, 'categoryTotals').mockRejectedValueOnce(error);
    await renderEditor(shopping.id);
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await spentRow('₹0')).toBeOnTheScreen();
  });
});

describe('RenameCategorySheet (S-47)', () => {
  async function openRename(name: string): Promise<Category> {
    const category = await categoryNamed(name);
    await renderEditor(category.id);
    await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${name.replace('&', '\\&')},`) }));
    return category;
  }

  it('renames, keeps the id and every transaction, and names the new name in a toast', async () => {
    await spendIn('Food & Groceries', 1);
    const before = await openRename('Food & Groceries');
    expect(screen.getByRole('header', { name: 'Rename category' })).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Rename category'), 'Groceries');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Renamed to Groceries — history kept')).toBeOnTheScreen();
    const after = await categoryNamed('Groceries');
    expect(after.id).toBe(before.id);
    const rows = (await services.transactionQuery.list({ categoryId: before.id })).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].categoryId).toBe(before.id);
    expect(after.usageCount).toBe(1);
  });

  it('shows "That name is already used" for another category in another case and disables Save', async () => {
    await openRename('Shopping');
    await fireEvent.changeText(screen.getByLabelText('Rename category'), 'bills & UTILITIES');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That name is already used');
    expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled();
    // A change to the text lifts the block.
    await fireEvent.changeText(screen.getByLabelText('Rename category'), 'Shopping sprees');
    expect(screen.getByRole('button', { name: /^Save/ })).toBeEnabled();
    expect((await categoryNamed('Shopping')).name).toBe('Shopping');
  });

  it('refuses 41 characters with an alert and changes nothing', async () => {
    await openRename('Shopping');
    await fireEvent.changeText(screen.getByLabelText('Rename category'), 'y'.repeat(41));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a shorter category name');
    expect((await categoryNamed('Shopping')).name).toBe('Shopping');
  });

  it('keeps Save disabled while the name is blank', async () => {
    await openRename('Shopping');
    await fireEvent.changeText(screen.getByLabelText('Rename category'), '   ');
    expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled();
  });
});

/** The live region that announces `node`: its own or the nearest ancestor's. */
function liveRegionOf(node: ReturnType<typeof screen.getByText> | null): unknown {
  let at = node;
  while (at !== null && at.props.accessibilityLiveRegion === undefined) at = at.parent;
  return at?.props.accessibilityLiveRegion;
}

describe('icon grid width', () => {
  const original = Dimensions.get('window');
  afterEach(() => Dimensions.set({ window: original }));

  // FX-23: six tiles across leave about 41 dp each at 320 dp, so the grid takes fewer columns there.
  it.each([
    [320, [4, 4, 4]],
    [360, [6, 6]],
  ])('at %s dp wide the rows hold %j tiles', async (width, expected) => {
    Dimensions.set({ window: { ...original, width, fontScale: 1 } });
    await renderEditor();
    const rows = screen.getAllByTestId('icon-row');
    expect(rows.map((row) => within(row).getAllByRole('radio').length)).toEqual(expected);
  });
});

describe('failures', () => {
  const FAILED_WRITE = 'This could not be saved. Nothing was changed';
  const rejecting = (): Promise<never> => Promise.reject(new Error('disk gone'));

  it('shows a failed list read with a Retry that reads again', async () => {
    const real = services.categories;
    let fail = true;
    services = { ...services, categories: { ...real, list: (f) => (fail ? rejecting() : real.list(f)) } };
    await renderList();
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    expect(screen.queryByText(/disk gone/)).toBeNull();
    expect(liveRegionOf(screen.getByText('This could not be loaded. Try again.'))).toBe('assertive');
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /^Food & Groceries,/ })).toBeOnTheScreen();
  });

  it('shows a failed editor read with a Retry', async () => {
    const shopping = await categoryNamed('Shopping');
    const real = services.categories;
    let fail = true;
    services = { ...services, categories: { ...real, list: (f) => (fail ? rejecting() : real.list(f)) } };
    await renderEditor(shopping.id);
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    expect(liveRegionOf(screen.getByText('This could not be loaded. Try again.'))).toBe('assertive');
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /^Shopping,/ })).toBeOnTheScreen();
  });

  it('shows a failed create as an alert and stays on the screen', async () => {
    services = { ...services, categories: { ...services.categories, create: rejecting } };
    await renderEditor();
    await fireEvent.changeText(screen.getByLabelText('Category name'), 'Pets');
    await fireEvent.press(screen.getByRole('button', { name: 'Create Pets' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_WRITE);
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('shows a failed rename as an alert, leaves Save usable and changes nothing', async () => {
    const shopping = await categoryNamed('Shopping');
    services = { ...services, categories: { ...services.categories, update: rejecting } };
    await renderEditor(shopping.id);
    await fireEvent.press(await screen.findByRole('button', { name: /^Shopping,/ }));
    await fireEvent.changeText(screen.getByLabelText('Rename category'), 'Shops');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_WRITE);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect((await categoryNamed('Shopping')).name).toBe('Shopping');
  });

  it('shows a failed defaults change as an alert', async () => {
    const shopping = await categoryNamed('Shopping');
    services = { ...services, categories: { ...services.categories, update: rejecting } };
    await renderEditor(shopping.id);
    await fireEvent.press(await screen.findByRole('switch', { name: /^Must-pay by default/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_WRITE);
  });
});
