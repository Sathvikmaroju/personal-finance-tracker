import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, type HostInstance } from 'react-native';
import type { AppServices } from '../../../application/createServices';
import type { TransactionId } from '../../../domain/entities';
import { ServicesProvider } from '../../ServicesContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import type { TransactionRowModel } from '../../viewmodels/transactionListModel';
import { DueDateSheet } from '../DueDateSheet';
import { LimitBar } from '../LimitBar';
import { OverdueSheet, type OverdueOccurrence } from '../OverdueSheet';

/** Phase 5 shared parts (Task 16; Phase 5 UI brief §3, §5.6 and §5.8). */

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const services = {
  undo: { apply: jest.fn(), clear: jest.fn(), register: jest.fn(), current: jest.fn() },
} as unknown as AppServices;

const kit = (node: React.ReactElement) => (
  <ThemeProvider>
    <ServicesProvider services={services}>{node}</ServicesProvider>
  </ThemeProvider>
);
const show = (node: React.ReactElement) => render(kit(node));

/** Sheets move focus on a zero timeout. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
/** React Native's own Jest mock is already a `jest.fn`, so clear what earlier tests sent. */
const focusSpy = () => {
  const spy = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  spy.mockClear();
  return spy;
};
const opener = () => ({ current: {} as HostInstance });

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

