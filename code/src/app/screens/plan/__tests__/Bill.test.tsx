/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { CommitmentCommand } from '../../../../application/commitmentService';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { SYSTEM_IDS, type AccountId, type CategoryId, type CommitmentId } from '../../../../domain/entities';
import { constraintViolation, ERROR_MESSAGES } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import { err, type Result } from '../../../../domain/result';
import { testClock } from '../../../../testfixtures/clock';
import { buildD02Bills } from '../../../../testfixtures/d02bills';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../../../testfixtures/load';
import { ToastHost } from '../../../components/ToastHost';
import { formatDate } from '../../../format/dates';
import { formatMoneyRow } from '../../../format/money';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
import { AddSheetHost } from '../../add/AddSheetHost';
import { BillScreen } from '../BillScreen';

/** S-24, the bill screen and its amount sheet (Phase 5 Task 22; brief phase-5 §5.7, §5.8 and §5.9). */

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const TODAY = '2026-08-16';

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

type World = {
  s: AppServices;
  clock: ReturnType<typeof testClock>;
  bank: AccountId;
  card: AccountId;
  home: CategoryId;
  health: CategoryId;
  /** Creates a bill as if it was made on `created`, then puts the clock back. */
  bill: (over?: Partial<CommitmentCommand>, created?: string) => Promise<CommitmentId>;
  spend: (date: string, rupees: number, payeeName?: string) => Promise<void>;
};

async function world(): Promise<World> {
  const clock = testClock(`${TODAY}T12:00:00+05:30`);
  const s = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock, newId: seededIdGenerator('bill-screen') }));
  const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10_000_000) }));
  const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(0), dueDay: 20 }));
  const categories = await s.categories.list();
  const home = categories.find((c) => c.name === 'Home & Rent')!.id;
  const health = categories.find((c) => c.name === 'Health')!.id;

  const bill: World['bill'] = async (over = {}, created = TODAY) => {
    clock.set(`${created}T12:00:00+05:30`);
    const id = unwrap(
      await s.commitments.create({
        name: 'Rent',
        kind: 'out',
        categoryId: home,
        accountId: bank,
        expected: paise(2_000_000),
        cadence: 'monthly',
        nextDue: '2026-08-05',
        ...over,
      }),
    );
    clock.set(`${TODAY}T12:00:00+05:30`);
    return id;
  };
  const spend: World['spend'] = async (date, rupees, payeeName) => {
    unwrap(
      await s.transactions.record({
        chip: 'Spent',
        amount: paise(rupees * 100),
        date,
        accountId: bank,
        categoryId: home,
        ...(payeeName === undefined ? {} : { payeeName }),
      }),
    );
  };
  return { s, clock, bank, card, home, health, bill, spend };
}

function mockNavigation() {
  return {
    navigate: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn(() => () => {}),
  };
}

