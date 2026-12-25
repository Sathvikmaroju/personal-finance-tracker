/// <reference types="node" />
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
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
import { LOAD_FAILED } from '../../settings/settingsParts';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../../harness/HarnessScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { HarnessScreen: () => <MockText>Harness screen</MockText> };
});

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

type Seed = 'full' | 'none' | 'cash' | 'cashAndBank';

/** Real services on node:sqlite. `full`: Cash, HDFC Bank, private PhonePe, Axis card (owed), and an archived Old bank. */
async function realServices(seed: Seed = 'full'): Promise<AppServices> {
  const s = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('account-picker'),
    }),
  );
  if (seed === 'none') return s;
  unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(120000) }));
  if (seed === 'cash') return s;
  unwrap(await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
  if (seed === 'cashAndBank') return s;
  unwrap(await s.accounts.create({ name: 'PhonePe', subtype: 'upi_wallet', openingBalance: paise(80000), isPrivate: true }));
  unwrap(await s.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));
  const old = unwrap(await s.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
  unwrap(await s.accounts.archive(old));
  return s;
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

const key = (name: string | RegExp) => screen.getByRole('button', { name });
const fab = () => screen.getByRole('button', { name: 'Add a transaction' });
const press = (name: string | RegExp) => fireEvent.press(key(name));
const typeKeys = async (...keys: string[]) => {
  for (const k of keys) await press(k);
};
const FOOD = /^Food & Groceries/;

/** The rows of the open picker, as their spoken labels. */
function pickerLabels(): string[] {
  const group = screen.getByLabelText('Account');
  return within(group)
    .getAllByRole('radio')
    .map((row) => String(row.props.accessibilityLabel));
}

async function openAddSheet(waitFor: string) {
  await fireEvent.press(fab());
  await screen.findByText(waitFor);
}

/** Opens the picker from a field row (its label starts with the field name). */
async function openPicker(field: RegExp | string) {
  await press(field);
  await screen.findByLabelText('Account');
}

async function allRows(services: AppServices) {
  return (await services.transactionQuery.list({})).rows;
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('account picker (S-03, C-06, BD-48)', () => {
  it('lists active accounts in two groups with balances; owed says owed; the archived one is absent', async () => {
    await renderApp(await realServices());
    await openAddSheet('Cash');
    await openPicker(/^Paid from/);

    expect(screen.getByRole('header', { name: 'Paid from' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Money I have' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Money I owe' })).toBeOnTheScreen();
    await waitFor(() => expect(pickerLabels()).toContain('Cash, Cash, ₹1,200'));
    const labels = pickerLabels();
    expect(labels).toContain('HDFC Bank, Bank account, ₹42,500');
    expect(labels).toContain('Axis card, Credit card, owed ₹18,400');
    expect(labels).toHaveLength(4);
    expect(labels.join('|')).not.toContain('Old bank');
    expect(screen.queryByText('Old bank')).toBeNull();
    // The default account is the one marked.
    const cash = within(screen.getByLabelText('Account')).getByRole('radio', { name: /^Cash,/ });
    expect(cash.props.accessibilityState.checked).toBe(true);
  });

  it('titles the destination picker "Into which account?"', async () => {
    await renderApp(await realServices());
    await openAddSheet('Cash');
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    await openPicker(/^Into/);
    expect(screen.getByRole('header', { name: 'Into which account?' })).toBeOnTheScreen();
  });

  it('reads "Amount hidden", with no digit, for a private account (BD-46, D-05c)', async () => {
    await renderApp(await realServices());
    await openAddSheet('Cash');
    await openPicker(/^Paid from/);
    await waitFor(() => expect(pickerLabels()).toContain('Cash, Cash, ₹1,200'));
    const phonePe = pickerLabels().find((l) => l.startsWith('PhonePe'))!;
    expect(phonePe).toBe('PhonePe, Wallet, Amount hidden');
    expect(phonePe).not.toMatch(/\d/);
  });

  it('masks every balance under Hide all (D-05e)', async () => {
    const services = await realServices();
    unwrap(await services.preferences.setHideAll(true));
    await renderApp(services);
    await openAddSheet('Cash');
    await openPicker(/^Paid from/);
    await waitFor(() => expect(pickerLabels().every((l) => l.endsWith('Amount hidden'))).toBe(true));
    expect(pickerLabels().join('|')).not.toMatch(/\d/);
  });

  it('sets From and To from the picker, marks the choice, and returns focus to the field', async () => {
    await renderApp(await realServices());
    await openAddSheet('Cash');
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    await openPicker(/^From/);
    send.mockClear();
    await fireEvent.press(within(screen.getByLabelText('Account')).getByRole('radio', { name: /^HDFC Bank,/ }));
    expect(await screen.findByLabelText('From, HDFC Bank')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Account')).toBeNull();
    await waitFor(() =>
      expect(
        send.mock.calls
          .filter(([, event]) => event === 'focus')
          .map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel),
      ).toContain('From, HDFC Bank'),
    );

    await openPicker(/^To,/);
    expect(screen.getByRole('header', { name: 'Into which account?' })).toBeOnTheScreen();
    await fireEvent.press(within(screen.getByLabelText('Account')).getByRole('radio', { name: /^Cash,/ }));
    expect(await screen.findByLabelText('To, Cash')).toBeOnTheScreen();
  });

  it('needs two different accounts for Moved: the same account blocks Save, an empty To is refused, two records the move', async () => {
    const services = await realServices('cashAndBank');
    await renderApp(services);
    await openAddSheet('Cash');
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    await typeKeys('5', '0', '0');

    // To is empty: Save is refused with a plain line and nothing is written.
    await press('Save');
    expect(within(await screen.findByRole('alert')).getByText('Choose an account')).toBeOnTheScreen();
    expect(await allRows(services)).toHaveLength(0);

    // The same account on both ends blocks Save and says why.
    await openPicker(/^To,/);
    await fireEvent.press(within(screen.getByLabelText('Account')).getByRole('radio', { name: /^Cash,/ }));
    expect(await screen.findByRole('button', { name: 'Save, pick two different accounts' })).toBeOnTheScreen();

    await openPicker(/^To,/);
    await fireEvent.press(within(screen.getByLabelText('Account')).getByRole('radio', { name: /^HDFC Bank,/ }));
    await press('Save');
    expect(await screen.findByText('Moved ₹500 from Cash to HDFC Bank')).toBeOnTheScreen();
    const rows = await allRows(services);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe('move');
  });

  it('lists "Somewhere else (not tracked)" for the Moved destination only', async () => {
    await renderApp(await realServices());
    await openAddSheet('Cash');
    const OUTSIDE = /^Somewhere else \(not tracked\)/;
    const listed = () => within(screen.getByLabelText('Account')).queryByRole('radio', { name: OUTSIDE });
    const closePicker = () => fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);

    await openPicker(/^Paid from/); // Spent
    expect(listed()).toBeNull();
    await closePicker();
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    await openPicker(/^Into/);
    expect(listed()).toBeNull();
    await closePicker();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    await openPicker(/^From/);
    expect(listed()).toBeNull();
    await closePicker();
    await openPicker(/^To,/);
    expect(listed()).toBeOnTheScreen();
    expect(pickerLabels()).toHaveLength(5); // four accounts and the outside row
  });

  describe('Somewhere else: the label sheet and the saved row (T32, prototype 2761)', () => {
    async function moveToOutside(services: AppServices) {
      await renderApp(services);
      await openAddSheet('Cash');
      await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
      await typeKeys('5', '0', '0');
      await openPicker(/^To,/);
      await fireEvent.press(within(screen.getByLabelText('Account')).getByRole('radio', { name: /^Somewhere else/ }));
    }

    it('chooses it, offers a "What for" row, and saves the move with no label when none is given', async () => {
      const services = await realServices();
      await moveToOutside(services);
      expect(await screen.findByLabelText('To, Somewhere else (not tracked)')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'What for, Give it a label' })).toBeOnTheScreen();
      await press('Save');
      expect(await screen.findByText('Moved ₹500 from Cash to Somewhere else (not tracked)')).toBeOnTheScreen();
      const rows = await allRows(services);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: 'move', toAccountId: 'outside', outsideLabel: null });
    });

    it('takes a preset label and saves it on the row', async () => {
      const services = await realServices();
      await moveToOutside(services);
      await press('What for, Give it a label');
      expect(await screen.findByRole('header', { name: 'What is it for?' })).toBeOnTheScreen();
      expect(
        screen.getByText('Money sent somewhere untracked is recorded at what you put in. It is never valued and never counted as spending.'),
      ).toBeOnTheScreen();
      const group = screen.getByLabelText('What is it for');
      expect(within(group).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual([
        'Mutual fund',
        'Savings elsewhere',
        'Something else',
      ]);
      // No free-text field and no lending copy in P0 (D-03c, EX-07).
      expect(screen.queryByLabelText('What it is for')).toBeNull();
      expect(screen.queryByText(/Money lent/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
      await fireEvent.press(within(group).getByRole('radio', { name: 'Mutual fund' }));
      expect(screen.queryByRole('header', { name: 'What is it for?' })).toBeNull();
      expect(await screen.findByRole('button', { name: 'What for, Mutual fund' })).toBeOnTheScreen();
      await press('Save');
      await screen.findByText('Moved ₹500 from Cash to Somewhere else (not tracked)');
      expect((await allRows(services))[0]).toMatchObject({ toAccountId: 'outside', outsideLabel: 'Mutual fund' });
    });

    it('marks the chosen label when the sheet is opened again, and the entry shows it', async () => {
      const services = await realServices();
      await moveToOutside(services);
      await press('What for, Give it a label');
      await fireEvent.press(within(await screen.findByLabelText('What is it for')).getByRole('radio', { name: 'Savings elsewhere' }));
      await press('What for, Savings elsewhere');
      const group = await screen.findByLabelText('What is it for');
      expect(within(group).getByRole('radio', { name: 'Savings elsewhere' }).props.accessibilityState.checked).toBe(true);
      expect(within(group).getByRole('radio', { name: 'Mutual fund' }).props.accessibilityState.checked).toBe(false);
    });

    it('drops the label row and the label when a real account is chosen instead', async () => {
      const services = await realServices();
      await moveToOutside(services);
      await press('What for, Give it a label');
      await fireEvent.press(within(await screen.findByLabelText('What is it for')).getByRole('radio', { name: 'Something else' }));
      await openPicker(/^To,/);
      await fireEvent.press(within(screen.getByLabelText('Account')).getByRole('radio', { name: /^HDFC Bank,/ }));
      expect(await screen.findByLabelText('To, HDFC Bank')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: /^What for/ })).toBeNull();
      await press('Save');
      await screen.findByText('Moved ₹500 from Cash to HDFC Bank');
      const row = (await allRows(services))[0];
      expect(row?.toAccountId).not.toBe('outside');
      expect(row?.outsideLabel).toBeNull();
    });
  });

  it('keeps the rows and says the balances could not be loaded when that read fails', async () => {
    const services = await realServices();
    jest.spyOn(services.accounts, 'listWithBalances').mockRejectedValue(new Error('boom'));
    await renderApp(services);
    await openAddSheet('Cash');
    await openPicker(/^Paid from/);
    expect(await screen.findByText(LOAD_FAILED)).toBeOnTheScreen();
    expect(pickerLabels()).toContain('Cash, Cash');
  });

  it('offers "+ Add an account" for Moved with one account, and the new account fills that field', async () => {
    const services = await realServices('cash');
    await renderApp(services);
    await openAddSheet('Cash');
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    await openPicker(/^To,/);
    await press('+ Add an account');
    await screen.findByRole('header', { name: 'Add an account first' });
    await fireEvent.changeText(screen.getByLabelText('Account name'), 'Savings jar');
    await fireEvent.changeText(screen.getByLabelText('Balance right now'), '300');
    await press('Add Savings jar');
    expect(await screen.findByLabelText('To, Savings jar')).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Add an account first' })).toBeNull();
    // Choosing the field only: nothing is saved yet.
    expect(await allRows(services)).toHaveLength(0);
  });
});

