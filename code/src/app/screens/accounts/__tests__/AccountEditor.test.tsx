/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { Account } from '../../../../domain/entities';
import { constraintViolation, validationError } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { MASKED, MASKED_LABEL } from '../../../format/money';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { AddSheetHost } from '../../add/AddSheetHost';
import { AccountSetupScreen } from '../../settings/AccountSetupScreen';
import { AccountEditorScreen } from '../AccountEditorScreen';

import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** Create and edit account (S-13), Account set-up. Phase-2 Task 31; G-35, BD-30, BD-44, BD-48, EX-08, FX-17, T-96. */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let services: AppServices;
let clock: ReturnType<typeof testClock>;
const navigation = { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => {}), setOptions: jest.fn(), isFocused: jest.fn(() => true) };
const nav = navigation as never;

beforeEach(async () => {
  for (const fn of Object.values(navigation)) (fn as jest.Mock).mockClear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  clock = testClock(ANCHOR_TIMESTAMP);
  services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock,
      newId: seededIdGenerator('account-editor'),
    }),
  );
});
afterEach(() => jest.restoreAllMocks());

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <AddSheetHost>{children}</AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );
}

const renderEditor = (accountId?: string) =>
  render(
    <Frame>
      <AccountEditorScreen
        navigation={nav}
        route={{ key: 'e', name: 'AccountEditor', params: accountId === undefined ? undefined : { accountId } } as never}
      />
    </Frame>,
  );

const renderSetup = () =>
  render(
    <Frame>
      <AccountSetupScreen navigation={nav} route={{ key: 's', name: 'AccountSetup' } as never} />
    </Frame>,
  );

