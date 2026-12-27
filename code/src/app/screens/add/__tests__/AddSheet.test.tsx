/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, PixelRatio, StyleSheet } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { validationError } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import { err, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { RootNavigator } from '../../../navigation/RootNavigator';
import { ServicesProvider, usePrewarm, useServices, type Prewarm } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

async function realServices(accountNames: string[] = ['Cash']): Promise<AppServices> {
  const services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('add-sheet'),
    }),
  );
  for (const name of accountNames) {
    unwrap(await services.accounts.create({ name, subtype: name === 'Cash' ? 'cash' : 'bank', openingBalance: paise(100000) }));
  }
  return services;
}

let seen: AppServices;
let seenPrewarm: Prewarm;
function Probe() {
  seen = useServices();
  seenPrewarm = usePrewarm();
  return null;
}

async function renderApp(services: AppServices) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Probe />
        <RootNavigator />
      </ServicesProvider>
    </ThemeProvider>,
  );
}

const key = (name: string) => screen.getByRole('button', { name });
const type = async (...keys: string[]) => {
  for (const k of keys) await fireEvent.press(key(k));
};
const fab = () => screen.getByRole('button', { name: 'Add a transaction' });
/** The sheet title bar's "Close" button (the backdrop is the first "Close"). */
const closeButton = () => screen.getAllByRole('button', { name: 'Close' }).at(-1)!;

/** Opens the sheet from the FAB and waits until the pre-warmed default account is on screen. */
async function openSheet(account = 'Cash') {
  await fireEvent.press(fab());
  await screen.findByText(account);
}

const FOOD = /^Food & Groceries/;

