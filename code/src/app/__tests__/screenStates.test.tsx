import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createNavigationContainerRef } from '@react-navigation/native';
import type { ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../application/createServices';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import type { DrillQuery } from '../../domain/reports';
import type { Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { ToastHost } from '../components/ToastHost';
import { RootNavigator } from '../navigation/RootNavigator';
import type { RootTabParamList } from '../navigation/routes';
import { AddSheetHost } from '../screens/add/AddSheetHost';
import { HomeScreen } from '../screens/home/HomeScreen';
import { CategoryReportScreen } from '../screens/reports/CategoryReportScreen';
import { DrillListScreen } from '../screens/reports/DrillListScreen';
import { OverviewScreen } from '../screens/reports/OverviewScreen';
import { ReportsHubScreen } from '../screens/reports/ReportsHubScreen';
import { SplitScreen } from '../screens/reports/SplitScreen';
import { WhereItGoesScreen } from '../screens/reports/WhereItGoesScreen';
import { AboutScreen } from '../screens/settings/AboutScreen';
import { CategoriesScreen } from '../screens/settings/CategoriesScreen';
import { CategoryEditorScreen } from '../screens/settings/CategoryEditorScreen';
import { LimitationsScreen } from '../screens/settings/LimitationsScreen';
import { ServicesProvider } from '../ServicesContext';
import { ThemeProvider } from '../theme/ThemeProvider';
import { SKELETON_DELAY_MS } from '../viewmodels/screenState';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.setTimeout(120000);

/**
 * The screen-state sweep over every Phase 4 screen (Phase 4 Task 25; doc 25 §7, brief §6). T-70: non-blank on an empty
 * database. Then Loading (nothing before 300 ms, then a skeleton), Error (message and Retry) and Complete on D-02.
 * T-72: Back from each drill returns to the screen that opened it.
 */

const FAILED = 'This could not be loaded. Try again.';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

const opened: SqlDatabase[] = [];
beforeEach(() => jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true));
afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  while (opened.length > 0) await opened.pop()!.close();
});

/** The route params need ids and a drill query, both read from the services under test. */
interface Facts {
  categoryId: string;
  query: DrillQuery;
}

async function factsOf(services: AppServices): Promise<Facts> {
  const categories = await services.categories.list({ kind: 'out' });
  const overview = await services.reports.overview('this');
  return {
    categoryId: categories.find((c) => c.name === 'Food & Groceries')!.id,
    query: overview.spent.drillQuery!,
  };
}

async function emptyWorld(): Promise<AppServices> {
  const db = openNodeSqliteDatabase(':memory:');
  opened.push(db);
  return unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('sweep') }));
}

async function d02World(): Promise<AppServices> {
  const { services, db } = await loadDataset(buildD02());
  opened.push(db);
  return services;
}

type Mode = 'real' | 'hang' | 'fail';
/** The services a Phase 4 screen reads from. */
const READ_SERVICES = ['accounts', 'categories', 'payees', 'preferences', 'reports', 'transactionQuery'] as const;

/** The same services, whose every call can be made to stay pending or to reject. */
function switchable(real: AppServices) {
  const state: { mode: Mode } = { mode: 'real' };
  const services: Record<string, unknown> = { ...real };
  for (const name of READ_SERVICES) {
    const target = real[name] as unknown as Record<string, (...args: unknown[]) => unknown>;
    services[name] = Object.fromEntries(
      Object.keys(target).map((method) => [
        method,
        (...args: unknown[]) => {
          if (state.mode === 'hang') return new Promise(() => {});
          if (state.mode === 'fail') return Promise.reject(new Error('sweep-cause'));
          return target[method]!(...args);
        },
      ]),
    );
  }
  return { services: services as unknown as AppServices, state };
}

const nav = () => ({
  navigate: jest.fn(),
  push: jest.fn(),
  goBack: jest.fn(),
  setOptions: jest.fn(),
  setParams: jest.fn(),
  popToTop: jest.fn(),
  isFocused: () => true,
  addListener: () => () => {},
});

