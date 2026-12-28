/// <reference types="node" />
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { transactionRepository } from '../../../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { constraintViolation, ERROR_MESSAGES } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import { err, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider, useServices, useWriteTick } from '../../../ServicesContext';
import { Text } from 'react-native';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { AddSheetHost } from '../../add/AddSheetHost';
import { TransactionDetailScreen } from '../TransactionDetailScreen';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.setTimeout(120000);

/** "Mark money came back" and the refund sheet (Phase 3 Task 15; C-34, D-23, BD-03, brief §5.6, T-08). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

const TODAY = '2026-08-16';
const FIRST = 'Mark money came back';
const MORE = 'More of it came back';

describe('money came back, from the transaction detail', () => {
  let db: SqlDatabase;
  let s: AppServices;
  let bank: string;
  let cash: string;
  let purchase: string;

  beforeEach(async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    db = openNodeSqliteDatabase(':memory:');
    s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('pf-tracker-v1:t15') }));
    bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(500000) }));
    cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    purchase = await spend('2026-08-10');
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await db.close();
  });

  async function spend(date: string): Promise<string> {
    const category = (await s.categories.list()).find((c) => c.name === 'Eating Out')!;
    return unwrap(
      await s.transactions.record({ chip: 'Spent', amount: paise(100000), date, accountId: bank, categoryId: category.id, payeeName: 'Cafe' }),
    );
  }

  const backs = (id = purchase) => transactionRepository(db).listBacksOf(id);

  async function renderDetail(id = purchase) {
    const navigation = { push: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => {}), getState: jest.fn(() => ({ routeNames: [] as string[] })) };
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
  }

  const button = (name: string | RegExp) => screen.getByRole('button', { name });
  const press = async (name: string | RegExp) => fireEvent.press(button(name));
  const type = async (text: string) => fireEvent.changeText(screen.getByLabelText('Amount that came back'), text);
  /** The sheet's own close button: the backdrop behind it is also labelled "Close". */
  const closeSheet = async () => fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Close' }));

  async function openSheet(action = FIRST, id = purchase) {
    await renderDetail(id);
    await fireEvent.press(await screen.findByRole('button', { name: action }));
    expect(await screen.findByRole('header', { name: 'Money came back' })).toBeOnTheScreen();
  }

  it('before any money is back, the action reads "Mark money came back"', async () => {
    await renderDetail();
    expect(await screen.findByRole('button', { name: FIRST })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: MORE })).toBeNull();
  });

  it('after a part, the action reads "More of it came back" and the sheet shows what is left', async () => {
    unwrap(await s.transactions.recordMoneyBack(purchase, paise(30000), TODAY, bank));
    await openSheet(MORE);
    expect(screen.getByText('Left on this purchase, after ₹300 already back')).toBeOnTheScreen();
    expect(within(screen.getByTestId('sheet')).getByText('₹700')).toBeOnTheScreen();
  });

  it('with nothing left, there is no money-back action (T-08)', async () => {
    unwrap(await s.transactions.recordMoneyBack(purchase, paise(100000), TODAY, bank));
    await renderDetail();
    expect(await screen.findByRole('button', { name: 'Duplicate to today' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: FIRST })).toBeNull();
    expect(screen.queryByRole('button', { name: MORE })).toBeNull();
  });

  it('the sheet: the figure, the default account and date; over the remainder it says why and blocks the save', async () => {
    const record = jest.spyOn(s.transactions, 'recordMoneyBack');
    await openSheet();
    expect(screen.getByText('Original amount')).toBeOnTheScreen();
    expect(screen.getByText('How much came back')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Type the amount that came back')).toBeOnTheScreen();
    expect(button('Into, Bank')).toBeOnTheScreen();
    expect(button('Date, Today. Change')).toBeOnTheScreen();
    expect(button('Enter an amount')).toBeDisabled();

    await type('1001');
    expect(screen.getByText('That is more than the purchase')).toBeOnTheScreen();
    expect(screen.getByText('Money coming back can never exceed ₹1,000. Record the rest as money received instead.')).toBeOnTheScreen();
    expect(button('Enter an amount')).toBeDisabled();
    await press('Enter an amount');
    expect(record).not.toHaveBeenCalled();

    await type('400');
    expect(screen.queryByText('That is more than the purchase')).toBeNull();
    expect(screen.getByText('₹400 back into Bank')).toBeOnTheScreen();
    expect(screen.getByText('Part of it. ₹600 stays as Eating Out spending, and you can record more coming back later.')).toBeOnTheScreen();
    expect(button('Record ₹400 came back')).toBeEnabled();
  });

  it('a day before the purchase cannot be chosen; a later past day can, and is stored (BD-03)', async () => {
    await openSheet();
    await press('Date, Today. Change');
    expect(screen.getByRole('button', { name: '9 August 2026, not available' })).toBeDisabled();
    await press('9 August 2026, not available');
    expect(screen.getByText(ERROR_MESSAGES.back_before_parent!)).toBeOnTheScreen();
    expect(button('Date, Today. Change')).toBeOnTheScreen();

    // Month paging stops at the purchase month (brief §5.6).
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    await press('Previous month');
    expect(screen.getByText('Aug 2026')).toBeOnTheScreen();

    // The purchase day itself is allowed.
    expect(button('10 August 2026')).toBeEnabled();
    await press('10 August 2026');
    expect(button('Date, 10 Aug. Change')).toBeOnTheScreen();
    await press('All of it — ₹1,000');
    await waitFor(async () => expect(await backs()).toHaveLength(1));
    expect((await backs())[0].date).toBe('2026-08-10');
  });

  it('for a purchase made today, "Yesterday" is not available', async () => {
    const todays = await spend(TODAY);
    await openSheet(FIRST, todays);
    await press('Date, Today. Change');
    expect(button('Yesterday')).toBeDisabled();
    await press('Yesterday');
    expect(screen.getByText(ERROR_MESSAGES.back_before_parent!)).toBeOnTheScreen();
    expect(button('Date, Today. Change')).toBeOnTheScreen();
  });

  it('the account can be changed, and the money goes into it (D-23)', async () => {
    await openSheet();
    await press('Into, Bank');
    expect(await screen.findByRole('header', { name: 'Into which account?' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: /^Cash, / }));
    expect(button('Into, Cash')).toBeOnTheScreen();
    await type('400');
    expect(screen.getByText('₹400 back into Cash')).toBeOnTheScreen();
    await press('Record ₹400 came back');
    await waitFor(async () => expect(await backs()).toHaveLength(1));
    expect((await backs())[0].toAccountId).toBe(cash);
  });

  it('a part: closes, toasts with Undo, the detail reads "Came back in part", and Undo takes it back', async () => {
    await openSheet();
    await type('400');
    await press('Record ₹400 came back');
    expect(await screen.findByText('₹400 came back from Cafe')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Came back in part, ₹400 of ₹1,000')).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Money came back' })).toBeNull();
    expect(button(MORE)).toBeOnTheScreen();

    await press('Undo');
    await waitFor(() => expect(screen.getByRole('button', { name: FIRST })).toBeOnTheScreen());
    expect(await backs()).toHaveLength(0);
    expect(screen.queryByLabelText(/^Came back in /)).toBeNull();
  });

  it('"All of it" records the remainder and the detail reads "Came back in full"', async () => {
    unwrap(await s.transactions.recordMoneyBack(purchase, paise(30000), TODAY, bank));
    await openSheet(MORE);
    await press('All of it — ₹700');
    expect(await screen.findByText('₹700 came back from Cafe')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Came back in full, ₹1,000 of ₹1,000 · 2 refunds')).toBeOnTheScreen();
    expect((await backs()).map((b) => b.amount).sort()).toEqual([30000, 70000]);
    expect(screen.queryByRole('button', { name: MORE })).toBeNull();
  });

  it('each opening starts empty', async () => {
    await openSheet();
    await type('400');
    await closeSheet();
    await press(FIRST);
    expect(screen.getByLabelText('Amount that came back')).toHaveDisplayValue('');
    expect(button('Enter an amount')).toBeDisabled();
  });

  it('a refused write shows its message and keeps the sheet open', async () => {
    jest.spyOn(s.transactions, 'recordMoneyBack').mockResolvedValue(err(constraintViolation('stale_write')));
    await openSheet();
    await type('400');
    await press('Record ₹400 came back');
    expect(await screen.findByText(ERROR_MESSAGES.stale_write!)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Money came back' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Amount that came back')).toHaveDisplayValue('400');
    expect(button('Record ₹400 came back')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('a failed write shows the plain message and keeps the sheet open', async () => {
    jest.spyOn(s.transactions, 'recordMoneyBack').mockRejectedValue(new Error('disk'));
    await openSheet();
    await type('400');
    await press('Record ₹400 came back');
    expect(await screen.findByText(ERROR_MESSAGES.write_failed!)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Money came back' })).toBeOnTheScreen();
  });

  it('a second tap while the first save is pending stores one refund', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const real = s.transactions.recordMoneyBack.bind(s.transactions);
    const record = jest.spyOn(s.transactions, 'recordMoneyBack').mockImplementation(async (...args) => {
      await gate;
      return real(...args);
    });
    await openSheet();
    await type('400');
    await press('Record ₹400 came back');
    await press('Record ₹400 came back');
    await press('All of it — ₹1,000');
    // Closing is held too: a reopened sheet would start a second save against the old figure.
    await closeSheet();
    expect(screen.getByRole('header', { name: 'Money came back' })).toBeOnTheScreen();
    release();
    expect(await screen.findByText('₹400 came back from Cafe')).toBeOnTheScreen();
    expect(record).toHaveBeenCalledTimes(1);
    expect(await backs()).toHaveLength(1);
  });
});

describe('the write tick', () => {
  it('a recorded refund bumps the write tick, like every other write', async () => {
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('pf-tracker-v1:t15-tick') }));
    const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(500000) }));
    const category = (await s.categories.list()).find((c) => c.name === 'Eating Out')!;
    const parent = unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(100000), date: TODAY, accountId: bank, categoryId: category.id }));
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
    unwrap(await observed!.transactions.recordMoneyBack(parent, paise(10000), TODAY, bank));
    expect(await screen.findByText('tick 1')).toBeOnTheScreen();
    await db.close();
  });
});