async function show(s: AppServices, commitmentId: CommitmentId) {
  const navigation = mockNavigation();
  const utils = await render(
    <ThemeProvider>
      <ServicesProvider services={s}>
        <ToastHost>
          <AddSheetHost>
            <BillScreen navigation={navigation} route={{ params: { commitmentId } }} />
          </AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { ...utils, navigation };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) => {
  await fireEvent.press(button(name));
};
const RECORD = 'Record this payment now';
/** The overdue line of one date. */
const overdueLine = (date: string) => screen.queryByRole('button', { name: new RegExp(`^Overdue · was due ${date},`) });

describe('BillScreen on D-02B', () => {
  let d02: LoadedDataset;
  beforeAll(async () => {
    d02 = await loadDataset(buildD02Bills());
  }, 60000);

  it('lists the newest 6 matched payments of the rent, newest first, and opens one', async () => {
    const s = d02.services;
    const id = d02.commitmentIds['Rent']!;
    const detail = (await s.commitments.detail(id))!;
    const newest = detail.matched.slice(0, 6);
    expect(detail.matched.length).toBeGreaterThan(6);
    const { navigation } = await show(s, id);

    await screen.findByText('Matched payments');
    const rows = screen.getAllByRole('button', { name: /, −₹/ });
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual(
      newest.map((m) => `${formatDate(m.paidOn!, TODAY, { relative: false })}, Landlord, ${formatMoneyRow(m.paidAmount!, '−')}`),
    );
    await fireEvent.press(rows[0]!);
    expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', { id: newest[0]!.transactionId });
  });
});

describe('BillScreen: hero and settings', () => {
  it('shows the name, the expected amount and the monthly note, and the settings rows', async () => {
    const w = await world();
    const id = await w.bill({ nextDue: '2026-08-20' });
    const { navigation } = await show(w.s, id);

    expect(await screen.findByLabelText('Rent, ₹20,000, Monthly, due on day 20, paid from Bank.')).toBeOnTheScreen();
    expect(button('Amount, ₹20,000')).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: /^Active, Off keeps history, stops matching and drops unpaid dates/ })).toBeChecked();
    expect(screen.getByText('No payments matched yet.')).toBeOnTheScreen();
    expect(screen.queryByText('Price history')).toBeNull();
    expect(screen.queryByText(/Set aside|a month/)).toBeNull();

    await press('Repeats, Monthly');
    expect(navigation.navigate).toHaveBeenLastCalledWith('CommitmentEditor', { commitmentId: id });
    await press('Edit details');
    expect(navigation.navigate).toHaveBeenCalledTimes(2);
  });

  it('names the next date of a quarterly bill, and "moves to" for a move bill', async () => {
    const w = await world();
    const quarterly = await w.bill({ name: 'Insurance', cadence: 'quarterly', nextDue: '2026-11-10' });
    const first = await show(w.s, quarterly);
    expect(await screen.findByLabelText('Insurance, ₹20,000, Quarterly, next due 10 Nov, paid from Bank.')).toBeOnTheScreen();
    await first.unmount();

    const move = await w.bill({ name: 'Card payment', kind: 'move', categoryId: undefined, toAccountId: w.card, nextDue: '2026-08-20' });
    await show(w.s, move);
    expect(await screen.findByLabelText('Card payment, ₹20,000, Monthly, due on day 20, moves to Card, paid from Bank.')).toBeOnTheScreen();
  });

  it('T-40: a ₹12,000 yearly bill due in 4 months sets aside ₹3,000 a month', async () => {
    const w = await world();
    const id = await w.bill({ name: 'Insurance', cadence: 'annual', expected: paise(1_200_000), nextDue: '2026-12-10' });
    await show(w.s, id);
    expect(await screen.findByText('₹12,000 due 10 Dec — about ₹3,000 a month')).toBeOnTheScreen();
    expect(screen.getByLabelText('Insurance, ₹12,000, Yearly, next due 10 Dec, paid from Bank.')).toBeOnTheScreen();
  });
});