async function allRows(services: AppServices) {
  return (await services.transactionQuery.list({})).rows;
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('add sheet (S-02, T-71)', () => {
  it('records a Spent entry with three presses after the amount and shows the Undo toast', async () => {
    const services = await realServices();
    await renderApp(services);
    await openSheet();
    expect(screen.getByRole('header', { name: 'Record something' })).toBeOnTheScreen();

    await type('3', '4', '0'); // the amount
    await fireEvent.press(screen.getByRole('button', { name: FOOD })); // press 1: the category
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeEnabled();
    await fireEvent.press(save); // press 2: Save

    expect(await screen.findByText('Spent ₹340 on Food & Groceries')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull();

    const rows = await allRows(services);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe('out');
    expect(rows[0]?.amount).toBe(paise(34000));
    const food = (await services.categories.list()).find((c) => c.name === 'Food & Groceries');
    expect(rows[0]?.categoryId).toBe(food?.id);
  });

  it('removes the row when Undo on the toast is pressed', async () => {
    const services = await realServices();
    await renderApp(services);
    await openSheet();
    await type('5', '0');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Spent ₹50 on Food & Groceries');
    expect(await allRows(services)).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await allRows(services)).toHaveLength(0));
  });

  it('evaluates a sum with the calculator keys: 340+120x2= shows 580', async () => {
    await renderApp(await realServices());
    await openSheet();
    await type('3', '4', '0', 'Plus', '1', '2', '0', 'Times', '2', 'Equals');
    expect(screen.getByText('₹580')).toBeOnTheScreen();
  });

  it('shows the amount as typed, keeping a trailing dot (FX-30 a)', async () => {
    await renderApp(await realServices());
    await openSheet();
    await type('3', '4', 'Decimal point');
    expect(screen.getByText('₹34.')).toBeOnTheScreen();
  });

  it('disables Save with "Enter an amount" at zero and names the next reason as the entry grows', async () => {
    await renderApp(await realServices());
    await openSheet();
    expect(screen.getByRole('button', { name: 'Save, enter an amount' })).toBeDisabled();
    expect(screen.getByText('Enter an amount')).toBeOnTheScreen();

    await type('3');
    expect(screen.getByRole('button', { name: 'Save, choose a category' })).toBeDisabled();
    expect(screen.getByText('Choose a category')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows the calculator notices and blocks Save on a sum below zero', async () => {
    await renderApp(await realServices());
    await openSheet();
    await type('5', 'Divide', '0', 'Equals');
    expect(screen.getByText("Can't divide by 0. That step was skipped.")).toBeOnTheScreen();

    await type('Clear amount', '5', 'Minus', '8', 'Equals');
    expect(screen.getByText('Result is below zero. Change the sum to save it.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save, see the message above' })).toBeDisabled();
  });

  it('switches to Received, and Moved shows From and To rows with no category grid', async () => {
    await renderApp(await realServices());
    await openSheet();
    await type('3');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    expect(screen.getByRole('radio', { name: 'Received', checked: true })).toBeOnTheScreen();
    expect(screen.getByText('Into')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: FOOD })).toBeNull(); // T-77: the category is dropped
    expect(screen.getByRole('button', { name: 'Save, choose a category' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    expect(screen.getByText('From')).toBeOnTheScreen();
    expect(screen.getByText('To')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Category')).toBeNull();
  });

  it('uses the last used account of the chip as the default (BD-41), after a write through the services', async () => {
    const services = await realServices(['Cash', 'Bank']);
    await renderApp(services);
    // Cash is first, so it is the default until an entry is recorded from Bank.
    await openSheet('Cash');
    await fireEvent.press(closeButton());
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull());

    const bank = (await services.accounts.listActive()).find((a) => a.name === 'Bank')!;
    const food = (await services.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    await act(async () => {
      unwrap(
        await seen.transactions.record({ chip: 'Spent', amount: paise(1000), date: '2026-08-16', accountId: bank.id, categoryId: food.id }),
      );
    });

    await fireEvent.press(fab());
    expect(await screen.findByLabelText('Paid from, Bank')).toBeOnTheScreen();
  });

  it('asks before discarding typed digits: Keep editing returns, Discard closes', async () => {
    await renderApp(await realServices());
    await openSheet();
    await type('3');
    await fireEvent.press(closeButton());
    expect(await screen.findByRole('header', { name: 'Discard this entry?' })).toBeOnTheScreen();
    expect(screen.getByText('What you typed has not been saved.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: /^Keep editing/ }));
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Discard this entry?' })).toBeNull());
    expect(screen.getByRole('header', { name: 'Record something' })).toBeOnTheScreen();
    expect(screen.getByText('₹3')).toBeOnTheScreen();

    await fireEvent.press(closeButton());
    await fireEvent.press(await screen.findByRole('button', { name: /^Discard/ }));
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull());
    expect(screen.queryByRole('header', { name: 'Discard this entry?' })).toBeNull();
  });

  it('closes an empty sheet without a dialog, and a typed 0 counts as empty', async () => {
    await renderApp(await realServices());
    await openSheet();
    await type('0');
    await fireEvent.press(closeButton());
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull());
    expect(screen.queryByRole('header', { name: 'Discard this entry?' })).toBeNull();
  });

  it('asks before discarding a typed payee', async () => {
    await renderApp(await realServices());
    await openSheet();
    await fireEvent.press(screen.getByRole('button', { name: /^More: payee, note/ }));
    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Sharma Store');
    await fireEvent.press(closeButton());
    expect(await screen.findByRole('header', { name: 'Discard this entry?' })).toBeOnTheScreen();
  });

  it('lays the When row out in one line at normal text size', async () => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1); // the Jest mock of RN reports 2
    await renderApp(await realServices());
    await openSheet();
    await fireEvent.press(screen.getByRole('button', { name: /^More: payee, note/ }));
    expect(StyleSheet.flatten(screen.getByTestId('when-row').props.style).flexDirection).toBe('row');
  });

  it('stacks the When row and shows the whole date at 200 % text (doc 19 §2)', async () => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2);
    await renderApp(await realServices());
    await openSheet();
    await fireEvent.press(screen.getByRole('button', { name: /^More: payee, note/ }));
    expect(StyleSheet.flatten(screen.getByTestId('when-row').props.style).flexDirection).toBe('column');
    const date = screen.getByText('Today');
    expect(date.props.numberOfLines).toBeUndefined();
    expect(screen.getByRole('button', { name: /^Date, Today/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Time, / })).toBeOnTheScreen();
  });

  it('opens with no service call: every read came from the pre-warm cache', async () => {
    const services = await realServices();
    await renderApp(services);
    // Let the start-up pre-warm finish before counting.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    // `undo.clear` is the sheet shell's own call (FX-03), so the undo service is not counted.
    const spies = (['transactions', 'transactionQuery', 'accounts', 'categories', 'preferences', 'payees'] as const).flatMap((name) =>
      Object.keys(services[name]).map((method) => jest.spyOn(services[name] as unknown as Record<string, () => unknown>, method)),
    );
    expect(spies.length).toBeGreaterThan(20);

    await fireEvent.press(fab());
    await screen.findByText('Cash');
    await screen.findByRole('button', { name: FOOD });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('puts the sheet back intact with an alert when the service refuses the save', async () => {
    const services = await realServices();
    const refusing: AppServices = {
      ...services,
      transactions: { ...services.transactions, record: async () => err(validationError('amount', 'amount_positive')) },
    };
    await renderApp(refusing);
    await openSheet();
    await type('3', '4', '0');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Enter an amount')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Record something' })).toBeOnTheScreen();
    expect(screen.getByText('₹340')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: FOOD }).props.accessibilityState.selected).toBe(true);
  });

  it('opens the "Add an account first" sheet when Save is pressed with no account, and writes nothing', async () => {
    const services = await realServices([]);
    await renderApp(services);
    await fireEvent.press(fab());
    expect(await screen.findByLabelText('Paid from, Add an account')).toBeOnTheScreen();
    await type('3');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('header', { name: 'Add an account first' })).toBeOnTheScreen();
    expect(await allRows(services)).toHaveLength(0);
  });
});

