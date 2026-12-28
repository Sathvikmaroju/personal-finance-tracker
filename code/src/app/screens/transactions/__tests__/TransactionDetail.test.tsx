/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { balanceCheckRepository } from '../../../../data/repositories/balanceCheckRepository';
import { transactionRepository } from '../../../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { SYSTEM_IDS, type Transaction } from '../../../../domain/entities';
import { ERROR_MESSAGES } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../../../testfixtures/load';
import { ToastHost } from '../../../components/ToastHost';
import { formatMoneyDetail, formatMoneyRow, MASKED, MASKED_LABEL } from '../../../format/money';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
import { AddSheetHost } from '../../add/AddSheetHost';
import { TransactionDetailScreen } from '../TransactionDetailScreen';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.setTimeout(120000);

/** Transaction detail, delete and duplicate (phase-2 Task 36; S-08, BD-53, BD-12, BD-46, D-05e, FX-03, FX-09, C-21). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

function mockNavigation() {
  return { push: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => {}), getState: jest.fn(() => ({ routeNames: [] as string[] })) };
}

describe('TransactionDetailScreen over D-02 (doc 23)', () => {
  const spec = buildD02();
  let loaded: LoadedDataset;
  let s: AppServices;
  let rows: Transaction[];
  let nameOf: Map<string, string>;

  beforeAll(async () => {
    loaded = await loadDataset(spec);
    s = loaded.services;
    rows = await transactionRepository(loaded.db).listAll();
    nameOf = new Map((await s.accounts.listWithBalances(true)).map(({ account }) => [account.id, account.name] as const));
  });
  afterAll(async () => {
    await loaded.db.close();
  });
  beforeEach(() => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());

  const count = async () => (await transactionRepository(loaded.db).listAll()).length;
  const exists = async (id: string) => (await s.transactionQuery.getDetail(id)) !== null;
  const account = (id: string | null) => nameOf.get(id ?? '') ?? '';
  const backsOf = (id: string) => rows.filter((r) => r.backOfId === id);

  /** A Spent row paid from Bank that names a payee and has no money back. */
  const spentFromBank = () => {
    const row = rows.find((r) => r.kind === 'out' && account(r.fromAccountId) === 'Bank' && r.payeeId !== null && backsOf(r.id).length === 0);
    if (!row) throw new Error('no such row in D-02');
    return row;
  };
  const parentWithBack = () => {
    const row = rows.find((r) => r.kind === 'out' && backsOf(r.id).length === 1);
    if (!row) throw new Error('no such row in D-02');
    return row;
  };

  /** What the screen calls a row: its payee, else its category. */
  async function nameOfRow(t: Transaction): Promise<string> {
    const payee = (await s.transactionQuery.getDetail(t.id))!.payeeNames[t.id];
    if (payee !== undefined) return payee;
    return (await s.categories.list({ includeSystem: true })).find((c) => c.id === t.categoryId)!.name;
  }

  async function renderDetail(id: string) {
    const navigation = mockNavigation();
    const utils = await render(
      <ThemeProvider>
        <ServicesProvider services={s}>
          <ToastHost>
            <AddSheetHost>
              <TransactionDetailScreen navigation={navigation as never} route={{ params: { id } }} />
            </AddSheetHost>
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );
    return { ...utils, navigation };
  }

  /** A detail row is one element labelled "Key, value". */
  const row = (key: string, value?: string) =>
    screen.getByLabelText(value === undefined ? new RegExp(`^${key}, `) : `${key}, ${value}`);

  it('looks account names up without reading any balances', async () => {
    const withBalances = jest.spyOn(s.accounts, 'listWithBalances');
    await renderDetail(spentFromBank().id);
    expect(await screen.findByLabelText('Paid from, Bank')).toBeOnTheScreen();
    expect(withBalances).not.toHaveBeenCalled();
  });

  it('a Spent row: the signed amount, the payee as the headline, the rows and the account effect', async () => {
    const t = spentFromBank();
    const payee = (await s.transactionQuery.getDetail(t.id))!.payeeNames[t.id];
    await renderDetail(t.id);
    expect(await screen.findByText(formatMoneyDetail(t.amount, '−'))).toBeOnTheScreen();
    expect(screen.getByRole('header')).toHaveTextContent(payee);
    expect(screen.getByText(`Bank went down by ${formatMoneyRow(t.amount, 'none')}`)).toBeOnTheScreen();
    expect(row('Paid from', 'Bank')).toBeOnTheScreen();
    expect(row('Payee', payee)).toBeOnTheScreen();
    expect(row('When')).toBeOnTheScreen();
    expect(row('Category')).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Kind, (Must-pay|Flexible)/)).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^To, /)).toBeNull();
    // Phase 2 actions in order: Edit (Task 43), Duplicate to today, Delete.
    const actions = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel);
    expect(actions.filter((a) => ['Edit', 'Duplicate to today', 'Delete'].includes(a))).toEqual(['Edit', 'Duplicate to today', 'Delete']);
  });

  it('a Received row: a plus sign, "Into", and the account went up', async () => {
    const t = rows.find((r) => r.kind === 'in' && account(r.toAccountId) === 'Bank')!;
    await renderDetail(t.id);
    expect(await screen.findByText(formatMoneyDetail(t.amount, '+'))).toBeOnTheScreen();
    expect(row('Into', 'Bank')).toBeOnTheScreen();
    expect(screen.getByText(`Bank went up by ${formatMoneyRow(t.amount, 'none')}`)).toBeOnTheScreen();
  });

  it('a Moved row shows no sign (D-13, BD-12), "From" and "To", and names both accounts; a card owes less', async () => {
    const t = rows.find((r) => r.kind === 'move' && account(r.toAccountId) === 'Card')!;
    await renderDetail(t.id);
    const plain = formatMoneyDetail(t.amount, 'none');
    expect(await screen.findByText(plain)).toBeOnTheScreen();
    expect(screen.queryByText(`−${plain}`)).toBeNull();
    expect(screen.queryByText(`+${plain}`)).toBeNull();
    expect(row('From', account(t.fromAccountId))).toBeOnTheScreen();
    expect(row('To', 'Card')).toBeOnTheScreen();
    expect(screen.getByText('Money moved')).toBeOnTheScreen();
    const short = formatMoneyRow(t.amount, 'none');
    expect(screen.getByText(`${account(t.fromAccountId)} went down by ${short} and Card owes ${short} less`)).toBeOnTheScreen();
  });

  const bankId = () => [...nameOf].find(([, name]) => name === 'Bank')![0];

  it('a Moved row to Somewhere else says so and names only the account you track', async () => {
    const id = unwrap(
      await s.transactions.record({ chip: 'Moved', amount: paise(50000), date: s.clock.today(), accountId: bankId(), destinationAccountId: SYSTEM_IDS.outside }),
    );
    await renderDetail(id);
    expect(await screen.findByText('₹500.00')).toBeOnTheScreen();
    expect(row('To', 'Somewhere else')).toBeOnTheScreen();
    expect(screen.getByText('Bank went down by ₹500')).toBeOnTheScreen();
  });

  it('a Moved row to Somewhere else shows the label the user gave it', async () => {
    const id = unwrap(
      await s.transactions.record({
        chip: 'Moved',
        amount: paise(70000),
        date: s.clock.today(),
        accountId: bankId(),
        destinationAccountId: SYSTEM_IDS.outside,
        outsideLabel: 'Mutual fund',
      }),
    );
    await renderDetail(id);
    expect(await screen.findByText('₹700.00')).toBeOnTheScreen();
    expect(row('To', 'Mutual fund')).toBeOnTheScreen();
  });

  it('a parent with money back: "Came back" rows, the figure still counted, and the linked card opens the back', async () => {
    const parent = parentWithBack();
    const [back] = backsOf(parent.id);
    const part = back.amount < parent.amount;
    const { navigation } = await renderDetail(parent.id);
    expect(await screen.findByText(formatMoneyDetail(parent.amount, '−'))).toBeOnTheScreen();
    expect(
      row(part ? 'Came back in part' : 'Came back in full', `${formatMoneyRow(back.amount, 'none')} of ${formatMoneyRow(parent.amount, 'none')}`),
    ).toBeOnTheScreen();
    if (part) expect(row('Still counted as spending', formatMoneyRow(paise(parent.amount - back.amount), 'none'))).toBeOnTheScreen();
    else expect(screen.queryByLabelText(/^Still counted as spending, /)).toBeNull();
    expect(screen.getByText('Money that came back')).toBeOnTheScreen();
    // A money-back row carries the name of the row it came back from, not its account (prototype 4566).
    await fireEvent.press(screen.getByRole('button', { name: `${formatMoneyRow(back.amount, 'none')} came back, ${await nameOfRow(parent)}` }));
    expect(navigation.push).toHaveBeenCalledWith('TransactionDetail', { id: back.id });
  });

  it('a money-back row shows a plus sign and the row it came back from', async () => {
    const back = rows.find((r) => r.kind === 'back')!;
    const { navigation } = await renderDetail(back.id);
    expect(await screen.findByText(formatMoneyDetail(back.amount, '+'))).toBeOnTheScreen();
    expect(screen.getByText('This came back from')).toBeOnTheScreen();
    expect(row('Into')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Duplicate to today' })).toBeNull(); // the service refuses this kind
    await fireEvent.press(screen.getByRole('button', { name: /^₹[\d,.]+ spent, / }));
    expect(navigation.push).toHaveBeenCalledWith('TransactionDetail', { id: back.backOfId });
  });

  it('a masked amount shows the mask, says "Amount hidden", and leaves no digit of it anywhere (D-05e, BD-46)', async () => {
    const t = rows.find((r) => r.kind === 'in' && account(r.toAccountId) === 'Bank')!;
    unwrap(await s.preferences.setHideAll(true));
    try {
      await renderDetail(t.id);
      expect(await screen.findByText(MASKED)).toBeOnTheScreen();
      expect(screen.getByLabelText(MASKED_LABEL)).toBeOnTheScreen();
      expect(screen.getByText('Hidden. Turn off private to see it.')).toBeOnTheScreen();
      expect(screen.queryByText(formatMoneyDetail(t.amount, '+'))).toBeNull();
      expect(screen.queryByText(/went up by/)).toBeNull();
    } finally {
      unwrap(await s.preferences.setHideAll(false));
    }
  });

  it('delete asks first: the row, the linked record, a button that names the cost; "Keep it" changes nothing', async () => {
    const parent = parentWithBack();
    const before = await count();
    await renderDetail(parent.id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this?')).toBeOnTheScreen();
    expect(screen.getByText(/This will also delete .* that came back on /)).toBeOnTheScreen();
    expect(screen.getByText(/Your balances will change to match\. You can undo straight after\./)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Delete both' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByText('Delete this?')).toBeNull());
    expect(await count()).toBe(before);
  });

  it('deleting a money-back row names the row it came back from, not "transaction"', async () => {
    const back = rows.find((r) => r.kind === 'back')!;
    const parent = rows.find((r) => r.id === back.backOfId)!;
    await renderDetail(back.id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(new RegExp(`^${formatMoneyRow(back.amount, 'none')} · ${await nameOfRow(parent)} · `))).toBeOnTheScreen();
    expect(screen.queryByText(/· transaction ·/)).toBeNull();
  });

  it('delete all 3: the button counts the rows that go, the toast says 2 linked records, and Undo restores all', async () => {
    // A fresh parent with two refunds, so this test leaves the rows other tests use alone.
    const bank = bankId();
    const parentId = unwrap(
      await s.transactions.record({ chip: 'Spent', amount: paise(100000), date: s.clock.today(), accountId: bank, categoryId: spentFromBank().categoryId! }),
    );
    const parent = unwrap(await s.transactions.get(parentId));
    const repo = transactionRepository(loaded.db);
    for (const [id, amount] of [['refund-a', 20000], ['refund-b', 30000]] as const) {
      await repo.insert({ ...parent, id, kind: 'back', amount: paise(amount), fromAccountId: null, toAccountId: bank, categoryId: null, payeeId: null, essential: null, repeating: null, backOfId: parentId });
    }
    const before = await count();
    const { navigation } = await renderDetail(parentId);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('button', { name: 'Delete all 3' })).toBeOnTheScreen();
    expect(screen.getByText(/This will also delete:[\s\S]*· .* that came back on [\s\S]*· .* that came back on /)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete all 3' }));
    expect(await screen.findByText('Deleted with 2 linked records')).toBeOnTheScreen();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(await count()).toBe(before - 3);

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await count()).toBe(before));
    for (const id of [parentId, 'refund-a', 'refund-b']) expect(await exists(id)).toBe(true);
  });

  it('while the delete runs, both sheet buttons are disabled', async () => {
    const t = spentFromBank();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const real = s.transactions.delete.bind(s.transactions);
    jest.spyOn(s.transactions, 'delete').mockImplementation(async (...args) => {
      await gate;
      return real(...args);
    });
    const { navigation } = await renderDetail(t.id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    const sheet = await screen.findByTestId('sheet');
    const confirmButtons = within(sheet).getAllByRole('button', { name: 'Delete' });
    await fireEvent.press(confirmButtons[confirmButtons.length - 1]);
    await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Keep it' })).toBeDisabled());
    expect(within(sheet).getAllByRole('button', { name: 'Delete' }).pop()).toBeDisabled();
    release();
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await exists(t.id)).toBe(true));
  });

  it('delete a parent with money back: goes back, shows "Deleted with 1 linked record", and Undo restores both', async () => {
    const parent = parentWithBack();
    const [back] = backsOf(parent.id);
    const before = await count();
    const { navigation } = await renderDetail(parent.id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete both' }));
    expect(await screen.findByText('Deleted with 1 linked record')).toBeOnTheScreen();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(await exists(parent.id)).toBe(false);
    expect(await exists(back.id)).toBe(false);
    expect(await count()).toBe(before - 2);

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await count()).toBe(before));
    expect(await exists(parent.id)).toBe(true);
    expect(await exists(back.id)).toBe(true);
  });

  it('delete a row with nothing linked: the button reads "Delete", the toast "Deleted", and Undo restores it', async () => {
    const t = spentFromBank();
    const { navigation } = await renderDetail(t.id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this?')).toBeOnTheScreen();
    expect(screen.queryByText(/This will also delete/)).toBeNull();
    // The sheet's own button and the screen's both read "Delete": the sheet's is the last one.
    const buttons = screen.getAllByRole('button', { name: 'Delete' });
    await fireEvent.press(buttons[buttons.length - 1]);
    expect(await screen.findByText('Deleted')).toBeOnTheScreen();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(await exists(t.id)).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await exists(t.id)).toBe(true));
  });

  it('duplicate adds a copy dated today with no links, shows "Copied to today", and Undo removes it (FX-09)', async () => {
    const parent = parentWithBack();
    const before = await count();
    await renderDetail(parent.id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Duplicate to today' }));
    expect(await screen.findByText('Copied to today')).toBeOnTheScreen();
    const after = await transactionRepository(loaded.db).listAll();
    expect(after).toHaveLength(before + 1);
    const known = new Set(rows.map((r) => r.id));
    const copy = after.find((r) => !known.has(r.id) && r.kind === 'out' && r.amount === parent.amount && r.date === s.clock.today())!;
    expect(copy).toBeDefined();
    expect([copy.backOfId, copy.groupId, copy.commitmentId]).toEqual([null, null, null]);
    expect((await s.transactionQuery.getDetail(copy.id))!.backs).toEqual([]);

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await count()).toBe(before));
  });

  it.each(['paid from', 'moved to'])('offers no copy when the account it was %s is archived (the service refuses it)', async (side) => {
    const t =
      side === 'paid from' ? spentFromBank() : rows.find((r) => r.kind === 'move' && account(r.toAccountId) === 'Card')!;
    const archivedId = side === 'paid from' ? t.fromAccountId : t.toAccountId;
    const all = await s.accounts.listUser(true);
    jest.spyOn(s.accounts, 'listUser').mockResolvedValue(all.map((a) => (a.id === archivedId ? { ...a, isArchived: true } : a)));
    await renderDetail(t.id);
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Duplicate to today' })).toBeNull();
  });

  it('a starting balance offers no copy and cannot be deleted here: the service message shows inline', async () => {
    const start = rows.find((r) => r.kind === 'start')!;
    const before = await count();
    const { navigation } = await renderDetail(start.id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(screen.queryByRole('button', { name: 'Duplicate to today' })).toBeNull();
    const sheet = await screen.findByTestId('sheet');
    const buttons = within(sheet).getAllByRole('button', { name: 'Delete' });
    await fireEvent.press(buttons[buttons.length - 1]);
    expect(await within(sheet).findByText(ERROR_MESSAGES.start_row)).toBeOnTheScreen();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(await count()).toBe(before);
  });

  it('a missing or already-deleted row shows the not-found state: "—" and "Deleted", and no actions', async () => {
    await renderDetail('no-such-id');
    expect(await screen.findByText('Deleted')).toBeOnTheScreen();
    expect(screen.getByText('—')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Duplicate to today' })).toBeNull();
  });
});

