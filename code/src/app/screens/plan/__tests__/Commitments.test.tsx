/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { SYSTEM_IDS, type AccountId, CategoryId, CommitmentId } from '../../../../domain/entities';
import { storageError } from '../../../../domain/errors';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02Bills } from '../../../../testfixtures/d02bills';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { CommitmentsScreen } from '../CommitmentsScreen';

jest.setTimeout(120000);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockOpen = jest.fn();
jest.mock('../../add/AddSheetHost', () => ({ useAddSheet: () => ({ open: mockOpen, fabRef: { current: null } }) }));

const EMPTY = 'Add your regular bills so I can tell you what’s coming.';
const NOTE = 'Bills are a memory aid. The app matches them to transactions you record — it never creates a payment on your behalf.';
const FAILED = 'This could not be loaded. Try again.';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  mockOpen.mockClear();
});
afterEach(async () => {
  jest.restoreAllMocks();
  while (opened.length > 0) await opened.pop()!.close();
});

interface World {
  services: AppServices;
  clock: ReturnType<typeof testClock>;
  bank: AccountId;
  category: CategoryId;
}

async function world(at = ANCHOR_TIMESTAMP): Promise<World> {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const clock = testClock(at);
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('bills') }));
  const bank = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
  const category = (await services.categories.list({ kind: 'out' })).find((c) => c.name === 'Home & Rent')!.id;
  return { services, clock, bank, category };
}

function bill(w: World, name: string, nextDue: string, payeeName: string | null = 'Landlord') {
  return w.services.commitments
    .create({
      name,
      kind: 'out',
      categoryId: w.category,
      payeeName,
      accountId: w.bank,
      expected: paise(100000),
      cadence: 'monthly',
      nextDue,
    })
    .then(unwrap);
}

/** A bill created on 1 Aug and due 5 Aug, seen on 16 Aug: overdue. */
async function overdueWorld(payeeName: string | null = 'Landlord') {
  const w = await world('2026-08-01T12:00:00+05:30');
  const id = await bill(w, 'Rent', '2026-08-05', payeeName);
  w.clock.set(ANCHOR_TIMESTAMP);
  return { ...w, id };
}

function nav() {
  const listeners: (() => void)[] = [];
  return {
    navigate: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((_e: string, cb: () => void) => {
      listeners.push(cb);
      return () => {};
    }),
    focus: () => listeners.forEach((cb) => cb()),
  };
}

async function renderScreen(services: AppServices, navigation = nav()) {
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <CommitmentsScreen navigation={navigation as never} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  return navigation;
}