/** A promise that the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = (ms = 50) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

describe('add sheet: a failed or slow save (review item 1)', () => {
  it('keeps the entry and shows the write_failed message when record() throws', async () => {
    const services = await realServices();
    const throwing: AppServices = {
      ...services,
      transactions: { ...services.transactions, record: () => Promise.reject(new Error('disk gone')) },
    };
    await renderApp(throwing);
    await openSheet();
    await type('3', '4', '0');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('This could not be saved. Nothing was changed')).toBeOnTheScreen();
    expect(screen.queryByText(/disk gone/)).toBeNull();
    expect(screen.getByRole('header', { name: 'Record something' })).toBeOnTheScreen();
    expect(screen.getByText('₹340')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: FOOD }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(); // and it can be tried again
  });

  it('ignores the add button while a save is in flight, so a failed entry is not replaced', async () => {
    const services = await realServices();
    const slow = deferred<Awaited<ReturnType<AppServices['transactions']['record']>>>();
    const pending: AppServices = { ...services, transactions: { ...services.transactions, record: () => slow.promise } };
    await renderApp(pending);
    await openSheet();
    await type('3', '4', '0');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull());

    await fireEvent.press(fab()); // the sheet is closed and the button shows, but a save is in flight
    expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull();

    await act(async () => slow.resolve(err(validationError('amount', 'amount_positive'))));
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByText('₹340')).toBeOnTheScreen(); // the failed entry, not a fresh one
  });
});

describe('add sheet: the pre-warm cache (review items 2 and 3)', () => {
  it('reapplies the defaults, keeping what was typed, when the sheet opened before the first read finished', async () => {
    const services = await realServices();
    const gate = deferred<void>();
    const slow: AppServices = {
      ...services,
      accounts: {
        ...services.accounts,
        listActive: async () => {
          await gate.promise;
          return services.accounts.listActive();
        },
      },
    };
    await renderApp(slow);
    await fireEvent.press(fab());
    expect(await screen.findByLabelText('Paid from, Add an account')).toBeOnTheScreen();
    await type('3', '4', '0');

    await act(async () => gate.resolve());
    expect(await screen.findByLabelText('Paid from, Cash')).toBeOnTheScreen();
    expect(screen.getByText('₹340')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Spent ₹340 on Food & Groceries')).toBeOnTheScreen();
  });

  it('shows an inline error when the read failed, and reads again on the next open', async () => {
    const services = await realServices();
    let failing = true;
    const flaky: AppServices = {
      ...services,
      categories: {
        ...services.categories,
        list: () => (failing ? Promise.reject(new Error('disk gone')) : services.categories.list()),
      },
    };
    await renderApp(flaky);
    await settle();
    expect(seenPrewarm.error).toBe(true);
    expect(seenPrewarm.loaded).toBe(false);

    await fireEvent.press(fab()); // opening retries; it fails again
    expect(within(await screen.findByRole('alert')).getByText(/could not be loaded/)).toBeOnTheScreen();
    await settle();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    await fireEvent.press(closeButton());
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull());

    failing = false;
    await fireEvent.press(fab()); // the next open retries and now succeeds
    expect(await screen.findByLabelText('Paid from, Cash')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(seenPrewarm.loaded).toBe(true);
    expect(seenPrewarm.error).toBe(false);
    expect(screen.getByRole('button', { name: FOOD })).toBeOnTheScreen();
  });

  it('reads only what a Spent entry changed, and keeps the other cache parts as the same references', async () => {
    const services = await realServices(['Cash', 'Bank']);
    await renderApp(services);
    await settle();
    const before = seenPrewarm;
    const bank = (await services.accounts.listActive()).find((a) => a.name === 'Bank')!;
    const food = (await services.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    const calls = {
      listActive: jest.spyOn(services.accounts, 'listActive'),
      categories: jest.spyOn(services.categories, 'list'),
      quick: jest.spyOn(services.transactionQuery, 'quickCategories'),
      defaults: jest.spyOn(services.transactionQuery, 'defaultAccount'),
      payees: jest.spyOn(services.payees, 'recent'),
    };
    await act(async () => {
      unwrap(await seen.transactions.record({ chip: 'Spent', amount: paise(1000), date: '2026-08-16', accountId: bank.id, categoryId: food.id }));
    });
    await settle();

    // Two reads after a Spent entry (the whole cache was eight before): the "out" grid and the Spent default.
    expect(calls.quick.mock.calls).toEqual([['out']]);
    expect(calls.defaults.mock.calls).toEqual([['Spent']]);
    expect(calls.listActive).not.toHaveBeenCalled();
    expect(calls.categories).not.toHaveBeenCalled();
    expect(calls.payees).not.toHaveBeenCalled();
    expect(seenPrewarm.defaultAccountId.Spent).toBe(bank.id);
    expect(seenPrewarm.accounts).toBe(before.accounts);
    expect(seenPrewarm.categories).toBe(before.categories);
    expect(seenPrewarm.quick.in).toBe(before.quick.in);
    expect(seenPrewarm.recentPayees).toBe(before.recentPayees);
  });
});

describe('add sheet: one sheet, reset on open (review item 4)', () => {
  it('shows a fresh empty entry on the second open and makes no service call', async () => {
    const services = await realServices();
    await renderApp(services);
    await openSheet();
    await type('3', '4', '0');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await fireEvent.press(closeButton());
    await fireEvent.press(await screen.findByRole('button', { name: /^Discard/ }));
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull());
    await settle();

    const spies = (['transactions', 'transactionQuery', 'accounts', 'categories', 'preferences', 'payees'] as const).flatMap((name) =>
      Object.keys(services[name]).map((method) => jest.spyOn(services[name] as unknown as Record<string, () => unknown>, method)),
    );
    await fireEvent.press(fab());
    expect(await screen.findByRole('button', { name: 'Save, enter an amount' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Amount ₹0')).toBeOnTheScreen(); // the sheet's own amount: Home under it shows ₹0 too
    expect(screen.getByRole('button', { name: FOOD }).props.accessibilityState.selected).toBe(false);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('add sheet: a Moved entry preselects "To"', () => {
  it('shows another account than "From" in "To"', async () => {
    await renderApp(await realServices(['Cash', 'Bank']));
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    expect(screen.getByRole('button', { name: 'From, Cash' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'To, Bank' })).toBeOnTheScreen();
  });

  it('says "Add an account" in "To" only when there is no other account', async () => {
    await renderApp(await realServices(['Cash']));
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    expect(screen.getByRole('button', { name: 'To, Add an account' })).toBeOnTheScreen();
  });
});

describe('add sheet: every control that is drawn does something (review item 5)', () => {
  it('draws the account rows as buttons that open the picker (Task 32) and the All categories tile (Task 29)', async () => {
    await renderApp(await realServices());
    await openSheet();
    expect(screen.getByRole('button', { name: 'Paid from, Cash' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'All categories, 8 of 8' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Food & Groceries, 1 of 8' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    expect(screen.getByRole('button', { name: /^From,/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^To,/ })).toBeOnTheScreen();
  });
});

describe('add sheet: Save is aria-disabled and explains itself when pressed (review item 6)', () => {
  it('shows the error line and moves focus to the category grid when Save is pressed with no category', async () => {
    await renderApp(await realServices());
    await openSheet();
    await type('3');
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    send.mockClear();

    const save = screen.getByRole('button', { name: 'Save, choose a category' });
    expect(save.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(save);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Choose a category so this can appear in your reports')).toBeOnTheScreen();
    const focused = send.mock.calls
      .filter(([, event]) => event === 'focus')
      .map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel);
    expect(focused).toContain('Food & Groceries, 1 of 8');

    await fireEvent.press(screen.getByRole('button', { name: FOOD })); // choosing a category clears the line
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('records nothing and says nothing for a zero amount', async () => {
    const services = await realServices();
    await renderApp(services);
    await openSheet();
    await fireEvent.press(screen.getByRole('button', { name: 'Save, enter an amount' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await allRows(services)).toHaveLength(0);
  });
});

describe('add sheet: Outside as a Moved source and a typed label (P1-34, BD-56, T-29)', () => {
  const picker = () => within(screen.getByLabelText('Account'));
  const outsideRow = () => picker().queryByRole('radio', { name: /^Somewhere else \(not tracked\)/ });
  const closePicker = () => fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
  const openField = async (field: RegExp) => {
    await fireEvent.press(screen.getByRole('button', { name: field }));
    await screen.findByLabelText('Account');
  };
  const pick = async (field: RegExp, name: RegExp) => {
    await openField(field);
    await fireEvent.press(picker().getByRole('radio', { name }));
  };
  const OUTSIDE = /^Somewhere else/;

  /** Moved ₹500, From "Somewhere else", To Bank. */
  async function movedFromOutside() {
    const services = await realServices(['Cash', 'Bank']);
    await renderApp(services);
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    await type('5', '0', '0');
    await pick(/^From,/, OUTSIDE);
    await pick(/^To,/, /^Bank,/);
    return services;
  }

  const openLabel = async (current = 'Give it a label') => {
    await fireEvent.press(screen.getByRole('button', { name: `What for, ${current}` }));
    await screen.findByRole('header', { name: 'What is it for?' });
  };
  const labelInput = () => screen.getByLabelText('Your own label');
  const useLabel = () => screen.getByRole('button', { name: 'Use this label' });

  async function saveAndRead(services: AppServices) {
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Moved ₹500 from Somewhere else (not tracked) to Bank');
    const rows = await allRows(services);
    expect(rows).toHaveLength(1);
    return rows[0]!;
  }

  it('stores a move from Outside with its preset label', async () => {
    const services = await movedFromOutside();
    await openLabel();
    await fireEvent.press(screen.getByRole('radio', { name: 'Mutual fund' }));
    expect(await saveAndRead(services)).toMatchObject({ kind: 'move', fromAccountId: 'outside', outsideLabel: 'Mutual fund' });
  });

  it('takes a typed label, cut to 40 characters, and shows it in the field again on reopen', async () => {
    const services = await movedFromOutside();
    await openLabel();
    expect(labelInput().props.placeholder).toBe('Or type one, e.g. Gold scheme');
    expect(labelInput().props.maxLength).toBe(40);
    await fireEvent.changeText(labelInput(), 'g'.repeat(41));
    await fireEvent.press(useLabel());
    expect(screen.queryByRole('header', { name: 'What is it for?' })).toBeNull();
    await openLabel('g'.repeat(40));
    expect(labelInput().props.value).toBe('g'.repeat(40));
    await closePicker();
    expect((await saveAndRead(services)).outsideLabel).toBe('g'.repeat(40));
  });

  it('keeps "Use this label" disabled while the text is blank, and stores no label', async () => {
    const services = await movedFromOutside();
    await openLabel();
    expect(useLabel()).toBeDisabled();
    await fireEvent.changeText(labelInput(), '   ');
    expect(useLabel()).toBeDisabled();
    await fireEvent.press(useLabel());
    expect(screen.getByRole('header', { name: 'What is it for?' })).toBeOnTheScreen();
    await closePicker();
    expect((await saveAndRead(services)).outsideLabel).toBeNull();
  });

  it('leaves the typed field empty when the label is a preset', async () => {
    await movedFromOutside();
    await openLabel();
    await fireEvent.press(screen.getByRole('radio', { name: 'Mutual fund' }));
    await openLabel('Mutual fund');
    expect(labelInput().props.value).toBe('');
  });

  it('never offers Outside on both sides, or to Received', async () => {
    await movedFromOutside();
    await openField(/^To,/); // From is Outside
    expect(outsideRow()).toBeNull();
    await closePicker();
    await pick(/^From,/, /^Cash,/);
    expect(screen.queryByRole('button', { name: /^What for/ })).toBeNull();
    await pick(/^To,/, OUTSIDE); // now To is Outside
    await openField(/^From,/);
    expect(outsideRow()).toBeNull();
    await closePicker();
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    await openField(/^Into,/);
    expect(outsideRow()).toBeNull();
  });
});