describe('TransactionDetailScreen: a correction explains its balance check (T-69)', () => {
  afterEach(() => jest.restoreAllMocks());

  async function seeded() {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('detail-check') }));
    const bank = unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(500000) }));
    return { db, s, bank };
  }

  /** Checks the account at `appBalance + offset` paise and returns the correction's id. */
  async function check(s: AppServices, accountId: string, offset: number) {
    const { appBalance } = unwrap(await s.balanceChecks.prepare(accountId));
    const result = unwrap(await s.balanceChecks.submit(accountId, paise(appBalance + offset), appBalance));
    return { id: result.createdTransactionId!, checkId: result.checkId };
  }

  async function renderDetail(s: AppServices, id: string) {
    await render(
      <ThemeProvider>
        <ServicesProvider services={s}>
          <ToastHost>
            <AddSheetHost>
              <TransactionDetailScreen navigation={mockNavigation() as never} route={{ params: { id } }} />
            </AddSheetHost>
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );
    await screen.findByRole('button', { name: 'Delete' });
  }

  it('shows the check date, the app figure and the counted figure, and no list of rows', async () => {
    const { s, bank } = await seeded();
    const { id } = await check(s, bank, -20000);
    await renderDetail(s, id);
    expect(screen.getByLabelText(/^Checked on, \d{1,2} \w{3}$/)).toBeOnTheScreen();
    expect(screen.getByLabelText('App figure then, ₹5,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('You entered, ₹4,800')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^Counts as, /)).toBeNull();
    expect(screen.queryByText('Recorded together')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Duplicate to today' })).toBeNull(); // the service refuses this kind
  });

  it('a card that owes less than recorded also says it is not spending or money received (D-18a)', async () => {
    const { s } = await seeded();
    const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(300000), dueDay: 5 }));
    const { id } = await check(s, card, 100000);
    await renderDetail(s, id);
    expect(screen.getByLabelText('App figure then, owed ₹3,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('You entered, owed ₹2,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Counts as, Not spending or money received')).toBeOnTheScreen();
  });

  it('hides both balance figures when the account balance is hidden', async () => {
    const { s, bank } = await seeded();
    const { id } = await check(s, bank, -20000);
    unwrap(await s.preferences.setHideAll(true));
    await renderDetail(s, id);
    expect(screen.getByLabelText(`App figure then, ${MASKED_LABEL}`)).toBeOnTheScreen();
    expect(screen.getByLabelText(`You entered, ${MASKED_LABEL}`)).toBeOnTheScreen();
    expect(screen.queryByText('₹5,000')).toBeNull();
    expect(screen.queryByText('₹4,800')).toBeNull();
  });

  it('a correction whose check was reverted shows no check rows', async () => {
    const { db, s, bank } = await seeded();
    const { id, checkId } = await check(s, bank, -20000);
    const repo = balanceCheckRepository(db);
    const stored = (await repo.getById(checkId))!;
    await repo.update({ ...stored, outcome: 'ignored', resultingTransactionId: null, undoneAt: stored.checkedAt });
    await renderDetail(s, id);
    expect(screen.queryByLabelText(/^(Checked on|App figure then|You entered), /)).toBeNull();
  });
});

