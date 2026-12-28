/// <reference types="node" />
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { transactionRepository } from '../../../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { createWriter } from '../../../../data/writer';
import type { AccountId, Transaction, TransactionId } from '../../../../domain/entities';
import { ERROR_MESSAGES } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { TransactionDetailScreen } from '../../transactions/TransactionDetailScreen';
import { AddSheetHost } from '../AddSheetHost';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.setTimeout(60000);

/**
 * Edit transaction (phase-2 Task 43; S-09, C-33, FX-29, FX-50, T-77, BD-48, BD-53, D-22). The sheet is opened from the
 * real detail screen, so these tests cover the whole path: Edit button, prefill, dirty close, the linked-amount sheet,
 * the service write, the toast with Undo.
 */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

interface World {
  services: AppServices;
  db: SqlDatabase;
  clock: ReturnType<typeof testClock>;
  cash: AccountId;
  bank: AccountId;
  old: AccountId;
  /** Spent ₹1,000 from Cash, payee Fresh Mart, Food & Groceries. */
  plain: TransactionId;
  /** Spent ₹1,000 from Bank with ₹300 back. */
  parent: TransactionId;
  back: TransactionId;
  /** Spent ₹500 from Old, which is archived afterwards (balance 0). */
  onArchived: TransactionId;
  /** Received ₹5,000 (Salary) into the private account Vault: its amount is masked (D-05c). */
  masked: TransactionId;
}

async function world(): Promise<World> {
  const db = openNodeSqliteDatabase(':memory:');
  const clock = testClock(ANCHOR_TIMESTAMP);
  const writer = createWriter(db, { clock });
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('edit-sheet'), writer }));
  const cash = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(1000000) }));
  const bank = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(1000000) }));
  const old = unwrap(await services.accounts.create({ name: 'Old', subtype: 'bank', openingBalance: paise(50000) }));
  const vault = unwrap(await services.accounts.create({ name: 'Vault', subtype: 'bank', openingBalance: paise(0), isPrivate: true }));
  const salary = (await services.categories.list()).find((c) => c.name === 'Salary')!.id;
  const masked = unwrap(
    await services.transactions.record({ chip: 'Received', amount: paise(500000), date: '2026-08-15', time: '09:00', accountId: vault, categoryId: salary }),
  );
  const food = (await services.categories.list()).find((c) => c.name === 'Food & Groceries')!.id;
  const spend = async (accountId: AccountId, rupees: number, payeeName?: string) =>
    unwrap(
      await services.transactions.record({
        chip: 'Spent',
        amount: paise(rupees * 100),
        date: '2026-08-15',
        time: '18:30',
        accountId,
        categoryId: food,
        ...(payeeName === undefined ? {} : { payeeName }),
      }),
    );
  const plain = await spend(cash, 1000, 'Fresh Mart');
  const parent = await spend(bank, 1000);
  const onArchived = await spend(old, 500);

  const at = clock.nowTimestamp();
  const row: Transaction = {
    id: 'back-1',
    kind: 'back',
    amount: paise(30000),
    date: '2026-08-16',
    time: null,
    fromAccountId: null,
    toAccountId: bank,
    categoryId: null,
    payeeId: null,
    note: null,
    essential: null,
    repeating: null,
    backOfId: parent,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: at,
    updatedAt: at,
  };
  unwrap(
    await writer.write({ touchedAccountIds: [bank], insertedTransactions: [row] }, async (tx) => {
      await transactionRepository(tx).insert(row);
      return row.id;
    }),
  );
  expect(unwrap(await services.accounts.archive(old))).toEqual({ kind: 'archived' });
  return { services, db, clock, cash, bank, old, plain, parent, back: row.id, onArchived, masked };
}

const noop = () => () => {};