describe('BillScreen: price history and the amount sheet', () => {
  const typeAmount = async (text: string) => {
    await press(/^Amount, ₹/);
    expect(screen.getByRole('header', { name: 'Expected amount' })).toBeOnTheScreen();
    await press('Enter a custom amount');
    await fireEvent.changeText(screen.getByLabelText('Amount'), text);
    await press('Save');
  };

  it('T-111, P2-15: ₹649 to ₹549 reads "went down" with ₹1,200 less a year', async () => {
    const w = await world();
    const id = await w.bill({ name: 'Streamly', expected: paise(64900), nextDue: '2026-08-20' });
    await show(w.s, id);
    await screen.findByText('Settings');

    await typeAmount('549');

    expect(await screen.findByText('Streamly now ₹549')).toBeOnTheScreen();
    expect(await screen.findByText('Price history')).toBeOnTheScreen();
    expect(screen.getByLabelText('₹549, Since 16 Aug · went down')).toBeOnTheScreen();
    expect(screen.getByLabelText('₹649, Before that')).toBeOnTheScreen();
    expect(screen.getByLabelText('A year at the new price, ₹1,200 less a year than before, ₹6,588')).toBeOnTheScreen();
    expect((await w.s.commitments.detail(id))!.commitment.expected).toBe(54900);
  });

  it('says "went up", keeps "Since" on a middle price and counts 1 payment a year for a yearly bill (BD-71)', async () => {
    const w = await world();
    const id = await w.bill({ name: 'Insurance', cadence: 'annual', expected: paise(1_200_000), nextDue: '2026-12-10' }, '2026-07-01');
    w.clock.set('2026-07-20T12:00:00+05:30');
    const form = { name: 'Insurance', kind: 'out' as const, categoryId: w.home, cadence: 'annual' as const, nextDue: '2026-12-10' };
    unwrap(await w.s.commitments.update(id, { ...form, expected: paise(1_250_000 + 50_000) }));
    w.clock.set(`${TODAY}T12:00:00+05:30`);
    unwrap(await w.s.commitments.update(id, { ...form, expected: paise(1_400_000) }));
    await show(w.s, id);

    expect(await screen.findByLabelText('₹14,000, Since 16 Aug · went up')).toBeOnTheScreen();
    expect(screen.getByLabelText('₹13,000, Since 20 Jul')).toBeOnTheScreen();
    expect(screen.getByLabelText('₹12,000, Before that')).toBeOnTheScreen();
    expect(screen.getByLabelText('A year at the new price, ₹1,000 more a year than before, ₹14,000')).toBeOnTheScreen();
  });

  it('compares the current amount with the price before the last recorded change, after an edit too small to record (BD-74)', async () => {
    const w = await world();
    await w.bill({ name: 'Streamly', expected: paise(64900), nextDue: '2026-08-20' });
    const [{ commitment }] = await w.s.commitments.list();
    await show(w.s, commitment.id);
    await screen.findByText('Settings');

    await typeAmount('549');
    await screen.findByText('Streamly now ₹549');
    await waitFor(() => expect(button('Amount, ₹549')).toBeOnTheScreen());
    await typeAmount('599');

    expect(await screen.findByLabelText('A year at the new price, ₹600 less a year than before, ₹7,188')).toBeOnTheScreen();
    // The recorded prices and their direction stay as they were recorded.
    expect(screen.getByLabelText('₹549, Since 16 Aug · went down')).toBeOnTheScreen();
    expect(screen.getByLabelText('₹649, Before that')).toBeOnTheScreen();
  });

  it('names no difference over a year when the current amount is the earlier price again', async () => {
    const w = await world();
    const id = await w.bill({ expected: paise(1_000_000), nextDue: '2026-08-20' });
    await show(w.s, id);
    await screen.findByText('Settings');

    await typeAmount('10500');
    await screen.findByText('Rent now ₹10,500');
    await waitFor(() => expect(button('Amount, ₹10,500')).toBeOnTheScreen());
    // 500 is under 5 per cent of 10,500, so it is not recorded.
    await typeAmount('10000');

    expect(await screen.findByLabelText('A year at the new price, ₹1,20,000')).toBeOnTheScreen();
    expect(screen.queryByText(/a year than before/)).toBeNull();
  });

  it('T-111: a ₹50 change adds no history row', async () => {
    const w = await world();
    const id = await w.bill({ name: 'Streamly', expected: paise(64900), nextDue: '2026-08-20' });
    await show(w.s, id);
    await screen.findByText('Settings');

    await typeAmount('599');

    expect(await screen.findByText('Streamly now ₹599')).toBeOnTheScreen();
    await waitFor(() => expect(button('Amount, ₹599')).toBeOnTheScreen());
    expect(screen.queryByText('Price history')).toBeNull();
  });

  it('offers the current amount and 10 per cent up and down to the rupee; the current one writes nothing', async () => {
    const w = await world();
    const id = await w.bill({ expected: paise(64900), nextDue: '2026-08-20' });
    const update = jest.spyOn(w.s.commitments, 'update');
    await show(w.s, id);
    await screen.findByText('Settings');

    await press('Amount, ₹649');
    expect(
      screen.getByText(
        'A price change is recorded when the amount moves by at least 5% and at least ₹100. Unpaid bills from earlier months keep their old amount.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: '₹649, Current' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '₹714' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: '₹584' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('radio', { name: '₹649, Current' }));
    expect(await screen.findByText('Unchanged')).toBeOnTheScreen();
    expect(update).not.toHaveBeenCalled();

    await press('Amount, ₹649');
    await fireEvent.press(screen.getByRole('radio', { name: '₹714' }));
    expect(await screen.findByText('Rent now ₹714')).toBeOnTheScreen();
    await waitFor(() => expect(button('Amount, ₹714')).toBeOnTheScreen());
  });

  it.each([
    ['a spending bill', {}, '999999999'],
    ['a move bill', { kind: 'move' as const, categoryId: undefined, toAccountId: SYSTEM_IDS.outside }, '999999999999'],
  ])('takes the custom amount digits the keypad takes for %s', async (_case, over, most) => {
    const w = await world();
    const id = await w.bill({ ...over, nextDue: '2026-08-20' });
    await show(w.s, id);
    await screen.findByText('Settings');
    await press(/^Amount, ₹/);
    await press('Enter a custom amount');
    const field = screen.getByLabelText('Amount');

    await fireEvent.changeText(field, most);
    await fireEvent.changeText(field, `${most}9`);
    expect(field).toHaveProp('value', most);
    await fireEvent.changeText(field, '10.555');
    expect(field).toHaveProp('value', '10.55');
  });

  it('shows the rule message for an empty amount and for a refused save, and keeps the sheet open', async () => {
    const w = await world();
    const id = await w.bill({ nextDue: '2026-08-20' });
    await show(w.s, id);
    await screen.findByText('Settings');

    await typeAmount('');
    expect(screen.getByText(ERROR_MESSAGES.bill_amount)).toBeOnTheScreen();

    jest.spyOn(w.s.commitments, 'update').mockResolvedValue(err(constraintViolation('bill_account_inactive')));
    await fireEvent.changeText(screen.getByLabelText('Amount'), '500');
    await press('Save');
    expect(await screen.findByText(ERROR_MESSAGES.bill_account_inactive)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Expected amount' })).toBeOnTheScreen();
  });
});

describe('BillScreen: Record this payment now (P0-11, BD-02, OQ5-6)', () => {
  const warning = /You can still save; this payment will not be linked to the bill\./;

  it('warns on a paid month', async () => {
    const w = await world();
    const id = await w.bill({ payeeName: 'Landlord' }, '2026-08-01');
    await w.spend('2026-08-05', 20000, 'Landlord');
    await show(w.s, id);
    await screen.findByText('Matched payments');

    await press(RECORD);

    expect(await screen.findByText(`Rent is already paid this month. You can still save; this payment will not be linked to the bill.`)).toBeOnTheScreen();
  });

  it('says skipped for a skipped month', async () => {
    const w = await world();
    const id = await w.bill({}, '2026-08-01');
    unwrap(await w.s.commitments.skip(id, '2026-08-05'));
    await show(w.s, id);
    await screen.findByText('Settings');

    await press(RECORD);

    expect(await screen.findByText(`Rent is skipped this month. You can still save; this payment will not be linked to the bill.`)).toBeOnTheScreen();
  });

  it('warns on a settled date: a move into a card that owes nothing', async () => {
    const w = await world();
    const id = await w.bill({ name: 'Card payment', kind: 'move', categoryId: undefined, toAccountId: w.card, nextDue: '2026-08-20' });
    await show(w.s, id);
    await screen.findByText('Settings');

    await press(RECORD);

    expect(await screen.findByText(`Card payment is already paid this month. You can still save; this payment will not be linked to the bill.`)).toBeOnTheScreen();
  });

  it('takes the next unresolved date, past one that was skipped early', async () => {
    const w = await world();
    const id = await w.bill({ name: 'Insurance', cadence: 'quarterly', nextDue: '2026-10-05' });
    unwrap(await w.s.commitments.skip(id, '2026-10-05'));
    const record = jest.spyOn(w.s.transactions, 'record');
    await show(w.s, id);
    await screen.findByText('Settings');

    await press(RECORD);
    expect(screen.queryByText(warning)).toBeNull();
    await press('Save');

    await waitFor(() => expect(record).toHaveBeenCalled());
    expect(record.mock.calls[0]![0]).toMatchObject({ bill: { commitmentId: id, dueDate: '2027-01-05' } });
  });

  it('takes the oldest overdue date and stores the link on Save', async () => {
    const w = await world();
    const id = await w.bill({ nextDue: '2026-07-05' }, '2026-07-01');
    await show(w.s, id);
    await waitFor(() => expect(overdueLine('5 Jul')).not.toBeNull());

    await press(RECORD);
    expect(screen.queryByText(warning)).toBeNull();
    await press('Save');

    expect(await screen.findByText(/matched to Rent/)).toBeOnTheScreen();
    await waitFor(() => expect(overdueLine('5 Jul')).toBeNull());
    expect(overdueLine('5 Aug')).not.toBeNull();
  });

  it('takes the next open date, with no warning, when this period has none', async () => {
    const w = await world();
    const id = await w.bill({ name: 'Insurance', cadence: 'quarterly', nextDue: '2026-10-05' });
    const record = jest.spyOn(w.s.transactions, 'record');
    await show(w.s, id);
    await screen.findByText('Settings');

    await press(RECORD);
    expect(screen.queryByText(warning)).toBeNull();
    await press('Save');

    await waitFor(() => expect(record).toHaveBeenCalled());
    expect(record.mock.calls[0]![0]).toMatchObject({ bill: { commitmentId: id, dueDate: '2026-10-05' } });
  });
});

describe('BillScreen: overdue dates (P5-5, ND5-3)', () => {
  it('skips this month, and Undo brings it back', async () => {
    const w = await world();
    const id = await w.bill({}, '2026-08-01');
    await show(w.s, id);
    await waitFor(() => expect(overdueLine('5 Aug')).not.toBeNull());

    await fireEvent.press(overdueLine('5 Aug')!);
    expect(screen.getByRole('header', { name: 'Rent · was due 5 Aug' })).toBeOnTheScreen();
    await press('Skip this month, Removes it from your overdue bills');

    expect(await screen.findByText('Rent skipped for 5 Aug')).toBeOnTheScreen();
    await waitFor(() => expect(overdueLine('5 Aug')).toBeNull());
    await press('Undo');
    await waitFor(() => expect(overdueLine('5 Aug')).not.toBeNull());
  });

  it('names the month of an older date on the skip action', async () => {
    const w = await world();
    const id = await w.bill({ nextDue: '2026-07-05' }, '2026-07-01');
    await show(w.s, id);
    await waitFor(() => expect(overdueLine('5 Jul')).not.toBeNull());

    await fireEvent.press(overdueLine('5 Jul')!);

    expect(button('Skip July, Removes it from your overdue bills')).toBeOnTheScreen();
  });

  it('links a payment from the list, and a stale skip refusal is cleared on the link step', async () => {
    const w = await world();
    const id = await w.bill({ payeeName: 'Landlord' }, '2026-08-01');
    // Too far from the amount to match by itself.
    await w.spend('2026-08-06', 9000, 'Landlord');
    jest.spyOn(w.s.commitments, 'skip').mockResolvedValue(err(constraintViolation('occurrence_resolved')));
    await show(w.s, id);
    await waitFor(() => expect(overdueLine('5 Aug')).not.toBeNull());

    await fireEvent.press(overdueLine('5 Aug')!);
    await press('Skip this month, Removes it from your overdue bills');
    expect(await screen.findByText(ERROR_MESSAGES.occurrence_resolved)).toBeOnTheScreen();

    await press('Link a payment, Pick one you already recorded');
    expect(screen.queryByText(ERROR_MESSAGES.occurrence_resolved)).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: /₹9,000 spent, Landlord/ }));

    expect(await screen.findByText('Rent marked as paid')).toBeOnTheScreen();
    await waitFor(() => expect(overdueLine('5 Aug')).toBeNull());
    expect(await screen.findByRole('button', { name: '6 Aug, Landlord · Linked by you, −₹9,000' })).toBeOnTheScreen();
  });

  it('"Record it now" records that row date', async () => {
    const w = await world();
    const id = await w.bill({ nextDue: '2026-07-05' }, '2026-07-01');
    await show(w.s, id);
    await waitFor(() => expect(overdueLine('5 Aug')).not.toBeNull());

    await fireEvent.press(overdueLine('5 Aug')!);
    await press('Record it now, Opens the keypad pre-filled');
    await press('Save');

    await waitFor(() => expect(overdueLine('5 Aug')).toBeNull());
    expect(overdueLine('5 Jul')).not.toBeNull();
  });

  it('reads "due now" for a first date that passed, and a card-paid date says how to clear it', async () => {
    const w = await world();
    const dueNow = await w.bill({});
    const first = await show(w.s, dueNow);
    expect(await screen.findByRole('button', { name: 'Due now · 5 Aug, ₹20,000' })).toBeOnTheScreen();
    await first.unmount();

    const carded = await w.bill({ name: 'Net', accountId: w.card }, '2026-08-01');
    await show(w.s, carded);
    expect(await screen.findByText('You pay this by card. Record it to add it to what Card owes')).toBeOnTheScreen();
  });
});

