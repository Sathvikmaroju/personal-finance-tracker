import * as React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, ScrollView } from 'react-native';
import { ThemeProvider } from '../../theme/ThemeProvider';
import type { TransactionRowModel } from '../../viewmodels/transactionListModel';
import { MonthColumns, type MonthColumn } from '../MonthColumns';
import { Row } from '../RowGroup';
import { TransactionRow } from '../TransactionRow';

/** Phase 4 T26 polish review: narrow rows stack the amount; the column strip opens at the current month. */

const original = Dimensions.get('window');
const windowAt = (width: number, fontScale: number) => Dimensions.set({ window: { ...original, width, fontScale } });
afterEach(() => Dimensions.set({ window: original }));

const NAME = 'Sri Venkateshwara Provision and General Stores';
const AMOUNT = '−₹12,34,567';
const model: TransactionRowModel = {
  id: 't1',
  title: NAME,
  sub: 'Food & Groceries · HDFC Bank',
  iconName: 'other',
  amount: AMOUNT,
  tone: 'out',
  label: `${NAME}, spent`,
};

const rows = [
  { what: 'TransactionRow', node: <TransactionRow row={model} first last onPress={() => {}} /> },
  { what: 'RowGroup Row', node: <Row title={NAME} amount={AMOUNT} onPress={() => {}} /> },
];

describe.each(rows)('$what at narrow widths', ({ node }) => {
  it.each([
    [320, 2],
    [360, 1.3],
  ])('stacks the amount under the name at %s dp, font scale %s', async (width, fontScale) => {
    windowAt(width, fontScale);
    await render(<ThemeProvider>{node}</ThemeProvider>);
    const stacked = within(screen.getByTestId('stacked-amount'));
    expect(stacked.getByText(AMOUNT).props.numberOfLines).toBeUndefined();
    expect(screen.getByText(NAME)).toBeOnTheScreen();
  });

  it.each([
    [320, 1],
    [412, 1.3],
  ])('keeps the amount beside the name at %s dp, font scale %s', async (width, fontScale) => {
    windowAt(width, fontScale);
    await render(<ThemeProvider>{node}</ThemeProvider>);
    expect(screen.queryByTestId('stacked-amount')).toBeNull();
    expect(screen.getByText(AMOUNT)).toBeOnTheScreen();
  });
});

describe('MonthColumns strip', () => {
  const column = (month: string): MonthColumn => ({
    month,
    label: month,
    top: null,
    ratio: 0.5,
    spoken: month,
    current: false,
    selected: false,
    period: month,
    amount: '₹1,000',
  });

  it('scrolls to the newest month when its content size changes', async () => {
    const scrollToEnd = jest.mocked(ScrollView.prototype.scrollToEnd);
    scrollToEnd.mockClear();
    await render(
      <ThemeProvider>
        <MonthColumns columns={['Jul', 'Aug'].map(column)} caption="Six months" onSelect={() => {}} />
      </ThemeProvider>,
    );
    await fireEvent(screen.getByTestId('month-columns-strip'), 'contentSizeChange', 600, 200);
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
  });
});
