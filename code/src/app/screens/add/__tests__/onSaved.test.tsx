/// <reference types="node" />
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Pressable, Text } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { validationError } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import { err, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { AddSheetHost, useAddSheet } from '../AddSheetHost';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** `open(preset, { onSaved })` (phase-2 Task 42): the callback runs once after a saved entry, never after a failed one. */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

const onSaved = jest.fn();

function Opener() {
  const sheet = useAddSheet();
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Open with callback" onPress={() => sheet.open({ chip: 'Spent' }, { onSaved })}>
        <Text>Open with callback</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Open plain" onPress={() => sheet.open({ chip: 'Spent' })}>
        <Text>Open plain</Text>
      </Pressable>
    </>
  );
}

async function realServices(): Promise<AppServices> {
  const services = unwrap(
    await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('on-saved') }),
  );
  unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
  return services;
}

async function renderHost(services: AppServices) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <AddSheetHost>
            <Opener />
          </AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
}

async function enterAndSave() {
  await fireEvent.press(screen.getByRole('button', { name: 'Open with callback' }));
  await screen.findByText('Cash');
  for (const k of ['3', '4', '0']) await fireEvent.press(screen.getByRole('button', { name: k }));
  await fireEvent.press(screen.getByRole('button', { name: /^Food & Groceries/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
}

beforeEach(() => {
  onSaved.mockReset();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

describe('add sheet onSaved', () => {
  it('calls onSaved once after a successful record', async () => {
    await renderHost(await realServices());
    await enterAndSave();
    await screen.findByText('Spent ₹340 on Food & Groceries');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('does not call onSaved when the service refuses the save', async () => {
    const services = await realServices();
    await renderHost({
      ...services,
      transactions: { ...services.transactions, record: async () => err(validationError('amount', 'amount_positive')) },
    });
    await enterAndSave();
    await screen.findByRole('alert');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('does not call onSaved when record() throws', async () => {
    const services = await realServices();
    await renderHost({ ...services, transactions: { ...services.transactions, record: () => Promise.reject(new Error('disk gone')) } });
    await enterAndSave();
    await screen.findByRole('alert');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('a plain open() after an open with a callback does not call the earlier callback', async () => {
    await renderHost(await realServices());
    await fireEvent.press(screen.getByRole('button', { name: 'Open with callback' }));
    await screen.findByText('Cash');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await fireEvent.press(screen.getByRole('button', { name: 'Open plain' }));
    for (const k of ['3', '4', '0']) await fireEvent.press(screen.getByRole('button', { name: k }));
    await fireEvent.press(screen.getByRole('button', { name: /^Food & Groceries/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Spent ₹340 on Food & Groceries');
    expect(onSaved).not.toHaveBeenCalled();
  });
});
