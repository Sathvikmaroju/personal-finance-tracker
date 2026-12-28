/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { AccountId, CategoryId, CommitmentId } from '../../../../domain/entities';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { CommitmentEditorScreen } from '../CommitmentEditorScreen';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** S-24 bill form, new and edit (Phase 5 Task 21; brief phase-5 §5.6; PL5-11, PL5-22, PL5-25, P5-4, P5-6). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

const P5_4 =
  'A payment is matched to a bill when it has the same payee (or, for a bill with no payee, the same category), is within 7 days of the due date and within 20% of the amount.';
const NO_PAYEE =
  'A bill with no payee does not match a payment that names another bill’s payee. Link that payment yourself.';
const MOVE_RULE = 'A move is matched when money goes into that account within 7 days of the due date and within 20% of the amount.';
const CARD_RULE =
  'A card payment is matched when it is made from 5 days before to 7 days after the bill’s due date, within 20% of what the card owes.';
const TERMS_NOTE = 'These changes apply from this month on. Unpaid bills from earlier months keep their old amount.';
const NOT_READY = 'Name it, pick a category, an amount and a date';
const NOT_READY_MOVE = 'Name it, pick where it goes, an amount and a date';

let db: ReturnType<typeof openNodeSqliteDatabase>;
let services: AppServices;
let bank: AccountId;
let card: AccountId;

const navigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn((_event: string, _listener: () => void) => () => {}),
  setOptions: jest.fn(),
  isFocused: () => true,
};

beforeEach(async () => {
  navigation.goBack.mockReset();
  navigation.setOptions.mockReset();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  db = openNodeSqliteDatabase(':memory:');
  services = unwrap(
    await createServices({
      db,
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('bill-form'),
    }),
  );
  bank = unwrap(await services.accounts.create({ name: 'Salary bank', subtype: 'bank', openingBalance: paise(5000000) }));
  card = unwrap(await services.accounts.create({ name: 'Visa', subtype: 'card', openingBalance: paise(0), dueDay: 5 }));
});
afterEach(() => jest.restoreAllMocks());

async function categoryId(name: string): Promise<CategoryId> {
  const found = (await services.categories.list({ includeSystem: true })).find((c) => c.name === name);
  if (!found) throw new Error(`no category named ${name}`);
  return found.id;
}

