import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { AppServices } from '../../../application/createServices';
import type { CategoryId } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import type { DrillQuery, ExplanationPanel } from '../../../domain/reports';
import { ServicesProvider } from '../../ServicesContext';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { CategoryBar } from '../CategoryBar';
import { ExplanationSheet } from '../ExplanationSheet';
import { RevisedChip } from '../RevisedChip';
import { ToastHost } from '../ToastHost';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const services = {
  undo: { apply: jest.fn(), clear: jest.fn(), register: jest.fn(), current: jest.fn() },
} as unknown as AppServices;

function Kit({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>{children}</ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );
}

const show = (node: React.ReactElement) => render(<Kit>{node}</Kit>);

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

describe('CategoryBar (C-13)', () => {
  const food = {
    name: 'Food & Groceries',
    sub: '58% of spending',
    amountText: '₹12,000',
    widthRatio: 1,
    hatched: false,
    aside: 'Must-pay',
  };

  it('is one button that announces name, amount and share, and calls onPress', async () => {
    const onPress = jest.fn();
    await show(<CategoryBar {...food} onPress={onPress} />);
    expect(screen.getByText('Food & Groceries')).toBeOnTheScreen();
    expect(screen.getByText('₹12,000')).toBeOnTheScreen();
    expect(screen.getByText('58% of spending')).toBeOnTheScreen();
    expect(screen.getByText('Must-pay')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Food & Groceries, ₹12,000, 58% of spending, Must-pay' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is plain text with the same spoken label when it has no onPress (P2-08)', async () => {
    await show(<CategoryBar {...food} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Food & Groceries, ₹12,000, 58% of spending, Must-pay')).toBeOnTheScreen();
  });

  it('speaks a label given by the caller in place of the composed one', async () => {
    await show(<CategoryBar {...food} accessibilityLabel="Food, ₹12,000 spent" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Food, ₹12,000 spent' })).toBeOnTheScreen();
  });

  it('says "found by a balance check" for the hatched "Not recorded" bar, and draws the hatch', async () => {
    await show(
      <CategoryBar
        name="Not recorded"
        sub="Spending found by a balance check"
        amountText="₹700"
        widthRatio={0.2}
        hatched
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /^Not recorded, ₹700, .*found by a balance check$/ })).toBeOnTheScreen();
    expect(screen.getByTestId('category-bar-hatch', { includeHiddenElements: true })).toBeTruthy();
  });

  it('draws no hatch on a normal bar', async () => {
    await show(<CategoryBar {...food} />);
    expect(screen.getByTestId('category-bar-fill', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('category-bar-hatch', { includeHiddenElements: true })).toBeNull();
  });

  it('draws no fill for a width of zero', async () => {
    await show(<CategoryBar {...food} amountText="−₹200" widthRatio={0} />);
    expect(screen.queryByTestId('category-bar-fill', { includeHiddenElements: true })).toBeNull();
  });

  it('shows and speaks the note of a negative category (P1-43)', async () => {
    const note = 'More came back here than was spent in this period.';
    await show(
      <CategoryBar name="Travel" sub="−4% of spending" amountText="−₹200" widthRatio={0} hatched={false} note={note} />,
    );
    expect(screen.getByText(note)).toBeOnTheScreen();
    expect(screen.getByLabelText(`Travel, −₹200, −4% of spending, ${note}`)).toBeOnTheScreen();
  });
});

const PERIOD = { start: '2026-08-01', end: '2026-08-31' };
const RECEIVED: DrillQuery = { range: PERIOD, scope: 'received' };
const SPENT: DrillQuery = { range: PERIOD, scope: 'spent' };

const kept = (spent: number, dataState: ExplanationPanel['dataState'] = { kind: 'ok' }): ExplanationPanel => ({
  id: 'kept',
  period: PERIOD,
  dataState,
  lines: [
    { key: 'received', amount: paise(1_000_000), drillQuery: RECEIVED },
    { key: 'spent', amount: paise(spent), drillQuery: SPENT },
  ],
});

const sheet = (props: Partial<React.ComponentProps<typeof ExplanationSheet>>) => (
  <ExplanationSheet
    visible
    id={props.panel?.id ?? 'kept'}
    panel={null}
    periodText="Aug 2026"
    today="2026-08-16"
    total={null}
    categoryName={() => ''}
    onClose={jest.fn()}
    onDrill={jest.fn()}
    {...props}
  />
);

describe('ExplanationSheet (C-30)', () => {
  it('lists each balance check as plain text under "Spent but not recorded" (T-69)', async () => {
    const panel: ExplanationPanel = {
      id: 'notRecordedOut',
      period: PERIOD,
      dataState: { kind: 'ok' },
      lines: [
        { key: 'c1', amount: paise(50_000), drillQuery: null, date: '2026-08-03' },
        { key: 'c2', amount: paise(20_000), drillQuery: null },
      ],
    };
    await show(sheet({ panel, total: paise(70_000) }));
    expect(screen.getByRole('header', { name: 'Spent but not recorded' })).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Money left an account without an entry for it. A balance check found the gap, so there are no entries to list.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Found on 3 Aug, ₹500')).toBeOnTheScreen();
    expect(screen.getByLabelText('Balance fix, ₹200')).toBeOnTheScreen();
    expect(screen.getByLabelText('Spent but not recorded, ₹700')).toBeOnTheScreen();
    expect(screen.getByLabelText('Period, Aug 2026')).toBeOnTheScreen();
    expect(screen.getByText('An exact figure from your entries and balance checks.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Found on|Balance fix/ })).toBeNull();
  });

  it('titles and explains "Received but not recorded"', async () => {
    const panel: ExplanationPanel = {
      id: 'notRecordedIn',
      period: PERIOD,
      dataState: { kind: 'ok' },
      lines: [{ key: 'c1', amount: paise(30_000), drillQuery: null, date: '2025-12-30' }],
    };
    await show(sheet({ panel, total: paise(30_000) }));
    expect(screen.getByRole('header', { name: 'Received but not recorded' })).toBeOnTheScreen();
    expect(
      screen.getByText(
        'An account held more money than was recorded. A balance check added it, so there are no entries to list.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Found on 30 Dec 2025, ₹300')).toBeOnTheScreen();
    expect(screen.getByLabelText('Received but not recorded, ₹300')).toBeOnTheScreen();
  });

  it('drills the received and spent lines of "Kept" with their own queries, and signs the total', async () => {
    const onDrill = jest.fn();
    await show(sheet({ panel: kept(600_000), total: paise(400_000), percent: 40, onDrill }));
    expect(screen.getByRole('header', { name: 'Kept' })).toBeOnTheScreen();
    expect(
      screen.getByText('Money received minus money spent. The percentage is that amount out of the money received.'),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Money received, ₹10,000' }));
    expect(onDrill).toHaveBeenLastCalledWith(RECEIVED);
    await fireEvent.press(screen.getByRole('button', { name: 'Money spent, ₹6,000' }));
    expect(onDrill).toHaveBeenLastCalledWith(SPENT);
    expect(screen.getByLabelText('Out of money received, 40%')).toBeOnTheScreen();
    expect(screen.getByLabelText('Kept, +₹4,000')).toBeOnTheScreen();
    expect(screen.getByText('An exact figure from your entries and balance checks.')).toBeOnTheScreen();
  });

  it('keeps the minus of a negative "Kept" and of its percentage', async () => {
    await show(sheet({ panel: { ...kept(1_050_000), id: 'keptPct' }, total: paise(-50_000), percent: -5 }));
    expect(screen.getByLabelText('Kept, −₹500')).toBeOnTheScreen();
    expect(screen.getByLabelText('Out of money received, −5%')).toBeOnTheScreen();
  });

  it('says there is no percentage without income', async () => {
    const panel = kept(600_000, { kind: 'insufficient', reason: 'noIncome' });
    await show(sheet({ panel, total: paise(-600_000), percent: null }));
    expect(screen.getByLabelText('Out of money received, —')).toBeOnTheScreen();
    expect(screen.getByText('No income recorded, so there is no percentage.')).toBeOnTheScreen();
  });

  it('explains a "Kept" above 100 % when more came back than was spent', async () => {
    await show(sheet({ panel: kept(-200_000), total: paise(1_200_000), percent: 120 }));
    expect(screen.getByLabelText('Money spent, −₹2,000')).toBeOnTheScreen();
    expect(screen.getByText('Money came back, so spending is lower than what you paid out')).toBeOnTheScreen();
  });

  const topThree: ExplanationPanel = {
    id: 'topThree',
    period: PERIOD,
    dataState: { kind: 'ok' },
    lines: ['food', 'rent', 'travel'].map((key, i) => ({
      key,
      amount: paise((3 - i) * 100_000),
      drillQuery: { range: PERIOD, scope: 'spent' as const, categoryIds: [key as CategoryId] },
    })),
  };
  const names: Record<string, string> = { food: 'Food', rent: 'Rent', travel: 'Travel' };

  it('names the three categories, drills each, and shows the share', async () => {
    const onDrill = jest.fn();
    await show(
      sheet({ panel: topThree, total: paise(800_000), percent: 75, categoryName: (id) => names[id] ?? '', onDrill }),
    );
    expect(screen.getByRole('header', { name: 'Top three categories' })).toBeOnTheScreen();
    expect(screen.getByText('Your three biggest categories, out of categorised spending.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Rent, ₹2,000' }));
    expect(onDrill).toHaveBeenLastCalledWith(topThree.lines[1]!.drillQuery);
    expect(screen.getByRole('button', { name: 'Food, ₹3,000' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Travel, ₹1,000' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Categorised spending, ₹8,000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Share of the top three, 75%')).toBeOnTheScreen();
  });

  it('says why there are no percentages when there is no top-three figure', async () => {
    const panel: ExplanationPanel = {
      id: 'topThree',
      period: PERIOD,
      dataState: { kind: 'insufficient', reason: 'noCategorised' },
      lines: [],
    };
    await show(sheet({ panel, total: null, percent: null }));
    expect(screen.getByLabelText('Share of the top three, —')).toBeOnTheScreen();
    expect(screen.getByLabelText('Categorised spending, —')).toBeOnTheScreen();
    expect(
      screen.getByText('Percentages are not shown, because categorised spending in this period is ₹0 or less.'),
    ).toBeOnTheScreen();
  });

  it('closes from the close button', async () => {
    const onClose = jest.fn();
    await show(sheet({ panel: kept(600_000), total: paise(400_000), percent: 40, onClose }));
    // The scrim and the title row both close the sheet.
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('reads "under 1%" for a zero percentage of a non-zero amount', async () => {
    await show(sheet({ panel: kept(999_000), total: paise(1_000), percent: 0 }));
    expect(screen.getByLabelText('Out of money received, under 1%')).toBeOnTheScreen();
  });

  it('shows a "Kept" of zero without a sign', async () => {
    await show(sheet({ panel: kept(1_000_000), total: paise(0), percent: 0 }));
    expect(screen.getByLabelText('Kept, ₹0')).toBeOnTheScreen();
    expect(screen.getByLabelText('Out of money received, 0%')).toBeOnTheScreen();
  });

  describe('before the panel is there', () => {
    afterEach(() => jest.useRealTimers());

    it('has its title and "Close" while loading, and says "Loading" only after the delay', async () => {
      jest.useFakeTimers();
      await show(sheet({ id: 'topThree', panel: null }));
      expect(screen.getByRole('header', { name: 'Top three categories' })).toBeOnTheScreen();
      expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(2);
      await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
      expect(screen.queryByLabelText('Loading')).toBeNull();
      await act(() => jest.advanceTimersByTime(1));
      expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    });

    it('shows the error with its title, "Close" and "Retry" after a failed read', async () => {
      const onRetry = jest.fn();
      await show(sheet({ id: 'notRecordedOut', panel: null, onRetry }));
      expect(screen.getByRole('header', { name: 'Spent but not recorded' })).toBeOnTheScreen();
      expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(2);
      expect(screen.getByText('This could not be loaded. Try again.')).toBeOnTheScreen();
      expect(screen.queryByLabelText('Loading')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
  });
});

describe('RevisedChip (BD-18)', () => {
  const NOTE = 'This month changed after it ended: money came back or an entry was added later.';

  it('reveals the note on press, hides it on the next press, and reports each press', async () => {
    const onPress = jest.fn();
    await show(<RevisedChip onPress={onPress} />);
    const chip = () => screen.getByRole('button', { name: 'Revised' });
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(chip()).toBeCollapsed();
    await fireEvent.press(chip());
    expect(screen.getByRole('alert')).toHaveTextContent(NOTE);
    expect(chip()).toBeExpanded();
    expect(onPress).toHaveBeenCalledTimes(1);
    await fireEvent.press(chip());
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('works without onPress', async () => {
    await show(<RevisedChip />);
    await fireEvent.press(screen.getByRole('button', { name: 'Revised' }));
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
  });
});