describe('quick account sheet (S-03 "Add an account first", FX-17, BD-30, G-35)', () => {
  async function toQuickSheet(services: AppServices) {
    await renderApp(services);
    await fireEvent.press(fab());
    await screen.findByLabelText('Paid from, Add an account');
    await typeKeys('3', '4', '0');
    await press(FOOD);
    await press('Save');
    await screen.findByRole('header', { name: 'Add an account first' });
  }
  const nameField = () => screen.getByLabelText('Account name');
  const balanceField = () => screen.getByLabelText('Balance right now');

  it('opens when Save is pressed with no account, says where the money went, and keeps the entry', async () => {
    const services = await realServices('none');
    await toQuickSheet(services);
    expect(screen.getByText('Your entry is kept. Say which account the money came out of, then it saves.')).toBeOnTheScreen();
    expect(screen.getByText('Recorded as a dated starting entry, never as income. Zero is never assumed for you.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Type of account')).toBeOnTheScreen();
    // The four subtypes of the brief: no Savings, no Loan.
    const types = within(screen.getByLabelText('Type of account')).getAllByRole('radio');
    expect(types.map((t) => t.props.accessibilityLabel)).toEqual(['Bank account', 'Cash', 'Wallet', 'Credit card']);
    expect(types[0]?.props.accessibilityState.checked).toBe(true);
    expect(await allRows(services)).toHaveLength(0);

    await press('Back to the entry');
    expect(screen.queryByRole('header', { name: 'Add an account first' })).toBeNull();
    expect(screen.getByRole('header', { name: 'Record something' })).toBeOnTheScreen();
    expect(screen.getByText('₹340')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: FOOD }).props.accessibilityState.selected).toBe(true);
  });

  it('says "went into" for Received', async () => {
    await renderApp(await realServices('none'));
    await fireEvent.press(fab());
    await screen.findByLabelText('Paid from, Add an account');
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    await typeKeys('7');
    await press(/^Salary/);
    await press('Save');
    expect(await screen.findByText('Your entry is kept. Say which account the money went into, then it saves.')).toBeOnTheScreen();
  });

  it('walks the Save label: name, balance, zero confirmation, then Add and save; the entry saves to the new account', async () => {
    const services = await realServices('none');
    await toQuickSheet(services);

    expect(screen.getByRole('button', { name: 'Type a name first' })).toBeDisabled();
    await fireEvent.changeText(nameField(), 'Pocket cash');
    expect(screen.getByRole('button', { name: 'Enter the balance' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Cash' }));
    await fireEvent.changeText(balanceField(), '0');
    await press('Confirm a ₹0 balance');
    expect(await screen.findByRole('button', { name: 'Add Pocket cash and save the entry' })).toBeEnabled();
    // Changing the balance withdraws the confirmation.
    await fireEvent.changeText(balanceField(), '0.');
    await fireEvent.changeText(balanceField(), '0');
    expect(screen.getByRole('button', { name: 'Confirm a ₹0 balance' })).toBeOnTheScreen();

    await fireEvent.changeText(balanceField(), '500');
    await press('Add Pocket cash and save the entry');

    expect(await screen.findByText('Spent ₹340 on Food & Groceries')).toBeOnTheScreen();
    const rows = await allRows(services);
    expect(rows).toHaveLength(1); // the list holds the saved entry; the starting entry is not a listed row
    const spent = rows.find((r) => r.kind === 'out')!;
    expect(spent.amount).toBe(paise(34000));
    const created = (await services.accounts.listActive()).find((a) => a.name === 'Pocket cash')!;
    expect(created.subtype).toBe('cash');
    expect(spent.fromAccountId).toBe(created.id);
    expect(screen.queryByRole('header', { name: 'Add an account first' })).toBeNull();
  });

  it('keeps Save disabled for a credit card without a due day, and says what is missing', async () => {
    await toQuickSheet(await realServices('none'));
    await fireEvent.changeText(nameField(), 'Axis card');
    await fireEvent.press(screen.getByRole('radio', { name: 'Credit card' }));
    expect(await screen.findByLabelText('Amount owed right now')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Amount owed right now'), '5000');

    const reason = screen.getByRole('button', { name: 'Choose the day the card bill is due' });
    expect(reason).toBeDisabled();
    await fireEvent.press(within(screen.getByLabelText('Payment due day')).getByRole('radio', { name: 'Day 12' }));
    expect(screen.getByRole('button', { name: 'Add Axis card and save the entry' })).toBeEnabled();
  });

  it('shows a name already in use inline and does not add the account (T-96)', async () => {
    const services = await realServices('cash');
    await renderApp(services);
    await openAddSheet('Cash');
    await fireEvent.press(screen.getByRole('radio', { name: 'Moved' }));
    await openPicker(/^To,/);
    await press('+ Add an account');
    await screen.findByRole('header', { name: 'Add an account first' });
    await fireEvent.changeText(screen.getByLabelText('Account name'), 'cash');
    await fireEvent.changeText(screen.getByLabelText('Balance right now'), '10');
    expect(await screen.findAllByText('That name is taken')).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: 'That name is taken' })).toBeDisabled();
    expect(await services.accounts.listActive()).toHaveLength(1);
  });

  it('shows a failed write inline, never a dialog, and keeps the sheet and the entry', async () => {
    const services = await realServices('none');
    jest.spyOn(services.accounts, 'create').mockRejectedValue(new Error('disk full'));
    await toQuickSheet(services);
    await fireEvent.changeText(nameField(), 'Pocket cash');
    await fireEvent.changeText(balanceField(), '500');
    await press('Add Pocket cash and save the entry');
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Add an account first' })).toBeOnTheScreen();
    expect(await allRows(services)).toHaveLength(0);
  });

  it('returns focus to the field when it closes back to the entry', async () => {
    await toQuickSheet(await realServices('none'));
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    send.mockClear();
    await press('Back to the entry');
    await waitFor(() =>
      expect(
        send.mock.calls
          .filter(([, event]) => event === 'focus')
          .map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel),
      ).toContain('Paid from, Add an account'),
    );
  });
});
