/// <reference types="node" />
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { useMemo, useState } from 'react';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import { storageError } from '../../../../domain/errors';
import { err, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { formatMoneyRow, MASKED, MASKED_LABEL } from '../../../format/money';
import { StackHeader } from '../../../navigation/StackHeader';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { AccountsScreen } from '../AccountsScreen';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

async function realServices(): Promise<AppServices> {
  return unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('accounts-screen'),
    }),
  );
}

/** Bank 42,500, Cash 1,200, private Wallet 800, Savings 10,000 (off by default), Axis card owed 18,400, Old bank archived. */
async function seed(s: AppServices) {
  unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
  unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(120000) }));
  unwrap(await s.accounts.create({ name: 'PhonePe', subtype: 'upi_wallet', openingBalance: paise(80000), isPrivate: true }));
  unwrap(await s.accounts.create({ name: 'Rainy day', subtype: 'savings', openingBalance: paise(1000000), countsAsAvailable: false }));
  unwrap(await s.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));
  const old = unwrap(await s.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
  unwrap(await s.accounts.archive(old));
}

function mockNavigation() {
  return { navigate: jest.fn(), isFocused: jest.fn(() => true), addListener: jest.fn(() => () => {}), setOptions: jest.fn() };
}

/** The write-observed services the screen itself gets, as the add sheet and the toast get them. */
let observed: AppServices | null = null;
function Grab() {
  observed = useServices();
  return null;
}

/**
 * Stands in for the native stack: the real `StackHeader` shows the options the screen sets, so the Hide all switch
 * in the header is the one under test. `navigation.setOptions` feeds the header; the other calls are recorded.
 */
function Host({ services, navigation }: { services: AppServices; navigation: ReturnType<typeof mockNavigation> }) {
  const [options, setOptions] = useState<Record<string, unknown>>({ title: 'Accounts' });
  const nav = useMemo(
    () => ({
      ...navigation,
      setOptions: (next: Record<string, unknown>) => {
        navigation.setOptions(next);
        setOptions((prev) => ({ ...prev, ...next }));
      },
    }),
    [navigation],
  );
  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Grab />
        <StackHeader
          {...({ navigation: nav, route: { key: 'a', name: 'Accounts' }, options, back: undefined } as unknown as NativeStackHeaderProps)}
        />
        <AccountsScreen navigation={nav as never} />
      </ServicesProvider>
    </ThemeProvider>
  );
}

async function renderScreen(services: AppServices, navigation = mockNavigation()) {
  const utils = await render(<Host services={services} navigation={navigation} />);
  return { ...utils, navigation };
}

const BANK = 'HDFC Bank, Bank account · never checked, ₹42,500';