async function renderForm(commitmentId?: string) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <CommitmentEditorScreen
            navigation={navigation as never}
            route={{ key: 'b', name: 'CommitmentEditor', params: commitmentId === undefined ? undefined : { commitmentId } } as never}
          />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  await screen.findByText('What & how much', {}, { timeout: 5000 });
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(button(name));
const choose = async (name: string | RegExp) => fireEvent.press(screen.getByRole('radio', { name }));
/** A sheet has two "Close" controls: the backdrop and the title button. */
const closeSheet = async () => fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]);
/** The sheet's own Save: the edit form has a "Save" button too. */
const sheetSave = async () => fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Save' }));
const type = async (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

async function setName(name: string) {
  await press(/^Name this bill|^Bill name,/);
  await type('Bill name', name);
  await sheetSave();
}

async function setAmount(amount: string) {
  await press(/^Amount,/);
  await type('Amount', amount);
  await sheetSave();
}

async function setCategory(name: RegExp) {
  await press(/^Category,/);
  await choose(name);
}

async function setPayee(name: string) {
  await press(/^Paid to,/);
  await type('Payee', name);
  await sheetSave();
}

/** Opens the calendar, moves `months` on, and presses the day. */
async function pickDate(label: string, months = 0) {
  await press(/^Next due date,/);
  for (let i = 0; i < months; i++) await press('Next month');
  await press(label);
}

const rent = async (over: Partial<Parameters<AppServices['commitments']['create']>[0]> = {}): Promise<CommitmentId> =>
  unwrap(
    await services.commitments.create({
      name: 'Rent',
      kind: 'out',
      categoryId: await categoryId('Home & Rent'),
      payeeName: 'City Landlord',
      accountId: bank,
      expected: paise(1500000),
      cadence: 'monthly',
      nextDue: '2026-08-20',
      ...over,
    }),
  );

const only = async () => {
  const all = await services.commitments.list();
  expect(all).toHaveLength(1);
  return all[0];
};

const saved = () => waitFor(() => expect(navigation.goBack).toHaveBeenCalled());

describe('the value rows at a narrow width (T33 review)', () => {
  it('draws a text value in the variant that shrinks and wraps, and a money value as money', async () => {
    await rent();
    const [stored] = await services.commitments.list();
    await renderForm(stored!.commitment.id);
    const texts = screen.getAllByTestId('text-value').map((node) => node.props.children);
    expect(texts).toEqual(expect.arrayContaining(['Home & Rent', 'City Landlord', 'Salary bank', 'Monthly']));
    expect(texts).not.toContain('₹15,000');
    expect(screen.getByText('₹15,000')).toBeOnTheScreen();
  });
});

describe('the new bill form', () => {
  it('creates a monthly rent with a payee, which is listed with its next due date', async () => {
    await renderForm();
    await setName('Rent');
    await setCategory(/^Home & Rent/);
    await setAmount('15000');
    await pickDate('20 August 2026');
    await setPayee('City Landlord');
    expect(button(/^Next due date,/)).toHaveAccessibleName('Next due date, 20 Aug 2026');
    expect(button(/^Paid from,/)).toHaveAccessibleName('Paid from, Salary bank');

    await press('Add Rent');
    await saved();

    const bill = await only();
    expect(bill.commitment).toMatchObject({ name: 'Rent', cadence: 'monthly', expected: 1500000, accountId: bank });
    expect(bill.payeeName).toBe('City Landlord');
    expect(bill.next?.dueDate).toBe('2026-08-20');
    expect(screen.getByText('Rent added as a regular bill')).toBeOnTheScreen();
    expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'New regular bill' });
  });

  it('gives a yearly bill with a date in March a due date in March', async () => {
    await renderForm();
    await setName('Insurance');
    await setCategory(/^Health/);
    await setAmount('12000');
    await press(/^Repeats,/);
    expect(screen.getAllByText('Left out of typical-month comparisons')).toHaveLength(2);
    await choose(/^Yearly/);
    await pickDate('10 March 2027', 7);
    expect(button(/^Next due date,/)).toHaveAccessibleName('Next due date, 10 Mar 2027');

    await press('Add Insurance');
    await saved();

    const bill = await only();
    expect(bill.commitment.cadence).toBe('annual');
    expect(bill.next?.dueDate).toBe('2027-03-10');
  });

  it('cannot pick day 29', async () => {
    await renderForm();
    await press(/^Next due date,/);
    const day = button('29 Aug, not available');
    expect(day).toBeDisabled();
    await fireEvent.press(day);
    expect(screen.getByText('Days 29 to 31 cannot be chosen. Repeats follow this date.')).toBeOnTheScreen();
    await closeSheet();
    expect(button(/^Next due date,/)).toHaveAccessibleName('Next due date, Choose');
  });

  it('offers days from the start of this period to today plus 12 months only (PL5-25)', async () => {
    await db.run('UPDATE preferences SET month_start_day = 5');
    await renderForm();
    await press(/^Next due date,/);
    expect(button('Previous month')).toBeDisabled();
    expect(button('4 Aug, not available')).toBeDisabled();
    expect(button('5 August 2026')).toBeEnabled();
    for (let i = 0; i < 12; i++) await press('Next month');
    expect(button('Next month')).toBeDisabled();
    expect(button('16 August 2027')).toBeEnabled();
    expect(button('17 Aug, not available')).toBeDisabled();
  });

  // 3: doc 25 §8
  it('gives focus back to the row that opened a sheet', async () => {
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    await renderForm();
    for (const row of [/^Amount,/, /^Next due date,/, /^Paid to,/]) {
      await press(row);
      await closeSheet();
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
      const [target, event] = send.mock.calls[send.mock.calls.length - 1];
      expect(event).toBe('focus');
      expect((target as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel).toMatch(row);
    }
  });

  it('saves a bill with no payee; its category names it and "Paid to" matches by category', async () => {
    await renderForm();
    await setName('Electricity');
    await setCategory(/^Bills & Utilities/);
    await setAmount('2000');
    await pickDate('20 August 2026');
    expect(button(/^Paid to,/)).toHaveAccessibleName('Paid to, Merchant name, used to match transactions, Match by category');
    await press('Add Electricity');
    await saved();

    const bill = await only();
    expect(bill.payeeName).toBeNull();
    expect(bill.commitment.categoryId).toBe(await categoryId('Bills & Utilities'));
    await screen.unmount();

    await renderForm(bill.commitment.id);
    expect(button(/^Category,/)).toHaveAccessibleName('Category, Bills & Utilities');
    expect(button(/^Paid to,/)).toHaveAccessibleName(/Match by category$/);
  });

  it('holds the match rule in its intro and no loan or lending word', async () => {
    await renderForm();
    expect(
      screen.getByText(
        'A regular bill is a memory aid, not a payment — the app never pays anything for you. For a bill that changes, like electricity, treat the amount as a rough estimate.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText(`${P5_4} ${NO_PAYEE}`)).toBeOnTheScreen();
    const lending = /loan|lend|borrow|\bEMI\b/i;
    expect(screen.queryByText(lending)).toBeNull();

    await press(/^Amount,/);
    expect(screen.getByText(`For a bill that changes, like electricity, enter a rough figure for one payment. ${P5_4}`)).toBeOnTheScreen();
    expect(screen.queryByText(lending)).toBeNull();
    await closeSheet();

    await choose(/^Money you move regularly/);
    expect(screen.queryByText(lending)).toBeNull();
    await press(/^Moves to,/);
    expect(screen.queryByText(lending)).toBeNull();
  });

  it('asks a move where it goes, with the match rule of its target', async () => {
    await renderForm();
    await choose(/^Money you move regularly/);
    expect(screen.getByRole('radio', { name: /^Money you move regularly/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: /^Paid to,/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Category,/ })).toBeNull();
    expect(screen.getByText(MOVE_RULE)).toBeOnTheScreen();
    expect(button(NOT_READY_MOVE)).toBeDisabled();

    await press(/^Moves to,/);
    expect(screen.getByText('Where does it go?')).toBeOnTheScreen();
    expect(screen.getByText('A card, or somewhere the app does not track, like a SIP or RD.')).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: /^Salary bank/ })).toBeNull();
    await choose(/^Somewhere else/);
    expect(screen.getByText(MOVE_RULE)).toBeOnTheScreen();

    await press(/^Moves to,/);
    await choose(/^Visa, Credit card/);
    expect(screen.getByText(CARD_RULE)).toBeOnTheScreen();
    await press(/^Amount,/);
    expect(screen.getByText(`For a bill that changes, like electricity, enter a rough figure for one payment. ${CARD_RULE}`)).toBeOnTheScreen();
    await closeSheet();

    await setName('Card payment');
    await setAmount('3000');
    await pickDate('20 August 2026');
    await press('Add Card payment');
    await saved();
    const bill = await only();
    expect(bill.commitment).toMatchObject({ kind: 'move', toAccountId: card, accountId: bank, categoryId: null, payeeId: null });
  });

  it('sets only the name from a suggestion chip', async () => {
    await renderForm();
    await press(/^Name this bill/);
    expect(screen.getByText('What is this bill?')).toBeOnTheScreen();
    await press('Water');
    expect(screen.queryByText('What is this bill?')).toBeNull();
    expect(button(/^Water,/)).toBeOnTheScreen();
    expect(button(/^Paid to,/)).toHaveAccessibleName(/Match by category$/);
  });

  it('keeps the button disabled with its reason while the name is missing', async () => {
    await renderForm();
    expect(button(NOT_READY)).toBeDisabled();
    await setCategory(/^Home & Rent/);
    await setAmount('15000');
    await pickDate('20 August 2026');
    expect(button(NOT_READY)).toBeDisabled();
    await setName('Rent');
    expect(button('Add Rent')).toBeEnabled();
  });

  it('refuses an amount that is not a positive number, in the amount sheet', async () => {
    await renderForm();
    await press(/^Amount,/);
    await type('Amount', '0');
    await sheetSave();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount for this bill');
    await type('Amount', '250');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes the amount digits the keypad takes: 9 and 2 decimals for spending', async () => {
    await renderForm();
    await press(/^Amount,/);
    const field = screen.getByLabelText('Amount');
    await type('Amount', '999999999');
    await type('Amount', '9999999999');
    expect(field).toHaveProp('value', '999999999');
    await type('Amount', '10.555');
    expect(field).toHaveProp('value', '10.55');
  });

  it('takes 12 rupee digits for a move, as Moved does', async () => {
    await renderForm();
    await choose(/^Money you move regularly/);
    await press(/^Amount,/);
    const field = screen.getByLabelText('Amount');
    await type('Amount', '999999999999');
    await type('Amount', '9999999999999');
    expect(field).toHaveProp('value', '999999999999');
  });

  it('opens the new category sheet from the picker and chooses the category made there', async () => {
    await renderForm();
    await press(/^Category,/);
    await press('+ Create a new category');
    await type('Category name', 'Internet');
    await press(/^Create Internet/);
    await waitFor(() => expect(button(/^Category,/)).toHaveAccessibleName('Category, Internet'));
  });

  it('shows a refused save with the rule message and saves nothing', async () => {
    await renderForm();
    await choose(/^Money you move regularly/);
    await setName('Card payment');
    await press(/^Moves to,/);
    await choose(/^Visa/);
    await press(/^Paid from,/);
    await choose(/^Visa/);
    await setAmount('3000');
    await pickDate('20 August 2026');
    await press('Add Card payment');

    expect(await screen.findByText('Paid from and Moves to must be different accounts')).toBeOnTheScreen();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(await services.commitments.list()).toHaveLength(0);

    await press(/^Paid from,/);
    await choose(/^Salary bank/);
    expect(screen.queryByText('Paid from and Moves to must be different accounts')).toBeNull();
  });
});