const type = async (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const press = async (name: string | RegExp, role: 'button' | 'radio' | 'switch' = 'button') =>
  fireEvent.press(await screen.findByRole(role, { name }));

async function accountNamed(name: string): Promise<Account> {
  const found = (await services.accounts.listWithBalances(true)).find((a) => a.account.name === name);
  if (!found) throw new Error(`no account named ${name}`);
  return found.account;
}
const balanceOf = async (name: string) => unwrap(await services.accounts.balance((await accountNamed(name)).id));

describe('AccountEditor, create (S-13)', () => {
  it('offers Bank account, Cash, Wallet and Savings for money you have, and never Loan (G-35, D-03c)', async () => {
    await renderEditor();
    for (const label of ['Bank account', 'Cash', 'Wallet', 'Savings']) {
      expect(screen.getByRole('radio', { name: new RegExp(`^${label}`) })).toBeOnTheScreen();
    }
    await press(/^Money you owe/, 'radio');
    expect(screen.getByRole('radio', { name: /^Credit card/ })).toBeOnTheScreen();
    expect(screen.queryByText(/Loan/)).toBeNull();
    expect(screen.queryByRole('radio', { name: /^Cash/ })).toBeNull();
  });

  it.each([
    ['Bank account', 'bank', 'bank'],
    ['Cash', 'cash', 'cash'],
    ['Wallet', 'upi_wallet', 'wallet'],
    ['Savings', 'savings', 'bank'],
  ] as const)('creates a %s with its starting balance, glyph and a toast', async (label, subtype, icon) => {
    await renderEditor();
    await press(new RegExp(`^${label}`), 'radio');
    await type('Account name', 'My money');
    await type('Balance right now', '1,200.50');
    await press('Add My money');

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    const account = await accountNamed('My money');
    expect(account.subtype).toBe(subtype);
    expect(account.icon).toBe(icon); // BD-44: Savings draws the bank glyph
    expect(await balanceOf('My money')).toBe(paise(120050));
    expect(await screen.findByText('My money added')).toBeOnTheScreen();
  });

  it('creates a card with its due day, and records the amount owed as a negative balance (FX-17)', async () => {
    await renderEditor();
    await press(/^Money you owe/, 'radio');
    await press(/^Credit card/, 'radio');
    await type('Account name', 'Axis card');
    await type('Amount currently owed', '18400');
    // A card with no due day keeps Save disabled, and the button says why with the service message.
    const save = screen.getByRole('button', { name: validationError('dueDay', 'due_day_required').message });
    expect(save).toBeDisabled();

    // The picker offers 1 to 31 and no "Not set".
    const picker = screen.getByLabelText('Payment due day');
    expect(within(picker).getAllByRole('radio')).toHaveLength(31);
    expect(within(picker).getByRole('radio', { name: 'Day 31' })).toBeOnTheScreen();
    expect(screen.queryByText(/Not set/)).toBeNull();

    await fireEvent.press(within(picker).getByRole('radio', { name: 'Day 20' }));
    await press('Add Axis card');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());

    const card = await accountNamed('Axis card');
    expect(card.dueDay).toBe(20);
    expect(card.class).toBe('owed');
    expect(await balanceOf('Axis card')).toBe(paise(-1840000));
  });

  it('refuses a card opened in credit with the service message (BD-30)', async () => {
    await renderEditor();
    await press(/^Money you owe/, 'radio');
    await type('Account name', 'Axis card');
    await type('Amount currently owed', '-500');
    await fireEvent.press(within(screen.getByLabelText('Payment due day')).getByRole('radio', { name: 'Day 5' }));
    await press('Add Axis card');

    expect(await screen.findByText(validationError('openingBalance', 'start_shape').message)).toBeOnTheScreen();
    expect((await services.accounts.listWithBalances(true)).length).toBe(0);
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('lets an asset open overdrawn: the sign is kept for money you have', async () => {
    await renderEditor();
    await type('Account name', 'Overdraft');
    await type('Balance right now', '-300');
    await press('Add Overdraft');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(await balanceOf('Overdraft')).toBe(paise(-30000));
  });

  it('T-16: a card with its balance left blank cannot be saved, shows the statement hint, and zero needs a confirm', async () => {
    await renderEditor();
    await press(/^Money you owe/, 'radio');
    await press(/^Credit card/, 'radio');
    await type('Account name', 'Blank card');
    await fireEvent.press(within(screen.getByLabelText('Payment due day')).getByRole('radio', { name: 'Day 5' }));
    // The hint is shown under the field label and spoken as the field's hint (the label itself is hidden from TalkBack).
    expect(screen.getByText('Your latest statement figure', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByLabelText('Amount currently owed')).toHaveProp('accessibilityHint', 'Your latest statement figure');
    expect(screen.getByRole('button', { name: 'Name it and set a balance' })).toBeDisabled();

    await press(/^Confirm it really is zero/, 'switch');
    await press('Add Blank card');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(await balanceOf('Blank card')).toBe(paise(0));
  });

  it('needs the zero to be confirmed, never assumed', async () => {
    await renderEditor();
    await type('Account name', 'Empty wallet');
    const blocked = screen.getByRole('button', { name: 'Name it and set a balance' });
    expect(blocked).toBeDisabled();

    await press(/^Confirm it really is zero/, 'switch');
    expect(screen.getByText('Zero is never assumed for you')).toBeOnTheScreen();
    await press('Add Empty wallet');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(await balanceOf('Empty wallet')).toBe(paise(0));
  });

  it('shows the intro, and no amount before one is typed', async () => {
    await renderEditor();
    expect(
      screen.getByText('A starting balance is required. It is recorded as its own dated entry and never counts as income.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/₹/)).toBeNull();
  });

  it('shows a taken name inline and disables Save (T-96)', async () => {
    unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100) }));
    await renderEditor();
    await type('Balance right now', '10');
    await type('Account name', 'hdfc bank');
    await waitFor(() => expect(screen.getAllByText('That name is taken').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'That name is taken' })).toBeDisabled();
  });

  it('shows the service message for a name over 40 characters (BD-15)', async () => {
    await renderEditor();
    await type('Account name', 'x'.repeat(41));
    await type('Balance right now', '10');
    expect(await screen.findAllByText(validationError('name', 'name_length').message)).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: validationError('name', 'name_length').message })).toBeDisabled();
  });

  it('starts a new Savings account out of Money available, until the switch is turned on (BD-23)', async () => {
    await renderEditor();
    await press(/^Savings/, 'radio');
    await type('Account name', 'Rainy day');
    await type('Balance right now', '10000');
    const counts = screen.getByRole('switch', { name: /^Counts in Money available/ });
    expect(counts.props.accessibilityState.checked).toBe(false);
    await press('Add Rainy day');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect((await accountNamed('Rainy day')).countsAsAvailable).toBe(false);
    expect((await services.accounts.summary()).available).toBe(paise(0));
  });

  it('counts a Savings account in Money available once the switch is on', async () => {
    await renderEditor();
    await press(/^Savings/, 'radio');
    await type('Account name', 'Rainy day');
    await type('Balance right now', '10000');
    await press(/^Counts in Money available/, 'switch');
    await press('Add Rainy day');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect((await services.accounts.summary()).available).toBe(paise(1000000));
  });

  it('offers no "Counts in Money available" switch for a bank account', async () => {
    await renderEditor();
    expect(screen.queryByRole('switch', { name: /^Counts in Money available/ })).toBeNull();
  });

  it('creates a private account when the privacy switch is on (D-05c)', async () => {
    await renderEditor();
    await type('Account name', 'Secret');
    await type('Balance right now', '50');
    await press(/^Keep this balance private/, 'switch');
    await press('Add Secret');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect((await accountNamed('Secret')).isPrivate).toBe(true);
  });
});

