/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as React from 'react';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId } from '../../../../domain/entities';
import { constraintViolation, ERROR_MESSAGES } from '../../../../domain/errors';
import { paise, subtractMoney } from '../../../../domain/money';
import { err, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { countingExecutor } from '../../../../testfixtures/countingExecutor';
import { buildD02Bills } from '../../../../testfixtures/d02bills';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../../../testfixtures/load';
import { ExplanationSheet } from '../../../components/ExplanationSheet';
import { ToastHost } from '../../../components/ToastHost';
import { formatMoneyRow } from '../../../format/money';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { PlanScreen } from '../PlanScreen';

/** S-22 Plan hub and the buffer sheet (Task 19; Phase 5 UI brief §5.3, §5.4, §5.8 and §5.12). */

jest.setTimeout(120000);
// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
const mockOpen = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({ useAddSheet: () => ({ open: mockOpen, fabRef: { current: null } }) }));

const FAILED = 'This could not be loaded. Try again.';
const UNKNOWN = 'I don’t know your bills yet — add them for a better picture';
const NO_BILLS = 'Add your regular bills so I can tell you what’s coming.';
const NO_LIMITS = 'Set a limit on a category you’d like to watch.';
const PROMISED_TITLE = 'Bills and dues still to come';
const rs = (n: number) => paise(n * 100);
const money = (value: ReturnType<typeof paise>) => formatMoneyRow(value, 'none');

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
beforeEach(() => {
  mockOpen.mockClear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(async () => {
  jest.restoreAllMocks();
  while (opened.length > 0) await opened.pop()!.close();
});

async function d02b(): Promise<LoadedDataset> {
  const loaded = await loadDataset(buildD02Bills());
  opened.push(loaded.db);
  return loaded;
}

interface World {
  db: SqlDatabase;
  services: AppServices;
  clock: ReturnType<typeof testClock>;
  category: CategoryId;
}

async function world(at = ANCHOR_TIMESTAMP): Promise<World> {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const clock = testClock(at);
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('plan-screen') }));
  const category = (await services.categories.list({ kind: 'out' }))[0]!.id;
  return { db, services, clock, category };
}

const bank = async (s: AppServices, rupees = 50000): Promise<AccountId> =>
  unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rs(rupees) }));

function nav() {
  const listeners: (() => void)[] = [];
  return {
    navigate: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((_e: string, cb: () => void) => {
      listeners.push(cb);
      return () => {};
    }),
  };
}

let observed: AppServices | null = null;
function Grab() {
  observed = useServices();
  return null;
}

async function renderPlan(services: AppServices) {
  const navigation = nav();
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <Grab />
          <PlanScreen navigation={navigation as never} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { navigation };
}

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const sheet = () => within(screen.getByTestId('sheet'));
const pressInSheet = async (name: string | RegExp) => fireEvent.press(await sheet().findByRole('button', { name }));
const heroLabel = (rupees: string, note: string) => `Left to spend this month, about ${rupees}, an estimate. ${note}`;

