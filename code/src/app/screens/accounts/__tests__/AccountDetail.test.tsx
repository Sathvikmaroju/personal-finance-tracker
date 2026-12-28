/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { ERROR_MESSAGES } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { MASKED, MASKED_LABEL } from '../../../format/money';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { ARCHIVED_BANNER } from '../../../viewmodels/accountDetailModel';
import { AccountDetailScreen } from '../AccountDetailScreen';

import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

async function realServices(clock = testClock(ANCHOR_TIMESTAMP)): Promise<AppServices> {
  return unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock, newId: seededIdGenerator('account-detail') }));
}

function mockNavigation() {
  const focusHandlers: (() => void)[] = [];
  return {
    navigate: jest.fn(),
    setOptions: jest.fn(),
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

/** The write-observed services the screen itself gets, as the add sheet and the toast get them. */
let observed: AppServices | null = null;
function Grab() {
  observed = useServices();
  return null;
}

async function renderScreen(services: AppServices, accountId: string, navigation = mockNavigation()) {
  const utils = await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <Grab />
          <AccountDetailScreen navigation={navigation} route={{ params: { accountId } }} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { ...utils, navigation };
}

async function spend(s: AppServices, accountId: string, rupees: number, date: string) {
  const [category] = await s.categories.list({ kind: 'out' });
  unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date, accountId, categoryId: category.id }));
}

/** Fifteen spends of ₹101 to ₹115, one a day from 1 to 15 August: the newest is the biggest. */
async function seedFifteen(s: AppServices) {
  const id = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
  for (let i = 1; i <= 15; i++) await spend(s, id, 100 + i, `2026-08-${String(i).padStart(2, '0')}`);
  return id;
}

const rowButtons = () => screen.queryAllByLabelText(/ spent, /);