describe('BillScreen: the Active switch (P5-9)', () => {
  it('turning the bill off hides future and unpaid dates and keeps matched payments', async () => {
    const w = await world();
    const id = await w.bill({ payeeName: 'Landlord', nextDue: '2026-06-05' }, '2026-06-01');
    await w.spend('2026-06-05', 20000, 'Landlord');
    await show(w.s, id);
    await waitFor(() => expect(overdueLine('5 Jul')).not.toBeNull());

    await fireEvent.press(screen.getByRole('switch', { name: /^Active/ }));

    expect(await screen.findByText('Rent turned off')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Rent, ₹20,000, Monthly, paid from Bank. Turned off.')).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: /^Active/ })).not.toBeChecked();
    expect(screen.queryByRole('button', { name: /^Overdue/ })).toBeNull();
    expect(screen.queryByRole('button', { name: RECORD })).toBeNull();
    expect(screen.getByRole('button', { name: '5 Jun, Landlord, −₹20,000' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('switch', { name: /^Active/ }));
    expect(await screen.findByText('Rent turned on')).toBeOnTheScreen();
    expect(await screen.findByRole('button', { name: RECORD })).toBeOnTheScreen();
  });

  it('shows the message of a refused switch', async () => {
    const w = await world();
    const id = await w.bill({ nextDue: '2026-08-20' });
    jest.spyOn(w.s.commitments, 'setActive').mockResolvedValue(err(constraintViolation('bill_account_inactive')));
    await show(w.s, id);
    await screen.findByText('Settings');

    await fireEvent.press(screen.getByRole('switch', { name: /^Active/ }));

    expect(await screen.findByText(ERROR_MESSAGES.bill_account_inactive)).toBeOnTheScreen();
  });
});

describe('BillScreen: states', () => {
  it('shows nothing, then a skeleton after 300 ms', async () => {
    const w = await world();
    const never = { ...w.s, commitments: { ...w.s.commitments, detail: () => new Promise<never>(() => {}) } };
    jest.useFakeTimers();
    try {
      await show(never, 'x' as CommitmentId);
      expect(screen.queryByLabelText('Loading')).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(SKELETON_DELAY_MS);
      });
      expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows the error with Retry after a failed read, then the bill', async () => {
    const w = await world();
    const id = await w.bill({ nextDue: '2026-08-20' });
    jest.spyOn(w.s.commitments, 'detail').mockRejectedValueOnce(new Error('disk'));
    await show(w.s, id);

    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    await press('Retry');
    expect(await screen.findByText('Settings')).toBeOnTheScreen();
  });

  it('shows the error for a bill that does not exist', async () => {
    const w = await world();
    await show(w.s, '00000000-0000-4000-8000-000000000000' as CommitmentId);
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    expect(screen.queryByText('Settings')).toBeNull();
  });
});
