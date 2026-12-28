/// <reference types="node" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { ReportReadUnstableError, type LimitsReport } from '../../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import type { AccountId, CategoryId } from '../../../../domain/entities';
import { paise } from '../../../../domain/money';
import type { Result } from '../../../../domain/result';
import { testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ServicesProvider, useServices } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { LimitsReportScreen } from '../LimitsReportScreen';

jest.setTimeout(120000);

const INTRO = 'Limits are a target you set, not a rule the app enforces. Nothing is blocked.';
const EMPTY = 'Set a limit on a category you’d like to watch.';
const FAILED = 'This could not be loaded. Try again.';
const DAY_3 = '2026-08-03T12:00:00+05:30';
const DAY_16 = '2026-08-16T12:00:00+05:30';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
afterEach(async () => {
  while (opened.length > 0) await opened.pop()!.close();
});

async function world(at: string) {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  const services = unwrap(await createServices({ db, clock: testClock(at), newId: seededIdGenerator('lim') }));
  const account = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
  const categories = (await services.categories.list({ kind: 'out' })).filter((c) => !c.repeatingDefault && !c.isSystem);
  return { services, account, categories };
}
type World = Awaited<ReturnType<typeof world>>;

async function spend(s: AppServices, account: AccountId, categoryId: CategoryId, date: string, rupees: number) {
  unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(rupees * 100), date, accountId: account, categoryId }));
}

