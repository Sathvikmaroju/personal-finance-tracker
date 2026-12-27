/// <reference types="node" />
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { ERROR_MESSAGES, validationError } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import { err, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { LOAD_FAILED } from '../../../components/ScreenParts';
import { RootNavigator } from '../../../navigation/RootNavigator';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

/** Real services on node:sqlite. `extraOut` and `extraIn` are user categories added before the app starts. */
async function realServices(extraOut: string[] = [], extraIn: string[] = []): Promise<AppServices> {
  const services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('category-picker'),
    }),
  );
  unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
  for (const name of extraOut) unwrap(await services.categories.create({ name, icon: 'other', kind: 'out' }));
  for (const name of extraIn) unwrap(await services.categories.create({ name, icon: 'other', kind: 'in' }));
  return services;
}

async function renderApp(services: AppServices) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <RootNavigator />
      </ServicesProvider>
    </ThemeProvider>,
  );
}

const key = (name: string | RegExp) => screen.getByRole('button', { name });
const fab = () => screen.getByRole('button', { name: 'Add a transaction' });
const ALL_TILE = /^All categories/;
const SEARCH = 'Search categories';

/** Opens the add sheet and the full picker; `chip` switches to Received first. */
async function openPicker(chip?: 'Received') {
  await fireEvent.press(fab());
  await screen.findByText('Cash');
  if (chip !== undefined) await fireEvent.press(screen.getByRole('radio', { name: chip }));
  await fireEvent.press(key(ALL_TILE));
  await screen.findByRole('header', { name: 'Category' });
}

/** The names in the picker's list, in order (a row's label is "Name" or "Name, Must-pay"). The add sheet's three chips carry no label of their own, so they are skipped. */
function listedNames(): string[] {
  return screen
    .getAllByRole('radio')
    .filter((row) => typeof row.props.accessibilityLabel === 'string')
    .map((row) => String(row.props.accessibilityLabel).split(', ')[0]!);
}

