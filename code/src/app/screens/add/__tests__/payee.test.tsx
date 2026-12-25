/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import { type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { RootNavigator } from '../../../navigation/RootNavigator';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// The Phase 1 harness is not under test here.
jest.mock('../../../harness/HarnessScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { HarnessScreen: () => <MockText>Harness screen</MockText> };
});

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

type SeedPayee = { name: string; category: 'Food & Groceries' | 'Transport' | 'Salary'; uses?: number };

/** Real services on node:sqlite with one account and payees made by recorded entries (a payee row exists only that way). */
async function seed(payees: SeedPayee[] = []): Promise<AppServices> {
  const clock = testClock(ANCHOR_TIMESTAMP);
  const services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock,
      newId: seededIdGenerator('payee-field'),
    }),
  );
  const cash = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(1000000) }));
  const cats = await services.categories.list();
  const date = services.clock.today();
  let minute = 0;
  for (const p of payees) {
    for (let i = 0; i < (p.uses ?? 1); i++) {
      // Each use is one minute later, so the order of the recent payees is the order of the list.
      minute += 1;
      clock.set(`2026-08-16T12:${String(minute).padStart(2, '0')}:00+05:30`);
      unwrap(
        await services.transactions.record({
          chip: p.category === 'Salary' ? 'Received' : 'Spent',
          amount: paise(1000),
          date,
          accountId: cash,
          categoryId: cats.find((c) => c.name === p.category)!.id,
          payeeName: p.name,
        }),
      );
    }
  }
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

const key = (name: string) => screen.getByRole('button', { name });
const type = async (...keys: string[]) => {
  for (const k of keys) await fireEvent.press(key(k));
};
const MORE = /^More: payee, note/;
const FOOD = /^Food & Groceries/;
const TRANSPORT = /^Transport/;
const chip = (name: string) => screen.queryByRole('button', { name });

