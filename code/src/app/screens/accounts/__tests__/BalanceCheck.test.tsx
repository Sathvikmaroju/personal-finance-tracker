/// <reference types="node" />
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Text } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { ERROR_MESSAGES } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { LOAD_FAILED } from '../../../components/ScreenParts';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider, useServices, useWriteTick } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { BalanceCheckSheet } from '../BalanceCheckSheet';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.setTimeout(120000);

/** S-14, the balance-check sheet (Phase 3 Task 19; Phase 3 brief §5.1, T-60, T-62, T-67, D-18a, P1-36). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

describe('the balance-check sheet', () => {
  let db: SqlDatabase;
  let s: AppServices;
  let cash: string;
  let card: string;
  const onClose = jest.fn();
  const onDone = jest.fn();

  beforeEach(async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    onClose.mockClear();
    onDone.mockClear();
    db = openNodeSqliteDatabase(':memory:');
    s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('pf-tracker-v1:t19') }));
    cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(300000) }));
    card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(1840000), dueDay: 5 }));
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await db.close();
  });

  const balance = async (id: string) => unwrap(await s.accounts.balance(id));
  const version = () => s.transactionQuery.dataVersion();

  const tree = (accountId: string, visible: boolean) => (
    <ThemeProvider>
      <ServicesProvider services={s}>
        <ToastHost>
          <BalanceCheckSheet visible={visible} accountId={accountId} onClose={onClose} onDone={onDone} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );

  async function open(accountId: string) {
    const view = await render(tree(accountId, true));
    // The figure label is the first thing the read brings.
    expect(await screen.findByText(/^App thinks /)).toBeOnTheScreen();
    return view;
  }

  const button = (name: string) => screen.getByRole('button', { name });
  const press = async (name: string) => fireEvent.press(button(name));
  const input = () => screen.getByLabelText('Actual amount counted');
  const type = async (text: string) => fireEvent.changeText(input(), text);
  const statusBox = () => screen.getByTestId('balance-status');

  it('an asset: the title, the figure, the labelled input, and a disabled first action', async () => {
    await open(cash);
    expect(screen.getByRole('header', { name: 'Check Cash' })).toBeOnTheScreen();
    expect(screen.getByText('App thinks you have')).toBeOnTheScreen();
    expect(screen.getByText('₹3,000')).toBeOnTheScreen();
    expect(screen.getByText('What is actually there')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Count it and type the amount')).toBeOnTheScreen();
    // An overdrawn balance can be typed (P1-36): Android's `numeric` keyboard has a minus key, `decimal-pad` does not.
    expect(input()).toHaveProp('keyboardType', 'numeric');
    expect(button('Enter what you counted')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Not now — I will look for it' })).toBeNull();
  });

  it('the status box is a polite live region that announces the diff line and body', async () => {
    await open(cash);
    expect(statusBox()).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(statusBox()).toHaveProp('role', 'status');
    expect(within(statusBox()).queryByText(/./)).toBeNull();
    await type('2660');
    expect(within(statusBox()).getByText('₹340 less than expected')).toBeOnTheScreen();
    expect(within(statusBox()).getByText(/^Most likely some spending never got recorded\./)).toBeOnTheScreen();
    expect(button('Record ₹340 of spending I missed')).toBeEnabled();
    expect(button('Not now — I will look for it')).toBeEnabled();
  });

  it('a fix closes, toasts "Recorded ₹X" with Undo, and the Undo restores the balance', async () => {
    await open(cash);
    await type('2660');
    await press('Record ₹340 of spending I missed');
    expect(await screen.findByText('Recorded ₹340')).toBeOnTheScreen();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(await balance(cash)).toBe(266000);

    await press('Undo');
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(2));
    expect(await balance(cash)).toBe(300000);
    expect((await s.balanceChecks.lastChecks()).get(cash)?.state).toBe('notFixed');
  });

  it('a match reads "Mark as checked" and toasts without Undo', async () => {
    await open(cash);
    await type('3000');
    expect(screen.getByText('That matches exactly')).toBeOnTheScreen();
    expect(screen.getByText('Your record is keeping up with reality.')).toBeOnTheScreen();
    await press('Mark as checked');
    expect(await screen.findByText('Cash matched')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect((await s.balanceChecks.lastChecks()).get(cash)?.state).toBe('matched');
  });

  it('"Not now" closes and writes nothing (T-67)', async () => {
    const before = await version();
    await open(cash);
    await type('2660');
    await press('Not now — I will look for it');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(await version()).toBe(before);
    expect((await s.balanceChecks.lastChecks()).size).toBe(0);
  });

  it('"-1200" is accepted on Cash and records the gap', async () => {
    await open(cash);
    await type('-1200');
    expect(screen.getByText('₹4,200 less than expected')).toBeOnTheScreen();
    await press('Record ₹4,200 of spending I missed');
    expect(await screen.findByText('Recorded ₹4,200')).toBeOnTheScreen();
    expect(await balance(cash)).toBe(-120000);
  });

  it('a card: owed copy, the typed owed figure recorded as owed', async () => {
    await open(card);
    expect(screen.getByText('App thinks you owe')).toBeOnTheScreen();
    expect(screen.getByText('₹18,400')).toBeOnTheScreen();
    expect(screen.getByText('What you actually owe')).toBeOnTheScreen();
    expect(input()).toHaveProp('keyboardType', 'decimal-pad');

    await type('-1200');
    expect(button('Enter what you counted')).toBeDisabled();

    await type('19000');
    expect(screen.getByText('₹600 more owed than recorded')).toBeOnTheScreen();
    await press('Record ₹600 of spending I missed');
    expect(await screen.findByText('Recorded ₹600')).toBeOnTheScreen();
    expect(await balance(card)).toBe(-1900000);
  });

  it('a card that owes less: its own words, and the owed figure goes down', async () => {
    await open(card);
    await type('18000');
    expect(screen.getByText('You owe ₹400 less than recorded')).toBeOnTheScreen();
    expect(
      screen.getByText('I can log it as “Not recorded” so what you owe is true again. It does not count as spending or money received.'),
    ).toBeOnTheScreen();
    await press('Record ₹400 less owed');
    expect(await screen.findByText('Recorded ₹400')).toBeOnTheScreen();
    expect(await balance(card)).toBe(-1800000);
  });

  it('a private account shows no figure, no input and no action (NC3-7)', async () => {
    const stored = (await s.accounts.listActive()).find((a) => a.id === cash)!;
    unwrap(await s.accounts.update(cash, { expectedUpdatedAt: stored.updatedAt, isPrivate: true }));
    await open(cash);
    expect(screen.getByText('₹•••••')).toBeOnTheScreen();
    expect(screen.getByLabelText('App thinks you have, Amount hidden')).toBeOnTheScreen();
    expect(screen.getByText('This balance is hidden. Turn off private or Hide all to check it.')).toBeOnTheScreen();
    expect(screen.queryByText(/3,000/)).toBeNull();
    expect(screen.queryByLabelText('Actual amount counted')).toBeNull();
    // The sheet's own close button is the only button left (and the backdrop behind it).
    expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Close', 'Close']);
  });

  it('Hide all masks the sheet too', async () => {
    unwrap(await s.preferences.setHideAll(true));
    await open(card);
    expect(screen.getByText('₹•••••')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Actual amount counted')).toBeNull();
  });

  it('a balance that changed after the sheet opened shows the message, reads again, and keeps the typed text', async () => {
    await open(cash);
    await type('2660');
    const category = (await s.categories.list()).find((c) => c.name === 'Eating Out')!;
    unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(10000), date: '2026-08-16', accountId: cash, categoryId: category.id }));

    await press('Record ₹340 of spending I missed');
    expect(await screen.findByText(ERROR_MESSAGES.stale_write!)).toBeOnTheScreen();
    expect(await screen.findByText('₹2,900')).toBeOnTheScreen();
    expect(input()).toHaveDisplayValue('2660');
    expect(screen.getByText('₹240 less than expected')).toBeOnTheScreen();
    expect(onClose).not.toHaveBeenCalled();
    expect((await s.balanceChecks.lastChecks()).size).toBe(0);

    await press('Record ₹240 of spending I missed');
    expect(await screen.findByText('Recorded ₹240')).toBeOnTheScreen();
  });

  it('a failed write shows the plain message and keeps the sheet open', async () => {
    jest.spyOn(s.balanceChecks, 'submit').mockRejectedValue(new Error('disk'));
    await open(cash);
    await type('2660');
    await press('Record ₹340 of spending I missed');
    expect(await screen.findByText(ERROR_MESSAGES.write_failed!)).toBeOnTheScreen();
    expect(input()).toHaveDisplayValue('2660');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a second tap while the first save is pending stores one check, and closing is held', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const real = s.balanceChecks.submit.bind(s.balanceChecks);
    const submit = jest.spyOn(s.balanceChecks, 'submit').mockImplementation(async (...args) => {
      await gate;
      return real(...args);
    });
    await open(cash);
    await type('2660');
    await press('Record ₹340 of spending I missed');
    await press('Record ₹340 of spending I missed');
    await press('Not now — I will look for it');
    await fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();
    release();
    expect(await screen.findByText('Recorded ₹340')).toBeOnTheScreen();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a failed read on open says so (BD-54)', async () => {
    jest.spyOn(s.balanceChecks, 'prepare').mockRejectedValue(new Error('disk'));
    await render(tree(cash, true));
    expect(await screen.findByText(LOAD_FAILED)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Actual amount counted')).toBeNull();
  });

  it('a refused read shows its own message', async () => {
    unwrap(await s.accounts.create({ name: 'Old', subtype: 'bank', openingBalance: paise(0) }));
    const old = (await s.accounts.listActive()).find((a) => a.name === 'Old')!;
    unwrap(await s.accounts.archive(old.id));
    await render(tree(old.id, true));
    expect(await screen.findByText(ERROR_MESSAGES.account_archived!)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Actual amount counted')).toBeNull();
  });

  it('each opening starts empty and reads again', async () => {
    const view = await open(cash);
    await type('2660');
    await view.rerender(tree(cash, false));
    const category = (await s.categories.list()).find((c) => c.name === 'Eating Out')!;
    unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(10000), date: '2026-08-16', accountId: cash, categoryId: category.id }));
    await view.rerender(tree(cash, true));
    expect(await screen.findByText('₹2,900')).toBeOnTheScreen();
    expect(input()).toHaveDisplayValue('');
  });
});

describe('the write tick', () => {
  it('a submitted check and an undone fix each bump the write tick, like every other write', async () => {
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('pf-tracker-v1:t19-tick') }));
    const cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(300000) }));
    let observed: AppServices | null = null;
    function Probe() {
      observed = useServices();
      return <Text>{`tick ${useWriteTick()}`}</Text>;
    }
    await render(
      <ServicesProvider services={s}>
        <Probe />
      </ServicesProvider>,
    );
    expect(screen.getByText('tick 0')).toBeOnTheScreen();
    const result = unwrap(await observed!.balanceChecks.submit(cash, paise(266000), paise(300000)));
    expect(await screen.findByText('tick 1')).toBeOnTheScreen();
    unwrap(await observed!.balanceChecks.undo(result.checkId));
    expect(await screen.findByText('tick 2')).toBeOnTheScreen();
    await db.close();
  });
});