/** Sheets move focus on a zero timeout. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

const row = (name: string | RegExp) => screen.findByRole('button', { name });

async function openSheet(name = 'Rent') {
  await fireEvent.press(await row(`Choose what to do, ${name}`));
  await flush();
}

describe('CommitmentsScreen (S-23)', () => {
  it('lists the D-02B bills with the statuses of list()', async () => {
    const loaded = await loadDataset(buildD02Bills());
    opened.push(loaded.db);
    await renderScreen(loaded.services);
    await row('Rent, Monthly · Landlord · paid, ₹22,000');
    // The manifest leaves April and May unmatched (the amount is outside 20%), so an older date is overdue.
    await row('Electricity, Monthly · Electricity Board · overdue, ₹2,100');
    await row('Video streaming, Monthly · Video Streaming · paid, ₹649');
    await row('Card payment, Monthly · moves to Card · due 20 Aug, ₹13,000');
    expect(screen.getByText('Every regular bill')).toBeOnTheScreen();
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    const overdue = (await loaded.services.commitments.list()).filter((b) => b.overdue.length > 0);
    expect(overdue.map((b) => b.commitment.name)).toEqual(['Electricity']);
    expect(screen.getByRole('button', { name: 'Choose what to do, Electricity' })).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: /^Choose what to do/ })).toHaveLength(1);
  });

  it('opens the bill from a row and the editor from the inline button, never the add sheet', async () => {
    const w = await world();
    const id = await bill(w, 'Rent', '2026-08-20');
    const navigation = await renderScreen(w.services);
    await fireEvent.press(await row('Rent, Monthly · Landlord · due 20 Aug, ₹1,000'));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Bill', { commitmentId: id });
    await fireEvent.press(screen.getByRole('button', { name: 'Add a regular bill' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('CommitmentEditor');
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('shows the empty state with the add button', async () => {
    const w = await world();
    const navigation = await renderScreen(w.services);
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Add a regular bill' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('CommitmentEditor');
  });

  it('names the category of a bill with no payee and marks a due-now bill', async () => {
    const w = await world();
    await bill(w, 'Rent', '2026-08-05', null);
    await renderScreen(w.services);
    await row('Rent, Monthly · Home & Rent · due now, ₹1,000');
    expect(screen.getByRole('button', { name: 'Choose what to do, Rent' })).toBeOnTheScreen();
  });

  it('lists a turned-off bill last, marked Off', async () => {
    const w = await world();
    const off = await bill(w, 'Aaa gym', '2026-08-20');
    await bill(w, 'Zzz rent', '2026-08-20');
    unwrap(await w.services.commitments.setActive(off, false));
    await renderScreen(w.services);
    await row('Aaa gym, Monthly · Landlord · Off, ₹1,000');
    const names = screen
      .getAllByRole('button')
      .map((b) => String(b.props.accessibilityLabel))
      .filter((l) => l.includes('Monthly'));
    expect(names.map((l) => l.split(',')[0])).toEqual(['Zzz rent', 'Aaa gym']);
  });

  it('says "overdue" and links a recorded payment from the sheet, with Undo', async () => {
    const w = await overdueWorld();
    unwrap(
      await w.services.transactions.record({
        chip: 'Spent',
        amount: paise(50000),
        date: '2026-08-06',
        accountId: w.bank,
        categoryId: w.category,
        payeeName: 'Landlord',
      }),
    );
    await renderScreen(w.services);
    await row('Rent, Monthly · Landlord · overdue, ₹1,000');
    await openSheet();
    expect(screen.getByText('Rent · was due 5 Aug')).toBeOnTheScreen();
    await fireEvent.press(await row(/^Link a payment/));
    await fireEvent.press(await row(/₹500 spent, Landlord/));
    expect(await screen.findByText('Rent marked as paid')).toBeOnTheScreen();
    await row('Rent, Monthly · Landlord · paid, ₹1,000');
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await row('Rent, Monthly · Landlord · overdue, ₹1,000');
  });

  it('dates each link candidate, so two payments of one payee and amount can be told apart', async () => {
    const w = await overdueWorld();
    for (const date of ['2026-07-20', '2026-08-02']) {
      unwrap(
        await w.services.transactions.record({
          chip: 'Spent',
          amount: paise(50000),
          date,
          accountId: w.bank,
          categoryId: w.category,
          payeeName: 'Landlord',
        }),
      );
    }
    await renderScreen(w.services);
    await openSheet();
    await fireEvent.press(await row(/^Link a payment/));
    expect(await screen.findByText(/^2 Aug · /)).toBeOnTheScreen();
    expect(screen.getByText(/^20 Jul · /)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /₹500 spent, Landlord, .*2 Aug/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /₹500 spent, Landlord, .*20 Jul/ })).toBeOnTheScreen();
  });

  it('skips the date from the sheet and shows the toast', async () => {
    const w = await overdueWorld();
    await renderScreen(w.services);
    await openSheet();
    await fireEvent.press(await row(/^Skip this month/));
    expect(await screen.findByText('Rent skipped for 5 Aug')).toBeOnTheScreen();
    await row('Rent, Monthly · Landlord · skipped, ₹1,000');
    expect(screen.queryByRole('button', { name: /^Choose what to do/ })).toBeNull();
  });

  it('names the month when skipping a date from before this period', async () => {
    const w = await world('2026-07-01T12:00:00+05:30');
    await bill(w, 'Rent', '2026-07-05');
    w.clock.set(ANCHOR_TIMESTAMP);
    await renderScreen(w.services);
    await openSheet();
    expect(screen.getByText('Rent · was due 5 Jul')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Skip July/ })).toBeOnTheScreen();
  });

  it('shows the rule message when a skip is refused, and clears it on the link step', async () => {
    const w = await overdueWorld();
    jest.spyOn(w.services.commitments, 'skip').mockResolvedValue({
      ok: false,
      error: { code: 'ConstraintViolation', rule: 'occurrence_resolved', message: 'This bill date is already paid or skipped' },
    } as never);
    await renderScreen(w.services);
    await openSheet();
    await fireEvent.press(await row(/^Skip this month/));
    expect(await screen.findByText('This bill date is already paid or skipped')).toBeOnTheScreen();
    await fireEvent.press(await row(/^Link a payment/));
    await waitFor(() => expect(screen.queryByText('This bill date is already paid or skipped')).toBeNull());
    expect(await screen.findByText('No payment fits this bill yet.')).toBeOnTheScreen();
  });

  it('"Record it now" opens the add sheet with the bill preset', async () => {
    const w = await overdueWorld();
    await renderScreen(w.services);
    await openSheet();
    await fireEvent.press(await row(/^Record it now/));
    expect(mockOpen).toHaveBeenCalledWith({
      chip: 'Spent',
      amount: paise(100000),
      categoryId: w.category,
      fromId: w.bank,
      payeeName: 'Landlord',
      bill: { commitmentId: w.id as CommitmentId, dueDate: '2026-08-05', name: 'Rent', alreadyPaid: false },
    });
  });

  it('names each "Choose what to do" button after its bill', async () => {
    const w = await overdueWorld();
    w.clock.set('2026-08-01T12:00:00+05:30');
    await bill(w, 'Gym', '2026-08-06', 'Fit Club');
    w.clock.set(ANCHOR_TIMESTAMP);
    await renderScreen(w.services);
    await openSheet('Gym');
    expect(screen.getByText('Gym · was due 6 Aug')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Choose what to do, Rent' })).toBeOnTheScreen();
  });

  /** A move to Outside, created on 1 Aug and due 5 Aug, seen on 16 Aug. */
  async function overdueMoveWorld() {
    const w = await world('2026-08-01T12:00:00+05:30');
    const id = unwrap(
      await w.services.commitments.create({
        name: 'SIP',
        kind: 'move',
        toAccountId: SYSTEM_IDS.outside,
        accountId: w.bank,
        expected: paise(500000),
        cadence: 'monthly',
        nextDue: '2026-08-05',
      }),
    );
    w.clock.set(ANCHOR_TIMESTAMP);
    return { ...w, id };
  }

  it('says where an Outside move goes and presets it for "Record it now"', async () => {
    const w = await overdueMoveWorld();
    await renderScreen(w.services);
    await row('SIP, Monthly · moves to Somewhere else · overdue, ₹5,000');
    await openSheet('SIP');
    await fireEvent.press(await row(/^Record it now/));
    expect(mockOpen).toHaveBeenCalledWith({
      chip: 'Moved',
      amount: paise(500000),
      fromId: w.bank,
      toId: SYSTEM_IDS.outside,
      bill: { commitmentId: w.id, dueDate: '2026-08-05', name: 'SIP', alreadyPaid: false },
    });
  });

  it('explains the move rule on the link step', async () => {
    const w = await overdueMoveWorld();
    await renderScreen(w.services);
    await openSheet('SIP');
    await fireEvent.press(await row(/^Link a payment/));
    expect(
      await screen.findByText('Pick the move that paid this. These are recent moves into Somewhere else.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/A bill with no payee/)).toBeNull();
  });

  it('shows the money-back badge on a candidate', async () => {
    const w = await overdueWorld();
    const spend = unwrap(
      await w.services.transactions.record({
        chip: 'Spent',
        amount: paise(50000),
        date: '2026-08-06',
        accountId: w.bank,
        categoryId: w.category,
        payeeName: 'Landlord',
      }),
    );
    unwrap(await w.services.transactions.recordMoneyBack(spend, paise(10000), '2026-08-07', w.bank));
    await renderScreen(w.services);
    await openSheet();
    await fireEvent.press(await row(/^Link a payment/));
    expect(await screen.findByText('Came back in part')).toBeOnTheScreen();
  });

  it('shows the load message when the candidates cannot be read', async () => {
    const w = await overdueWorld();
    jest.spyOn(w.services.commitments, 'linkCandidates').mockRejectedValue(new Error('read'));
    await renderScreen(w.services);
    await openSheet();
    await fireEvent.press(await row(/^Link a payment/));
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('keeps the sheet open with the storage message when a write rejects', async () => {
    const w = await overdueWorld();
    jest.spyOn(w.services.commitments, 'skip').mockRejectedValue(new Error('disk'));
    await renderScreen(w.services);
    await openSheet();
    await fireEvent.press(await row(/^Skip this month/));
    expect(await screen.findByText(storageError('write_failed').message)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Skip this month/ })).toBeOnTheScreen();
  });

  it('shows Error with Retry, then the list', async () => {
    const w = await world();
    await bill(w, 'Rent', '2026-08-20');
    jest.spyOn(w.services.commitments, 'list').mockRejectedValueOnce(new Error('read'));
    await renderScreen(w.services);
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await row(/^Rent,/);
  });

  it('shows the skeleton only when the read is slow', async () => {
    const w = await world();
    jest.spyOn(w.services.commitments, 'list').mockReturnValue(new Promise(() => {}));
    await renderScreen(w.services);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(await screen.findByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });

  it('reads again on focus after a write made elsewhere', async () => {
    const w = await world();
    const navigation = await renderScreen(w.services);
    await screen.findByText(EMPTY);
    await bill(w, 'Rent', '2026-08-20');
    await act(async () => navigation.focus());
    await row(/^Rent,/);
  });
});

describe('CommitmentsScreen: one read per change (Phase 5 close)', () => {
  /** Lets every reload that was started finish, so a count sees all of them. */
  const settle = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 200)));
  const OVERDUE = 'Rent, Monthly · Landlord · overdue, ₹1,000';
  const SKIPPED = 'Rent, Monthly · Landlord · skipped, ₹1,000';

  /** `useReloadOnFocus` asks for the data version once per reload, `commitments.list` is the read itself. */
  const reloadSpies = (services: AppServices) => ({
    list: jest.spyOn(services.commitments, 'list'),
    reloads: jest.spyOn(services.transactionQuery, 'dataVersion'),
  });

  it('a skip and then its Undo each read the list once', async () => {
    const w = await overdueWorld();
    await renderScreen(w.services);
    await openSheet();
    await settle();

    const skipped = reloadSpies(w.services);
    await fireEvent.press(await row(/^Skip this month/));
    await row(SKIPPED);
    await settle();
    expect(skipped.list).toHaveBeenCalledTimes(1);
    expect(skipped.reloads).toHaveBeenCalledTimes(1);

    skipped.reloads.mockClear();
    skipped.list.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await row(OVERDUE);
    await settle();
    expect(skipped.list).toHaveBeenCalledTimes(1);
    expect(skipped.reloads).toHaveBeenCalledTimes(1);
  });
});