describe('AccountsScreen (S-11)', () => {
  it('shows the hero from the service through formatMoneyRow, with the P0 note', async () => {
    const s = await realServices();
    await seed(s);
    const summary = await s.accounts.summary();
    await renderScreen(s);
    expect(await screen.findByText('Money available')).toBeOnTheScreen();
    expect(screen.getByText(formatMoneyRow(summary.available, 'none'))).toBeOnTheScreen();
    expect(screen.getByText('₹44,500')).toBeOnTheScreen(); // 42,500 + 1,200 + 800; Savings is off by default
    expect(screen.getByText('Everyday accounts only. Cards are shown below as what you owe.')).toBeOnTheScreen();
  });

  it('lists asset rows with the service balances and "What you have" sums the listed assets', async () => {
    const s = await realServices();
    await seed(s);
    const summary = await s.accounts.summary();
    await renderScreen(s);
    expect(await screen.findByRole('button', { name: BANK })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cash, Cash · never checked, ₹1,200' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Rainy day, Savings · never checked, ₹10,000' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'What you have' })).toBeOnTheScreen();
    expect(screen.getByText(formatMoneyRow(summary.whatYouHave, 'none'))).toBeOnTheScreen();
    expect(screen.getByText('₹54,500')).toBeOnTheScreen(); // includes Savings (BD-23)
  });

  it('prefixes a private account sub line with "Private"', async () => {
    const s = await realServices();
    await seed(s);
    await renderScreen(s);
    expect(await screen.findByText('Private · Wallet · never checked')).toBeOnTheScreen();
  });

  it('reads an owed card as "owed ₹18,400" (word first) under "What you owe"', async () => {
    const s = await realServices();
    await seed(s);
    await renderScreen(s);
    const row = await screen.findByRole('button', { name: 'Axis card, Credit card, owed ₹18,400' });
    expect(within(row).getByText('owed ₹18,400')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'What you owe' })).toBeOnTheScreen();
    expect(screen.getByText('₹18,400')).toBeOnTheScreen(); // the section total
  });

  it('does not list an archived account', async () => {
    const s = await realServices();
    await seed(s);
    await renderScreen(s);
    await screen.findByRole('button', { name: BANK });
    expect(screen.queryByText('Old bank')).toBeNull();
  });

  it('masks a private account balance without Hide all, with the accessible label', async () => {
    const s = await realServices();
    await seed(s);
    await renderScreen(s);
    const row = await screen.findByRole('button', { name: `PhonePe, Private · Wallet · never checked, ${MASKED_LABEL}` });
    expect(within(row).getByText(MASKED)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: BANK })).toBeOnTheScreen();
  });

  it('Hide all masks every amount with the label, keeps the hero and totals, and persists', async () => {
    const s = await realServices();
    await seed(s);
    const view = await renderScreen(s);
    await fireEvent.press(await screen.findByRole('switch', { name: 'Hide all', checked: false }));

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Hide all', checked: true })).toBeOnTheScreen());
    for (const name of ['HDFC Bank, Bank account · never checked', 'Cash, Cash · never checked', 'Rainy day, Savings · never checked', 'Axis card, Credit card']) {
      const row = screen.getByRole('button', { name: `${name}, ${MASKED_LABEL}` });
      expect(within(row).getByText(MASKED)).toBeOnTheScreen();
    }
    expect(screen.queryByText('owed ₹18,400')).toBeNull();
    expect(screen.getByText('₹44,500')).toBeOnTheScreen(); // the hero stays visible (D-05e)
    expect(screen.getByText('₹54,500')).toBeOnTheScreen(); // a total stays visible
    expect((await s.preferences.get()).hideAll).toBe(true);

    // A fresh mount reads the stored preference.
    await view.unmount();
    await renderScreen(s);
    expect(await screen.findByRole('switch', { name: 'Hide all', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `HDFC Bank, Bank account · never checked, ${MASKED_LABEL}` })).toBeOnTheScreen();
  });

  it('turns Hide all off again and shows the balances', async () => {
    const s = await realServices();
    await seed(s);
    unwrap(await s.preferences.setHideAll(true));
    await renderScreen(s);
    await fireEvent.press(await screen.findByRole('switch', { name: 'Hide all', checked: true }));
    expect(await screen.findByRole('button', { name: BANK })).toBeOnTheScreen();
    expect((await s.preferences.get()).hideAll).toBe(false);
  });

  it('with no accounts shows ₹0 and "Add an account" as the one action, no sections', async () => {
    const s = await realServices();
    await renderScreen(s);
    expect(await screen.findByText('₹0')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Add an account' })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'What you have' })).toBeNull();
    expect(screen.queryByRole('header', { name: 'What you owe' })).toBeNull();
  });

  it('opens the account detail when a row is pressed', async () => {
    const s = await realServices();
    await seed(s);
    const bank = (await s.accounts.listActive()).find((a) => a.name === 'HDFC Bank')!;
    const { navigation } = await renderScreen(s);
    await fireEvent.press(await screen.findByRole('button', { name: BANK }));
    expect(navigation.navigate).toHaveBeenCalledWith('AccountDetail', { accountId: bank.id });
  });

  it('opens the account editor from "Add an account"', async () => {
    const s = await realServices();
    await seed(s);
    const { navigation } = await renderScreen(s);
    await fireEvent.press(await screen.findByRole('button', { name: 'Add an account' }));
    expect(navigation.navigate).toHaveBeenCalledWith('AccountEditor');
  });

  it('reloads when the screen gains focus (a new account shows on return)', async () => {
    const s = await realServices();
    await seed(s);
    const navigation = mockNavigation();
    await renderScreen(s, navigation);
    await screen.findByRole('button', { name: BANK });
    expect(navigation.addListener).toHaveBeenCalledWith('focus', expect.any(Function));
    const onFocus = (navigation.addListener.mock.calls as unknown as [string, () => void][])[0][1];
    unwrap(await s.accounts.create({ name: 'Wallet two', subtype: 'cash', openingBalance: paise(500000) }));
    onFocus();
    expect(await screen.findByRole('button', { name: 'Wallet two, Cash · never checked, ₹5,000' })).toBeOnTheScreen();
  });
});