describe('AccountEditor, edit (S-13)', () => {
  const seedBank = async () =>
    unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100000) }));

  it('loads the account and its own balance without reading every account balance', async () => {
    const id = await seedBank();
    const all = jest.spyOn(services.accounts, 'listWithBalances');
    await renderEditor(id);
    expect((await screen.findByLabelText('Account name')).props.value).toBe('HDFC Bank');
    expect(all).not.toHaveBeenCalled();
    all.mockRestore();
  });

  it('renames the account and keeps the balance', async () => {
    const id = await seedBank();
    await renderEditor(id);
    const field = await screen.findByLabelText('Account name');
    expect(field.props.value).toBe('HDFC Bank');
    await type('Account name', 'Salary bank');
    await press('Save changes');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect((await accountNamed('Salary bank')).id).toBe(id);
    expect(await balanceOf('Salary bank')).toBe(paise(100000));
  });

  it('shows a taken name inline, but lets an account keep its own name', async () => {
    const id = await seedBank();
    unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100) }));
    await renderEditor(id);
    await screen.findByLabelText('Account name');
    await type('Account name', 'cash');
    await waitFor(() => expect(screen.getAllByText('That name is taken').length).toBeGreaterThan(0));
    await type('Account name', 'hdfc bank');
    expect(screen.queryByText('That name is taken')).toBeNull();
  });

  it('turns Private on at once, with a toast, and off again (D-05c)', async () => {
    const id = await seedBank();
    await renderEditor(id);
    await press(/^Keep this balance private/, 'switch');
    expect(await screen.findByText('HDFC Bank is now private')).toBeOnTheScreen();
    expect((await accountNamed('HDFC Bank')).isPrivate).toBe(true);
    await press(/^Keep this balance private/, 'switch');
    expect(await screen.findByText('HDFC Bank is shown everywhere again')).toBeOnTheScreen();
    expect((await accountNamed('HDFC Bank')).isPrivate).toBe(false);
  });

  it('edits the starting balance while no other entry exists (EX-08)', async () => {
    const id = await seedBank();
    await renderEditor(id);
    const field = await screen.findByLabelText('Balance right now');
    expect(field.props.value).toBe('1000');
    await type('Balance right now', '1500');
    await press('Save changes');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(await balanceOf('HDFC Bank')).toBe(paise(150000));
  });

  it('replaces the starting balance field with a note once another entry exists (EX-08, start_locked)', async () => {
    const id = await seedBank();
    const other = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }));
    unwrap(
      await services.transactions.record({
        chip: 'Moved',
        amount: paise(10000),
        date: services.clock.today(),
        accountId: id,
        destinationAccountId: other,
      }),
    );
    await renderEditor(id);
    expect(await screen.findByText(constraintViolation('start_locked').message)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Balance right now')).toBeNull();
    // The account section still shows the current balance and the transaction count.
    expect(screen.getByLabelText('Transactions, 1')).toBeOnTheScreen();
    // The notice comes with the way out (S-13, MT3b-4).
    await press('Check this balance');
    expect(await screen.findByRole('header', { name: 'Check HDFC Bank' })).toBeOnTheScreen();
  });

  it('shows "Check this balance" when a save is refused with start_locked, and opens the sheet', async () => {
    const id = await seedBank();
    await renderEditor(id);
    await screen.findByLabelText('Balance right now');
    expect(screen.queryByRole('button', { name: 'Check this balance' })).toBeNull();
    // Another entry arrives while the editor is open.
    unwrap(
      await services.transactions.record({
        chip: 'Spent',
        amount: paise(100),
        date: services.clock.today(),
        accountId: id,
        categoryId: (await services.categories.list())[0]!.id,
      }),
    );
    await type('Balance right now', '1500');
    await press('Save changes');
    expect(await screen.findByText(constraintViolation('start_locked').message)).toBeOnTheScreen();
    await press('Check this balance');
    expect(await screen.findByRole('header', { name: 'Check HDFC Bank' })).toBeOnTheScreen();
  });

  it('edits a card due day', async () => {
    const id = unwrap(await services.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(500000), dueDay: 20 }));
    await renderEditor(id);
    const picker = await screen.findByLabelText('Payment due day');
    expect(within(picker).getByRole('radio', { name: 'Day 20' }).props.accessibilityState.checked).toBe(true);
    await fireEvent.press(within(picker).getByRole('radio', { name: 'Day 3' }));
    await press('Save changes');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect((await accountNamed('Axis card')).dueDay).toBe(3);
  });

  it('archives at a zero balance, with a toast', async () => {
    const id = unwrap(await services.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    await renderEditor(id);
    await press('Archive this account');
    expect(await screen.findByText('Old bank archived')).toBeOnTheScreen();
    expect((await accountNamed('Old bank')).isArchived).toBe(true);
  });

  it('blocks archiving with a balance and offers to move it (EX-01)', async () => {
    const id = await seedBank();
    await renderEditor(id);
    expect(await screen.findByText(/^Move the remaining/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Archiving needs a zero balance' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move it somewhere' })).toBeOnTheScreen();
  });

  it('is read-only when archived, except the Private switch (BD-48)', async () => {
    const id = unwrap(await services.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await services.accounts.archive(id));
    await renderEditor(id);
    expect(await screen.findByText(/^This account is archived/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Account name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete this account' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check this balance' })).toBeNull();

    await press(/^Keep this balance private/, 'switch');
    expect(await screen.findByText('Old bank is now private')).toBeOnTheScreen();
    expect((await accountNamed('Old bank')).isPrivate).toBe(true);

    await press('Bring this account back');
    expect(await screen.findByText('Old bank brought back')).toBeOnTheScreen();
    expect((await accountNamed('Old bank')).isArchived).toBe(false);
  });

  it('deletes an account with no entry but its start, after a confirmation', async () => {
    const id = await seedBank();
    await renderEditor(id);
    await press('Delete this account');
    expect(await screen.findByText('Delete HDFC Bank?')).toBeOnTheScreen();
    await press('Delete');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(await services.accounts.listWithBalances(true)).toHaveLength(0);
    expect(await screen.findByText('HDFC Bank deleted')).toBeOnTheScreen();
  });

  it('offers no delete once the account has an entry', async () => {
    const id = await seedBank();
    const other = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }));
    unwrap(
      await services.transactions.record({
        chip: 'Moved',
        amount: paise(100),
        date: services.clock.today(),
        accountId: id,
        destinationAccountId: other,
      }),
    );
    await renderEditor(id);
    await screen.findByLabelText('Account name');
    expect(screen.queryByRole('button', { name: 'Delete this account' })).toBeNull();
  });


  /** An account with one entry, so its balance shows as a row (the start field is replaced). */
  async function lockedBank(isPrivate = false) {
    const id = unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100000), isPrivate }));
    const other = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }));
    unwrap(
      await services.transactions.record({ chip: 'Moved', amount: paise(10000), date: services.clock.today(), accountId: id, destinationAccountId: other }),
    );
    return id;
  }

  it('masks the balance row and the Move banner for a private account (D-05c)', async () => {
    const id = await lockedBank(true);
    await renderEditor(id);
    expect(await screen.findByLabelText(`Balance right now, ${MASKED_LABEL}`)).toBeOnTheScreen();
    expect(screen.getByLabelText(`Move the remaining ${MASKED_LABEL} first`)).toBeOnTheScreen();
    expect(screen.getByText(`Move the remaining ${MASKED} first`)).toBeOnTheScreen();
    expect(screen.queryByText(/900/)).toBeNull();
  });

  it('masks the balance row and the Move banner under Hide all (D-05e)', async () => {
    const id = await lockedBank(false);
    unwrap(await services.preferences.setHideAll(true));
    await renderEditor(id);
    expect(await screen.findByLabelText(`Balance right now, ${MASKED_LABEL}`)).toBeOnTheScreen();
    expect(screen.getByText(`Move the remaining ${MASKED} first`)).toBeOnTheScreen();
  });

  it('shows the balance when the account is not private and Hide all is off', async () => {
    const id = await lockedBank(false);
    await renderEditor(id);
    expect(await screen.findByLabelText(/^Balance right now, .*900/)).toBeOnTheScreen();
  });

  it('keeps the starting amount visible in its input for a private account (doc 04 §11.1)', async () => {
    const id = unwrap(await services.accounts.create({ name: 'Secret', subtype: 'bank', openingBalance: paise(100000), isPrivate: true }));
    await renderEditor(id);
    expect((await screen.findByLabelText('Balance right now')).props.value).toBe('1000');
  });

  it('words the privacy note with the account name once it is private (prototype 4081)', async () => {
    const id = await seedBank();
    await renderEditor(id);
    const generic = 'A private balance still counts in every total. Only its own balance and amounts are hidden on screen.';
    expect(await screen.findByText(generic)).toBeOnTheScreen();
    await press(/^Keep this balance private/, 'switch');
    expect(
      await screen.findByText('HDFC Bank still counts in every total. Only its own balance and amounts are hidden on screen.'),
    ).toBeOnTheScreen();
  });

  it('keeps "Save changes" for an emptied name and shows the service message on press, never the create label', async () => {
    const id = await seedBank();
    await renderEditor(id);
    await screen.findByLabelText('Account name');
    await type('Account name', '   ');
    expect(screen.queryByText('Name it and set a balance')).toBeNull();
    await press('Save changes');
    expect(await screen.findAllByText(validationError('name', 'name_length').message)).not.toHaveLength(0);
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect((await accountNamed('HDFC Bank')).id).toBe(id);
  });

  it('edits the amount owed on a card and stores it as a negative balance', async () => {
    const id = unwrap(await services.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(500000), dueDay: 20 }));
    await renderEditor(id);
    const field = await screen.findByLabelText('Amount currently owed');
    expect(field.props.value).toBe('5000');
    await type('Amount currently owed', '7500');
    await press('Save changes');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(await balanceOf('Axis card')).toBe(paise(-750000));
  });

  it('shows the stale-write message when the account changed while the editor was open', async () => {
    const id = await seedBank();
    await renderEditor(id);
    await screen.findByLabelText('Account name');
    clock.set('2026-08-16T13:00:00+05:30');
    const stored = await accountNamed('HDFC Bank');
    unwrap(await services.accounts.update(id, { expectedUpdatedAt: stored.updatedAt, isPrivate: true }));
    await type('Account name', 'Salary bank');
    await press('Save changes');
    expect(await screen.findAllByText(constraintViolation('stale_write').message)).not.toHaveLength(0);
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect((await accountNamed('HDFC Bank')).id).toBe(id);
  });

  it('says plainly when the account cannot be found', async () => {
    await renderEditor('missing');
    expect(await screen.findByText('That account could not be found')).toBeOnTheScreen();
  });
});

