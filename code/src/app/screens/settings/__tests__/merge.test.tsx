/// <reference types="node" />
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import { payeeRepository } from '../../../../data/repositories/payeeRepository';
import { normalizePayeeName } from '../../../../domain/payees';
import type { Result } from '../../../../domain/result';
import { paise } from '../../../../domain/money';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { CategoryEditorScreen } from '../CategoryEditorScreen';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** Category merge and delete (phase-2 Task 34; S-21; BD-10, BD-53, Q-14, T-100, NC-7, FX-03, C-21). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let services: AppServices;
let db: ReturnType<typeof openNodeSqliteDatabase>;
const navigation = { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => {}), setOptions: jest.fn(), isFocused: () => true };

beforeEach(async () => {
  navigation.goBack.mockReset();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  db = openNodeSqliteDatabase(':memory:');
  services = unwrap(
    await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('merge-screens') }),
  );
});
afterEach(() => jest.restoreAllMocks());

const renderEditor = (categoryId: string) =>
  render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <CategoryEditorScreen
            navigation={navigation as never}
            route={{ key: 'e', name: 'CategoryEditor', params: { categoryId } } as never}
          />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );

async function idOf(name: string): Promise<string> {
  const found = (await services.categories.list({ includeSystem: true })).find((c) => c.name === name);
  if (!found) throw new Error(`no category ${name}`);
  return found.id;
}

async function spendIn(name: string, count: number): Promise<void> {
  const account = unwrap(await services.accounts.create({ name: 'Wallet', subtype: 'cash', openingBalance: paise(100000) }));
  const categoryId = await idOf(name);
  for (let i = 0; i < count; i++) {
    unwrap(
      await services.transactions.record({
        chip: 'Spent',
        amount: paise(10000),
        date: services.clock.today(),
        accountId: account,
        categoryId,
      }),
    );
  }
}

/** The usage count of a category, or -1 once it no longer exists. */
async function usage(name: string): Promise<number> {
  return (await services.categories.list({ includeSystem: true })).find((c) => c.name === name)?.usageCount ?? -1;
}

const addLimit = async (id: string, categoryId: string, amount: number) =>
  db.run(
    'INSERT INTO spending_limits (id, category_id, amount_paise, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)',
    [id, categoryId, amount, ANCHOR_TIMESTAMP, ANCHOR_TIMESTAMP],
  );

const addBill = async (id: string, categoryId: string) =>
  db.run(
    'INSERT INTO commitments (id, name, kind, category_id, expected_amount_paise, cadence, next_due, is_active, created_at, updated_at) ' +
      "VALUES (?, 'Rent', 'out', ?, 1000, 'monthly', '2026-09-01', 1, ?, ?)",
    [id, categoryId, ANCHOR_TIMESTAMP, ANCHOR_TIMESTAMP],
  );

/** The destructive confirm button is the last "Delete Pets" button (the editor's own button comes first). */
const confirmDelete = () => screen.getAllByRole('button', { name: 'Delete Pets' }).at(-1)!;