interface Case {
  name: string;
  element: (facts: Facts) => ReactElement;
  /** What shows with an empty database (brief §6). */
  empty: () => Promise<unknown>;
  /** What shows over D-02. */
  complete: () => Promise<unknown>;
  /** The Error message; absent for a screen that reads nothing. */
  error?: string;
}

const n = () => nav() as never;
const text = (value: string | RegExp) => () => screen.findByText(value);
const button = (name: string | RegExp) => () => screen.findByRole('button', { name });

const CASES: Case[] = [
  {
    name: 'Home',
    element: () => <HomeScreen navigation={n()} />,
    empty: text('Add an account to see your money.'),
    complete: button(/^Spent this month, ₹/),
    error: 'Home could not be loaded.',
  },
  {
    name: 'Reports hub',
    element: () => <ReportsHubScreen navigation={n()} />,
    empty: text('Reports fill in as you record'),
    complete: button(/^Overview, ₹.* spent so far/),
    error: FAILED,
  },
  {
    name: 'Overview',
    element: () => <OverviewScreen navigation={n()} route={{ params: { month: 'this' } }} />,
    empty: text('Nothing recorded in this period yet'),
    complete: button(/^Food & Groceries, ₹/),
    error: FAILED,
  },
  {
    name: 'Where it goes',
    element: () => <WhereItGoesScreen navigation={n()} route={{ params: { month: 'this' } }} />,
    empty: text('Nothing recorded yet.'),
    complete: button(/^Food & Groceries, ₹/),
    error: FAILED,
  },
  {
    name: 'Split',
    element: () => <SplitScreen navigation={n()} route={{ params: { month: 'this', essential: true } }} />,
    empty: text(/^Nothing in this group in /),
    complete: button(/^Food & Groceries, ₹/),
    error: FAILED,
  },
  {
    name: 'Category report',
    element: (f) => <CategoryReportScreen navigation={n()} route={{ params: { month: 'this', categoryId: f.categoryId } }} />,
    empty: text(/^Nothing recorded under Food & Groceries in /),
    complete: async () => (await screen.findAllByRole('button', { name: /^₹[\d,.]+ spent/ }))[0],
    error: FAILED,
  },
  {
    name: 'Drill list',
    element: (f) => <DrillListScreen navigation={n()} route={{ params: { query: f.query, title: 'Money spent' } }} />,
    empty: text('No transactions in this period yet.'),
    complete: async () => (await screen.findAllByRole('button', { name: /^₹[\d,.]+ spent/ }))[0],
    error: FAILED,
  },
  {
    name: 'About',
    element: () => <AboutScreen navigation={n()} route={{ key: 'About', name: 'About' }} />,
    empty: button('What this cannot do'),
    complete: button('What this cannot do'),
  },
  {
    name: 'Limitations',
    element: () => <LimitationsScreen navigation={n()} route={{ key: 'Limitations', name: 'Limitations' }} />,
    empty: text('One currency'),
    complete: text('One currency'),
    error: FAILED,
  },
  {
    name: 'Categories',
    element: () => <CategoriesScreen navigation={n()} route={{ key: 'Categories', name: 'Categories' }} />,
    empty: text('Food & Groceries'),
    complete: text('Food & Groceries'),
    error: FAILED,
  },
  {
    name: 'Category editor',
    element: (f) => (
      <CategoryEditorScreen
        navigation={n()}
        route={{ key: 'CategoryEditor', name: 'CategoryEditor', params: { categoryId: f.categoryId } }}
      />
    ),
    empty: text('Must-pay by default'),
    complete: text('Must-pay by default'),
    error: FAILED,
  },
];
const READERS = CASES.filter((c) => c.error !== undefined);

const mount = (services: AppServices, element: ReactElement) =>
  render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <AddSheetHost>{element}</AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );

describe('T-70: every Phase 4 screen on an empty database is not blank', () => {
  it.each(CASES)('$name', async (c) => {
    const services = await emptyWorld();
    await mount(services, c.element(await factsOf(services)));
    expect(await c.empty()).toBeOnTheScreen();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('New category (it reads nothing before it shows)', async () => {
    const services = await emptyWorld();
    await mount(
      services,
      <CategoryEditorScreen navigation={n()} route={{ key: 'CategoryEditor', name: 'CategoryEditor', params: undefined }} />,
    );
    expect(screen.getByRole('button', { name: 'Pick a name first' })).toBeOnTheScreen();
  });
});

describe('Loading: nothing before 300 ms, then a skeleton labelled "Loading"', () => {
  it.each(READERS)('$name', async (c) => {
    const real = await emptyWorld();
    const facts = await factsOf(real);
    const { services, state } = switchable(real);
    state.mode = 'hang';
    jest.useFakeTimers();
    await mount(services, c.element(facts));
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryAllByText(/\S/)).toHaveLength(0);
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });
});

describe('Error then Complete: the message with Retry, and Retry shows the figures', () => {
  it.each(READERS)('$name', async (c) => {
    const real = await d02World();
    const facts = await factsOf(real);
    const { services, state } = switchable(real);
    state.mode = 'fail';
    await mount(services, c.element(facts));
    expect(await screen.findByText(c.error!)).toBeOnTheScreen();
    expect(screen.queryByText(/sweep-cause/)).toBeNull();

    state.mode = 'real';
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await c.complete()).toBeOnTheScreen();
    expect(screen.queryByText(c.error!)).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('Complete over D-02, for a screen that reads nothing', () => {
  it.each(CASES.filter((c) => c.error === undefined))('$name', async (c) => {
    const services = await d02World();
    await mount(services, c.element(await factsOf(services)));
    expect(await c.complete()).toBeOnTheScreen();
  });
});

describe('T-72: Back returns to the screen that opened the current one', () => {
  async function app() {
    const services = await d02World();
    const ref = createNavigationContainerRef<RootTabParamList>();
    await render(
      <ThemeProvider>
        <ServicesProvider services={services}>
          <RootNavigator navigationRef={ref} />
        </ServicesProvider>
      </ThemeProvider>,
    );
  }
  const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
  const pressTab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
  const header = async (name: string) => expect(await screen.findByRole('header', { name })).toBeOnTheScreen();
  const firstRow = async () =>
    fireEvent.press((await screen.findAllByRole('button', { name: /^₹[\d,.]+ spent/ }))[0]!);

  it('Home → Overview → Category → transaction, then Back three times: Category, Overview, Home', async () => {
    await app();
    await press(/^Spent this month, ₹/);
    await header('Overview');
    await press(/^Food & Groceries, ₹/);
    await header('Food & Groceries');
    await firstRow();
    await header('Transaction');

    await press('Back');
    await header('Food & Groceries');
    await press('Back');
    await header('Overview');
    await press('Back');
    expect(await screen.findByRole('button', { name: /^Spent this month, ₹/ })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Overview' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
  });

  it('Reports → Overview → drill list, then Back: Overview, not the hub', async () => {
    await app();
    await pressTab('Reports');
    await press(/^Overview, ₹/);
    await header('Overview');
    await press(/^Money spent, ₹/);
    await header('Money spent');

    await press('Back');
    await header('Overview');
    expect(screen.queryByRole('header', { name: 'Reports' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Reports' })).toBeSelected();
  });

  it('Settings → Categories → category → Spent → transaction, then Back twice to the category', async () => {
    await app();
    await pressTab('Settings');
    await press(/^Categories, /);
    await press(/^Food & Groceries, /);
    await header('Food & Groceries');
    await press(/^Spent, ₹/);
    expect(await screen.findByTestId('category-hero')).toBeOnTheScreen();
    await firstRow();
    await header('Transaction');

    await press('Back');
    expect(await screen.findByTestId('category-hero')).toBeOnTheScreen();
    await press('Back');
    expect(await screen.findByText('Must-pay by default')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Settings' })).toBeSelected();
  });
});
