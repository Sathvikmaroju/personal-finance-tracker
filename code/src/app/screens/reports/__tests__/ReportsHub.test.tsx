/// <reference types="node" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { createReportService, ReportReadUnstableError, type HubReport } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId } from '../../../../domain/entities';
import type { ReliabilityRule } from '../../../../domain/metrics/reliability';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { ReportsHubScreen } from '../ReportsHubScreen';

jest.setTimeout(120000);

const INTRO = 'Reports read your own numbers back to you. Nothing here is advice.';
const FILL_TITLE = 'Reports fill in as you record';
const FILL_BODY =
  'Balances and totals are exact from day one. Comparisons wait until there is enough of your own history to be honest about.';
const GAPS_TITLE = 'A few things may be missing — check your balance?';
const GAPS_BODY = 'A balance check finds anything that was not recorded.';
const OK_NOTE = 'Your spending picture looks reliable';
const STARTING_NOTE = 'Just starting — after a month of recording I can start comparing';
const FAILED = 'This could not be loaded. Try again.';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
afterEach(async () => {
  while (opened.length > 0) await opened.pop()!.close();
});

interface World {
  db: SqlDatabase;
  clock: ReturnType<typeof testClock>;
  services: AppServices;
}

async function world(): Promise<World> {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const clock = testClock(ANCHOR_TIMESTAMP);
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('hub') }));
  return { db, clock, services };
}

/** The real report service with a stub reliability rule (production has none: G-40). */
function withRule(w: World, rule: ReliabilityRule): AppServices {
  return {
    ...w.services,
    reports: createReportService(
      { db: w.db, clock: w.clock, tracker: { isRevised: () => false }, balanceChecks: w.services.balanceChecks },
      { reliabilityRule: rule },
    ),
  };
}

const rule = (starting: boolean, gaps: boolean): ReliabilityRule => ({ isStarting: () => starting, hasGaps: () => gaps });

async function seed(s: AppServices): Promise<{ account: AccountId; category: CategoryId }> {
  const account = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
  const category = (await s.categories.list({ kind: 'out' }))[0]!.id;
  return { account, category };
}

async function spend(s: AppServices, at: { account: AccountId; category: CategoryId }, date: string, rupees: number) {
  return unwrap(
    await s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date, accountId: at.account, categoryId: at.category }),
  );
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

async function renderHub(services: AppServices, navigation = nav()) {
  let observed: AppServices | null = null;
  function Capture() {
    observed = useServices();
    return null;
  }
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Capture />
        <ReportsHubScreen navigation={navigation as never} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { navigation, app: () => observed! };
}

const rowNamed = (spent: string) => screen.findByRole('button', { name: `Overview, ${spent} spent so far` });