const byName = (a: string, b: string) => a.toLowerCase().localeCompare(b.toLowerCase());

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('category picker (S-04, G-32, BD-47)', () => {
  it('opens from the All categories tile', async () => {
    await renderApp(await realServices());
    await openPicker();
    expect(screen.getByRole('header', { name: 'Category' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Food & Groceries, Must-pay' })).toBeOnTheScreen();
  });

  it('lists every spending category in one A to Z list, user-made mixed in, with no group headers', async () => {
    await renderApp(await realServices(['apple pie', 'Zoo']));
    await openPicker();
    const names = listedNames();
    expect(names).toContain('apple pie');
    expect(names).toContain('Zoo');
    expect(names).toContain('Eating Out');
    expect(names).toHaveLength(15); // the 12 defaults, "Interest & charges" and the 2 user categories
    expect(names).toEqual([...names].sort(byName));
    expect(names[0]).toBe('apple pie'); // case-insensitive, so lower case does not sort last
  });

  it('lists only money-in categories for Received, A to Z', async () => {
    await renderApp(await realServices([], ['Bonus']));
    await openPicker('Received');
    expect(listedNames()).toEqual(['Bonus', 'Other Income', 'Salary']);
  });

  it('lists "Interest & charges" in its A to Z place for Spent (BD-55)', async () => {
    await renderApp(await realServices());
    await openPicker();
    const names = listedNames();
    expect(names).toContain('Interest & charges');
    expect(names).toEqual([...names].sort(byName));
  });

  it('never lists Not recorded for either kind, nor "Interest & charges" for Received', async () => {
    await renderApp(await realServices());
    await openPicker();
    expect(screen.queryByText('Not recorded')).toBeNull();
    expect(listedNames()).not.toContain('Not recorded');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await screen.findByRole('radio', { name: 'Received' });
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    await fireEvent.press(key(ALL_TILE));
    await screen.findByRole('header', { name: 'Category' });
    expect(screen.queryByText('Not recorded')).toBeNull();
    expect(listedNames()).not.toContain('Not recorded');
    expect(listedNames()).not.toContain('Interest & charges');
  });

  it('puts "Interest & charges" in the quick grid only after it is used (BD-55)', async () => {
    const services = await realServices();
    await renderApp(services);
    await openPicker();
    expect(screen.queryByRole('button', { name: /^Interest & charges/ })).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Interest & charges, Must-pay' }));
    await fireEvent.press(key('5'));
    await fireEvent.press(key('Save'));
    await screen.findByText(/^Spent ₹5 on Interest & charges/);

    await fireEvent.press(fab());
    expect(await screen.findByRole('button', { name: /^Interest & charges/ })).toBeOnTheScreen();
  });

  it('shows the Must-pay or Flexible line under a spending category', async () => {
    await renderApp(await realServices());
    await openPicker();
    expect(screen.getByRole('radio', { name: 'Food & Groceries, Must-pay' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Eating Out, Flexible' })).toBeOnTheScreen();
  });

  it('hides search at 12 categories', async () => {
    const services = await realServices();
    const entertainment = (await services.categories.list()).find((c) => c.name === 'Entertainment')!;
    unwrap(await services.categories.delete(entertainment.id)); // 11 defaults and "Interest & charges"
    await renderApp(services);
    await openPicker();
    expect(listedNames()).toHaveLength(12);
    expect(screen.queryByLabelText(SEARCH)).toBeNull();
  });

  it('shows search at exactly 13 categories: the 12 defaults and "Interest & charges" (BD-55)', async () => {
    await renderApp(await realServices());
    await openPicker();
    expect(listedNames()).toHaveLength(13);
    expect(screen.getByLabelText(SEARCH)).toBeOnTheScreen();
  });

  it('shows search with more than 12 categories and filters the rows as you type', async () => {
    await renderApp(await realServices(['Pets']));
    await openPicker();
    const search = screen.getByLabelText(SEARCH);
    expect(search).toBeOnTheScreen();
    await fireEvent.changeText(search, 'pe');
    expect(listedNames()).toEqual(['Pets']);
    await fireEvent.changeText(search, 'zzz');
    expect(screen.getByText('No categories match “zzz”.')).toBeOnTheScreen();
    expect(listedNames()).toHaveLength(0);
    expect(screen.getByRole('button', { name: '+ Create a new category' })).toBeOnTheScreen();
  });

  it('fills the add sheet with the chosen category and saves the entry with it', async () => {
    const services = await realServices(['Pets']);
    await renderApp(services);
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: 'Pets, Flexible' }));
    expect(screen.queryByRole('header', { name: 'Category' })).toBeNull();
    // Pets is outside the quick set, and still shows, chosen.
    const tile = await screen.findByRole('button', { name: /^Pets/ });
    expect(tile.props.accessibilityState.selected).toBe(true);

    await fireEvent.press(key('5'));
    await fireEvent.press(key('0'));
    await fireEvent.press(key('Save'));
    expect(await screen.findByText(/^Spent ₹50 on Pets/)).toBeOnTheScreen();
    const rows = (await services.transactionQuery.list({})).rows;
    const pets = (await services.categories.list()).find((c) => c.name === 'Pets');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.categoryId).toBe(pets?.id);
  });

  it('marks the current category as selected in the list', async () => {
    await renderApp(await realServices());
    await fireEvent.press(fab());
    await screen.findByText('Cash');
    await fireEvent.press(screen.getByRole('button', { name: /^Food & Groceries/ }));
    await fireEvent.press(key(ALL_TILE));
    await screen.findByRole('header', { name: 'Category' });
    expect(screen.getByRole('radio', { name: 'Food & Groceries, Must-pay' }).props.accessibilityState.checked).toBe(true);
  });
});

describe('category picker: focus and load errors', () => {
  it('moves screen-reader focus back to the All tile when the picker closes, and again from the create sheet', async () => {
    await renderApp(await realServices());
    await openPicker();
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    const focusedLabels = () =>
      send.mock.calls
        .filter(([, event]) => event === 'focus')
        .map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel);

    send.mockClear();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(focusedLabels()).toContain('All categories, 8 of 8'));

    await fireEvent.press(key(ALL_TILE));
    await fireEvent.press(screen.getByRole('button', { name: '+ Create a new category' }));
    await screen.findByRole('header', { name: 'New category' });
    send.mockClear();
    await fireEvent.press(key('Back to all categories'));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(focusedLabels()).toContain('All categories, 8 of 8'));
  });

  it('shows the shared load-failed line, not a thrown error, when the categories could not be read', async () => {
    const services = await realServices();
    jest.spyOn(services.categories, 'list').mockRejectedValue(new Error('boom'));
    await renderApp(services);
    await fireEvent.press(fab());
    await fireEvent.press(await screen.findByRole('button', { name: ALL_TILE }));
    expect(await screen.findByText(LOAD_FAILED)).toBeOnTheScreen();
  });
});

