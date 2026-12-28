/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId } from '../../../../domain/entities';
import { ERROR_MESSAGES } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02Bills } from '../../../../testfixtures/d02bills';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { LimitsScreen } from '../LimitsScreen';

jest.setTimeout(120000);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const INTRO = 'Set a limit and the app will show pace from day 5 onward. It never blocks a transaction.';
const EMPTY = 'Set a limit on a category you’d like to watch.';
const FAILED = 'This could not be loaded. Try again.';
const warning = (typical: string) => `This is below your typical ${typical}, so it will show as ahead of pace most months.`;

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(async () => {
  jest.restoreAllMocks();
  while (opened.length > 0) await opened.pop()!.close();
});

interface World {
  services: AppServices;
  bank: AccountId;
  clock: ReturnType<typeof testClock>;
  id: (name: string) => CategoryId;
}

/** A bank account and the seeded categories, at 16 Aug 2026. */
async function world(): Promise<World> {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const clock = testClock('2026-04-01T12:00:00+05:30');
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('limits') }));
  const bank = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
  clock.set(ANCHOR_TIMESTAMP);
  const categories = await services.categories.list({ kind: 'out' });
  return { services, bank, clock, id: (name) => categories.find((c) => c.name === name)!.id };
}

const spend = (w: World, category: string, rupees: number, date: string) =>
  w.services.transactions
    .record({ chip: 'Spent', amount: paise(rupees * 100), date, accountId: w.bank, categoryId: w.id(category) })
    .then(unwrap);

/** Ten entries make a month qualify (doc 07 §2). Health spends ₹4,200 in each, so its typical is ₹4,200. */
async function typicalWorld(months: readonly string[]) {
  const w = await world();
  for (const month of months) {
    await spend(w, 'Health', 4200, `${month}-01`);
    for (let day = 2; day <= 10; day += 1) await spend(w, 'Transport', 10, `${month}-${String(day).padStart(2, '0')}`);
  }
  return w;
}

const setLimit = (w: World, category: string, rupees: number) =>
  w.services.limits.set(w.id(category), paise(rupees * 100)).then(unwrap);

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

async function renderScreen(services: AppServices, navigation = nav()) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <LimitsScreen navigation={navigation as never} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return navigation;
}

/** Sheets move focus on a zero timeout. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
/** From now on, the labels of the nodes that screen-reader focus is sent to. */
function focusSpy() {
  const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  send.mockClear();
  return () =>
    send.mock.calls
      .filter(([, event]) => event === 'focus')
      .map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel);
}

const row = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => {
  await fireEvent.press(await row(name));
  await flush();
};
const radio = (name: string | RegExp) => screen.findByRole('radio', { name });
const radioLabels = () => screen.getAllByRole('radio').map((r) => String(r.props.accessibilityLabel));
/** The rows of "Without a limit", by category name. */
const withoutNames = () =>
  screen
    .getAllByRole('button')
    .map((b) => String(b.props.accessibilityLabel))
    .filter((l) => l.endsWith(', Set'))
    .map((l) => l.split(',')[0]);

async function openCustom(category: string) {
  await press(new RegExp(`^${category},`));
  await press(/^Enter a custom amount/);
  return screen.getByLabelText('Amount');
}

describe('LimitsScreen (S-25)', () => {
  it('shows the intro, the empty line and every eligible category when there is no limit', async () => {
    const w = await world();
    await renderScreen(w.services);
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    expect(screen.getByText(INTRO)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Without a limit' })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Your limits' })).toBeNull();
    expect(screen.queryByText(/on track$/)).toBeNull();
  });

  it('P1-15: offers Must-pay after Flexible and never a repeating category', async () => {
    const w = await world();
    await renderScreen(w.services);
    await screen.findByText(EMPTY);
    const names = withoutNames();
    expect(names).not.toContain('Home & Rent');
    expect(names).toContain('Food & Groceries');
    for (const flexible of ['Eating Out', 'Shopping', 'Transport']) {
      expect(names.indexOf(flexible)).toBeGreaterThanOrEqual(0);
      expect(names.indexOf(flexible)).toBeLessThan(names.indexOf('Food & Groceries'));
    }
    expect(names.indexOf('Food & Groceries')).toBeLessThan(names.indexOf('Health'));
  });

  it('counts the limits on track and words an over one', async () => {
    const w = await world();
    await spend(w, 'Transport', 6000, '2026-08-05');
    await setLimit(w, 'Transport', 5000);
    for (const name of ['Entertainment', 'Other', 'Health', 'Food & Groceries']) await setLimit(w, name, 1000);
    await renderScreen(w.services);
    expect(await screen.findByText('4 of 5 limits on track')).toBeOnTheScreen();
    await row('Transport, ₹6,000 spent · ₹1,000 over, ₹5,000');
    await row('Health, ₹0 spent · ₹1,000 left, ₹1,000');
    expect(screen.getByRole('header', { name: 'Your limits' })).toBeOnTheScreen();
    expect(screen.queryByText(EMPTY)).toBeNull();
    expect(withoutNames()).not.toContain('Transport');
  });

  it('says "1 of 1 limit on track"', async () => {
    const w = await world();
    await setLimit(w, 'Health', 1000);
    await renderScreen(w.services);
    expect(await screen.findByText('1 of 1 limit on track')).toBeOnTheScreen();
  });

  it('shows the typical of a category when there is one, and none before three qualifying months', async () => {
    const two = await typicalWorld(['2026-06', '2026-07']);
    await renderScreen(two.services);
    await row('Health, Set');
    expect(screen.queryByText(/^Typical /)).toBeNull();
  });

  it('shows "Typical ₹X" with three qualifying months', async () => {
    const w = await typicalWorld(['2026-05', '2026-06', '2026-07']);
    await renderScreen(w.services);
    await row('Health, Typical ₹4,200, Set');
  });

  it('opens Regular bills from its button', async () => {
    const w = await world();
    const navigation = await renderScreen(w.services);
    await press('Regular bills');
    expect(navigation.navigate).toHaveBeenLastCalledWith('Commitments');
  });

  it('shows the skeleton only when the read is slow', async () => {
    const w = await world();
    jest.spyOn(w.services.limits, 'overview').mockReturnValue(new Promise(() => {}));
    await renderScreen(w.services);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(await screen.findByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });

  it('shows Error with Retry, then the list', async () => {
    const w = await world();
    jest.spyOn(w.services.limits, 'overview').mockRejectedValueOnce(new Error('read'));
    await renderScreen(w.services);
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(EMPTY)).toBeNull();
    await press('Retry');
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
  });

  it('reads again on focus after a write made elsewhere', async () => {
    const w = await world();
    const navigation = await renderScreen(w.services);
    await screen.findByText(EMPTY);
    await setLimit(w, 'Health', 1000);
    await act(async () => navigation.focus());
    await row('Health, ₹0 spent · ₹1,000 left, ₹1,000');
  });
});