describe('ReportsHubScreen (S-15)', () => {
  it('shows the intro, the Reports section and the Overview row with this month Spent', async () => {
    const w = await world();
    const at = await seed(w.services);
    await spend(w.services, at, '2026-07-10', 700);
    await spend(w.services, at, '2026-08-02', 1200);
    await spend(w.services, at, '2026-08-16', 300);
    await renderHub(w.services);
    expect(await rowNamed('₹1,500')).toBeOnTheScreen();
    expect(screen.getByText(INTRO)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Reports' })).toBeOnTheScreen();
    expect(screen.getByText('Overview')).toBeOnTheScreen();
    expect(screen.queryByText(FILL_TITLE)).toBeNull();
    expect(screen.queryByText(/PDF/)).toBeNull();
    // Overview and Limits; no "Regular bills" row (PL5-27).
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByText('Regular bills')).toBeNull();
  });

  it('the Limits row opens the limits report', async () => {
    const w = await world();
    const { navigation } = await renderHub(w.services);
    await fireEvent.press(await screen.findByRole('button', { name: 'Limits, No limits set' }));
    expect(navigation.navigate).toHaveBeenCalledWith('LimitsReport');
  });

  it.each([
    [[[5000, 100]], 'All 1 limit within the amount'],
    [[[5000, 100], [5000, 0]], 'All 2 limits within the amount'],
    [[[100, 500]], '1 of 1 limit over'],
    [[[100, 500], [5000, 0]], '1 of 2 limits over'],
  ])('limits %j: the row reads "%s"', async (limits, sub) => {
    const w = await world();
    const at = await seed(w.services);
    const categories = (await w.services.categories.list({ kind: 'out' })).filter((c) => !c.repeatingDefault && !c.isSystem);
    for (const [i, [limit, spent]] of limits.entries()) {
      const category = categories[i]!.id;
      unwrap(await w.services.limits.set(category, paise(limit! * 100)));
      if (spent! > 0) await spend(w.services, { account: at.account, category }, '2026-08-02', spent!);
    }
    await renderHub(w.services);
    expect(await screen.findByRole('button', { name: `Limits, ${sub}` })).toBeOnTheScreen();
  });

  it('keeps the minus when more came back than was spent', async () => {
    const w = await world();
    const at = await seed(w.services);
    const purchase = await spend(w.services, at, '2026-07-10', 500);
    unwrap(await w.services.transactions.recordMoneyBack(purchase, paise(20000), '2026-08-03', at.account));
    await renderHub(w.services);
    expect(await rowNamed('−₹200')).toBeOnTheScreen();
  });

  it('first use: the intro, the "fill in" banner and a ₹0 row', async () => {
    const w = await world();
    await renderHub(w.services);
    expect(await rowNamed('₹0')).toBeOnTheScreen();
    expect(screen.getByText(INTRO)).toBeOnTheScreen();
    expect(screen.getByText(FILL_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(FILL_BODY)).toBeOnTheScreen();
  });

  it('shows no "fill in" banner on D-02, and no reliability text with the production rule', async () => {
    const { services, db } = await loadDataset(buildD02());
    opened.push(db);
    await renderHub(services);
    expect(await screen.findByRole('button', { name: /^Overview, .+ spent so far$/ })).toBeOnTheScreen();
    expect(screen.queryByText(FILL_TITLE)).toBeNull();
    for (const text of [GAPS_TITLE, GAPS_BODY, OK_NOTE, STARTING_NOTE, 'Check a balance']) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it('with gaps: the banner, and "Check a balance" opens Accounts', async () => {
    const w = await world();
    const { navigation } = await renderHub(withRule(w, rule(false, true)));
    expect(await screen.findByText(GAPS_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(GAPS_BODY)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Check a balance' }));
    expect(navigation.navigate).toHaveBeenCalledWith('Accounts');
  });

  it.each([
    ['ok', false, OK_NOTE],
    ['starting', true, STARTING_NOTE],
  ])('state %s: a note and no action', async (_state, starting, note) => {
    const w = await world();
    await renderHub(withRule(w, rule(starting, false)));
    expect(await screen.findByText(note)).toBeOnTheScreen();
    expect(screen.queryByText(GAPS_BODY)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check a balance' })).toBeNull();
  });

  it('the row opens the month of the figure it shows, also after the date moves', async () => {
    const w = await world();
    const home = jest.spyOn(w.services.reports, 'hub');
    const { navigation } = await renderHub(w.services);
    const row = await rowNamed('₹0');
    const shown = (await home.mock.results[0]!.value).overviewSpent.period.start.slice(0, 7);
    w.clock.set('2026-09-01T00:05:00+05:30');
    await fireEvent.press(row);
    expect(shown).toBe('2026-08');
    expect(navigation.navigate).toHaveBeenCalledWith('Overview', { month: { month: shown } });
  });

  it('a write while the hub is focused updates the subtitle', async () => {
    const w = await world();
    const at = await seed(w.services);
    const { app } = await renderHub(w.services);
    await rowNamed('₹0');
    await act(async () => {
      await spend(app(), at, '2026-08-16', 250);
    });
    expect(await rowNamed('₹250')).toBeOnTheScreen();
  });

  it('reads again on focus', async () => {
    const w = await world();
    const at = await seed(w.services);
    const { navigation } = await renderHub(w.services);
    await rowNamed('₹0');
    // A write the context did not see (made on the unobserved services).
    await spend(w.services, at, '2026-08-16', 90);
    await act(async () => navigation.focus());
    expect(await rowNamed('₹90')).toBeOnTheScreen();
  });

  it('an older load that resolves last never overwrites a newer one', async () => {
    const w = await world();
    const at = await seed(w.services);
    const older = await w.services.reports.hub();
    await spend(w.services, at, '2026-08-16', 400);
    const newer = await w.services.reports.hub();
    let resolveOlder!: (r: HubReport) => void;
    const hub = jest
      .fn<Promise<HubReport>, []>()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOlder = resolve)))
      .mockResolvedValue(newer);
    const { app } = await renderHub({ ...w.services, reports: { ...w.services.reports, hub } });
    await act(async () => {
      await spend(app(), at, '2026-08-16', 1);
    });
    expect(await rowNamed('₹400')).toBeOnTheScreen();
    await act(async () => resolveOlder(older));
    expect(screen.getByRole('button', { name: 'Overview, ₹400 spent so far' })).toBeOnTheScreen();
  });

  it('an older load that fails last leaves the newer figures on screen', async () => {
    const w = await world();
    const at = await seed(w.services);
    const newer = await w.services.reports.hub();
    let rejectOlder!: (e: Error) => void;
    const hub = jest
      .fn<Promise<HubReport>, []>()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (rejectOlder = reject)))
      .mockResolvedValue(newer);
    const { app } = await renderHub({ ...w.services, reports: { ...w.services.reports, hub } });
    await act(async () => {
      await spend(app(), at, '2026-08-16', 1);
    });
    await rowNamed('₹0');
    await act(async () => rejectOlder(new Error('late')));
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(screen.getByRole('button', { name: 'Overview, ₹0 spent so far' })).toBeOnTheScreen();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other failure', new TypeError('boom')],
  ])('%s shows the error state, and Retry reads again', async (_name, failure) => {
    const w = await world();
    const report = await w.services.reports.hub();
    const hub = jest.fn<Promise<HubReport>, []>().mockRejectedValueOnce(failure).mockResolvedValue(report);
    await renderHub({ ...w.services, reports: { ...w.services.reports, hub } });
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(/boom|report_read_unstable/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await rowNamed('₹0')).toBeOnTheScreen();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('a failed reload drops the stale figure', async () => {
    const w = await world();
    const at = await seed(w.services);
    const report = await w.services.reports.hub();
    const hub = jest.fn<Promise<HubReport>, []>().mockResolvedValueOnce(report).mockRejectedValue(new Error('gone'));
    const { app } = await renderHub({ ...w.services, reports: { ...w.services.reports, hub } });
    await rowNamed('₹0');
    await act(async () => {
      await spend(app(), at, '2026-08-16', 1);
    });
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText('₹0 spent so far')).toBeNull();
  });

  it('shows a Loading state only when the read takes longer than 300 ms', async () => {
    const w = await world();
    const hub = jest.fn<Promise<HubReport>, []>(() => new Promise<HubReport>(() => {}));
    await renderHub({ ...w.services, reports: { ...w.services.reports, hub } });
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(await screen.findByLabelText('Loading')).toBeOnTheScreen();
  });

  it('opening reads the report once, and returning with no write reads nothing', async () => {
    const w = await world();
    const hub = jest.fn(w.services.reports.hub);
    const { navigation } = await renderHub({ ...w.services, reports: { ...w.services.reports, hub } });
    // React Navigation also fires focus on the first mount.
    await act(async () => navigation.focus());
    await rowNamed('₹0');
    await act(async () => navigation.focus());
    expect(hub).toHaveBeenCalledTimes(1);
  });
});