describe('inline create (G-32, BD-15, BD-53)', () => {
  const openCreate = async (chip?: 'Received') => {
    await openPicker(chip);
    await fireEvent.press(screen.getByRole('button', { name: '+ Create a new category' }));
    await screen.findByRole('header', { name: 'New category' });
  };
  const nameField = () => screen.getByLabelText('Category name');

  it('creates "Pets", chooses it, shows no Undo, and the saved entry holds it', async () => {
    const services = await realServices();
    await renderApp(services);
    await openCreate();
    await fireEvent.changeText(nameField(), 'Pets');
    await fireEvent.press(key('Create Pets'));

    expect(await screen.findByText('Pets created and chosen')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('header', { name: 'New category' })).toBeNull();
    const pets = (await services.categories.list()).find((c) => c.name === 'Pets');
    expect(pets?.kind).toBe('out');
    expect(pets?.essentialDefault).toBe(false);
    expect(services.undo.current()).toBeNull();

    await fireEvent.press(key('9'));
    await fireEvent.press(key('Save'));
    await screen.findByText(/^Spent ₹9 on Pets/);
    const rows = (await services.transactionQuery.list({})).rows;
    expect(rows[0]?.categoryId).toBe(pets?.id);
  });

  it('creates a money-in category when the chip is Received', async () => {
    const services = await realServices();
    await renderApp(services);
    await openCreate('Received');
    expect(screen.getByText(/^For money you receive\./)).toBeOnTheScreen();
    await fireEvent.changeText(nameField(), 'Interest earned');
    await fireEvent.press(key('Create Interest earned'));
    await screen.findByText('Interest earned created and chosen');
    const made = (await services.categories.list()).find((c) => c.name === 'Interest earned');
    expect(made?.kind).toBe('in');
  });

  describe('icon grid width', () => {
    const original = Dimensions.get('window');
    afterEach(() => Dimensions.set({ window: original }));

    // FX-23: six tiles across are under 48 dp at 320 dp, so the grid takes fewer columns there.
    it.each([
      [320, [4, 4, 4]],
      [360, [6, 6]],
    ])('at %s dp wide the rows hold %j tiles', async (width, expected) => {
      Dimensions.set({ window: { ...original, width, fontScale: 1 } });
      await renderApp(await realServices());
      await openCreate();
      const rows = screen.getAllByTestId('icon-row');
      expect(rows.map((row) => within(row).getAllByRole('radio').length)).toEqual(expected);
    });
  });

  it('takes the icon the person picks', async () => {
    const services = await realServices();
    await renderApp(services);
    await openCreate();
    await fireEvent.press(screen.getByRole('radio', { name: 'Icon: transport' }));
    await fireEvent.changeText(nameField(), 'Cab');
    await fireEvent.press(key('Create Cab'));
    await screen.findByText('Cab created and chosen');
    expect((await services.categories.list()).find((c) => c.name === 'Cab')?.icon).toBe('transport');
  });

  it('starts the name from what was typed in search', async () => {
    await renderApp(await realServices(['Pets']));
    await openPicker();
    await fireEvent.changeText(screen.getByLabelText(SEARCH), 'Gym');
    await fireEvent.press(screen.getByRole('button', { name: '+ Create a new category' }));
    await screen.findByRole('header', { name: 'New category' });
    expect(nameField().props.value).toBe('Gym');
    expect(key('Create Gym')).toBeOnTheScreen();
  });

  it('says what is missing: Type a name first, disabled', async () => {
    await renderApp(await realServices());
    await openCreate();
    const button = key('Type a name first');
    expect(button).toBeDisabled();
    await fireEvent.changeText(nameField(), '   ');
    expect(key('Type a name first')).toBeDisabled();
  });

  it('shows the clash line and disables Save for a name already used, in any case', async () => {
    const services = await realServices();
    const spy = jest.spyOn(services.categories, 'create');
    await renderApp(services);
    await openCreate();
    await fireEvent.changeText(nameField(), 'eating OUT');
    expect(key('That name is taken')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('You already have a category with that name — pick another.');
    // A system name is taken too (the unique index covers every row).
    await fireEvent.changeText(nameField(), 'Not recorded');
    expect(key('That name is taken')).toBeDisabled();
    await fireEvent.press(key('That name is taken'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows the service refusal inline and keeps the sheet open', async () => {
    const services = await realServices();
    jest.spyOn(services.categories, 'create').mockResolvedValue(err(validationError('name', 'category_name_length')));
    await renderApp(services);
    await openCreate();
    await fireEvent.changeText(nameField(), 'Pets');
    await fireEvent.press(key('Create Pets'));
    expect(await screen.findByText(ERROR_MESSAGES.category_name_length!)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'New category' })).toBeOnTheScreen();
  });

  it('shows an inline message, and does not throw, when the write fails', async () => {
    const services = await realServices();
    jest.spyOn(services.categories, 'create').mockRejectedValue(new Error('disk full at /secret/path'));
    await renderApp(services);
    await openCreate();
    await fireEvent.changeText(nameField(), 'Pets');
    await fireEvent.press(key('Create Pets'));
    expect(await screen.findByText(ERROR_MESSAGES.write_failed!)).toBeOnTheScreen();
    expect(screen.queryByText(/secret/)).toBeNull();
    expect(screen.getByRole('header', { name: 'New category' })).toBeOnTheScreen();
  });

  it('returns to the picker with Back to all categories, creating nothing', async () => {
    const services = await realServices();
    await renderApp(services);
    await openCreate();
    await fireEvent.changeText(nameField(), 'Pets');
    await fireEvent.press(key('Back to all categories'));
    expect(await screen.findByRole('header', { name: 'Category' })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'New category' })).toBeNull();
    expect((await services.categories.list()).some((c) => c.name === 'Pets')).toBe(false);
  });
});
