/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Pressable, Text } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { AccountId, CategoryId, CommitmentId } from '../../../../domain/entities';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider, usePrewarm, type Prewarm } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import type { AddPreset } from '../../../viewmodels/addSheetModel';
import { AddSheetHost, useAddSheet } from '../AddSheetHost';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const DUE = '2026-08-20';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

type World = { services: AppServices; cash: AccountId; bank: AccountId; category: CategoryId; bill: CommitmentId };

async function world(kind: 'out' | 'move' = 'out'): Promise<World> {
  const services = unwrap(
    await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('bill-preset') }),
  );
  const cash = unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(1000000) }));
  const bank = unwrap(await services.accounts.create({ name: 'HDFC', subtype: 'bank', openingBalance: paise(1000000) }));
  const category = (await services.categories.list()).find((c) => c.kind === 'out')!.id;
  const bill = unwrap(
    await services.commitments.create({
      name: 'Internet',
      kind,
      ...(kind === 'out' ? { categoryId: category, payeeName: 'ACT Fibernet' } : { toAccountId: cash }),
      accountId: bank,
      expected: paise(99900),
      cadence: 'monthly',
      nextDue: DUE,
    }),
  );
  return { services, cash, bank, category, bill };
}

const billPreset = (w: World, held: { alreadyPaid?: boolean; skipped?: boolean } = {}): AddPreset => ({
  chip: 'Spent',
  amount: paise(99900),
  categoryId: w.category,
  payeeName: 'ACT Fibernet',
  fromId: w.bank,
  bill: { commitmentId: w.bill, dueDate: DUE, name: 'Internet', alreadyPaid: false, ...held },
});

let seenPrewarm: Prewarm;
function Opener({ preset }: { preset: AddPreset }) {
  seenPrewarm = usePrewarm();
  const { open } = useAddSheet();
  return (
    <Pressable accessibilityRole="button" onPress={() => open(preset)}>
      <Text>Open preset</Text>
    </Pressable>
  );
}

/** Spies on the two service calls the sheet makes for a bill. */
function watched(services: AppServices) {
  const record = jest.fn(services.transactions.record);
  const billFor = jest.fn(services.commitments.billFor);
  const spied: AppServices = {
    ...services,
    transactions: { ...services.transactions, record },
    commitments: { ...services.commitments, billFor },
  };
  return { spied, record, billFor };
}

async function open(services: AppServices, preset: AddPreset) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <AddSheetHost>
            <Opener preset={preset} />
          </AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(seenPrewarm.loaded).toBe(true));
  await fireEvent.press(screen.getByRole('button', { name: 'Open preset' }));
  await screen.findByRole('header', { name: 'Record something' });
}

const save = () => fireEvent.press(screen.getByRole('button', { name: 'Save' }));
const settle = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 50)));

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('add sheet: the bill preset (P0-11, BD-02)', () => {
  it('opens prefilled, saves with the bill date and says it matched', async () => {
    const w = await world();
    const { spied, record } = watched(w.services);
    await open(spied, billPreset(w));

    expect(screen.getByLabelText('Amount ₹999.00')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Paid from, HDFC' })).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /^More:/ }));
    expect(screen.getByDisplayValue('ACT Fibernet')).toBeOnTheScreen();

    await save();
    expect(await screen.findByText(/· matched to Internet$/)).toBeOnTheScreen();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: w.category, accountId: w.bank, bill: { commitmentId: w.bill, dueDate: DUE } }),
    );
  });

  it('opens a move bill in Moved with both accounts and saves with the bill date', async () => {
    const w = await world('move');
    const { spied, record } = watched(w.services);
    await open(spied, {
      chip: 'Moved',
      amount: paise(99900),
      fromId: w.bank,
      toId: w.cash,
      bill: { commitmentId: w.bill, dueDate: DUE, name: 'Internet', alreadyPaid: false },
    });

    expect(screen.getByRole('button', { name: 'From, HDFC' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'To, Cash' })).toBeOnTheScreen();
    await save();
    expect(await screen.findByText(/· matched to Internet$/)).toBeOnTheScreen();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ chip: 'Moved', destinationAccountId: w.cash, bill: { commitmentId: w.bill, dueDate: DUE } }),
    );
  });

  it.each([
    ['alreadyPaid', 'Internet is already paid this month. You can still save; this payment will not be linked to the bill.'],
    ['skipped', 'Internet is skipped this month. You can still save; this payment will not be linked to the bill.'],
  ] as const)('warns when %s, still saves, and sends no bill', async (flag, warning) => {
    const w = await world();
    const { spied, record, billFor } = watched(w.services);
    await open(spied, billPreset(w, { [flag]: true }));

    expect(screen.getByRole('alert')).toHaveTextContent(warning);
    await save();
    expect(await screen.findByText(/^Spent ₹999 on /)).toBeOnTheScreen();
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0]![0]).not.toHaveProperty('bill');
    expect(billFor).not.toHaveBeenCalled();
    expect(screen.queryByText(/matched to/)).toBeNull();
  });

  it('asks before closing with only the prefilled amount (G-43)', async () => {
    const w = await world();
    await open(w.services, billPreset(w));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(await screen.findByRole('header', { name: 'Discard this entry?' })).toBeOnTheScreen();
  });

  it('does not say it matched when the save stored the row unlinked', async () => {
    const w = await world();
    const { spied, record, billFor } = watched(w.services);
    billFor.mockResolvedValue(null);
    await open(spied, billPreset(w));
    await fireEvent.press(screen.getByRole('button', { name: /^More:/ }));
    await fireEvent.changeText(screen.getByDisplayValue('ACT Fibernet'), 'Airtel');
    await save();
    expect(await screen.findByText(/^Spent ₹999 on /)).toBeOnTheScreen();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ payeeName: 'Airtel', bill: { commitmentId: w.bill, dueDate: DUE } }),
    );
    expect(billFor).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/matched to/)).toBeNull();
  });

  it('keeps the saved toast, without the match, when the match cannot be read', async () => {
    const w = await world();
    const { spied, billFor } = watched(w.services);
    billFor.mockRejectedValue(new Error('read failed'));
    await open(spied, billPreset(w));
    await save();
    await settle();
    expect(screen.getByText(/^Spent ₹999 on /)).toBeOnTheScreen();
    expect(screen.queryByText(/matched to/)).toBeNull();
    expect(screen.queryByRole('header', { name: 'Record something' })).toBeNull();
  });
});