describe('AccountsScreen: the "Somewhere else" row (EX-06, P1-34)', () => {
  it('shows the row with no amount, even with no accounts, and opens the Outside screen', async () => {
    const s = await realServices();
    const { navigation } = await renderScreen(s);
    const row = await screen.findByRole('button', { name: 'Money put somewhere untracked, Investments, savings elsewhere' });
    expect(screen.getByRole('header', { name: 'Somewhere else' })).toBeOnTheScreen();
    expect(within(row).queryByText(/₹/)).toBeNull();
    await fireEvent.press(row);
    expect(navigation.navigate).toHaveBeenCalledWith('Outside');
  });
});

describe('AccountsScreen: the checked date (prototype 3691, 3700)', () => {
  it('asset rows say when they were checked or "never checked"; an owed row keeps its subtype', async () => {
    const s = await realServices();
    await seed(s);
    const byName = new Map((await s.accounts.listActive()).map((a) => [a.name, a.id] as const));
    unwrap(await s.balanceChecks.submit(byName.get('HDFC Bank')!, paise(4250000), paise(4250000)));
    unwrap(await s.balanceChecks.submit(byName.get('PhonePe')!, paise(80000), paise(80000)));
    unwrap(await s.balanceChecks.submit(byName.get('Axis card')!, paise(-1840000), paise(-1840000)));
    await renderScreen(s);
    expect(await screen.findByRole('button', { name: 'HDFC Bank, Bank account · checked 16 Aug, ₹42,500' })).toBeOnTheScreen();
    expect(screen.getByText('Private · Wallet · checked 16 Aug')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cash, Cash · never checked, ₹1,200' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Axis card, Credit card, owed ₹18,400' })).toBeOnTheScreen();
  });
});

describe('AccountsScreen: an owed card in credit (doc 02 "Owed")', () => {
  it('reads "₹2,400 in credit", and the credit does not feed What you owe', async () => {
    const s = await realServices();
    await seed(s);
    const card = unwrap(await s.accounts.create({ name: 'Overpaid card', subtype: 'card', openingBalance: paise(0), dueDay: 5 }));
    const bank = (await s.accounts.listActive()).find((a) => a.name === 'HDFC Bank')!;
    unwrap(
      await s.transactions.record({ chip: 'Moved', amount: paise(240000), date: '2026-08-16', accountId: bank.id, destinationAccountId: card }),
    );
    const summary = await s.accounts.summary();
    expect(summary.owed).toBe(paise(1840000)); // Axis card only
    expect(summary.inCredit).toBe(paise(240000));
    await renderScreen(s);
    const row = await screen.findByRole('button', { name: 'Overpaid card, Credit card, ₹2,400 in credit' });
    expect(within(row).getByText('₹2,400 in credit')).toBeOnTheScreen();
    expect(screen.queryByText('owed ₹2,400')).toBeNull();
    expect(screen.getByRole('button', { name: 'Axis card, Credit card, owed ₹18,400' })).toBeOnTheScreen();
    expect(screen.getByText('₹18,400')).toBeOnTheScreen(); // What you owe total excludes the credit
  });
});