async function renderDetail(w: World, id: TransactionId) {
  const navigation = { push: jest.fn(), goBack: jest.fn(), addListener: jest.fn(noop), getState: jest.fn(() => ({ routeNames: [] as string[] })) };
  await render(
    <ThemeProvider>
      <ServicesProvider services={w.services}>
        <ToastHost>
          <AddSheetHost>
            <TransactionDetailScreen navigation={navigation as never} route={{ params: { id } }} />
          </AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return navigation;
}

const stored = async (w: World, id: TransactionId) => (await transactionRepository(w.db).getById(id))!;
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const keys = async (...ks: string[]) => {
  for (const k of ks) await fireEvent.press(screen.getByRole('button', { name: k }));
};
/** The sheet title bar's "Close" button (the backdrop is the first "Close"). */
const closeButton = () => screen.getAllByRole('button', { name: 'Close' }).at(-1)!;
const sheetTitle = () => screen.queryByRole('header', { name: 'Edit transaction' });
const openEdit = async () => {
  await press('Edit');
  await screen.findByRole('header', { name: 'Edit transaction' });
};
/** The amount line of the open sheet. */
const amountLine = (text: string) => screen.getByText(text);

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

describe('Edit transaction (S-09)', () => {
  it('shows Edit on the detail and opens the add sheet filled from the row (C-33)', async () => {
    const w = await world();
    await renderDetail(w, w.plain);
    await openEdit();
    expect(amountLine('₹1,000')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Spent', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Paid from, Cash' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Food & Groceries, \d+ of \d+$/, selected: true })).toBeOnTheScreen();
  });

  it('FX-29: closing with nothing changed shows no prompt; closing after a change asks', async () => {
    const w = await world();
    await renderDetail(w, w.plain);
    await openEdit();
    await fireEvent.press(closeButton());
    await waitFor(() => expect(sheetTitle()).toBeNull());
    expect(screen.queryByRole('header', { name: 'Discard this entry?' })).toBeNull();

    await openEdit();
    await keys('5');
    await fireEvent.press(closeButton());
    expect(await screen.findByRole('header', { name: 'Discard this entry?' })).toBeOnTheScreen();
    await press(/^Keep editing/);
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Discard this entry?' })).toBeNull());
    expect(sheetTitle()).toBeOnTheScreen();
  });

  it('saves a new amount, toasts like create with Undo, and Undo restores the exact previous row (BD-53)', async () => {
    const w = await world();
    const before = await stored(w, w.plain);
    w.clock.set('2026-08-16T13:00:00+05:30');
    await renderDetail(w, w.plain);
    await openEdit();
    await keys('Clear amount', '1', '2', '5', '0');
    await press('Save changes');
    await screen.findByText('Spent ₹1,250 on Food & Groceries');
    const after = await stored(w, w.plain);
    expect(after.amount).toBe(paise(125000));
    expect(after.updatedAt).not.toBe(before.updatedAt);
    expect(after.payeeId).toBe(before.payeeId);

    await press('Undo');
    await waitFor(async () => expect(await stored(w, w.plain)).toEqual(before));
  });

  it('after Undo the detail shows the old amount and the next Delete is not a stale write', async () => {
    const w = await world();
    w.clock.set('2026-08-16T13:00:00+05:30');
    const navigation = await renderDetail(w, w.plain);
    await openEdit();
    await keys('Clear amount', '1', '2', '5', '0');
    await press('Save changes');
    await screen.findByText('−₹1,250.00');
    await press('Undo');
    await screen.findByText('−₹1,000.00');
    await press('Delete');
    const sheet = await screen.findByTestId('sheet');
    await fireEvent.press(within(sheet).getAllByRole('button', { name: 'Delete' }).pop()!);
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    expect(await transactionRepository(w.db).getById(w.plain)).toBeNull();
  });

  it('T-77: Spent to Moved warns which fields clear, and the stored row has no category after Save', async () => {
    const w = await world();
    await renderDetail(w, w.plain);
    await openEdit();
    expect(screen.queryByText(/^Changing the kind clears/)).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    expect(screen.getByText('Changing the kind clears: category, must-pay or flexible.')).toBeOnTheScreen();
    await press(/^To, /);
    await fireEvent.press(within(screen.getByLabelText('Account')).getByRole('radio', { name: /^Bank,/ }));
    await press('Save changes');
    await screen.findByText('Moved ₹1,000 from Cash to Bank');
    const row = await stored(w, w.plain);
    expect(row).toMatchObject({ kind: 'move', categoryId: null, essential: null, fromAccountId: w.cash, toAccountId: w.bank });
  });

  it('FX-50 with BD-48: a row on an archived account opens the sheet and saves; the account itself stays unchanged', async () => {
    const w = await world();
    await renderDetail(w, w.onArchived);
    await openEdit();
    expect(screen.getByRole('button', { name: 'Paid from, Old' })).toBeOnTheScreen();
    await keys('Clear amount', '4', '5', '0');
    await press('Save changes');
    await screen.findByText('Spent ₹450 on Food & Groceries');
    const row = await stored(w, w.onArchived);
    expect(row).toMatchObject({ amount: paise(45000), fromAccountId: w.old });
    const archived = (await w.services.accounts.listWithBalances(true)).find(({ account }) => account.id === w.old)!.account;
    expect(archived.isArchived).toBe(true);
  });

  describe('a parent with money back (D-22, C-33)', () => {
    it('blocks an amount below what came back, with the amount in the line and on Save', async () => {
      const w = await world();
      await renderDetail(w, w.parent);
      await openEdit();
      await keys('Clear amount', '2', '9', '9');
      expect(screen.getByText('₹300 of this has already come back, so the amount cannot be less than ₹300.')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Save, change the amount' })).toBeOnTheScreen();
      await press('Save, change the amount');
      expect((await stored(w, w.parent)).amount).toBe(paise(100000));
      // Equal to what came back is allowed.
      await keys('Clear amount', '3', '0', '0');
      expect(screen.queryByText(/has already come back/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeOnTheScreen();
    });

    it('asks before a changed amount: Go back keeps the sheet; Save the new amount keeps the link', async () => {
      const w = await world();
      await renderDetail(w, w.parent);
      await openEdit();
      await keys('Clear amount', '1', '2', '0', '0');
      await press('Save changes');
      expect(await screen.findByRole('header', { name: 'Change a linked amount?' })).toBeOnTheScreen();
      expect(screen.getByText('This entry is linked to ₹300 that came back on it.')).toBeOnTheScreen();
      expect(screen.getByText('The links stay; only this amount changes')).toBeOnTheScreen();
      expect(screen.getByText('Leave the amount as it was')).toBeOnTheScreen();

      await press(/^Go back to the sheet/);
      await waitFor(() => expect(screen.queryByRole('header', { name: 'Change a linked amount?' })).toBeNull());
      expect((await stored(w, w.parent)).amount).toBe(paise(100000));
      expect(sheetTitle()).toBeOnTheScreen();

      await press('Save changes');
      await press(/^Save the new amount/);
      await screen.findByText('Spent ₹1,200 on Food & Groceries');
      expect((await stored(w, w.parent)).amount).toBe(paise(120000));
      expect((await stored(w, w.back)).backOfId).toBe(w.parent);
    });

    it('an edit that leaves the amount alone does not ask', async () => {
      const w = await world();
      await renderDetail(w, w.parent);
      await openEdit();
      await press(/^More: /);
      await fireEvent.changeText(screen.getByPlaceholderText('Note (optional)'), 'weekly shop');
      await press('Save changes');
      await screen.findByText('Spent ₹1,000 on Food & Groceries');
      expect(screen.queryByRole('header', { name: 'Change a linked amount?' })).toBeNull();
      expect((await stored(w, w.parent)).note).toBe('weekly shop');
    });

    it('a kind change on a parent with money back shows the service message', async () => {
      const w = await world();
      await renderDetail(w, w.parent);
      await openEdit();
      await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
      await fireEvent.press(screen.getAllByRole('button', { name: /^.+, 1 of \d+$/ })[0]!);
      await press('Save changes');
      const alert = await screen.findByRole('alert');
      expect(within(alert).getByText(ERROR_MESSAGES.back_parent_not_out!)).toBeOnTheScreen();
      expect((await stored(w, w.parent)).kind).toBe('out');
    });
  });

  describe('a money-back row (D-22)', () => {
    it('keeps its kind: one fixed chip, no category grid, a ceiling of the purchase, and the link sheet', async () => {
      const w = await world();
      await renderDetail(w, w.back);
      await openEdit();
      expect(screen.getByRole('radio', { name: 'Came back', checked: true })).toBeOnTheScreen();
      expect(screen.queryByRole('radio', { name: 'Spent' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Food & Groceries, \d+ of \d+$/ })).toBeNull();

      await keys('Clear amount', '1', '0', '0', '1');
      expect(screen.getByText('Money coming back can never exceed ₹1,000 on this purchase.')).toBeOnTheScreen();
      await keys('Clear amount', '4', '0', '0');
      await press('Save changes');
      expect(await screen.findByText('This entry is linked to the ₹1,000 purchase it came back from.')).toBeOnTheScreen();
      await press(/^Save the new amount/);
      await screen.findByText('Updated to ₹400');
      expect(await stored(w, w.back)).toMatchObject({ kind: 'back', amount: paise(40000), backOfId: w.parent });
    });
  });

  describe('the account row of a money-back or correction row is read-only (BD-54, MT-3)', () => {
    /** The row shows its name and account, is not a button, and opens no picker. */
    async function expectLocked(label: string, field: RegExp) {
      expect(screen.queryByRole('button', { name: field })).toBeNull();
      // Scoped to the sheet: the detail behind it has its own row of the same words.
      await fireEvent.press(within(screen.getByTestId('sheet')).getByLabelText(label));
      expect(screen.queryByLabelText('Account')).toBeNull();
    }

    it('shows "Into" for a money-back row, with no way to change it', async () => {
      const w = await world();
      await renderDetail(w, w.back);
      await openEdit();
      await expectLocked('Into, Bank', /^Into/);
    });

    it('shows "Account" for a correction, with no way to change it', async () => {
      const w = await world();
      const prompt = unwrap(await w.services.balanceChecks.prepare(w.cash));
      const result = unwrap(
        await w.services.balanceChecks.submit(w.cash, paise(prompt.appBalance - 10000), prompt.appBalance),
      );
      await renderDetail(w, result.createdTransactionId!);
      await openEdit();
      expect(screen.getByRole('radio', { name: 'Balance fix', checked: true })).toBeOnTheScreen();
      await expectLocked('Account, Cash', /^(Account|Paid from)/);
    });
  });

  it('an edit of a move from Outside keeps its source and label (P1-34)', async () => {
    const w = await world();
    const moved = unwrap(
      await w.services.transactions.record({
        chip: 'Moved',
        amount: paise(50000),
        date: '2026-08-15',
        time: '10:00',
        accountId: 'outside' as AccountId,
        destinationAccountId: w.bank,
        outsideLabel: 'Mutual fund',
      }),
    );
    await renderDetail(w, moved);
    await openEdit();
    expect(screen.getByRole('button', { name: 'From, Somewhere else (not tracked)' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'What for, Mutual fund' })).toBeOnTheScreen();
    await keys('Clear amount', '6', '0', '0');
    await press('Save changes');
    await screen.findByText('Moved ₹600 from Somewhere else (not tracked) to Bank');
    expect(await stored(w, moved)).toMatchObject({ fromAccountId: 'outside', outsideLabel: 'Mutual fund', amount: paise(60000) });
  });

  it('a stale write shows its message, keeps the sheet and the typed edits, and saves nothing', async () => {
    const w = await world();
    await renderDetail(w, w.plain);
    await openEdit();
    // Another write changes the row after the sheet opened.
    w.clock.set('2026-08-16T14:00:00+05:30');
    const current = await stored(w, w.plain);
    unwrap(await w.services.transactions.edit(w.plain, { expectedUpdatedAt: current.updatedAt, note: 'changed elsewhere' }));

    await keys('Clear amount', '7', '7', '7');
    await press('Save changes');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(ERROR_MESSAGES.stale_write!)).toBeOnTheScreen();
    expect(sheetTitle()).toBeOnTheScreen();
    expect(amountLine('₹777')).toBeOnTheScreen();
    expect(await stored(w, w.plain)).toMatchObject({ amount: paise(100000), note: 'changed elsewhere' });

    // The sheet took the stored row's new token: the same edits save on the second try.
    await press('Save changes');
    await screen.findByText('Spent ₹777 on Food & Groceries');
    expect(await stored(w, w.plain)).toMatchObject({ amount: paise(77700) });
  });

  describe('a masked amount (D-05c, D-05e)', () => {
    it('stays hidden in the sheet and the toast until the user types; an untouched amount keeps its stored value', async () => {
      const w = await world();
      await renderDetail(w, w.masked);
      await openEdit();
      // The detail's amount and the sheet's amount line both read as hidden.
      expect(screen.getAllByLabelText('Amount hidden')).toHaveLength(2);
      expect(screen.queryByText('₹5,000')).toBeNull();
      await press(/^More: /);
      await fireEvent.changeText(screen.getByPlaceholderText('Note (optional)'), 'march');
      await press('Save changes');
      await screen.findByText('Received ₹••••• on Salary');
      expect(await stored(w, w.masked)).toMatchObject({ amount: paise(500000), note: 'march' });
    });

    it('shows the figure once the user types a new amount', async () => {
      const w = await world();
      await renderDetail(w, w.masked);
      await openEdit();
      await keys('Clear amount', '6', '0', '0', '0');
      expect(amountLine('₹6,000')).toBeOnTheScreen();
      await press('Save changes');
      await screen.findByText('Received ₹6,000 on Salary');
      expect((await stored(w, w.masked)).amount).toBe(paise(600000));
    });
  });
});
