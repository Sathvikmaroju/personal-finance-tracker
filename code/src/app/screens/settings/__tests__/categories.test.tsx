/// <reference types="node" />
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { Category } from '../../../../domain/entities';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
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
const navigation = { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => {}), setOptions: jest.fn() };

beforeEach(async () => {
  navigation.navigate.mockReset();
  navigation.goBack.mockReset();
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

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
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

  it('shows each usage count from the service, singular for one', async () => {
    await spendIn('Food & Groceries', 2);
    await renderList();
    expect(await screen.findByRole('button', { name: /^Food & Groceries, .*2 transactions$/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Transport, .*0 transactions$/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Salary, Money in/ })).toBeOnTheScreen();
  });

  it('shows the singular for one transaction', async () => {
    await spendIn('Shopping', 1);
    await renderList();
    expect(await screen.findByRole('button', { name: /^Shopping, .*1 transaction$/ })).toBeOnTheScreen();
  });

  it('shows the must-pay and repeats subs from the prototype', async () => {
    await renderList();
    expect(await screen.findByRole('button', { name: /^Home & Rent, Must-pay · repeats/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Shopping, Flexible,/ })).toBeOnTheScreen();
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

  it('reports a category that no longer exists', async () => {
    await renderEditor('missing-id');
    expect(await screen.findByText('That category could not be found')).toBeOnTheScreen();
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