/** A limit on the nth eligible category with that much spent in August. */
async function limited(w: World, n: number, limit: number, spent: number, date = '2026-08-02') {
  const category = w.categories[n]!;
  unwrap(await w.services.limits.set(category.id, paise(limit * 100)));
  if (spent > 0) await spend(w.services, w.account, category.id, date, spent);
  return category;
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

async function renderReport(services: AppServices, navigation = nav()) {
  let observed: AppServices | null = null;
  function Capture() {
    observed = useServices();
    return null;
  }
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <Capture />
        <LimitsReportScreen navigation={navigation as never} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { navigation, app: () => observed! };
}

const bar = (label: string) => screen.findByRole('button', { name: label });

describe('LimitsReportScreen (S-18)', () => {
  it('T-44: on day 3 a bar shows progress and no pace word', async () => {
    const w = await world(DAY_3);
    const c = await limited(w, 0, 3100, 2500);
    await renderReport(w.services);
    expect(await bar(`${c.name}, ₹2,500 of ₹3,100, 81 per cent`)).toBeOnTheScreen();
    expect(screen.getByText('₹600 left of ₹3,100')).toBeOnTheScreen();
    expect(screen.queryByText('Ahead of pace')).toBeNull();
    expect(screen.queryByText('On pace')).toBeNull();
    expect(screen.queryByTestId('limit-marker', { includeHiddenElements: true })).toBeNull();
  });

  it('before day 5 an over limit still says by how much', async () => {
    const w = await world(DAY_3);
    const c = await limited(w, 0, 1000, 1500);
    await renderReport(w.services);
    expect(await bar(`${c.name}, ₹1,500 of ₹1,000, 150 per cent, ₹500 over`)).toBeOnTheScreen();
    expect(screen.getByText('₹500 over your ₹1,000 limit')).toBeOnTheScreen();
  });

  it('T-44: on day 16 each label follows its row, with the intro, the section and the on-track note', async () => {
    const w = await world(DAY_16);
    const ahead = await limited(w, 0, 3100, 2500);
    const on = await limited(w, 1, 5000, 1000);
    const over = await limited(w, 2, 1000, 1500);
    await renderReport(w.services);
    expect(await bar(`${ahead.name}, ₹2,500 of ₹3,100, 81 per cent, Ahead of pace`)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `${on.name}, ₹1,000 of ₹5,000, 20 per cent, On pace` })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `${over.name}, ₹1,500 of ₹1,000, 150 per cent, ₹500 over` })).toBeOnTheScreen();
    expect(screen.getByText('₹4,000 left of ₹5,000')).toBeOnTheScreen();
    expect(screen.getByText(INTRO)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'This month' })).toBeOnTheScreen();
    expect(screen.getByText('1 of 3 limits on track')).toBeOnTheScreen();
    // The positive control of the day-3 "no marker" check.
    expect(screen.getAllByTestId('limit-marker', { includeHiddenElements: true })).toHaveLength(3);
    expect(screen.queryByText('Behind pace')).toBeNull();
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('one limit: the note is singular', async () => {
    const w = await world(DAY_16);
    await limited(w, 0, 5000, 0);
    await renderReport(w.services);
    expect(await screen.findByText('1 of 1 limit on track')).toBeOnTheScreen();
  });

  it('a bar opens its category for the month shown, and "Change limits" opens Limits', async () => {
    const w = await world(DAY_16);
    const c = await limited(w, 0, 5000, 1000);
    const { navigation } = await renderReport(w.services);
    await fireEvent.press(await bar(`${c.name}, ₹1,000 of ₹5,000, 20 per cent, On pace`));
    expect(navigation.navigate).toHaveBeenCalledWith('CategoryReport', { month: { month: '2026-08' }, categoryId: c.id });
    await fireEvent.press(screen.getByRole('button', { name: 'Change limits' }));
    expect(navigation.navigate).toHaveBeenCalledWith('Limits');
  });

  it('no limits: the invitation, and "Set a limit" opens Limits', async () => {
    const w = await world(DAY_16);
    const { navigation } = await renderReport(w.services);
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    expect(screen.getByText(INTRO)).toBeOnTheScreen();
    expect(screen.queryByText(/on track/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change limits' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Set a limit' }));
    expect(navigation.navigate).toHaveBeenCalledWith('Limits');
  });

  it('a write while the report is focused updates it', async () => {
    const w = await world(DAY_16);
    const { app } = await renderReport(w.services);
    await screen.findByText(EMPTY);
    await act(async () => {
      unwrap(await app().limits.set(w.categories[0]!.id, paise(500000)));
    });
    expect(await screen.findByText('1 of 1 limit on track')).toBeOnTheScreen();
  });

  it.each([
    ['an unstable read', new ReportReadUnstableError()],
    ['any other failure', new TypeError('boom')],
  ])('%s shows the error state, and Retry reads again', async (_name, failure) => {
    const w = await world(DAY_16);
    const report = await w.services.reports.limits('this');
    const limits = jest.fn<Promise<LimitsReport>, []>().mockRejectedValueOnce(failure).mockResolvedValue(report);
    await renderReport({ ...w.services, reports: { ...w.services.reports, limits } });
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(/boom|report_read_unstable/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(EMPTY)).toBeOnTheScreen();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('a failed reload drops the stale figures', async () => {
    const w = await world(DAY_16);
    const c = await limited(w, 0, 5000, 1000);
    const report = await w.services.reports.limits('this');
    const limits = jest.fn<Promise<LimitsReport>, []>().mockResolvedValueOnce(report).mockRejectedValue(new Error('gone'));
    const { app } = await renderReport({ ...w.services, reports: { ...w.services.reports, limits } });
    await bar(`${c.name}, ₹1,000 of ₹5,000, 20 per cent, On pace`);
    await act(async () => {
      await spend(app(), w.account, c.id, '2026-08-16', 1);
    });
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.queryByText('₹4,000 left of ₹5,000')).toBeNull();
    expect(screen.queryByText('1 of 1 limit on track')).toBeNull();
  });

  it('shows a Loading state only when the read takes longer than 300 ms', async () => {
    const w = await world(DAY_16);
    const limits = jest.fn<Promise<LimitsReport>, []>(() => new Promise<LimitsReport>(() => {}));
    await renderReport({ ...w.services, reports: { ...w.services.reports, limits } });
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(await screen.findByLabelText('Loading')).toBeOnTheScreen();
  });
});
