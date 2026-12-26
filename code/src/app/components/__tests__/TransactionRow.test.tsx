import * as React from 'react';
import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../../theme/ThemeProvider';
import type { TransactionRowModel } from '../../viewmodels/transactionListModel';
import { TransactionRow } from '../TransactionRow';

/** The refund pill renders its text, and a row without one renders none (Phase 3 T24, C-10, P1-43). */
const row = (over: Partial<TransactionRowModel> = {}): TransactionRowModel => ({
  id: 't1',
  title: 'Udupi Cafe',
  sub: 'Eating Out · HDFC Bank',
  iconName: 'other',
  amount: '−₹300',
  tone: 'out',
  label: 'Udupi Cafe, spent 300 rupees',
  ...over,
});

describe('TransactionRow refund badge', () => {
  it('shows the badge text when the purchase has money back', async () => {
    await render(
      <ThemeProvider>
        <TransactionRow row={row({ badge: 'Came back in part' })} first last onPress={() => {}} />
      </ThemeProvider>,
    );
    expect(screen.getByText('Came back in part')).toBeOnTheScreen();
  });

  it('shows no badge without money back', async () => {
    await render(
      <ThemeProvider>
        <TransactionRow row={row()} first last onPress={() => {}} />
      </ThemeProvider>,
    );
    expect(screen.queryByText(/^Came back in/)).toBeNull();
  });
});