describe('LimitBar (C-14)', () => {
  const food = {
    name: 'Food',
    amountText: '₹3,000',
    sub: '₹2,000 left of ₹5,000',
    aside: 'On pace',
    fill: 0.6,
    markerAt: 0.5 as number | null,
    over: false,
    warn: false,
    accessibilityLabel: 'Food, ₹3,000 of ₹5,000, 60 per cent',
  };
  const hidden = { includeHiddenElements: true } as const;

  it('is one button that announces name, amounts, per cent and the aside, and calls onPress', async () => {
    const onPress = jest.fn();
    await show(<LimitBar {...food} onPress={onPress} />);
    expect(screen.getByText('Food')).toBeOnTheScreen();
    expect(screen.getByText('₹3,000')).toBeOnTheScreen();
    expect(screen.getByText('₹2,000 left of ₹5,000')).toBeOnTheScreen();
    expect(screen.getByText('On pace')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Food, ₹3,000 of ₹5,000, 60 per cent, On pace' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('says "over" in the label of a bar that is over', async () => {
    await show(
      <LimitBar
        {...food}
        amountText="₹5,500"
        sub="₹500 over your ₹5,000 limit"
        aside="₹500 over"
        fill={1}
        over
        accessibilityLabel="Food, ₹5,500 of ₹5,000, 110 per cent"
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Food, ₹5,500 of ₹5,000, 110 per cent, ₹500 over' })).toBeOnTheScreen();
  });

  it('speaks the over amount of an over bar that has no aside', async () => {
    await show(
      <LimitBar
        {...food}
        amountText="₹5,500"
        sub="₹500 over ₹5,000"
        aside={undefined}
        fill={1}
        over
        accessibilityLabel="Food, ₹5,500 of ₹5,000, 110 per cent"
      />,
    );
    expect(screen.getByLabelText('Food, ₹5,500 of ₹5,000, 110 per cent, ₹500 over ₹5,000')).toBeOnTheScreen();
  });

  it('speaks the given label alone when it has no aside', async () => {
    await show(<LimitBar {...food} aside={undefined} />);
    expect(screen.getByLabelText('Food, ₹3,000 of ₹5,000, 60 per cent')).toBeOnTheScreen();
  });

  it('exposes no button without onPress', async () => {
    await show(<LimitBar {...food} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Food, ₹3,000 of ₹5,000, 60 per cent, On pace')).toBeOnTheScreen();
  });

  it('draws the pace marker only when the domain gives a place for it', async () => {
    await show(<LimitBar {...food} />);
    expect(screen.getByTestId('limit-marker', hidden)).toBeTruthy();
    // It is decoration: a screen reader never finds it (ND5-1).
    expect(screen.queryByTestId('limit-marker')).toBeNull();
    await screen.rerender(kit(<LimitBar {...food} markerAt={null} />));
    expect(screen.queryByTestId('limit-marker', hidden)).toBeNull();
  });

  it('draws no fill for a fill of zero', async () => {
    await show(<LimitBar {...food} fill={0} />);
    expect(screen.queryByTestId('category-bar-fill', hidden)).toBeNull();
  });
});

describe('DueDateSheet (P5-6, PL5-25)', () => {
  const base = { visible: true, value: null, min: '2026-08-16', max: '2027-08-28', onClose: jest.fn() };
  const day = (name: string) => screen.getByRole('button', { name });
  const disabled = (name: string) => expect(day(name).props.accessibilityState).toMatchObject({ disabled: true });

  it('is titled "Next due date" and says why days 29 to 31 cannot be chosen', async () => {
    await show(<DueDateSheet {...base} onPick={jest.fn()} />);
    expect(screen.getByRole('header', { name: 'Next due date' })).toBeOnTheScreen();
    expect(screen.getByText('Days 29 to 31 cannot be chosen. Repeats follow this date.')).toBeOnTheScreen();
  });

  it('disables the 29th to the 31st and the days before min, and a press on one picks nothing', async () => {
    const onPick = jest.fn();
    await show(<DueDateSheet {...base} onPick={onPick} />);
    expect(screen.getByText('Aug 2026')).toBeOnTheScreen();
    for (const name of ['15 Aug, not available', '29 Aug, not available', '30 Aug, not available', '31 Aug, not available']) {
      disabled(name);
      await fireEvent.press(day(name));
    }
    expect(onPick).not.toHaveBeenCalled();
    expect(day('28 August 2026').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('calls onPick with the ISO date of a day inside the range', async () => {
    const onPick = jest.fn();
    await show(<DueDateSheet {...base} onPick={onPick} />);
    await fireEvent.press(day('16 August 2026'));
    expect(onPick).toHaveBeenCalledWith('2026-08-16');
  });

  it('opens on the month of the chosen date and marks it selected', async () => {
    await show(<DueDateSheet {...base} value="2026-10-12" onPick={jest.fn()} />);
    expect(screen.getByText('Oct 2026')).toBeOnTheScreen();
    expect(day('12 October 2026, selected').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('closes through onClose and gives focus back to the control that opened it', async () => {
    const send = focusSpy();
    const onClose = jest.fn();
    const from = opener();
    const element = (visible: boolean) => (
      <DueDateSheet {...base} visible={visible} onClose={onClose} returnFocusTo={from} onPick={jest.fn()} />
    );
    await show(element(true));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
    await screen.rerender(kit(element(false)));
    await flush();
    expect(send).toHaveBeenLastCalledWith(from.current, 'focus');
  });

  it('steps only between the month of min and the month of max, and disables the days after max', async () => {
    await show(<DueDateSheet {...base} max="2026-09-10" onPick={jest.fn()} />);
    disabled('Previous month');
    await fireEvent.press(day('Previous month'));
    expect(screen.getByText('Aug 2026')).toBeOnTheScreen();
    await fireEvent.press(day('Next month'));
    expect(screen.getByText('Sep 2026')).toBeOnTheScreen();
    expect(day('10 September 2026').props.accessibilityState).toMatchObject({ disabled: false });
    disabled('11 Sep, not available');
    disabled('Next month');
    await fireEvent.press(day('Next month'));
    expect(screen.getByText('Sep 2026')).toBeOnTheScreen();
  });
});

describe('OverdueSheet (P5-5, ND5-3)', () => {
  const rent: OverdueOccurrence = { dueDate: '2026-08-05', beforeThisPeriod: false, dueNow: false, kind: 'out', hasPayee: true };
  const card: OverdueOccurrence = { dueDate: '2026-08-05', beforeThisPeriod: false, dueNow: false, kind: 'move', toAccountName: 'ICICI Card' };
  // @ts-expect-error a move bill always names the account it moves into
  const nameless: (OverdueOccurrence & { kind: 'move' })['toAccountName'] = null;
  void nameless;
  const row = (id: string, title: string): TransactionRowModel => ({
    id: id as TransactionId,
    title,
    sub: 'Rent · HDFC Bank',
    iconName: 'other',
    amount: '−₹20,000',
    tone: 'out',
    label: `₹20,000 spent, ${title}`,
  });
  const handlers = () => ({ onLink: jest.fn(), onRecord: jest.fn(), onSkip: jest.fn(), onPickCandidate: jest.fn(), onClose: jest.fn() });
  const sheet = (props: Partial<React.ComponentProps<typeof OverdueSheet>> = {}) => (
    <OverdueSheet visible occurrence={rent} title="Rent · was due 5 Aug" candidates={null} {...handlers()} {...props} />
  );
  const link = () => fireEvent.press(screen.getByRole('button', { name: /^Link a payment,/ }));

  it('shows the title and the three actions with what each one does', async () => {
    const on = handlers();
    await show(sheet(on));
    expect(screen.getByRole('header', { name: 'Rent · was due 5 Aug' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Link a payment, Pick one you already recorded' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Record it now, Opens the keypad pre-filled' }));
    expect(on.onRecord).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Skip this month, Removes it from your overdue bills' }));
    expect(on.onSkip).toHaveBeenCalledTimes(1);
  });

  it('names the month on the skip action of a date before this period (G5-b)', async () => {
    await show(sheet({ occurrence: { ...rent, dueDate: '2026-07-05', beforeThisPeriod: true } }));
    expect(screen.getByRole('button', { name: 'Skip July, Removes it from your overdue bills' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Skip this month/ })).toBeNull();
  });

  it('does not call a date that is due now overdue on the skip action', async () => {
    const on = handlers();
    await show(sheet({ ...on, occurrence: { ...rent, dueNow: true } }));
    expect(screen.queryByText('Removes it from your overdue bills')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip this month' }));
    expect(on.onSkip).toHaveBeenCalledTimes(1);
  });

  it('moves screen-reader focus to the new title when the link step replaces it', async () => {
    const send = focusSpy();
    await show(sheet({ candidates: [] }));
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    send.mockClear();
    await link();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(expect.anything(), 'focus');
  });

  it('closes through onClose and gives focus back to the row that opened it', async () => {
    const send = focusSpy();
    const on = handlers();
    const from = opener();
    await show(sheet({ ...on, returnFocusTo: from }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(on.onClose).toHaveBeenCalledTimes(1);
    await screen.rerender(kit(sheet({ ...on, returnFocusTo: from, visible: false })));
    await flush();
    expect(send).toHaveBeenLastCalledWith(from.current, 'focus');
  });

  it('moves to the candidate step on "Link a payment" and picks a row by its id', async () => {
    const on = handlers();
    await show(sheet({ ...on, candidates: [row('t1', 'Landlord'), row('t2', 'Landlord again')] }));
    await link();
    expect(on.onLink).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('header', { name: 'Link a payment' })).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Pick the payment that paid this bill. These are recent payments with the same payee, or the same category when the bill has no payee.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/does not match a payment that names another bill/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Record it now/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '₹20,000 spent, Landlord again' }));
    expect(on.onPickCandidate).toHaveBeenCalledWith('t2');
  });

  it('adds the no-payee trade-off for a bill with no payee', async () => {
    await show(sheet({ occurrence: { ...rent, hasPayee: false }, candidates: [row('t1', 'Rent')] }));
    await link();
    expect(
      screen.getByText('A bill with no payee does not match a payment that names another bill’s payee. Link that payment yourself.'),
    ).toBeOnTheScreen();
  });

  it('asks for a move into the account for a move bill', async () => {
    await show(sheet({ occurrence: card, candidates: [] }));
    await link();
    expect(screen.getByText('Pick the move that paid this. These are recent moves into ICICI Card.')).toBeOnTheScreen();
    expect(screen.queryByText(/bill with no payee/)).toBeNull();
  });

  it('offers "Record it now" when no payment fits', async () => {
    const on = handlers();
    await show(sheet({ ...on, candidates: [] }));
    await link();
    expect(screen.getByText('No payment fits this bill yet.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Record it now' }));
    expect(on.onRecord).toHaveBeenCalledTimes(1);
  });

  it('shows a loading state while the candidates are read', async () => {
    await show(sheet({ candidates: null }));
    await link();
    expect(await screen.findByLabelText('Loading')).toBeOnTheScreen();
    expect(screen.queryByText('No payment fits this bill yet.')).toBeNull();
  });

  it('shows a refusal or a failed read inline, with no endless loading', async () => {
    await show(sheet({ message: 'This bill date is already paid or skipped' }));
    expect(screen.getByRole('alert')).toHaveTextContent('This bill date is already paid or skipped');
    await link();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading')).toBeNull();
  });

  it('starts again at the actions after it was closed', async () => {
    await show(sheet({ candidates: [] }));
    await link();
    await screen.rerender(kit(sheet({ visible: false, candidates: [] })));
    await screen.rerender(kit(sheet({ candidates: [] })));
    expect(screen.getByRole('button', { name: /^Link a payment,/ })).toBeOnTheScreen();
    expect(screen.queryByText('No payment fits this bill yet.')).toBeNull();
  });
});