describe('AccountEditor, archive guided move (S-13, EX-01, P1-32, T-81)', () => {
  const bank = (name: string, balance: number) =>
    services.accounts.create({ name, subtype: 'bank', openingBalance: paise(balance) }).then(unwrap);
  const card = (owed: number) =>
    services.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(owed), dueDay: 20 }).then(unwrap);
  const moveSheet = async (from: string | null, to: string | null, amount: string) => {
    await press('Move it somewhere');
    expect(await screen.findByRole('radio', { name: 'Moved', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `From, ${from ?? 'Add an account'}` })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `To, ${to ?? 'Add an account'}` })).toBeOnTheScreen();
    expect(screen.getByLabelText(new RegExp(`^Amount ${amount}(\\.00)?$`))).toBeOnTheScreen();
  };

  it('a card owing ₹3,350 moves from the first active asset to the card, then archives', async () => {
    const old = await bank('Old bank', 0);
    unwrap(await services.accounts.archive(old));
    const bankId = await bank('Bank', 1000000);
    const spare = await bank('Spare', 100);
    // The last Moved came from Spare, so BD-41's last-used default differs from the counter account (the first asset).
    unwrap(await services.transactions.record({ chip: 'Moved', amount: paise(50), date: services.clock.today(), accountId: spare, destinationAccountId: bankId }));
    const id = await card(335000);
    await renderEditor(id);
    expect(await screen.findByText('Move the remaining ₹3,350 first')).toBeOnTheScreen();

    await moveSheet('Bank', 'Axis card', '₹3,350');
    await press('Save');

    expect(await screen.findByRole('button', { name: 'Archive this account' })).toBeEnabled();
    expect(await balanceOf('Axis card')).toBe(paise(0));
    expect(await balanceOf('Bank')).toBe(paise(665050));
    expect(screen.queryByText(/^Move the remaining/)).toBeNull();
    expect((await accountNamed('Axis card')).isArchived).toBe(false); // no automatic archive (conflict 9)

    await press('Archive this account');
    expect(await screen.findByText('Axis card archived')).toBeOnTheScreen();
    expect((await accountNamed('Axis card')).isArchived).toBe(true);
  });

  it('at any balance, an account an active bill uses shows the refusal and the bill link, not the move banner (P5-11, PL5-21)', async () => {
    const id = await bank('Bank', 50000);
    const spare = await bank('Spare', 100);
    const [category] = await services.categories.list({ kind: 'out' });
    const bill = unwrap(
      await services.commitments.create({
        name: 'Rent',
        kind: 'out',
        categoryId: category!.id,
        accountId: id,
        expected: paise(1500000),
        cadence: 'monthly',
        nextDue: '2026-09-05',
      }),
    );
    const message = 'This account pays a regular bill. Move or turn off the bill first.';
    const view = await renderEditor(id);
    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(screen.queryByText(/^Move the remaining/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Archiv/ })).toBeNull();
    await press('See the bill');
    expect(navigation.navigate).toHaveBeenLastCalledWith('Bill', { commitmentId: bill });

    // Back from the bill, turned off: the refusal is gone and the move banner returns.
    unwrap(await services.commitments.setActive(bill, false));
    const onFocus = (navigation.addListener.mock.calls as unknown as [string, () => void][]).at(-1)![1];
    await act(async () => onFocus());
    expect(await screen.findByText('Move the remaining ₹500 first')).toBeOnTheScreen();
    expect(screen.queryByText(message)).toBeNull();

    // An account with no bill keeps the move banner.
    await view.unmount();
    await renderEditor(spare);
    expect(await screen.findByText('Move the remaining ₹1 first')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'See the bill' })).toBeNull();
  });

  it('a positive balance moves from this account to the first other asset', async () => {
    await bank('Bank', 100000);
    const id = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(50000) }));
    await renderEditor(id);
    await screen.findByText('Move the remaining ₹500 first');
    await moveSheet('Cash', 'Bank', '₹500');
  });

  it('a card in credit moves from the card to the asset: the balance sign decides (brief §5.9)', async () => {
    const bankId = await bank('Bank', 100000);
    const id = await card(0);
    unwrap(
      await services.transactions.record({
        chip: 'Moved',
        amount: paise(20000),
        date: services.clock.today(),
        accountId: bankId,
        destinationAccountId: id,
      }),
    );
    await renderEditor(id);
    await screen.findByText('Move the remaining ₹200 first');
    await moveSheet('Axis card', 'Bank', '₹200');
  });

  it('presets only this account side when there is no other asset account', async () => {
    const id = await bank('Bank', 50000);
    await card(100);
    await renderEditor(id);
    await screen.findByText('Move the remaining ₹500 first');
    await moveSheet('Bank', null, '₹500');
  });

  it('an overdrawn sole asset presets only To; From stays empty, never the account itself (brief §5.9)', async () => {
    const id = await bank('Bank', 0);
    await card(100);
    unwrap(await services.transactions.record({ chip: 'Spent', amount: paise(50000), date: services.clock.today(), accountId: id, categoryId: (await services.categories.list())[0]!.id }));
    await renderEditor(id);
    await screen.findByText('Move the remaining ₹500 first');
    await moveSheet(null, 'Bank', '₹500');
  });

  // Undo is pressed on the toast, so the write comes from outside the screen (P7 close browser check, F1).
  it('reads the account again after Undo of the move: balance, archive and the next preset', async () => {
    await bank('Bank', 50000);
    const id = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(10000) }));
    await renderEditor(id);
    await screen.findByText('Move the remaining ₹100 first');
    await moveSheet('Cash', 'Bank', '₹100');
    await press('Save');
    expect(await screen.findByRole('button', { name: 'Archive this account' })).toBeEnabled();

    await press('Undo');

    expect(await screen.findByText('Move the remaining ₹100 first')).toBeOnTheScreen();
    expect(screen.getByLabelText('Balance right now').props.value).toBe('100');
    expect(screen.getByRole('button', { name: 'Archiving needs a zero balance' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Archive this account' })).toBeNull();
    await moveSheet('Cash', 'Bank', '₹100');
  });

  it('fills the starting balance from the fresh read when Undo unlocks it', async () => {
    await bank('Bank', 50000);
    const id = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(10000) }));
    const view = await renderEditor(id);
    await screen.findByText('Move the remaining ₹100 first');
    await moveSheet('Cash', 'Bank', '₹100');
    await press('Save');
    await screen.findByRole('button', { name: 'Archive this account' });

    // The screen opens again with the move in place (start locked, balance zero). The Undo toast is still up.
    await view.rerender(
      <Frame>
        <AccountEditorScreen
          key="again"
          navigation={nav}
          route={{ key: 'e', name: 'AccountEditor', params: { accountId: id } } as never}
        />
      </Frame>,
    );
    await screen.findByRole('button', { name: 'Check this balance' });

    await press('Undo');

    expect((await screen.findByLabelText('Balance right now')).props.value).toBe('100');
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('keeps a typed starting balance when the screen reads the account again', async () => {
    await bank('Bank', 50000);
    const id = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(10000) }));
    await renderEditor(id);
    await screen.findByText('Move the remaining ₹100 first');
    await type('Balance right now', '150');
    // The move takes the starting balance read from ₹100 to ₹0, and Undo brings it back: two new reads under the typed value.
    await moveSheet('Cash', 'Bank', '₹100');
    await press('Save');
    await screen.findByRole('button', { name: 'Archive this account' });

    await press('Undo');

    expect((await screen.findByLabelText('Balance right now')).props.value).toBe('150');
  });
});