describe('AccountsScreen: errors', () => {
  it('shows an inline error with Retry when the read fails, and Retry loads the rows', async () => {
    const s = await realServices();
    await seed(s);
    const listWithBalances = jest.fn().mockRejectedValueOnce(new Error('disk')).mockImplementation(s.accounts.listWithBalances);
    await renderScreen({ ...s, accounts: { ...s.accounts, listWithBalances } });
    expect(await screen.findByText('Your accounts could not be loaded.')).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: BANK })).toBeOnTheScreen();
    expect(screen.queryByText('Your accounts could not be loaded.')).toBeNull();
  });

  it('hands the listed balances to summary, so one load is one balance read', async () => {
    const s = await realServices();
    await seed(s);
    const list = jest.spyOn(s.accounts, 'listWithBalances');
    const summary = jest.spyOn(s.accounts, 'summary');
    await renderScreen(s);
    expect(await screen.findByRole('button', { name: BANK })).toBeOnTheScreen();
    expect(list).toHaveBeenCalledTimes(1);
    expect(summary).toHaveBeenCalledTimes(1);
    expect(summary).toHaveBeenCalledWith(await list.mock.results[0]!.value);
  });

  it('shows the service message and keeps the switch off when the Hide all write fails', async () => {
    const s = await realServices();
    await seed(s);
    const setHideAll = jest.fn().mockResolvedValue(err(storageError('write_failed')));
    await renderScreen({ ...s, preferences: { ...s.preferences, setHideAll } });
    await fireEvent.press(await screen.findByRole('switch', { name: 'Hide all', checked: false }));
    expect(await screen.findByText('This could not be saved. Nothing was changed')).toBeOnTheScreen();
    expect(setHideAll).toHaveBeenCalledWith(true);
    expect(screen.getByRole('switch', { name: 'Hide all', checked: false })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: BANK })).toBeOnTheScreen();
    expect((await s.preferences.get()).hideAll).toBe(false);
  });
});

describe('AccountsScreen: loading', () => {
  const never = new Promise<never>(() => {});
  const slowServices = () => {
    const s = {
      accounts: { listWithBalances: () => never, summary: () => never },
      preferences: { get: () => never },
      balanceChecks: { lastChecks: () => never },
    };
    return s as unknown as AppServices;
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows nothing before 300 ms and a skeleton after', async () => {
    await renderScreen(slowServices());
    await act(() => jest.advanceTimersByTime(299));
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('Money available')).toBeNull();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading accounts' })).toBeOnTheScreen();
  });
});

describe('AccountsScreen: Hide all in the header (BD-16)', () => {
  it('sets a header control that is a switch named "Hide all" with its visible On or Off word', async () => {
    const s = await realServices();
    await seed(s);
    const { navigation } = await renderScreen(s);
    await screen.findByRole('button', { name: BANK });
    expect(navigation.setOptions).toHaveBeenCalledWith(expect.objectContaining({ headerRight: expect.any(Function) }));
    expect(screen.getAllByRole('switch', { name: 'Hide all' })).toHaveLength(1);
    expect(screen.getByText('Off', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  describe('a write while the screen stays open (Phase 2 close fix: no focus event)', () => {
    const spendObserved = async (rupees: number) => {
      const accountsList = await observed!.accounts.listActive();
      const bank = accountsList.find((a) => a.name === 'HDFC Bank')!;
      const category = (await observed!.categories.list({ kind: 'out' }))[0]!;
      await act(async () => {
        unwrap(await observed!.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date: '2026-08-16', accountId: bank.id, categoryId: category.id }));
      });
    };

    it('shows the new balance after a save, without a focus event', async () => {
      const s = await realServices();
      await seed(s);
      await renderScreen(s);
      expect(await screen.findByRole('button', { name: BANK })).toBeOnTheScreen();
      await spendObserved(500);
      expect(await screen.findByRole('button', { name: 'HDFC Bank, Bank account · never checked, ₹42,000' })).toBeOnTheScreen();
    });

    it('does not reload on a write while unfocused', async () => {
      const s = await realServices();
      await seed(s);
      const navigation = mockNavigation();
      navigation.isFocused.mockReturnValue(false);
      await renderScreen(s, navigation);
      expect(await screen.findByRole('button', { name: BANK })).toBeOnTheScreen();
      const spy = jest.spyOn(s.accounts, 'listWithBalances');
      await spendObserved(500);
      expect(spy).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: BANK })).toBeOnTheScreen();
    });
  });
});
