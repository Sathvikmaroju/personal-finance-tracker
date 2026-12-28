/// <reference types="node" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Pressable, Text } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { AddSheetHost, useAddSheet } from '../../add/AddSheetHost';
import { HomeScreen } from '../HomeScreen';

jest.setTimeout(120000);
// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

function Opener() {
  const sheet = useAddSheet();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Open add" onPress={() => sheet.open({ chip: 'Spent' })}>
      <Text>Open add</Text>
    </Pressable>
  );
}

/** By the hero's own label: with no bills the Left to spend card shows the same amount. */
const hero = (rupees: string) => ({ name: `Money available, ${rupees}. Opens your accounts.` });

/** Home stays mounted under the real add sheet and toast; no focus event is ever sent. */
describe('Home through the real add sheet and toast', () => {
  beforeEach(() => jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true));
  afterEach(() => jest.restoreAllMocks());

  it('Money available follows a save and then its Undo, with Home open the whole time', async () => {
    const services: AppServices = unwrap(
      await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('home-real') }),
    );
    unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    const navigation = { navigate: jest.fn(), isFocused: () => true, addListener: jest.fn(() => () => {}) };
    await render(
      <ThemeProvider>
        <ServicesProvider services={services}>
          <ToastHost>
            <AddSheetHost>
              <HomeScreen navigation={navigation as never} />
              <Opener />
            </AddSheetHost>
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByRole('button', hero('₹1,000'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Open add' }));
    await screen.findByText('Cash');
    for (const k of ['3', '4', '0']) await fireEvent.press(screen.getByRole('button', { name: k }));
    await fireEvent.press(screen.getByRole('button', { name: /^Food & Groceries/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Spent ₹340 on Food & Groceries');
    expect(await screen.findByRole('button', hero('₹660'))).toBeOnTheScreen();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    });
    expect(await screen.findByRole('button', hero('₹1,000'))).toBeOnTheScreen();
  });
});