describe('TransactionDetailScreen while loading', () => {
  afterEach(() => jest.useRealTimers());

  it('shows nothing for 300 ms, then a skeleton labelled "Loading"', async () => {
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('detail-loading') }));
    const services = { ...s, transactionQuery: { ...s.transactionQuery, getDetail: () => new Promise<never>(() => {}) } };
    jest.useFakeTimers();
    await render(
      <ThemeProvider>
        <ServicesProvider services={services}>
          <ToastHost>
            <AddSheetHost>
              <TransactionDetailScreen navigation={mockNavigation() as never} route={{ params: { id: 'any' } }} />
            </AddSheetHost>
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });
});

/** Phase 5 T26 (brief 5.16, NC5-87 to 89a, FX-46): a row that pays a regular bill names it. */
describe('TransactionDetailScreen: a row that pays a bill', () => {
  const DUE = '2026-08-20';

  async function world() {
    const clock = testClock(ANCHOR_TIMESTAMP);
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('detail-bill') }));
    const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
    const category = (await s.categories.list()).find((c) => c.kind === 'out')!.id;
    const bill = unwrap(
      await s.commitments.create({ name: 'Rent', kind: 'out', categoryId: category, payeeName: 'Landlord', accountId: bank, expected: paise(1800000), cadence: 'monthly', nextDue: DUE }),
    );
    const pay = async (amount: number, linked = false) =>
      unwrap(
        await s.transactions.record({
          chip: 'Spent',
          amount: paise(amount),
          accountId: bank,
          categoryId: category,
          payeeName: 'Landlord',
          date: clock.today(),
          ...(linked ? { bill: { commitmentId: bill, dueDate: DUE } } : {}),
        }),
      );
    return { s, db, clock, bill, pay };
  }

  async function renderDetail(s: AppServices, id: string, routeNames: string[] = []) {
    const navigation = { ...mockNavigation(), getState: () => ({ routeNames }) };
    await render(
      <ThemeProvider>
        <ServicesProvider services={s}>
          <ToastHost>
            <AddSheetHost>
              <TransactionDetailScreen navigation={navigation as never} route={{ params: { id } }} />
            </AddSheetHost>
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );
    await screen.findByLabelText('Paid from, Bank');
    return navigation;
  }

  const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

  beforeEach(() => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());

  it('an automatically matched payment shows the bill and its due date', async () => {
    const w = await world();
    await renderDetail(w.s, await w.pay(1800000));
    expect(screen.getByLabelText('Bill, Rent · due 20 Aug')).toBeOnTheScreen();
    await w.db.close();
  });

  it('a manual link says "linked by you"', async () => {
    const w = await world();
    await renderDetail(w.s, await w.pay(500000, true));
    expect(screen.getByLabelText('Bill, Rent · due 20 Aug · linked by you')).toBeOnTheScreen();
    await w.db.close();
  });

  it('a row that pays no bill shows no Bill row, and its delete sheet no bill line', async () => {
    const w = await world();
    await renderDetail(w.s, await w.pay(500000));
    expect(screen.queryByLabelText(/^Bill, /)).toBeNull();
    await press('Delete');
    await screen.findByRole('header', { name: 'Delete this?' });
    expect(screen.queryByText(/will no longer count this payment/)).toBeNull();
    await w.db.close();
  });

  it('the Bill row opens Bill where the stack has it', async () => {
    const w = await world();
    const navigation = await renderDetail(w.s, await w.pay(1800000), ['TransactionDetail', 'Bill']);
    await press('Bill, Rent · due 20 Aug');
    expect(navigation.push).toHaveBeenCalledWith('Bill', { commitmentId: w.bill });
    await w.db.close();
  });

  it('the Bill row is not a button where the stack has no Bill', async () => {
    const w = await world();
    await renderDetail(w.s, await w.pay(1800000), ['TransactionDetail']);
    expect(screen.getByLabelText('Bill, Rent · due 20 Aug')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Bill, / })).toBeNull();
    await w.db.close();
  });

  /** A linked payment of the August date, read in September, so that the date is overdue once unpaid. */
  async function paidInAugust() {
    const w = await world();
    const id = await w.pay(1800000, true);
    w.clock.set('2026-09-05T10:00:00+05:30');
    const navigation = await renderDetail(w.s, id);
    await press('Delete');
    return { w, id, navigation };
  }

  it('the delete sheet says the bill will no longer count the payment', async () => {
    const { w } = await paidInAugust();
    expect(await screen.findByText(/The Rent bill for 20 Aug will no longer count this payment\./)).toBeOnTheScreen();
    await w.db.close();
  });

  it('after Delete the bill is overdue', async () => {
    const { w, id, navigation } = await paidInAugust();
    await fireEvent.press(within(await screen.findByTestId('sheet')).getAllByRole('button', { name: 'Delete' }).pop()!);
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    expect(await w.s.commitments.billFor(id)).toBeNull();
    const bill = (await w.s.commitments.detail(w.bill))!;
    expect(bill.matched).toEqual([]);
    expect((await w.s.commitments.list())[0].overdue.map((o) => o.dueDate)).toContain(DUE);
    await w.db.close();
  });

  it('a changed amount asks first and names the bill, even with nothing else linked', async () => {
    const w = await world();
    const id = await w.pay(1800000, true);
    await renderDetail(w.s, id);
    await press('Edit');
    for (const key of ['Clear amount', '1', '7', '0', '0', '0']) await press(key);
    await press('Save changes');
    expect(await screen.findByRole('header', { name: 'Change a linked amount?' })).toBeOnTheScreen();
    expect(screen.getByText('This entry is linked to the Rent bill it pays.')).toBeOnTheScreen();
    await press(/^Save the new amount/);
    expect(await screen.findByText('−₹17,000.00')).toBeOnTheScreen();
    expect(screen.getByLabelText('Bill, Rent · due 20 Aug · linked by you')).toBeOnTheScreen();
    await w.db.close();
  });

  it('an automatically matched payment keeps its Bill row after an amount change of more than 20 %', async () => {
    const w = await world();
    await renderDetail(w.s, await w.pay(1800000));
    await press('Edit');
    for (const key of ['Clear amount', '1', '0', '0', '0', '0']) await press(key);
    await press('Save changes');
    await press(/^Save the new amount/);
    expect(await screen.findByText('−₹10,000.00')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Bill, Rent · due 20 Aug')).toBeOnTheScreen();
    await w.db.close();
  });
});