describe('Merge (S-21, BD-10, Q-14, BD-53)', () => {
  it('lists every other category of the same kind, system excluded, with no cap of 5', async () => {
    await spendIn('Shopping', 3);
    const shopping = await idOf('Shopping');
    await renderEditor(shopping);
    const expected = (await services.categories.mergeTargets(shopping)).map((c) => c.name);
    expect(expected.length).toBeGreaterThan(5);
    await screen.findByRole('button', { name: /^Merge into Transport,/ });
    const labels = screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel ?? ''));
    const merged = labels.filter((l) => l.startsWith('Merge into ')).map((l) => l.slice('Merge into '.length).split(', Moves')[0]);
    expect(merged).toEqual(expected);
    expect(merged).not.toContain('Shopping');
    expect(merged).not.toContain('Salary');
    expect(merged).not.toContain('Interest & charges');
    expect(merged).not.toContain('Not recorded');
    expect(screen.getByRole('button', { name: /^Merge into Transport, Moves all 3 transactions/ })).toBeOnTheScreen();
  });

  it('confirm names the entry count and the dropped limit', async () => {
    await spendIn('Shopping', 2);
    await addLimit('l-src', await idOf('Shopping'), 500000);
    await addLimit('l-tgt', await idOf('Transport'), 300000);
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Transport,/ }));

    expect(await screen.findByText('Merge Shopping into Transport?')).toBeOnTheScreen();
    expect(await screen.findByText(/Move 2 transactions to Transport, then remove Shopping\./)).toBeOnTheScreen();
    expect(screen.getByText(/Transport keeps its ₹3,000 limit; the ₹5,000 Shopping limit is dropped\./)).toBeOnTheScreen();
    expect(screen.getByText(/You can undo straight after\./)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Merge into Transport' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeOnTheScreen();
  });

  it('says a repeating target drops the limit (PL5-20, NC5-100)', async () => {
    await spendIn('Shopping', 1);
    await addLimit('l-src', await idOf('Shopping'), 500000);
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Home & Rent,/ }));
    expect(await screen.findByText(/Home & Rent repeats, so the ₹5,000 limit on Shopping is dropped\./)).toBeOnTheScreen();
    expect(screen.queryByText(/takes over/)).toBeNull();
  });

  it('says the target takes over the limit when only the source has one', async () => {
    await spendIn('Shopping', 1);
    await addLimit('l-src', await idOf('Shopping'), 500000);
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Transport,/ }));
    expect(await screen.findByText(/Move 1 transaction to Transport/)).toBeOnTheScreen();
    expect(screen.getByText(/Transport takes over the ₹5,000 limit from Shopping\./)).toBeOnTheScreen();
  });

  it('names a target-only limit, and the regular bills that move', async () => {
    await spendIn('Shopping', 2);
    await addBill('b1', await idOf('Shopping'));
    await addBill('b2', await idOf('Shopping'));
    await addLimit('l-tgt', await idOf('Transport'), 300000);
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Transport,/ }));
    expect(await screen.findByText(/Move 2 transactions and 2 regular bills to Transport, then remove Shopping\./)).toBeOnTheScreen();
    expect(screen.getByText(/Transport keeps its ₹3,000 limit\.(?! the)/)).toBeOnTheScreen();
  });

  it('uses the singular for one bill and no limit line without limits', async () => {
    await spendIn('Shopping', 1);
    await addBill('b1', await idOf('Shopping'));
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Transport,/ }));
    expect(
      await screen.findByText('Move 1 transaction and 1 regular bill to Transport, then remove Shopping.\nYou can undo straight after.'),
    ).toBeOnTheScreen();
  });

  it('Keep it closes the sheet and changes nothing', async () => {
    await spendIn('Shopping', 2);
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Transport,/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByText('Merge Shopping into Transport?')).toBeNull());
    expect(await usage('Shopping')).toBe(2);
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('confirm merges, goes back and shows an Undo toast; Undo restores', async () => {
    await spendIn('Shopping', 2);
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Transport,/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Merge into Transport' }));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Shopping merged into Transport')).toBeOnTheScreen();
    expect(await usage('Transport')).toBe(2);
    expect(await usage('Shopping')).toBe(-1);

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await usage('Shopping')).toBe(2));
    expect(await usage('Transport')).toBe(0);
  });

  it('a failed write shows a plain message in the sheet and keeps it open', async () => {
    await spendIn('Shopping', 1);
    await renderEditor(await idOf('Shopping'));
    await fireEvent.press(await screen.findByRole('button', { name: /^Merge into Transport,/ }));
    await screen.findByRole('button', { name: 'Merge into Transport' });
    jest.spyOn(services.categories, 'merge').mockRejectedValue(new Error('disk full'));
    await fireEvent.press(screen.getByRole('button', { name: 'Merge into Transport' }));
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByText(/disk full/)).toBeNull();
    expect(screen.getByText('Merge Shopping into Transport?')).toBeOnTheScreen();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });
});

describe('Delete (S-21, T-100, NC-7, BD-53)', () => {
  it('a used category shows the count, offers merge and has no delete button', async () => {
    await spendIn('Shopping', 3);
    await renderEditor(await idOf('Shopping'));
    expect(await screen.findByText('3 transactions use this category. Merge it instead.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Merge into Transport,/ })).toBeOnTheScreen();
  });

  it('uses the singular for one transaction', async () => {
    await spendIn('Shopping', 1);
    await renderEditor(await idOf('Shopping'));
    expect(await screen.findByText('1 transaction uses this category. Merge it instead.')).toBeOnTheScreen();
  });

  it('an unused category deletes after a confirm, with a plain toast and no Undo', async () => {
    const id = unwrap(await services.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    await renderEditor(id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete Pets' }));
    expect(await screen.findByText('Delete Pets?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByText('Delete Pets?')).toBeNull());
    expect(await usage('Pets')).toBe(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete Pets' }));
    await screen.findByText('Delete Pets?');
    await fireEvent.press(confirmDelete());
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Pets deleted')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(await usage('Pets')).toBe(-1);
  });

  it('a category used only as a payee usual category deletes', async () => {
    const id = unwrap(await services.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    await payeeRepository(db).insert({
      id: 'p1',
      name: 'Pet Shop',
      normalizedName: normalizePayeeName('Pet Shop'),
      usualCategoryId: id,
      timesUsed: 1,
      firstSeen: '2026-01-01T00:00:00+05:30',
      lastSeen: '2026-08-01T10:00:00+05:30',
    });
    await renderEditor(id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete Pets' }));
    await screen.findByText('Delete Pets?');
    await fireEvent.press(confirmDelete());
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    expect(await usage('Pets')).toBe(-1);
  });

  it('a category used only by a bill shows the blocked state up front, with merge and no delete button', async () => {
    const id = unwrap(await services.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    await addBill('b1', id);
    await renderEditor(id);
    expect(await screen.findByText('A bill or limit still uses this category. Merge it instead.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(screen.queryByText(/No transactions use it/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Merge into Transport,/ })).toBeOnTheScreen();
  });

  it('a delete refused by the service (stale screen) shows the refusal inline and stays', async () => {
    const id = unwrap(await services.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    await renderEditor(id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete Pets' }));
    await screen.findByText('Delete Pets?');
    await addLimit('l1', id, 100000); // arrives after the screen read its usage
    await fireEvent.press(confirmDelete());
    expect(await screen.findByRole('alert')).toHaveTextContent(/Merge it instead/);
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(await usage('Pets')).toBe(0);
  });

  it('a failed delete shows a plain message', async () => {
    const id = unwrap(await services.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    await renderEditor(id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete Pets' }));
    await screen.findByText('Delete Pets?');
    jest.spyOn(services.categories, 'delete').mockRejectedValue(new Error('disk full'));
    await fireEvent.press(confirmDelete());
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByText(/disk full/)).toBeNull();
  });
});