async function openSheet() {
  await fireEvent.press(screen.getByRole('button', { name: 'Add a transaction' }));
  await screen.findByText('Cash');
  // Let the start-up pre-warm finish so the recent payees are loaded.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}
const openMore = () => fireEvent.press(screen.getByRole('button', { name: MORE }));
const isSelected = (re: RegExp) => screen.getByRole('button', { name: re }).props.accessibilityState?.selected === true;

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('payee and note in More (S-05, G-33, T-71)', () => {
  it('keeps More collapsed on open and expands it with the payee and note fields', async () => {
    await renderApp(await seed());
    await openSheet();
    expect(screen.queryByLabelText('Payee')).toBeNull();
    expect(screen.queryByLabelText('Note')).toBeNull();

    await openMore();
    expect(screen.getByLabelText('Payee')).toBeOnTheScreen();
    expect(screen.getByLabelText('Note')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Who did you pay?')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Note (optional)')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Hide payee, note, date and time' })).toBeOnTheScreen();
  });

  it('caps the recent payee chips at six', async () => {
    const names = ['Alpha Store', 'Bravo Cafe', 'Charlie Mart', 'Delta Bus', 'Echo Foods', 'Foxtrot Taxi', 'Golf Kitchen', 'Hotel Inn'];
    await renderApp(await seed(names.map((name) => ({ name, category: 'Food & Groceries' as const }))));
    await openSheet();
    await openMore();
    expect(names.filter((n) => chip(n) !== null)).toHaveLength(6);
  });

  it('leaves out a payee that has no use left', async () => {
    const services = await seed([
      { name: 'Alpha Store', category: 'Food & Groceries' },
      { name: 'Bravo Cafe', category: 'Food & Groceries' },
    ]);
    // Deleting the only entry of a payee leaves its payee with times_used 0.
    const bravo = (await services.payees.recent(6)).find((p) => p.name === 'Bravo Cafe')!;
    const bravoRow = (await services.transactionQuery.list({})).rows.find((r) => r.payeeId === bravo.id)!;
    unwrap(await services.transactions.delete(bravoRow.id, false));
    expect((await services.payees.recent(6)).map((p) => p.name)).toEqual(['Alpha Store']);

    await renderApp(services);
    await openSheet();
    await openMore();
    expect(chip('Alpha Store')).not.toBeNull();
    expect(chip('Bravo Cafe')).toBeNull();
  });

  it('fills the payee and its usual category when a chip is tapped and no category is chosen', async () => {
    await renderApp(await seed([{ name: 'Metro Card', category: 'Transport' }]));
    await openSheet();
    await openMore();

    await fireEvent.press(screen.getByRole('button', { name: 'Metro Card' }));
    expect(screen.getByLabelText('Payee').props.value).toBe('Metro Card');
    expect(isSelected(TRANSPORT)).toBe(true);
    // The recent chips are for an empty field only.
    expect(chip('Metro Card')).toBeNull();
  });

  it('keeps a category that is already chosen when a chip is tapped', async () => {
    await renderApp(await seed([{ name: 'Metro Card', category: 'Transport' }]));
    await openSheet();
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await openMore();

    await fireEvent.press(screen.getByRole('button', { name: 'Metro Card' }));
    expect(isSelected(FOOD)).toBe(true);
  });

  it('fills no category when the usual category is of another kind', async () => {
    await renderApp(await seed([{ name: 'Acme Payroll', category: 'Salary' }]));
    await openSheet(); // Spent
    await openMore();

    await fireEvent.press(screen.getByRole('button', { name: 'Acme Payroll' }));
    expect(screen.getByLabelText('Payee').props.value).toBe('Acme Payroll');
    expect(isSelected(FOOD)).toBe(false);
    expect(isSelected(TRANSPORT)).toBe(false);
  });

  it('fills the usual category when a known name is typed in full, ignoring case', async () => {
    await renderApp(await seed([{ name: 'Metro Card', category: 'Transport' }]));
    await openSheet();
    await openMore();

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'metro card');
    await waitFor(() => expect(isSelected(TRANSPORT)).toBe(true));
  });

  it('fills the usual category of a known payee that is not among the six recent chips', async () => {
    const names = ['Alpha Store', 'Bravo Cafe', 'Charlie Mart', 'Delta Bus', 'Echo Foods', 'Foxtrot Taxi'];
    await renderApp(
      await seed([{ name: 'Old Garage', category: 'Transport' }, ...names.map((name) => ({ name, category: 'Food & Groceries' as const }))]),
    );
    await openSheet();
    await openMore();
    expect(chip('Old Garage')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Old Garage');
    await waitFor(() => expect(isSelected(TRANSPORT)).toBe(true));
  });

  it('fills the usual category of the exact name even when it ranks outside the top six of its prefix', async () => {
    const crowd = 'ABCDEFG'.split('').map((l) => ({ name: `Fresh Mart ${l}`, category: 'Food & Groceries' as const, uses: 3 }));
    await renderApp(await seed([{ name: 'Fresh', category: 'Transport' }, ...crowd]));
    await openSheet();
    await openMore();

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Fresh');
    await waitFor(() => expect(isSelected(TRANSPORT)).toBe(true));
  });

  it('asks the service once for three fast keys, after 200 ms of quiet', async () => {
    const services = await seed([{ name: 'Fresh Mart', category: 'Food & Groceries' }]);
    const suggest = jest.spyOn(services.payees, 'suggest');
    await renderApp(services);
    await openSheet();
    await openMore();

    jest.useFakeTimers();
    try {
      for (const text of ['Fre', 'Fres', 'Fresh']) await fireEvent.changeText(screen.getByLabelText('Payee'), text);
      await act(async () => {
        jest.advanceTimersByTime(199);
      });
      expect(suggest).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(2);
      });
      expect(suggest).toHaveBeenCalledTimes(1);
      expect(suggest).toHaveBeenCalledWith('Fresh', 6);
    } finally {
      jest.useRealTimers();
    }
    expect(await screen.findByRole('button', { name: 'Fresh Mart' })).toBeOnTheScreen();
  });

  it('drops the answer for text that has changed since it was asked', async () => {
    const services = await seed([
      { name: 'Fresh Mart', category: 'Food & Groceries' },
      { name: 'Taxi Stand', category: 'Transport' },
    ]);
    await renderApp(services);
    await openSheet();
    await openMore();

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Fresh');
    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Taxi');
    expect(await screen.findByRole('button', { name: 'Taxi Stand' })).toBeOnTheScreen();
    expect(chip('Fresh Mart')).toBeNull();
  });

  it('keeps one live region for the suggestion count, empty when there is none, and the default text input role', async () => {
    await renderApp(
      await seed([
        { name: 'Fresh Mart', category: 'Food & Groceries' },
        { name: 'Fresh Dairy', category: 'Food & Groceries' },
      ]),
    );
    await openSheet();
    await openMore();

    const count = () => screen.getByTestId('payee-suggestion-count');
    expect(count().props.accessibilityLiveRegion).toBe('polite');
    expect(count().props.children ?? '').toBe('');
    expect(screen.getByLabelText('Payee').props.accessibilityRole).not.toBe('combobox');
    expect(screen.getByLabelText('Payee').props.accessibilityState?.expanded).toBe(false);

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Fre');
    await waitFor(() => expect(count().props.children).toBe('2 suggestions'));
    expect(screen.getByLabelText('Payee').props.accessibilityState?.expanded).toBe(true);

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Zzz');
    await waitFor(() => expect(count().props.children ?? '').toBe(''));
    expect(screen.getAllByTestId('payee-suggestion-count')).toHaveLength(1);
  });

  it('gives no suggestions at two characters and ranked suggestions from three (ND-3)', async () => {
    await renderApp(
      await seed([
        { name: 'Fresh Mart', category: 'Food & Groceries', uses: 3 },
        { name: 'Fresh Dairy', category: 'Food & Groceries', uses: 1 },
        { name: 'Fresh Bakes', category: 'Food & Groceries', uses: 2 },
        { name: 'Zed Taxi', category: 'Transport', uses: 1 },
      ]),
    );
    await openSheet();
    await openMore();

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Fr');
    expect(chip('Fresh Mart')).toBeNull();
    expect(chip('Zed Taxi')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Payee'), 'Fre');
    const mart = await screen.findByRole('button', { name: 'Fresh Mart' });
    expect(chip('Fresh Bakes')).not.toBeNull();
    expect(chip('Fresh Dairy')).not.toBeNull();
    expect(chip('Zed Taxi')).toBeNull();
    // Most used first.
    const labels = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string | undefined);
    expect(labels.indexOf('Fresh Mart')).toBeLessThan(labels.indexOf('Fresh Bakes'));
    expect(labels.indexOf('Fresh Bakes')).toBeLessThan(labels.indexOf('Fresh Dairy'));
    // The count is announced politely.
    expect(screen.getByText('3 suggestions')).toBeOnTheScreen();

    await fireEvent.press(mart);
    expect(screen.getByLabelText('Payee').props.value).toBe('Fresh Mart');
    expect(isSelected(FOOD)).toBe(true);
  });

  it('creates a new payee on save and shows it as a chip on the next open', async () => {
    const services = await seed();
    await renderApp(services);
    await openSheet();
    await type('4', '5');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await openMore();
    await fireEvent.changeText(screen.getByLabelText('Payee'), '  Sharma Store ');
    await fireEvent.changeText(screen.getByLabelText('Note'), 'for the party');
    await fireEvent.press(key('Save'));

    expect(await screen.findByText('Spent ₹45 on Food & Groceries')).toBeOnTheScreen();
    const payees = await services.payees.recent(6);
    expect(payees.map((p) => p.name)).toEqual(['Sharma Store']);
    expect(payees[0]?.timesUsed).toBe(1);
    const row = (await services.transactionQuery.list({})).rows[0]!;
    expect(row.payeeId).toBe(payees[0]!.id);
    expect(row.note).toBe('for the party');

    await openSheet();
    await openMore();
    expect(await screen.findByRole('button', { name: 'Sharma Store' })).toBeOnTheScreen();
  });

  it('saves a note on its own and records no payee for a blank name', async () => {
    const services = await seed();
    await renderApp(services);
    await openSheet();
    await type('9');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await openMore();
    await fireEvent.changeText(screen.getByLabelText('Payee'), '   ');
    await fireEvent.changeText(screen.getByLabelText('Note'), 'lunch');
    await fireEvent.press(key('Save'));

    await screen.findByText('Spent ₹9 on Food & Groceries');
    const row = (await services.transactionQuery.list({})).rows[0]!;
    expect(row.note).toBe('lunch');
    expect(row.payeeId).toBeNull();
    expect(await services.payees.recent(6)).toHaveLength(0);
  });

  it('shows the service message for a payee name over 60 characters and keeps the entry', async () => {
    const services = await seed();
    await renderApp(services);
    await openSheet();
    await type('9');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await openMore();
    await fireEvent.changeText(screen.getByLabelText('Payee'), 'P'.repeat(61));
    await fireEvent.press(key('Save'));

    expect(await screen.findByText('Use a shorter payee name')).toBeOnTheScreen();
    expect(screen.getByLabelText('Payee').props.value).toBe('P'.repeat(61));
    expect((await services.transactionQuery.list({})).rows).toHaveLength(0);
  });

  it('shows the service message for a note over 200 characters and keeps the entry', async () => {
    const services = await seed();
    await renderApp(services);
    await openSheet();
    await type('9');
    await fireEvent.press(screen.getByRole('button', { name: FOOD }));
    await openMore();
    await fireEvent.changeText(screen.getByLabelText('Note'), 'n'.repeat(201));
    await fireEvent.press(key('Save'));

    expect(await screen.findByText('Use a shorter note')).toBeOnTheScreen();
    expect(screen.getByLabelText('Note').props.value).toBe('n'.repeat(201));
    expect((await services.transactionQuery.list({})).rows).toHaveLength(0);
  });
});