describe('AccountDetailScreen (S-12, G-61)', () => {
  describe('a write while the screen stays open (Phase 2 close fix: no focus event)', () => {
    const spendObserved = async (accountId: string, rupees: number) => {
      const [category] = await observed!.categories.list({ kind: 'out' });
      await act(async () => {
        unwrap(await observed!.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date: '2026-08-16', accountId, categoryId: category!.id }));
      });
    };

    it('shows the new balance after a save, without a focus event', async () => {
      const s = await realServices();
      const id = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
      await renderScreen(s, id);
      expect(await screen.findByText('₹42,500')).toBeOnTheScreen();
      await spendObserved(id, 500);
      expect(await screen.findByText('₹42,000')).toBeOnTheScreen();
    });

    it('two quick writes: an older load that resolves last never overwrites the newer one', async () => {
      const s = await realServices();
      const id = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
      await renderScreen(s, id);
      expect(await screen.findByText('₹42,500')).toBeOnTheScreen();
      const real = s.accounts.listWithBalances.bind(s.accounts);
      let releaseFirst: () => void = () => {};
      const gate = new Promise<void>((resolve) => (releaseFirst = resolve));
      // The load after the first write reads ₹42,000 and is held back; the load after the second reads ₹41,900 at once.
      jest.spyOn(s.accounts, 'listWithBalances').mockImplementationOnce(async (...args) => {
        const stale = await real(...args);
        await gate;
        return stale;
      });
      await spendObserved(id, 500);
      await spendObserved(id, 100);
      expect(await screen.findByText('₹41,900')).toBeOnTheScreen();
      await act(async () => releaseFirst());
      expect(screen.getByText('₹41,900')).toBeOnTheScreen();
      expect(screen.queryByText('₹42,000')).toBeNull();
    });

    it('does not reload on a write while unfocused', async () => {
      const s = await realServices();
      const id = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
      const navigation = mockNavigation();
      navigation.isFocused.mockReturnValue(false);
      await renderScreen(s, id, navigation);
      expect(await screen.findByText('₹42,500')).toBeOnTheScreen();
      const spy = jest.spyOn(s.accounts, 'listWithBalances');
      await spendObserved(id, 500);
      expect(spy).not.toHaveBeenCalled();
      expect(screen.getByText('₹42,500')).toBeOnTheScreen();
    });
  });

  it('shows the asset balance line from the service, titled with the account name', async () => {
    const s = await realServices();
    const id = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
    const { navigation } = await renderScreen(s, id);
    expect(await screen.findByText('₹42,500')).toBeOnTheScreen();
    expect(screen.getByText('Balance')).toBeOnTheScreen();
    await waitFor(() => expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'HDFC Bank' }));
  });

  it('reads the amount owed under "You owe" for a card, and "₹X in credit" once it is paid past zero (BD-11)', async () => {
    const s = await realServices();
    const card = unwrap(await s.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(5000000) }));
    const first = await renderScreen(s, card);
    expect(await screen.findByText('₹18,400')).toBeOnTheScreen();
    expect(screen.getByText('You owe')).toBeOnTheScreen();
    first.unmount();
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(1890000), date: '2026-08-16', accountId: bank, destinationAccountId: card }));
    await renderScreen(s, card);
    expect(await screen.findByText('₹500 in credit')).toBeOnTheScreen();
  });

  describe('the card due day (4088, FX-17)', () => {
    const SUB = 'Counted in Left to spend on this day each month';
    const card = async (s: AppServices) =>
      unwrap(await s.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));

    it('shows a card its due day with the hint, and the row opens the editor', async () => {
      const s = await realServices();
      const id = await card(s);
      const { navigation } = await renderScreen(s, id);
      await fireEvent.press(await screen.findByRole('button', { name: `Payment due day, ${SUB}, Day 20` }));
      expect(navigation.navigate).toHaveBeenLastCalledWith('AccountEditor', { accountId: id });
    });

    it('shows a bank account no due-day row', async () => {
      const s = await realServices();
      const id = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
      await renderScreen(s, id);
      await screen.findByText('₹42,500');
      expect(screen.queryByText('Payment due day')).toBeNull();
    });

    it('says the bill is counted instead when an active regular bill moves money to the card (OQ5-7)', async () => {
      const s = await realServices();
      const id = await card(s);
      const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(5000000) }));
      const bill = unwrap(
        await s.commitments.create({
          name: 'Card payment',
          kind: 'move',
          toAccountId: id,
          accountId: bank,
          expected: paise(500000),
          cadence: 'monthly',
          nextDue: '2026-09-05',
        }),
      );
      const first = await renderScreen(s, id);
      expect(await screen.findByText('A regular bill moves money to this card, so Left to spend counts that instead')).toBeOnTheScreen();
      expect(screen.queryByText(SUB)).toBeNull();
      first.unmount();
      unwrap(await s.commitments.setActive(bill, false));
      await renderScreen(s, id);
      expect(await screen.findByText(SUB)).toBeOnTheScreen();
    });
  });

  it('masks the balance of a private account, and everything under Hide all', async () => {
    const s = await realServices();
    const priv = unwrap(await s.accounts.create({ name: 'PhonePe', subtype: 'upi_wallet', openingBalance: paise(80000), isPrivate: true }));
    const open = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(120000) }));
    const first = await renderScreen(s, priv);
    expect(await screen.findByText(MASKED)).toBeOnTheScreen();
    expect(screen.getByLabelText(MASKED_LABEL)).toBeOnTheScreen();
    expect(screen.queryByText('₹800')).toBeNull();
    first.unmount();
    unwrap(await s.preferences.setHideAll(true));
    await renderScreen(s, open);
    expect(await screen.findByText(MASKED)).toBeOnTheScreen();
    expect(screen.queryByText('₹1,200')).toBeNull();
  });

  it('shows 12 rows at most, newest first, with no running balance, and the See all button', async () => {
    const s = await realServices();
    const id = await seedFifteen(s);
    await renderScreen(s, id);
    await waitFor(() => expect(rowButtons()).toHaveLength(12));
    expect(rowButtons()[0].props.accessibilityLabel).toMatch(/^₹115 spent, /);
    expect(rowButtons()[11].props.accessibilityLabel).toMatch(/^₹104 spent, /);
    expect(screen.queryByText(/balance after|running/i)).toBeNull();
    expect(screen.getByText('Recent activity')).toBeOnTheScreen();
    expect(screen.getByText('See all in Transactions')).toBeOnTheScreen();
  });

  it('titles a row by its payee, with the date as the sub line', async () => {
    const s = await realServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(120000) }));
    const [category] = await s.categories.list({ kind: 'out' });
    unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(25000), date: '2026-08-16', accountId: id, categoryId: category.id, payeeName: 'Big Bazaar' }));
    await renderScreen(s, id);
    expect(await screen.findByText('Big Bazaar')).toBeOnTheScreen();
    expect(screen.getByText('Today')).toBeOnTheScreen();
  });

  it('See all opens the drill-down list filtered to this account (FX-01)', async () => {
    const s = await realServices();
    const id = await seedFifteen(s);
    const { navigation } = await renderScreen(s, id);
    await fireEvent.press(await screen.findByText('See all in Transactions'));
    expect(navigation.navigate).toHaveBeenCalledWith('TransactionList', { filter: { period: 'all', accountId: id } });
  });

  it('a row tap opens that transaction', async () => {
    const s = await realServices();
    const id = await seedFifteen(s);
    const { navigation } = await renderScreen(s, id);
    await waitFor(() => expect(rowButtons()).toHaveLength(12));
    const newest = (await s.transactionQuery.list({ accountId: id, period: 'all' })).rows[0];
    await fireEvent.press(rowButtons()[0]);
    expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', { id: newest.id });
  });

  it('"Archive or rename" opens the account editor', async () => {
    const s = await realServices();
    const id = await seedFifteen(s);
    const { navigation } = await renderScreen(s, id);
    await fireEvent.press(await screen.findByText('Archive or rename'));
    expect(navigation.navigate).toHaveBeenCalledWith('AccountEditor', { accountId: id });
  });

  it('shows no rows for an account with no entries, but keeps the balance and the heading', async () => {
    const s = await realServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(120000) }));
    await renderScreen(s, id);
    expect(await screen.findByText('₹1,200')).toBeOnTheScreen();
    expect(screen.getByText('Recent activity')).toBeOnTheScreen();
    expect(rowButtons()).toHaveLength(0);
  });

  it('an archived account is read-only with a banner; "Bring this account back" makes it selectable again (BD-48, T-98)', async () => {
    const s = await realServices();
    const id = unwrap(await s.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await s.accounts.archive(id));
    await renderScreen(s, id);
    expect(await screen.findByText(ARCHIVED_BANNER)).toBeOnTheScreen();
    expect((await s.accounts.listActive()).map((a) => a.id)).not.toContain(id);
    await fireEvent.press(screen.getByText('Bring this account back'));
    await waitFor(() => expect(screen.queryByText(ARCHIVED_BANNER)).toBeNull());
    expect((await s.accounts.listActive()).map((a) => a.id)).toContain(id);
  });

  it('shows a failed bring-back inline and keeps the banner', async () => {
    const s = await realServices();
    const id = unwrap(await s.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await s.accounts.archive(id));
    unwrap(await s.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    await renderScreen(s, id);
    await fireEvent.press(await screen.findByText('Bring this account back'));
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByText(ARCHIVED_BANNER)).toBeOnTheScreen();
  });

  it('shows an inline error with Retry when the read fails, and recovers', async () => {
    const s = await realServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(120000) }));
    const read = jest.spyOn(s.accounts, 'listWithBalances').mockRejectedValueOnce(new Error('disk'));
    await renderScreen(s, id);
    expect(await screen.findByText('This account could not be loaded.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Retry'));
    expect(await screen.findByText('₹1,200')).toBeOnTheScreen();
    read.mockRestore();
  });

  it('a focus with nothing written keeps the screen as it is; a write reloads it', async () => {
    const s = await realServices();
    const id = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(120000) }));
    const list = jest.spyOn(s.transactionQuery, 'list');
    const { navigation } = await renderScreen(s, id);
    expect(await screen.findByText('₹1,200')).toBeOnTheScreen();
    expect(list).toHaveBeenCalledTimes(1); // one read per load
    list.mockClear();
    await navigation.focus();
    expect(list).not.toHaveBeenCalled();
    await spend(s, id, 200, '2026-08-16');
    await navigation.focus();
    expect(await screen.findByText('₹1,000')).toBeOnTheScreen();
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe('AccountDetailScreen: the balance check (Phase 3 Task 22; prototype 3803-3805, BD-48, BD-58, BD-59)', () => {
  const NEVER = 'You have never checked this account against reality.';
  const FIXED = 'Last checked 16 Aug — a gap of ₹340 was recorded.';

  beforeEach(() => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());

  const cashOf = (s: AppServices) => s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(300000) }).then(unwrap);
  const balanceOf = async (s: AppServices, id: string) => unwrap(await s.accounts.balance(id));
  const button = (name: string) => screen.getByRole('button', { name });
  const queryButton = (name: string) => screen.queryByRole('button', { name });

  /** Opens the sheet from the screen, types the counted figure and presses its first action. */
  async function check(counted: string, action: string) {
    await fireEvent.press(await screen.findByRole('button', { name: 'Check this balance' }));
    await fireEvent.changeText(await screen.findByLabelText('Actual amount counted'), counted);
    await fireEvent.press(button(action));
    await waitFor(() => expect(screen.queryByLabelText('Actual amount counted')).toBeNull());
  }

  it('a never-checked account says so and offers no Undo', async () => {
    const s = await realServices();
    await renderScreen(s, await cashOf(s));
    expect(await screen.findByText(NEVER)).toBeOnTheScreen();
    expect(button('Check this balance')).toBeOnTheScreen();
    expect(queryButton('Undo this fix')).toBeNull();
  });

  it('"Check this balance" opens the sheet for this account, and each opening starts empty', async () => {
    const s = await realServices();
    await renderScreen(s, await cashOf(s));
    await fireEvent.press(await screen.findByRole('button', { name: 'Check this balance' }));
    expect(await screen.findByRole('header', { name: 'Check Cash' })).toBeOnTheScreen();
    await fireEvent.changeText(await screen.findByLabelText('Actual amount counted'), '2660');
    await fireEvent.press(button('Not now — I will look for it'));
    await waitFor(() => expect(screen.queryByLabelText('Actual amount counted')).toBeNull());
    await fireEvent.press(button('Check this balance'));
    expect((await screen.findByLabelText('Actual amount counted')).props.value).toBe('');
  });

  it('after a fix "Undo this fix" stays, a day and an entry later; pressing it restores the balance and hides it', async () => {
    const clock = testClock(ANCHOR_TIMESTAMP);
    const s = await realServices(clock);
    const id = await cashOf(s);
    const first = await renderScreen(s, id);
    await check('2660', 'Record ₹340 of spending I missed');
    expect(await screen.findByText(FIXED)).toBeOnTheScreen();
    expect(screen.getByText('₹2,660')).toBeOnTheScreen();
    expect(button('Undo this fix')).toBeOnTheScreen();
    await first.unmount();

    clock.set('2026-08-17T12:00:00+05:30');
    await spend(s, id, 100, '2026-08-17');
    await renderScreen(s, id);
    expect(await screen.findByText(FIXED)).toBeOnTheScreen();
    expect(screen.getByText('₹2,560')).toBeOnTheScreen();
    await fireEvent.press(button('Undo this fix'));
    expect(await screen.findByText('Last checked 16 Aug — the gap was not recorded.')).toBeOnTheScreen();
    expect(screen.getByText('₹2,900')).toBeOnTheScreen();
    expect(screen.getByText('Fix undone')).toBeOnTheScreen();
    expect(queryButton('Undo this fix')).toBeNull();
    expect(queryButton('Undo')).toBeNull();
    expect(await balanceOf(s, id)).toBe(290000);
  });

  it('a successful Undo moves screen-reader focus to "Check this balance", as its own button is gone', async () => {
    const s = await realServices();
    const id = await cashOf(s);
    unwrap(await s.balanceChecks.submit(id, paise(266000), paise(300000)));
    await renderScreen(s, id);
    const undoButton = await screen.findByRole('button', { name: 'Undo this fix' });
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    send.mockClear();
    await fireEvent.press(undoButton);
    await waitFor(() => expect(queryButton('Undo this fix')).toBeNull());
    await waitFor(() =>
      expect(
        send.mock.calls
          .filter(([, event]) => event === 'focus')
          .map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel),
      ).toContain('Check this balance'),
    );
  });

  it('a matched check shows no Undo, and a second check ends the Undo of the fix before it', async () => {
    const s = await realServices();
    await renderScreen(s, await cashOf(s));
    await check('2660', 'Record ₹340 of spending I missed');
    expect(await screen.findByRole('button', { name: 'Undo this fix' })).toBeOnTheScreen();
    await check('2660', 'Mark as checked');
    expect(await screen.findByText('Last checked 16 Aug — it matched.')).toBeOnTheScreen();
    expect(queryButton('Undo this fix')).toBeNull();
  });

  it('a refused Undo shows its message and reads the account again', async () => {
    const s = await realServices();
    const id = await cashOf(s);
    unwrap(await s.balanceChecks.submit(id, paise(266000), paise(300000)));
    await renderScreen(s, id);
    await screen.findByText(FIXED);
    // A newer check the screen has not seen: the fix on screen is superseded.
    unwrap(await s.balanceChecks.submit(id, paise(266000), paise(266000)));
    await fireEvent.press(button('Undo this fix'));
    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.check_superseded);
    expect(await screen.findByText('Last checked 16 Aug — it matched.')).toBeOnTheScreen();
    expect(queryButton('Undo this fix')).toBeNull();
    expect(screen.queryByText('Fix undone')).toBeNull();
  });

  it('an Undo whose write rejects shows the plain message and keeps the button', async () => {
    const s = await realServices();
    const id = await cashOf(s);
    unwrap(await s.balanceChecks.submit(id, paise(266000), paise(300000)));
    jest.spyOn(s.balanceChecks, 'undo').mockRejectedValueOnce(new Error('disk'));
    await renderScreen(s, id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo this fix' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be saved. Nothing was changed');
    expect(button('Undo this fix')).toBeOnTheScreen();
    expect(await balanceOf(s, id)).toBe(266000);
  });

  it('an archived account keeps the note but has no Check and no Undo (BD-48)', async () => {
    const s = await realServices();
    const id = await cashOf(s);
    // Only an empty account can be archived (EX-01), so the fix takes it to zero.
    unwrap(await s.balanceChecks.submit(id, paise(0), paise(300000)));
    expect(unwrap(await s.accounts.archive(id))).toEqual({ kind: 'archived' });
    await renderScreen(s, id);
    expect(await screen.findByText('Last checked 16 Aug — a gap of ₹3,000 was recorded.')).toBeOnTheScreen();
    expect(screen.getByText(ARCHIVED_BANNER)).toBeOnTheScreen();
    expect(queryButton('Check this balance')).toBeNull();
    expect(queryButton('Undo this fix')).toBeNull();
  });
});

describe('AccountDetailScreen while loading', () => {
  afterEach(() => jest.useRealTimers());

  it('shows nothing for 300 ms, then a skeleton labelled "Loading"', async () => {
    const real = await realServices();
    jest.useFakeTimers();
    await renderScreen({ ...real, accounts: { ...real.accounts, listWithBalances: () => new Promise<never>(() => {}) } }, 'any-account');
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });
});