describe('PlanScreen on D-02B at the anchor (S-22)', () => {
  it('shows the hero and the maths that add up to it, as estimates (T-49, T-92)', async () => {
    const { services } = await d02b();
    const report = await services.plan.plan();
    const value = report.leftToSpend.value!;
    // Money available less bills less buffer is Left to spend, to the paise.
    expect(subtractMoney(subtractMoney(report.summary.available, report.promised.value!), report.buffer)).toBe(value);
    await renderPlan(services);

    const note = `After ${money(report.promised.value!)} of bills still to come.`;
    expect(await screen.findByLabelText(heroLabel(money(value), note))).toBeOnTheScreen();
    expect(screen.getByText('Left to spend this month · estimate')).toBeOnTheScreen();
    expect(screen.getByText(note)).toBeOnTheScreen();
    // The visible figure: the hero and the last maths row.
    expect(screen.getAllByText(money(value))).toHaveLength(2);
    for (const header of ['The maths', 'Regular bills', 'Spending limits']) {
      expect(screen.getByRole('header', { name: header })).toBeOnTheScreen();
    }
    expect(screen.getByRole('button', { name: `Money available, ${money(report.summary.available)}` })).toBeOnTheScreen();
    expect(report.promisedItems).toHaveLength(3);
    expect(
      screen.getByRole('button', {
        name: `Bills still to come, An estimate — 3 still to pay, including overdue, at the amounts you gave me, −${money(report.promised.value!)}`,
      }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Buffer kept back, ₹0' })).toBeOnTheScreen();
    expect(screen.getByLabelText(`Left to spend, about ${money(value)}, an estimate`)).toBeOnTheScreen();
  });

  it('"Bills still to come" opens the itemised panel, whose lines add up to it', async () => {
    const { services } = await d02b();
    const report = await services.plan.plan();
    const panel = await services.plan.panel('promised');
    expect(panel.lines.reduce((sum, l) => sum + l.amount!, 0)).toBe(report.promised.value);
    await renderPlan(services);

    await press(/^Bills still to come, /);
    expect(await sheet().findByRole('header', { name: PROMISED_TITLE })).toBeOnTheScreen();
    expect(await sheet().findByLabelText('Electricity · was due 10 Apr, ₹2,100')).toBeOnTheScreen();
    expect(sheet().getByLabelText('Electricity · was due 10 May, ₹2,100')).toBeOnTheScreen();
    expect(sheet().getByLabelText('Card payment · due 20 Aug, ₹13,000')).toBeOnTheScreen();
    expect(sheet().getByLabelText(`${PROMISED_TITLE}, ₹17,200, an estimate`)).toBeOnTheScreen();
    expect(sheet().getByLabelText('Period, Aug 2026')).toBeOnTheScreen();
    expect(sheet().getByText('An estimate, from your balances and bills.')).toBeOnTheScreen();
    await pressInSheet('Close');
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('shows the bills row with the monthly load and the overdue bill, and the monthly panel (PL5-31)', async () => {
    const { services } = await d02b();
    const { navigation } = await renderPlan(services);
    await press(/^₹37,749 a month, overdue: Electricity, View, add or edit what repeats regularly$/);
    expect(navigation.navigate).toHaveBeenCalledWith('Commitments');
    expect(screen.getByText('4 set up')).toBeOnTheScreen();
    expect(screen.queryByText(/Set aside/)).toBeNull();

    await press('How the monthly figure is worked out');
    expect(await sheet().findByRole('header', { name: 'Bills each month' })).toBeOnTheScreen();
    expect(await sheet().findByLabelText('Rent, ₹22,000')).toBeOnTheScreen();
    expect(sheet().getByLabelText('Card payment, ₹13,000')).toBeOnTheScreen();
    expect(sheet().getByLabelText('Bills each month, ₹37,749')).toBeOnTheScreen();
    expect(sheet().getByText('An estimate, from your bill amounts.')).toBeOnTheScreen();
  });

  it('shows each limit as a bar that opens Limits, with "Manage limits"', async () => {
    const { services } = await d02b();
    const { navigation } = await renderPlan(services);
    await press('Shopping, ₹930 of ₹10,000, 9 per cent, On pace');
    expect(screen.getByText('₹9,070 left of ₹10,000')).toBeOnTheScreen();
    expect(screen.getByText('all on track')).toBeOnTheScreen();
    await press('Manage limits');
    await press(/^Money available, /);
    expect(navigation.navigate.mock.calls).toEqual([['Limits'], ['Limits'], ['Accounts']]);
  });

  it('skips an overdue date with Undo, and links the other to a payment', async () => {
    const { services } = await d02b();
    await renderPlan(services);
    const april = 'Electricity, Overdue · was due 10 Apr, ₹2,100';
    const may = 'Electricity, Overdue · was due 10 May, ₹2,100';
    expect(await screen.findByRole('header', { name: 'Overdue' })).toBeOnTheScreen();

    await press(april);
    expect(sheet().getByRole('header', { name: 'Electricity · was due 10 Apr' })).toBeOnTheScreen();
    await pressInSheet(/^Skip April/);
    expect(await screen.findByText('Electricity skipped for 10 Apr')).toBeOnTheScreen();
    expect(screen.queryByTestId('sheet')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('button', { name: april })).toBeNull());
    expect(screen.getByRole('button', { name: may })).toBeOnTheScreen();

    await press('Undo');
    expect(await screen.findByRole('button', { name: april })).toBeOnTheScreen();

    await press(may);
    await pressInSheet(/^Link a payment/);
    await pressInSheet(/₹2,526 spent, Electricity Board/);
    expect(await screen.findByText('Electricity marked as paid')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByRole('button', { name: may })).toBeNull());
    expect(screen.getByRole('button', { name: april })).toBeOnTheScreen();
    await press('Undo');
    expect(await screen.findByRole('button', { name: may })).toBeOnTheScreen();
  });

  it('"Record it now" opens the add sheet with the bill preset for that date', async () => {
    const { services, accountIds, commitmentIds } = await d02b();
    const category = (await services.categories.list()).find((c) => c.name === 'Bills & Utilities')!.id;
    await renderPlan(services);
    await press('Electricity, Overdue · was due 10 Apr, ₹2,100');
    await pressInSheet(/^Record it now/);
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(mockOpen).toHaveBeenCalledWith({
      chip: 'Spent',
      amount: rs(2100),
      categoryId: category,
      fromId: accountIds['Bank'],
      payeeName: 'Electricity Board',
      bill: { commitmentId: commitmentIds['Electricity'], dueDate: '2026-04-10', name: 'Electricity', alreadyPaid: false },
    });
  });

  it('keeps a picked buffer: Left to spend falls by it', async () => {
    const { services } = await d02b();
    const report = await services.plan.plan();
    await renderPlan(services);
    await press('Buffer kept back, ₹0');
    expect(sheet().getByRole('header', { name: 'Buffer kept back' })).toBeOnTheScreen();
    expect(sheet().getByText('Held out of “left to spend” so a surprise does not put you at zero.')).toBeOnTheScreen();
    expect(sheet().getByRole('radio', { name: 'No buffer, Show the full amount available' })).toBeChecked();
    for (const option of ['₹1,000', '₹2,000', '₹10,000']) {
      expect(sheet().getByRole('radio', { name: option })).not.toBeChecked();
    }
    await fireEvent.press(sheet().getByRole('radio', { name: '₹5,000' }));

    const left = money(subtractMoney(report.leftToSpend.value!, rs(5000)));
    expect(await screen.findByLabelText(`Left to spend, about ${left}, an estimate`)).toBeOnTheScreen();
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(screen.getByRole('button', { name: 'Buffer kept back, −₹5,000' })).toBeOnTheScreen();
    expect(screen.getByText(`After ₹17,200 of bills still to come and a ₹5,000 buffer you asked me to keep back.`)).toBeOnTheScreen();
    expect((await services.preferences.get()).bufferPaise).toBe(rs(5000));
    // The picked one is marked the next time.
    await press('Buffer kept back, −₹5,000');
    expect(sheet().getByRole('radio', { name: '₹5,000' })).toBeChecked();
  });

  it('reloads when a write lands while it is focused', async () => {
    const { services, accountIds } = await d02b();
    const before = await services.plan.plan();
    const category = (await services.categories.list({ kind: 'out' }))[0]!.id;
    await renderPlan(services);
    await screen.findByLabelText(`Left to spend, about ${money(before.leftToSpend.value!)}, an estimate`);
    await act(async () => {
      unwrap(
        await observed!.transactions.record({ chip: 'Spent', amount: rs(100), date: '2026-08-16', accountId: accountIds['Bank']!, categoryId: category }),
      );
    });
    expect(await screen.findByLabelText(`Left to spend, about ${money(subtractMoney(before.leftToSpend.value!, rs(100)))}, an estimate`)).toBeOnTheScreen();
  });
});

describe('PlanScreen: refusals', () => {
  it('shows a refused skip in the sheet, clears it on "Link a payment", and shows a refused link', async () => {
    const { services } = await d02b();
    jest.spyOn(services.commitments, 'skip').mockResolvedValue(err(constraintViolation('skip_not_due')));
    jest.spyOn(services.commitments, 'link').mockResolvedValue(err(constraintViolation('link_not_candidate')));
    await renderPlan(services);
    await press('Electricity, Overdue · was due 10 May, ₹2,100');
    await pressInSheet(/^Skip May/);
    expect(await sheet().findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.skip_not_due);
    await pressInSheet(/^Link a payment/);
    expect(sheet().queryByRole('alert')).toBeNull();
    await pressInSheet(/₹2,526 spent, Electricity Board/);
    expect(await sheet().findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.link_not_candidate);
  });

  it('says so when the payments cannot be read', async () => {
    const { services } = await d02b();
    jest.spyOn(services.commitments, 'linkCandidates').mockRejectedValue(new Error('disk'));
    await renderPlan(services);
    await press('Electricity, Overdue · was due 10 May, ₹2,100');
    await pressInSheet(/^Link a payment/);
    expect(await sheet().findByRole('alert')).toHaveTextContent(FAILED);
  });

  it('keeps the buffer sheet open with the reason when the save is refused', async () => {
    const w = await world();
    await bank(w.services);
    jest.spyOn(w.services.preferences, 'setBuffer').mockResolvedValue(err(constraintViolation('stale_write')));
    await renderPlan(w.services);
    await press('Buffer kept back, ₹0');
    await fireEvent.press(sheet().getByRole('radio', { name: '₹1,000' }));
    expect(await sheet().findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.stale_write);
    expect(sheet().getByRole('header', { name: 'Buffer kept back' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Buffer kept back, ₹0' })).toBeOnTheScreen();
    // Closed and opened again, the old reason is gone.
    await pressInSheet('Close');
    await press('Buffer kept back, ₹0');
    expect(sheet().queryByRole('alert')).toBeNull();
  });

  it('keeps the buffer sheet open with the reason when the save fails', async () => {
    const w = await world();
    await bank(w.services);
    jest.spyOn(w.services.preferences, 'setBuffer').mockRejectedValue(new Error('disk'));
    await renderPlan(w.services);
    await press('Buffer kept back, ₹0');
    await fireEvent.press(sheet().getByRole('radio', { name: '₹1,000' }));
    expect(await sheet().findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.write_failed);
  });
});

describe('PlanScreen: states (brief §6)', () => {
  it('first use: the unknown-bills note, "—", and an empty block for bills and for limits', async () => {
    const w = await world();
    await bank(w.services);
    const { navigation } = await renderPlan(w.services);
    expect(await screen.findByLabelText(heroLabel('₹50,000', UNKNOWN))).toBeOnTheScreen();
    expect(screen.getByLabelText(`Bills still to come, ${UNKNOWN}, —`)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Bills still to come/ })).toBeNull();
    expect(screen.getByText(NO_BILLS)).toBeOnTheScreen();
    expect(screen.getByText(NO_LIMITS)).toBeOnTheScreen();
    for (const text of ['all on track', 'Manage limits', 'How the monthly figure is worked out', /set up$/]) {
      expect(screen.queryByText(text)).toBeNull();
    }
    expect(screen.queryByRole('header', { name: 'Overdue' })).toBeNull();
    await press('Add a regular bill');
    await press('Set a limit');
    expect(navigation.navigate.mock.calls).toEqual([['CommitmentEditor'], ['Limits']]);
  });

  it('no accounts: "Add an account", no figure and no maths (FX-28)', async () => {
    const w = await world();
    const { navigation } = await renderPlan(w.services);
    expect(await screen.findByText('Add an account to see your money.')).toBeOnTheScreen();
    expect(screen.queryByText('Left to spend this month · estimate')).toBeNull();
    expect(screen.queryByRole('header', { name: 'The maths' })).toBeNull();
    expect(screen.getByText(NO_BILLS)).toBeOnTheScreen();
    await press('Add an account');
    expect(navigation.navigate).toHaveBeenCalledWith('AccountEditor');
  });

  it('negative: the minus and "short by"; a due-now date and set-aside are shown', async () => {
    const w = await world();
    const account = await bank(w.services, 1000);
    unwrap(
      await w.services.commitments.create({ name: 'Rent', kind: 'out', categoryId: w.category, accountId: account, expected: rs(5000), cadence: 'monthly', nextDue: '2026-08-05' }),
    );
    unwrap(
      await w.services.commitments.create({ name: 'Insurance', kind: 'out', categoryId: w.category, accountId: account, expected: rs(1500), cadence: 'quarterly', nextDue: '2026-10-05' }),
    );
    await renderPlan(w.services);
    expect(
      await screen.findByLabelText(/^Left to spend this month, short by about ₹4,000, an estimate\./),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Left to spend, short by about ₹4,000, an estimate')).toBeOnTheScreen();
    expect(screen.getAllByText('−₹4,000')).toHaveLength(2);
    expect(screen.getByRole('header', { name: 'Due now' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Rent, Due now · 5 Aug, ₹5,000' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /a month, Rent is due now/ })).toBeOnTheScreen();

    await press('Set aside about ₹750 a month, For quarterly and yearly bills');
    expect(await sheet().findByRole('header', { name: 'Set aside each month' })).toBeOnTheScreen();
    expect(await sheet().findByLabelText('Insurance · due 5 Oct, ₹750')).toBeOnTheScreen();
    expect(sheet().getByLabelText('Set aside each month, ₹750')).toBeOnTheScreen();
  });

  it('a card-paid overdue date says to record it (BD-76)', async () => {
    const w = await world('2026-06-01T10:00:00+05:30');
    const card = unwrap(await w.services.accounts.create({ name: 'Travel card', subtype: 'card', openingBalance: rs(0), dueDay: 5 }));
    unwrap(
      await w.services.commitments.create({ name: 'Streaming', kind: 'out', categoryId: w.category, accountId: card, expected: rs(649), cadence: 'monthly', nextDue: '2026-06-15' }),
    );
    w.clock.set(ANCHOR_TIMESTAMP);
    await renderPlan(w.services);
    expect(
      await screen.findByRole('button', {
        name: 'Streaming, Overdue · was due 15 Jun, You pay this by card. Record it to add it to what Travel card owes, ₹649',
      }),
    ).toBeOnTheScreen();
  });

  it('a card-paid date of a card with no due day is its own line of the panel (BD-76)', async () => {
    const w = await world('2026-06-01T10:00:00+05:30');
    await bank(w.services);
    const card = unwrap(await w.services.accounts.create({ name: 'Travel card', subtype: 'card', openingBalance: rs(0), dueDay: 5 }));
    unwrap(
      await w.services.commitments.create({ name: 'Streaming', kind: 'out', categoryId: w.category, accountId: card, expected: rs(649), cadence: 'monthly', nextDue: '2026-06-15' }),
    );
    // No card can be saved without a due day (FX-17); an older row can have none.
    await w.db.run('UPDATE accounts SET due_day = NULL WHERE id = ?', [card]);
    w.clock.set(ANCHOR_TIMESTAMP);
    await renderPlan(w.services);

    await press(/^Bills still to come, An estimate — 3 still to pay, including overdue/);
    for (const month of ['Jun', 'Jul', 'Aug']) {
      expect(await sheet().findByLabelText(`Streaming · was due 15 ${month}, ₹649`)).toBeOnTheScreen();
    }
    expect(sheet().getByLabelText(`${PROMISED_TITLE}, ₹1,947, an estimate`)).toBeOnTheScreen();
  });

  it('under Hide all a card due line is hidden in the panel, and the total is not (D-05c, OQ5-1)', async () => {
    const w = await world();
    await bank(w.services);
    unwrap(await w.services.accounts.create({ name: 'Travel card', subtype: 'card', openingBalance: rs(800), dueDay: 25 }));
    unwrap(await w.services.preferences.setHideAll(true));
    await renderPlan(w.services);

    await press(/^Bills still to come, /);
    expect(await sheet().findByLabelText('Travel card · due 25 Aug, Amount hidden')).toBeOnTheScreen();
    expect(sheet().getByText('₹•••••')).toBeOnTheScreen();
    expect(sheet().getByLabelText(`${PROMISED_TITLE}, ₹800, an estimate`)).toBeOnTheScreen();
  });

  it('loading shows a skeleton after 300 ms', async () => {
    const w = await world();
    jest.spyOn(w.services.plan, 'plan').mockReturnValue(new Promise(() => {}));
    await renderPlan(w.services);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(await screen.findByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });

  it('a failed read shows the error with Retry, and a panel opens after it', async () => {
    const w = await world();
    await bank(w.services);
    unwrap(await w.services.commitments.create({ name: 'Rent', kind: 'out', categoryId: w.category, expected: rs(5000), cadence: 'monthly', nextDue: '2026-08-20' }));
    jest.spyOn(w.services.plan, 'plan').mockRejectedValueOnce(new Error('disk'));
    await renderPlan(w.services);
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    await press('Retry');
    await press(/^Bills still to come/);
    expect(await sheet().findByLabelText('Rent · due 20 Aug, ₹5,000')).toBeOnTheScreen();
  });
});

describe('PlanScreen: one read per change (Phase 5 close)', () => {
  /** Lets every reload that was started finish, so a count sees all of them. */
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
  const APRIL = 'Electricity, Overdue · was due 10 Apr, ₹2,100';
  const MAY = 'Electricity, Overdue · was due 10 May, ₹2,100';

  async function shown(services: AppServices) {
    await renderPlan(services);
    await screen.findByRole('header', { name: 'The maths' });
    await settle();
  }
  /** `useReloadOnFocus` asks for the data version once per reload, `plan.plan` is the read itself. */
  const reloadSpies = (services: AppServices) => ({
    plan: jest.spyOn(services.plan, 'plan'),
    reloads: jest.spyOn(services.transactionQuery, 'dataVersion'),
  });

  /** The same data behind services whose every SELECT is counted. */
  async function countedD02b() {
    const { db, services: plain } = await d02b();
    const counted = countingExecutor(db);
    const services = unwrap(
      await createServices({ db: counted.executor, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('plan-counted') }),
    );
    return { counted, services, plain };
  }

  it('a skip reads the Plan once, and its Undo once more', async () => {
    const { services } = await d02b();
    await shown(services);
    const spies = reloadSpies(services);
    await press(APRIL);
    await pressInSheet(/^Skip April/);
    await waitFor(() => expect(screen.queryByRole('button', { name: APRIL })).toBeNull());
    await settle();
    expect(spies.plan).toHaveBeenCalledTimes(1);
    expect(spies.reloads).toHaveBeenCalledTimes(1);

    await press('Undo');
    expect(await screen.findByRole('button', { name: APRIL })).toBeOnTheScreen();
    await settle();
    expect(spies.plan).toHaveBeenCalledTimes(2);
    expect(spies.reloads).toHaveBeenCalledTimes(2);
  });

  it('a link reads the Plan once', async () => {
    const { services } = await d02b();
    await shown(services);
    await press(MAY);
    await pressInSheet(/^Link a payment/);
    const row = await sheet().findByRole('button', { name: /₹2,526 spent, Electricity Board/ });
    const spies = reloadSpies(services);
    await fireEvent.press(row);
    await waitFor(() => expect(screen.queryByRole('button', { name: MAY })).toBeNull());
    await settle();
    expect(spies.plan).toHaveBeenCalledTimes(1);
    expect(spies.reloads).toHaveBeenCalledTimes(1);
  });

  it('a saved buffer reads the Plan once', async () => {
    const { services } = await d02b();
    await shown(services);
    await press('Buffer kept back, ₹0');
    const spies = reloadSpies(services);
    await fireEvent.press(sheet().getByRole('radio', { name: '₹5,000' }));
    expect(await screen.findByRole('button', { name: 'Buffer kept back, −₹5,000' })).toBeOnTheScreen();
    await settle();
    expect(spies.plan).toHaveBeenCalledTimes(1);
    expect(spies.reloads).toHaveBeenCalledTimes(1);
  });

  it('a load reads the bill state once', async () => {
    const { counted, services } = await countedD02b();
    counted.reset();
    await shown(services);
    expect(screen.getByRole('button', { name: APRIL })).toBeOnTheScreen();
    expect(counted.reads.filter((r) => /FROM commitments ORDER BY/.test(r.sql))).toHaveLength(1);
  });

  it('a panel opens from the report on screen, with no read', async () => {
    const { counted, services, plain } = await countedD02b();
    const category = (await plain.categories.list({ kind: 'out' }))[0]!.id;
    // A quarterly bill, so all three panels have lines.
    unwrap(
      await plain.commitments.create({ name: 'Insurance', kind: 'out', categoryId: category, expected: rs(1500), cadence: 'quarterly', nextDue: '2026-10-05' }),
    );
    await shown(services);
    const spies = [jest.spyOn(services.plan, 'panel'), jest.spyOn(services.plan, 'plan')];
    counted.reset();

    await press(/^Bills still to come, /);
    expect(await sheet().findByLabelText(`${PROMISED_TITLE}, ₹17,200, an estimate`)).toBeOnTheScreen();
    expect(sheet().getByLabelText('Card payment · due 20 Aug, ₹13,000')).toBeOnTheScreen();
    await pressInSheet('Close');
    await press('How the monthly figure is worked out');
    expect(await sheet().findByLabelText('Bills each month, ₹38,249')).toBeOnTheScreen();
    expect(sheet().getByLabelText('Insurance, ₹500')).toBeOnTheScreen();
    await pressInSheet('Close');
    await press(/^Set aside about ₹750 a month/);
    expect(await sheet().findByLabelText('Insurance · due 5 Oct, ₹750')).toBeOnTheScreen();
    expect(sheet().getByLabelText('Set aside each month, ₹750')).toBeOnTheScreen();
    await settle();

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(counted.reads).toEqual([]);
  });
});

describe('ExplanationSheet: the Plan panels (brief §5.12)', () => {
  const PERIOD = { start: '2026-08-01', end: '2026-08-31' };
  const names = new Map([
    ['card-1', 'Travel card'],
    ['sip', 'SIP'],
  ]);
  const show = (node: React.ReactElement) =>
    render(
      <ThemeProvider>
        <ServicesProvider services={{ undo: { clear: jest.fn() } } as unknown as AppServices}>{node}</ServicesProvider>
      </ThemeProvider>,
    );

  it('masks the due line of a masked card and keeps the total exact (OQ5-1)', async () => {
    await show(
      <ExplanationSheet
        visible
        id="promised"
        panel={{
          id: 'promised',
          period: PERIOD,
          dataState: { kind: 'ok' },
          lines: [{ key: 'card-1', ref: 'card', amount: rs(800), date: '2026-09-05', status: 'due', drillQuery: null }],
        }}
        periodText="Aug 2026"
        today="2026-08-16"
        total={rs(800)}
        planNames={names}
        maskedCards={new Set(['card-1'])}
        onClose={jest.fn()}
      />,
    );
    expect(screen.getByText('₹•••••')).toBeOnTheScreen();
    expect(screen.getByLabelText('Travel card · due 5 Sep, Amount hidden')).toBeOnTheScreen();
    expect(screen.getByLabelText(`${PROMISED_TITLE}, ₹800, an estimate`)).toBeOnTheScreen();
    expect(
      screen.getByText(
        'An estimate of what is still to pay before this period ends: bills, regular moves and card dues. Overdue ones are included, except earlier months’ bills paid by card and regular payments into a card. A bill paid by card counts when the card is due.',
      ),
    ).toBeOnTheScreen();
  });

  it('labels the Left to spend lines, with "Paid" for a paid move', async () => {
    await show(
      <ExplanationSheet
        visible
        id="leftToSpend"
        panel={{
          id: 'leftToSpend',
          period: PERIOD,
          dataState: { kind: 'ok' },
          lines: [
            { key: 'available', ref: 'available', amount: rs(50000), drillQuery: null },
            { key: 'bills', ref: 'bills', amount: rs(1000), count: 1, drillQuery: null },
            { key: 'sip|2026-08-10', commitmentId: 'sip' as never, ref: 'move', amount: rs(0), date: '2026-08-09', status: 'paid', drillQuery: null },
            { key: 'card-1', ref: 'card', amount: rs(800), date: '2026-09-05', status: 'due', drillQuery: null },
            { key: 'buffer', ref: 'buffer', amount: rs(0), drillQuery: null },
            { key: 'left', ref: 'left', amount: rs(-200), drillQuery: null },
          ],
        }}
        periodText="Aug 2026"
        today="2026-08-16"
        total={rs(-200)}
        planNames={names}
        onClose={jest.fn()}
      />,
    );
    expect(screen.getByRole('header', { name: 'Left to spend' })).toBeOnTheScreen();
    for (const line of [
      'Money available, ₹50,000',
      'Bills still to come, 1 left this month, −₹1,000, an estimate',
      'SIP · paid 9 Aug, Paid',
      'Travel card · due 5 Sep, −₹800',
      'Buffer kept back, ₹0',
      'Left to spend, short by about ₹200, an estimate',
    ]) {
      expect(screen.getByLabelText(line)).toBeOnTheScreen();
    }
    expect(screen.getAllByLabelText(/^Left to spend,/)).toHaveLength(1);
  });
});