describe('the edit form', () => {
  it('shows the bill, no kind choice, its next due date and the title', async () => {
    const id = await rent();
    await renderForm(id);
    expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Edit bill' });
    expect(screen.queryByText('Kind')).toBeNull();
    expect(button(/^Rent,/)).toBeOnTheScreen();
    expect(button(/^Amount,/)).toHaveAccessibleName('Amount, One payment; a rough figure is fine, ₹15,000');
    expect(button(/^Next due date,/)).toHaveAccessibleName('Next due date, 20 Aug 2026');
    expect(button(/^Paid to,/)).toHaveAccessibleName(/City Landlord$/);
    expect(button('Save')).toBeEnabled();
    expect(screen.queryByText(TERMS_NOTE)).toBeNull();
  });

  it('shows the terms note before Save when the payee changes', async () => {
    const id = await rent();
    await renderForm(id);
    await setPayee('New Landlord');
    expect(screen.getByText(TERMS_NOTE)).toBeOnTheScreen();
    await press('Save');
    await saved();
    expect((await only()).payeeName).toBe('New Landlord');
    expect(screen.getByText('Rent updated')).toBeOnTheScreen();
  });

  it('shows no note for a rename alone, and saves the new name', async () => {
    const id = await rent();
    await renderForm(id);
    await press(/^Rent,/);
    await type('Bill name', 'House rent');
    await sheetSave();
    expect(screen.queryByText(TERMS_NOTE)).toBeNull();
    await press('Save');
    await saved();
    const bill = await only();
    expect(bill.commitment.name).toBe('House rent');
    expect(bill.commitment.anchor).toBe('2026-08-20');
    expect(bill.payeeName).toBe('City Landlord');
  });

  it('shows no note when the payee is retyped with other spacing and case', async () => {
    const id = await rent();
    await renderForm(id);
    await setPayee('  city   landlord ');
    expect(screen.queryByText(TERMS_NOTE)).toBeNull();
  });

  it('prefills the next unpaid date and refuses a date in an already-paid month', async () => {
    const id = await rent({ nextDue: '2026-08-14' });
    unwrap(
      await services.transactions.record({
        chip: 'Spent',
        amount: paise(1500000),
        date: '2026-08-14',
        accountId: bank,
        categoryId: await categoryId('Home & Rent'),
        payeeName: 'City Landlord',
      }),
    );
    await renderForm(id);
    expect(button(/^Next due date,/)).toHaveAccessibleName('Next due date, 14 Sep 2026');
    const hint = 'This month’s bill is already paid or skipped, so choose a date after 31 Aug.';
    expect(screen.getByText(hint)).toBeOnTheScreen();
    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf(hint)).toBeGreaterThan(tree.indexOf('Next due date'));
    expect(tree.indexOf(hint)).toBeLessThan(tree.indexOf('Paid to'));

    await press(/^Next due date,/);
    expect(screen.getByText('Sep 2026')).toBeOnTheScreen();
    await press('Previous month');
    await press('20 August 2026');
    expect(screen.getByText(TERMS_NOTE)).toBeOnTheScreen();
    await press('Save');

    expect(await screen.findByText('That date is already paid or skipped. Choose a later date')).toBeOnTheScreen();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect((await only()).commitment.anchor).toBe('2026-08-14');
  });

  it('removes the payee when "Paid to" is cleared', async () => {
    const id = await rent();
    await renderForm(id);
    await setPayee('');
    expect(button(/^Paid to,/)).toHaveAccessibleName(/Match by category$/);
    expect(screen.getByText(TERMS_NOTE)).toBeOnTheScreen();
    await press('Save');
    await saved();
    const bill = await only();
    expect(bill.payeeName).toBeNull();
    expect(bill.commitment.payeeId).toBeNull();
  });

  it('edits a move bill: its target and match rule show, and the new amount is saved', async () => {
    const id = unwrap(
      await services.commitments.create({
        name: 'Card payment',
        kind: 'move',
        toAccountId: card,
        accountId: bank,
        expected: paise(300000),
        cadence: 'monthly',
        nextDue: '2026-08-20',
      }),
    );
    await renderForm(id);
    expect(button(/^Moves to,/)).toHaveAccessibleName('Moves to, Visa');
    expect(screen.getByText(CARD_RULE)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Paid to,/ })).toBeNull();
    await setAmount('3500');
    await press('Save');
    await saved();
    expect((await only()).commitment).toMatchObject({ kind: 'move', toAccountId: card, accountId: bank, expected: 350000, payeeId: null });
  });

  it('gives an off bill whose target card is archived the card match rule, with no target shown', async () => {
    const id = unwrap(
      await services.commitments.create({
        name: 'Card payment',
        kind: 'move',
        toAccountId: card,
        accountId: bank,
        expected: paise(300000),
        cadence: 'monthly',
        nextDue: '2026-08-20',
      }),
    );
    unwrap(await services.commitments.setActive(id, false));
    expect(unwrap(await services.accounts.archive(card))).toEqual({ kind: 'archived' });
    await renderForm(id);
    expect(button(/^Moves to,/)).toHaveAccessibleName('Moves to, Choose');
    expect(screen.getByText(CARD_RULE)).toBeOnTheScreen();
    expect(screen.queryByText(MOVE_RULE)).toBeNull();
  });

  it('keeps what was typed when the screen is focused again', async () => {
    let focus = () => {};
    navigation.addListener.mockImplementation((_event, listener) => {
      focus = listener;
      return () => {};
    });
    const id = await rent();
    const reads = jest.spyOn(services.commitments, 'editDefaults');
    await renderForm(id);
    await setAmount('16000');
    unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }));
    await act(async () => focus());
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
    expect(button(/^Amount,/)).toHaveAccessibleName(/₹16,000$/);
    navigation.addListener.mockReset();
    navigation.addListener.mockImplementation(() => () => {});
  });

  it('shows the load error with Retry, and then the form', async () => {
    const id = await rent();
    const read = services.commitments.detail;
    const detail = jest.fn(read).mockRejectedValueOnce(new Error('disk'));
    services = { ...services, commitments: { ...services.commitments, detail } };
    await render(
      <ThemeProvider>
        <ServicesProvider services={services}>
          <ToastHost>
            <CommitmentEditorScreen navigation={navigation as never} route={{ key: 'b', name: 'CommitmentEditor', params: { commitmentId: id } } as never} />
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByText('This could not be loaded. Try again.')).toBeOnTheScreen();
    await press('Retry');
    expect(await screen.findByText('What & how much')).toBeOnTheScreen();
  });

  it('shows a skeleton only after 300 ms while the bill is read', async () => {
    const id = await rent();
    services = { ...services, commitments: { ...services.commitments, detail: () => new Promise(() => {}) } };
    jest.useFakeTimers();
    try {
      await render(
        <ThemeProvider>
          <ServicesProvider services={services}>
            <ToastHost>
              <CommitmentEditorScreen navigation={navigation as never} route={{ key: 'b', name: 'CommitmentEditor', params: { commitmentId: id } } as never} />
            </ToastHost>
          </ServicesProvider>
        </ThemeProvider>,
      );
      expect(screen.queryByRole('progressbar')).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });
});