describe('AccountSetupScreen (S-13, D-14, BD-07)', () => {
  it('lists active accounts with their type and no balance, and archived ones apart', async () => {
    unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
    unwrap(await services.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));
    const old = unwrap(await services.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await services.accounts.archive(old));
    await renderSetup();

    expect(await screen.findByRole('button', { name: /^HDFC Bank, Bank account/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Axis card, Credit card/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Old bank, Bank account/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Bring this account back/ })).toBeOnTheScreen();
    expect(screen.queryByText(/₹/)).toBeNull();
  });

  it('lists accounts without reading any balances', async () => {
    unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
    const all = jest.spyOn(services.accounts, 'listWithBalances');
    await renderSetup();
    expect(await screen.findByRole('button', { name: /^HDFC Bank, Bank account/ })).toBeOnTheScreen();
    expect(all).not.toHaveBeenCalled();
    all.mockRestore();
  });

  it('opens the editor for an account and for a new one', async () => {
    const id = unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100) }));
    await renderSetup();
    await press(/^HDFC Bank, Bank account/);
    expect(navigation.navigate).toHaveBeenCalledWith('AccountEditor', { accountId: id });
    await press('Add an account');
    expect(navigation.navigate).toHaveBeenCalledWith('AccountEditor');
  });

  it('makes an archived account selectable again with Bring this account back (T-98)', async () => {
    const old = unwrap(await services.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await services.accounts.archive(old));
    expect(await services.accounts.listActive()).toHaveLength(0);
    await renderSetup();
    await press(/^Bring this account back/);
    await waitFor(async () => expect(await services.accounts.listActive()).toHaveLength(1));
    expect(await screen.findByText('Old bank brought back')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Bring this account back/ })).toBeNull();
  });

  it('shows the service message when bringing an account back fails', async () => {
    const old = unwrap(await services.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await services.accounts.archive(old));
    unwrap(await services.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    await renderSetup();
    await press(/^Bring this account back/);
    expect(await screen.findByText('That name is taken')).toBeOnTheScreen();
  });
});

describe('AccountSetupScreen while loading', () => {
  afterEach(() => jest.useRealTimers());

  it('shows nothing for 300 ms, then a skeleton labelled "Loading"', async () => {
    services = { ...services, accounts: { ...services.accounts, listUser: () => new Promise<never>(() => {}) } };
    jest.useFakeTimers();
    await renderSetup();
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });
});

describe('AccountEditor, edit, while loading', () => {
  afterEach(() => jest.useRealTimers());

  it('shows nothing for 300 ms, then a skeleton labelled "Loading"', async () => {
    services = { ...services, accounts: { ...services.accounts, listUser: () => new Promise<never>(() => {}) } };
    jest.useFakeTimers();
    await renderEditor('any-account');
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });
});