describe('LimitSheet (S-26)', () => {
  it('G-47: under three qualifying months offers ₹5,000, ₹10,000 and a custom amount only', async () => {
    const w = await typicalWorld(['2026-06', '2026-07']);
    await renderScreen(w.services);
    await press('Health, Set');
    expect(screen.getByRole('header', { name: 'Health limit' })).toBeOnTheScreen();
    expect(await screen.findByText('Pick a monthly amount.')).toBeOnTheScreen();
    expect(radioLabels()).toEqual(['₹5,000', '₹10,000']);
    expect(screen.getByRole('button', { name: 'Enter a custom amount' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Remove this limit' })).toBeNull();
  });

  it('offers the typical and 1.2 × typical on D-02B, with the current limit marked', async () => {
    const loaded = await loadDataset(buildD02Bills());
    opened.push(loaded.db);
    await renderScreen(loaded.services);
    expect(await screen.findByText('2 of 2 limits on track')).toBeOnTheScreen();
    await row('Eating Out, ₹2,209 spent · ₹3,791 left, ₹6,000');
    await press('Shopping, ₹930 spent · ₹9,070 left, ₹10,000');
    // The months before August: the median of Feb to Jul is ₹7,327; 1.2 × that, to the nearest ₹500, is ₹9,000.
    expect(
      await screen.findByText(
        'A typical month is ₹7,327. Setting a limit below that will show you as ahead of pace most months.',
      ),
    ).toBeOnTheScreen();
    expect(radioLabels()).toEqual(['₹7,327, Your typical month', '₹9,000', '₹5,000', '₹10,000']);
    expect(await radio('₹10,000')).toBeChecked();
    expect(await radio('₹9,000')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Remove this limit' })).toBeOnTheScreen();
  });

  it('sets the picked amount, says so, and lists the limit', async () => {
    const w = await world();
    await renderScreen(w.services);
    await press('Health, Set');
    await fireEvent.press(await radio('₹5,000'));
    expect(await screen.findByText('Health limit set to ₹5,000')).toBeOnTheScreen();
    await row('Health, ₹0 spent · ₹5,000 left, ₹5,000');
    expect(screen.queryByRole('header', { name: 'Health limit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect((await w.services.limits.sheet(w.id('Health'))).current).toBe(500000);
  });

  it('shows a custom current amount and prefills the field with it', async () => {
    const w = await world();
    await setLimit(w, 'Health', 3200);
    await renderScreen(w.services);
    await press(/^Health,/);
    await press('Enter a custom amount, Current: ₹3,200');
    expect(screen.getByText('Type any monthly amount.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Amount')).toHaveProp('value', '3200');
    expect(screen.getByLabelText('Amount')).toHaveProp('keyboardType', 'decimal-pad');
  });

  it('warns about a custom amount below typical, and still saves it', async () => {
    const w = await typicalWorld(['2026-05', '2026-06', '2026-07']);
    await renderScreen(w.services);
    const field = await openCustom('Health');
    expect(screen.queryByText(/below your typical/)).toBeNull();
    await fireEvent.changeText(field, '4,200');
    expect(screen.queryByText(/below your typical/)).toBeNull();
    await fireEvent.changeText(field, '3000');
    expect(screen.getByText(warning('₹4,200'))).toBeOnTheScreen();
    await press('Save');
    expect(await screen.findByText('Health limit set to ₹3,000')).toBeOnTheScreen();
    await row('Health, ₹0 spent · ₹3,000 left, ₹3,000');
  });

  it('gives no warning without a typical', async () => {
    const w = await world();
    await renderScreen(w.services);
    await fireEvent.changeText(await openCustom('Health'), '10');
    expect(screen.queryByText(/below your typical/)).toBeNull();
  });

  it('refuses an empty or zero custom amount under the field', async () => {
    const w = await world();
    const set = jest.spyOn(w.services.limits, 'set');
    await renderScreen(w.services);
    const field = await openCustom('Health');
    await press('Save');
    expect(screen.getByText(ERROR_MESSAGES.amount_positive)).toBeOnTheScreen();
    await fireEvent.changeText(field, '0');
    expect(screen.queryByText(ERROR_MESSAGES.amount_positive)).toBeNull();
    await press('Save');
    expect(screen.getByText(ERROR_MESSAGES.amount_positive)).toBeOnTheScreen();
    expect(set).not.toHaveBeenCalled();
  });

  it('takes no more rupee digits than the keypad does', async () => {
    const w = await world();
    await renderScreen(w.services);
    const field = await openCustom('Health');
    await fireEvent.changeText(field, '999999999');
    await fireEvent.changeText(field, '9999999999');
    expect(field).toHaveProp('value', '999999999');
  });

  it('ignores a third decimal digit, as the keypad does', async () => {
    const w = await world();
    await renderScreen(w.services);
    const field = await openCustom('Health');
    await fireEvent.changeText(field, '10.555');
    expect(field).toHaveProp('value', '10.55');
    await fireEvent.changeText(field, '10.559');
    expect(field).toHaveProp('value', '10.55');
  });

  it('returns focus to the row once it has moved to "Your limits"', async () => {
    const w = await world();
    await renderScreen(w.services);
    await press('Health, Set');
    await radio('₹5,000');
    const focused = focusSpy();
    await fireEvent.press(await radio('₹5,000'));
    await row('Health, ₹0 spent · ₹5,000 left, ₹5,000');
    await flush();
    expect(focused()).toEqual(['Health, ₹0 spent · ₹5,000 left, ₹5,000']);
  });

  it('returns focus to the row once it has moved back to "Without a limit"', async () => {
    const w = await world();
    await setLimit(w, 'Health', 1000);
    await renderScreen(w.services);
    await press(/^Health,/);
    await row('Remove this limit');
    const focused = focusSpy();
    await press('Remove this limit');
    await row('Health, Set');
    await flush();
    expect(focused()).toEqual(['Health, Set']);
  });

  it('returns focus to the opening row when the sheet is closed with no write', async () => {
    const w = await world();
    await renderScreen(w.services);
    await press('Health, Set');
    await radio('₹5,000');
    const focused = focusSpy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    await flush();
    expect(focused()).toEqual(['Health, Set']);
  });

  it('removes the limit', async () => {
    const w = await world();
    await setLimit(w, 'Health', 1000);
    await renderScreen(w.services);
    await press(/^Health,/);
    await press('Remove this limit');
    expect(await screen.findByText('Limit removed')).toBeOnTheScreen();
    await row('Health, Set');
    expect(screen.getByText(EMPTY)).toBeOnTheScreen();
  });

  it('shows the rule message when the category now repeats', async () => {
    const w = await world();
    await renderScreen(w.services);
    await press('Health, Set');
    await radio('₹5,000');
    const health = (await w.services.categories.list({ kind: 'out' })).find((c) => c.name === 'Health')!;
    unwrap(await w.services.categories.update(health.id, { expectedUpdatedAt: health.updatedAt, repeatingDefault: true }));
    await fireEvent.press(await radio('₹5,000'));
    expect(await screen.findByText(ERROR_MESSAGES.limit_on_repeating_category)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Health limit' })).toBeOnTheScreen();
  });

  it('keeps the sheet open with the storage message when a write rejects', async () => {
    const w = await world();
    jest.spyOn(w.services.limits, 'set').mockRejectedValue(new Error('disk'));
    await renderScreen(w.services);
    await press('Health, Set');
    await fireEvent.press(await radio('₹5,000'));
    expect(await screen.findByText(ERROR_MESSAGES.write_failed)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Health limit' })).toBeOnTheScreen();
  });

  it('shows Error with Retry when the sheet cannot be read', async () => {
    const w = await world();
    jest.spyOn(w.services.limits, 'sheet').mockRejectedValueOnce(new Error('read'));
    await renderScreen(w.services);
    await press('Health, Set');
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByRole('radio')).toBeNull();
    await press('Retry');
    expect(await radio('₹5,000')).toBeOnTheScreen();
  });

  it('starts at the options again after it is closed on the custom step', async () => {
    const w = await world();
    await renderScreen(w.services);
    await openCustom('Health');
    // The backdrop and the header button are both "Close".
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Health limit' })).toBeNull());
    await press('Health, Set');
    expect(await radio('₹5,000')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Amount')).toBeNull();
  });
});
