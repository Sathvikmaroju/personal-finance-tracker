/// <reference types="node" />
import { createNavigationContainerRef } from '@react-navigation/native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { RootNavigator } from '../../../navigation/RootNavigator';
import type { RootTabParamList } from '../../../navigation/routes';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// The Phase 1 harness needs its own services and is not under test here.
jest.mock('../../../harness/HarnessScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { HarnessScreen: () => <MockText>Harness screen</MockText> };
});

jest.setTimeout(120000);

describe('the tab filter in the real navigator (doc 09 §7, doc 17 §2)', () => {
  it('survives a switch to Settings and back', async () => {
    const r = await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('tx-nav') });
    if (!r.ok) throw new Error('services');
    const s = r.value;
    const acc = await s.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(100000) });
    if (!acc.ok) throw new Error('account');
    const food = (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    await s.transactions.record({ chip: 'Spent', amount: paise(12000), date: '2026-08-16', accountId: acc.value, categoryId: food.id, payeeName: 'Fresh Mart' });

    const ref = createNavigationContainerRef<RootTabParamList>();
    await render(
      <ThemeProvider>
        <ServicesProvider services={s}>
          <RootNavigator navigationRef={ref} />
        </ServicesProvider>
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByRole('tab', { name: 'Transactions' }));
    await screen.findByText('1 transaction · ₹120 spent · ₹0 in');
    await fireEvent.press(screen.getByRole('button', { name: 'Last month' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Last month' }).props.accessibilityState.selected).toBe(true));
    await fireEvent.changeText(screen.getByLabelText('Search transactions'), 'fresh');

    await fireEvent.press(screen.getByRole('tab', { name: 'Settings' }));
    await screen.findByText('Account set-up'); // the real Settings screen (Task 40)
    await fireEvent.press(screen.getByRole('tab', { name: 'Transactions' }));

    expect(await screen.findByRole('button', { name: 'Last month' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Last month' }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: 'This month' }).props.accessibilityState.selected).toBeFalsy();
    expect(screen.getByLabelText('Search transactions').props.value).toBe('fresh');
  });
});
