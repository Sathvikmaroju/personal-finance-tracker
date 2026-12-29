/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { metaRepository } from '../../../../data/repositories/metaRepository';
import { transactionRepository } from '../../../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { OnboardingScreen } from '../OnboardingScreen';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockOpenAdd = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({ useAddSheet: () => ({ open: mockOpenAdd, fabRef: { current: null } }) }));

/** Onboarding (phase-2 Task 42; S-31, BD-37, D-06a, P1-38). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let db: SqlDatabase;
let services: AppServices;
let focusListener: (() => void) | undefined;
const navigation = {
  navigate: jest.fn(),
  popToTop: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn((_event: string, cb: () => void) => {
    focusListener = cb;
    return () => {};
  }),
  setOptions: jest.fn(),
};

beforeEach(async () => {
  navigation.navigate.mockReset();
  navigation.popToTop.mockReset();
  mockOpenAdd.mockReset();
  focusListener = undefined;
  db = openNodeSqliteDatabase(':memory:');
  services = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('onboarding') }));
});
afterEach(() => jest.restoreAllMocks());

const version = () => metaRepository(db).canonicalVersion();

const renderScreen = (props: { onFinish?: () => void } = {}) =>
  render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <OnboardingScreen navigation={navigation as never} {...props} />
      </ServicesProvider>
    </ThemeProvider>,
  );

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

describe('OnboardingScreen steps', () => {
  it('shows "Step N of 3" as one label and a Skip button on every step (P1-38, D-06a)', async () => {
    await renderScreen();
    await screen.findByLabelText('Step 1 of 3');
    expect(screen.getByRole('button', { name: 'Skip this' })).toBeTruthy();
    await press('Next — what repeats');
    await screen.findByLabelText('Step 2 of 3');
    expect(screen.getByRole('button', { name: 'Skip this' })).toBeTruthy();
    await press('Next — record one thing');
    await screen.findByLabelText('Step 3 of 3');
    expect(screen.getByRole('button', { name: 'Skip this' })).toBeTruthy();
  });

  it('shows the backup sentence once, on step 1 only, under the intro', async () => {
    const sentence = 'If you lose this device, only a backup file kept somewhere else can recover your data.';
    const view = await renderScreen();
    await screen.findByLabelText('Step 1 of 3');
    expect(screen.getAllByText(sentence)).toHaveLength(1);
    const tree = JSON.stringify(view.toJSON());
    expect(tree.indexOf(sentence)).toBeGreaterThan(tree.indexOf('What do you have right now?'));
    expect(tree.indexOf(sentence)).toBeLessThan(tree.indexOf('Add another account'));
    await press('Next — what repeats');
    await screen.findByLabelText('Step 2 of 3');
    expect(screen.queryByText(sentence)).toBeNull();
    await press('Next — record one thing');
    await screen.findByLabelText('Step 3 of 3');
    expect(screen.queryByText(sentence)).toBeNull();
  });

  it('step 1 shows the intro, the accounts with a subtype and balance, and opens the account editor', async () => {
    unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(125000) }));
    unwrap(await services.accounts.create({ name: 'Axis card', subtype: 'card', openingBalance: paise(500000), dueDay: 5 }));
    await renderScreen();
    await screen.findByText('What do you have right now? Nothing here is guessed for you, and you can skip any of it.');
    expect(await screen.findByRole('button', { name: /^Cash, Cash · ₹1,250/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Axis card, Credit card · owed ₹5,000/ })).toBeTruthy();
    await press('Add another account');
    expect(navigation.navigate).toHaveBeenLastCalledWith('AccountEditor');
  });

  it('shows an account added in step 1 on return, and it has its start row', async () => {
    await renderScreen();
    await screen.findByLabelText('Step 1 of 3');
    expect(screen.queryByText('Savings pot')).toBeNull();
    const id = unwrap(await services.accounts.create({ name: 'Savings pot', subtype: 'savings', openingBalance: paise(40000) }));
    await act(async () => focusListener?.());
    await screen.findByText('Savings pot');
    const rows = (await transactionRepository(db).listTouching([id])).filter((t) => t.kind === 'start');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: 40000 });
  });

  it('step 2 has its intro, "Add a bill" opening the editor, and Next goes to step 3 (BD-37)', async () => {
    await renderScreen();
    await press('Next — what repeats');
    await screen.findByText(
      'What repeats every month? Rent, phone, anything you already know. The app never pays or assumes these — it only reminds you.',
    );
    expect(screen.queryByText('Bills you have told me about')).toBeNull();
    // With no bill there is no list: Add a bill, Next and Skip are the only buttons.
    expect(screen.getAllByRole('button')).toHaveLength(3);
    await press('Add a bill');
    expect(navigation.navigate).toHaveBeenLastCalledWith('CommitmentEditor');
    await press('Next — record one thing');
    await screen.findByLabelText('Step 3 of 3');
  });

  it('shows a saved bill in step 2 on return, and its row opens the bill; a turned-off bill is left out', async () => {
    const account = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(125000) }));
    const [category] = await services.categories.list({ kind: 'out' });
    const add = async (name: string) =>
      unwrap(
        await services.commitments.create({
          name,
          kind: 'out',
          categoryId: category!.id,
          accountId: account,
          expected: paise(1500000),
          cadence: 'quarterly',
          nextDue: '2026-09-05',
        }),
      );
    await renderScreen();
    await press('Next — what repeats');
    await screen.findByRole('button', { name: 'Add a bill' });
    const rent = await add('Rent');
    const old = await add('Old gym');
    unwrap(await services.commitments.setActive(old, false));
    await act(async () => focusListener?.());
    await screen.findByText('Bills you have told me about');
    await press('Rent, Quarterly · day 5, ₹15,000');
    expect(navigation.navigate).toHaveBeenLastCalledWith('Bill', { commitmentId: rent });
    expect(screen.queryByText('Old gym')).toBeNull();
  });

  it('step 3 offers "Record something now" (Spent), no comparisons banner, and "Start again from step 1"', async () => {
    await renderScreen();
    await press('Skip this');
    await press('Skip this');
    await screen.findByText('Record the last thing you spent money on: type the amount, tap a category, then Save.');
    expect(screen.queryByText(/Comparisons stay hidden/)).toBeNull();
    await press('Record something now');
    expect(mockOpenAdd).toHaveBeenCalledWith({ chip: 'Spent' }, { onSaved: expect.any(Function) });
    await press('Start again from step 1');
    await screen.findByLabelText('Step 1 of 3');
  });

  it('step 3 shows "Skip this" until the add sheet reports a saved entry, then "Done"', async () => {
    await renderScreen();
    await press('Skip this');
    await press('Skip this');
    await screen.findByLabelText('Step 3 of 3');
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await press('Record something now');
    expect(mockOpenAdd).toHaveBeenCalledWith({ chip: 'Spent' }, { onSaved: expect.any(Function) });
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await act(async () => mockOpenAdd.mock.calls[0][1].onSaved());
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Skip this' })).toBeNull();
    await press('Done');
    await waitFor(() => expect(navigation.navigate).toHaveBeenLastCalledWith('HomeTab', { screen: 'Home' }));
    expect((await services.preferences.get()).onboardingDone).toBe(true);
  });
});

describe('OnboardingScreen completion', () => {
  it('Skip three times opens Home, sets onboardingDone once and calls onFinish', async () => {
    const onFinish = jest.fn();
    const before = await version();
    await renderScreen({ onFinish });
    await press('Skip this');
    await press('Skip this');
    expect(navigation.navigate).not.toHaveBeenCalled();
    await press('Skip this');
    await waitFor(() => expect(navigation.navigate).toHaveBeenLastCalledWith('HomeTab', { screen: 'Home' }));
    expect((await services.preferences.get()).onboardingDone).toBe(true);
    expect(await version()).toBe(before + 1);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('returns the Settings stack to its root before opening Home, so Settings does not show onboarding again', async () => {
    await renderScreen();
    await press('Skip this');
    await press('Skip this');
    await press('Skip this');
    await waitFor(() => expect(navigation.navigate).toHaveBeenCalled());
    expect(navigation.popToTop).toHaveBeenCalledTimes(1);
    expect(navigation.popToTop.mock.invocationCallOrder[0]).toBeLessThan(navigation.navigate.mock.invocationCallOrder[0]);
  });

  it('replay with onboardingDone already true shows current data and changes no data', async () => {
    unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(125000) }));
    unwrap(await services.preferences.setOnboardingDone());
    const before = await version();
    await renderScreen();
    await screen.findByText('Cash');
    await press('Skip this');
    await press('Skip this');
    await press('Skip this');
    await waitFor(() => expect(navigation.navigate).toHaveBeenLastCalledWith('HomeTab', { screen: 'Home' }));
    expect(await version()).toBe(before);
  });

  it('keeps the screen open with a plain message when the flag write fails', async () => {
    const setOnboardingDone = jest.fn().mockRejectedValue(new Error('boom'));
    services = { ...services, preferences: { ...services.preferences, setOnboardingDone } };
    await renderScreen();
    await press('Skip this');
    await press('Skip this');
    await press('Skip this');
    await screen.findByRole('alert');
    expect(screen.queryByText(/boom/)).toBeNull();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});
