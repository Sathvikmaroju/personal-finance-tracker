/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { MASKED, MASKED_LABEL } from '../../../format/money';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { ARCHIVED_BANNER } from '../../../viewmodels/accountDetailModel';
import { AccountDetailScreen } from '../AccountDetailScreen';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

async function realServices(): Promise<AppServices> {
  return unwrap(
    await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('account-detail') }),
  );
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
        <Grab />
        <AccountDetailScreen navigation={navigation} route={{ params: { accountId } }} />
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
