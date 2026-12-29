import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { ComponentType, ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices, type PortabilityServices } from '../../application/createServices';
import type { RecoveryService } from '../../application/recoveryService';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { storageError } from '../../domain/errors';
import { paise } from '../../domain/money';
import type { ImportPreview } from '../../domain/portability/types';
import type { DrillQuery } from '../../domain/reports';
import { err, ok, type Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import { buildD02Bills } from '../../testfixtures/d02bills';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { ToastHost } from '../components/ToastHost';
import { RootNavigator } from '../navigation/RootNavigator';
import type { RootTabParamList } from '../navigation/routes';
import { AddSheetHost } from '../screens/add/AddSheetHost';
import { BackupSheet } from '../screens/data/BackupSheet';
import { EraseSheet } from '../screens/data/EraseSheet';
import { ExportSheet } from '../screens/data/ExportSheet';
import { ImportScreen } from '../screens/data/ImportScreen';
import { RestoreSheet } from '../screens/data/RestoreSheet';
import { YourDataScreen } from '../screens/data/YourDataScreen';
import { HomeScreen } from '../screens/home/HomeScreen';
import { BillScreen } from '../screens/plan/BillScreen';
import { CommitmentEditorScreen } from '../screens/plan/CommitmentEditorScreen';
import { CommitmentsScreen } from '../screens/plan/CommitmentsScreen';
import { LimitsScreen } from '../screens/plan/LimitsScreen';
import { PlanScreen } from '../screens/plan/PlanScreen';
import { NewerVersionScreen } from '../screens/recovery/NewerVersionScreen';
import { RecoveryScreen } from '../screens/recovery/RecoveryScreen';
import { CategoryReportScreen } from '../screens/reports/CategoryReportScreen';
import { DrillListScreen } from '../screens/reports/DrillListScreen';
import { LimitsReportScreen } from '../screens/reports/LimitsReportScreen';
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
 * The screen-state sweep over every Phase 4, 5 and 7 screen and sheet (Phase 4 Task 25, Phase 5 Task 27, Phase 7 Task 30;
 * doc 25 §7, brief §6).
 * T-70: non-blank on an empty database. Then Loading (nothing before 300 ms, then a skeleton), Error (message and
 * Retry) and Complete on D-02, or on D-02B for a Phase 5 screen. T-72: Back from each drill returns to the screen that
 * opened it.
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

/** The route params need ids and a drill query, all read from the services under test. */
interface Facts {
  categoryId: string;
  query: DrillQuery;
  /** The first bill, or '' where there is none. */
  billId: string;
}

async function factsOf(services: AppServices): Promise<Facts> {
  const categories = await services.categories.list({ kind: 'out' });
  const overview = await services.reports.overview('this');
  const bills = await services.commitments.list();
  return {
    categoryId: categories.find((c) => c.name === 'Food & Groceries')!.id,
    query: overview.spent.drillQuery!,
    billId: bills.find((b) => b.commitment.name === 'Rent')?.commitment.id ?? '',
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

/** D-02 with four bills and two limits. */
async function d02bWorld(): Promise<AppServices> {
  const { services, db } = await loadDataset(buildD02Bills());
  opened.push(db);
  return services;
}

/** D-02 with a backup made before, so Your data has a date to show. */
async function d02BackedUpWorld(): Promise<AppServices> {
  const { services, db } = await loadDataset(buildD02());
  opened.push(db);
  await db.run("UPDATE preferences SET last_backup_at = '2026-08-01T10:00:00+05:30'");
  return services;
}

/** An empty database but for one bank account and one bill: the least a bill screen needs. */
async function oneBill(services: AppServices): Promise<void> {
  const bank = unwrap(await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(5000000) }));
  const category = (await services.categories.list({ kind: 'out' }))[0]!.id;
  unwrap(
    await services.commitments.create({
      name: 'Rent',
      kind: 'out',
      categoryId: category,
      accountId: bank,
      expected: paise(1800000),
      cadence: 'monthly',
      nextDue: '2026-08-20',
    }),
  );
}

type Mode = 'real' | 'hang' | 'fail';
/** The services a screen reads from. */
const READ_SERVICES = [
  'accounts',
  'categories',
  'commitments',
  'limits',
  'payees',
  'plan',
  'preferences',
  'reports',
  'transactionQuery',
] as const;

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
  /** What the "empty" database needs before the screen can open at all. */
  seed?: (services: AppServices) => Promise<void>;
  /** The full dataset; D-02 where absent. */
  world?: () => Promise<AppServices>;
}

const n = () => nav() as never;
const text = (value: string | RegExp) => () => screen.findByText(value);
const button = (name: string | RegExp) => () => screen.findByRole('button', { name });
const NO_BILLS = 'Add your regular bills so I can tell you what’s coming.';
const NO_LIMITS = 'Set a limit on a category you’d like to watch.';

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
  {
    name: 'Plan',
    element: () => <PlanScreen navigation={n()} />,
    empty: text(NO_BILLS),
    complete: button(/View, add or edit what repeats regularly$/),
    error: FAILED,
    world: d02bWorld,
  },
  {
    name: 'Regular bills',
    element: () => <CommitmentsScreen navigation={n()} />,
    empty: text(NO_BILLS),
    complete: button(/^Rent, /),
    error: FAILED,
    world: d02bWorld,
  },
  {
    name: 'Bill',
    element: (f) => <BillScreen navigation={n()} route={{ params: { commitmentId: f.billId } }} />,
    empty: text('No payments matched yet.'),
    complete: button('Record this payment now'),
    error: FAILED,
    seed: oneBill,
    world: d02bWorld,
  },
  {
    name: 'New regular bill',
    element: () => (
      <CommitmentEditorScreen navigation={n()} route={{ key: 'CommitmentEditor', name: 'CommitmentEditor', params: undefined }} />
    ),
    empty: button('Name it, pick a category, an amount and a date'),
    complete: button('Name it, pick a category, an amount and a date'),
    error: FAILED,
    world: d02bWorld,
  },
  {
    name: 'Edit bill',
    element: (f) => (
      <CommitmentEditorScreen
        navigation={n()}
        route={{ key: 'CommitmentEditor', name: 'CommitmentEditor', params: { commitmentId: f.billId } }}
      />
    ),
    empty: button('Save'),
    complete: button('Save'),
    error: FAILED,
    seed: oneBill,
    world: d02bWorld,
  },
  {
    name: 'Spending limits',
    element: () => <LimitsScreen navigation={n()} />,
    empty: text(NO_LIMITS),
    complete: button(/^Eating Out, /),
    error: FAILED,
    world: d02bWorld,
  },
  {
    name: 'Limits report',
    element: () => <LimitsReportScreen navigation={n()} />,
    empty: text(NO_LIMITS),
    complete: button(/^Eating Out, /),
    error: FAILED,
    world: d02bWorld,
  },
  {
    name: 'Your data',
    element: () => <YourDataScreen navigation={n()} route={{ key: 'YourData', name: 'YourData' }} />,
    empty: text(/^Last one: never/),
    complete: text(/^Last one: \d/),
    error: FAILED,
    world: d02BackedUpWorld,
  },
];
const READERS = CASES.filter((c) => c.error !== undefined);

const mount = (services: AppServices, element: ReactElement) =>
  render(
    <ThemeProvider>
      <ServicesProvider services={services} reload={() => {}}>
        <ToastHost>
          <AddSheetHost>{element}</AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );

describe('T-70: every Phase 4, 5 and 7 screen on an empty database is not blank', () => {
  it.each(CASES)('$name', async (c) => {
    const services = await emptyWorld();
    await c.seed?.(services);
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
    await c.seed?.(real);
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
    const real = await (c.world ?? d02World)();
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

/*
 * Phase 7 sheets, Import, Recovery and Newer version (brief §6). Your data reads stored data, so it is in CASES above.
 * These read nothing when they open, so, as for the other such screens, there is no 300 ms skeleton: Loading is the
 * progress line of a running action and Error is its inline refusal. A state with no row here does not apply:
 * Empty and Partial for Backup and Erase (they show no records); Partial for Restore (a file is taken whole or refused);
 * first use, Empty and Loading of the read kind for Recovery (only a damaged database opens it) and every state but
 * Complete for Newer version (it has one message).
 */

/** How the action under a screen answers. */
type Answer = 'ok' | 'hang' | 'fail';

const answered = <T,>(how: Answer, value: T): Promise<Result<T>> =>
  how === 'hang' ? new Promise(() => {}) : Promise.resolve(how === 'fail' ? err(storageError('write_failed')) : ok(value));

const REFUSED = storageError('write_failed').message;
const DETAILS = { createdAt: '2026-08-01T10:00:00+05:30', transactions: 3, schemaVersion: 1, checksum: 'sum' };
const PICKED = { uri: 'picked/file', name: 'file.json' };
const FIVE = Array.from({ length: 5 }, (_, i) => ({ uri: `out/${i}.csv`, name: `${i}.csv` }));
const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  token: 't',
  read: 3,
  added: 3,
  skipped: 0,
  invalid: [],
  warnings: [],
  digest: 'd',
  ...over,
});

interface Fake {
  portability: PortabilityServices;
  recovery: RecoveryService;
}

interface FakeOptions {
  /** How the write or the check answers. */
  how?: Answer;
  preview?: ImportPreview;
  rows?: number;
  unreadTables?: string[];
}

function fake({ how = 'ok', preview: read = preview(), rows = 3, unreadTables = [] }: FakeOptions = {}): Fake {
  return {
    portability: {
      backup: {
        backup: () => answered(how, { file: { uri: 'out/b', name: 'backup.json' } }),
        inspect: () => answered(how, DETAILS),
        restore: () => answered(how, undefined),
      },
      csv: {
        pickFiles: async () => ok([PICKED]),
        exportCsv: () => answered(how, { files: FIVE, rows }),
        validate: () => answered(how, read),
        importCsv: () => answered(how, { read: 3, added: 3, skipped: 0 }),
        discard: () => {},
      },
      erase: { erase: () => answered(how, undefined) },
    } as unknown as PortabilityServices,
    recovery: {
      pickFolder: async () => ok({ uri: 'out' }),
      pickBackup: async () => ok(PICKED),
      inspect: () => answered(how, DETAILS),
      salvageCsv: () => answered(how, { files: unreadTables.length === 0 ? FIVE : FIVE.slice(1), unreadTables, skippedRows: 0 }),
      canRestore: async () => true,
      restoreFromBackup: () => answered(how, undefined),
      reset: () => answered(how, undefined),
    } as unknown as RecoveryService,
  };
}

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const shows = async (value: string | RegExp) => expect(await screen.findByText(value)).toBeOnTheScreen();
const heading = async (name: string | RegExp) => expect(await screen.findByRole('header', { name })).toBeOnTheScreen();

/** A sheet or screen over an empty install, or over `world`, with a stand-in for the files. */
async function over(element: ReactElement, fakes: Fake = fake(), world: () => Promise<AppServices> = emptyWorld) {
  await mount({ ...(await world()), ...fakes }, element);
}

const Stack = createNativeStackNavigator<{ ImportReview: undefined }>();

async function importScreen(options?: FakeOptions, world: () => Promise<AppServices> = emptyWorld) {
  await over(
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="ImportReview" component={ImportScreen as unknown as ComponentType} />
      </Stack.Navigator>
    </NavigationContainer>,
    fake(options),
    world,
  );
}

const close = () => {};
const backupSheet = <BackupSheet visible onClose={close} />;
const restoreSheet = <RestoreSheet visible onClose={close} />;
const exportSheet = <ExportSheet visible onClose={close} />;
const eraseSheet = (toast: jest.Mock = jest.fn()) => (
  <EraseSheet visible onClose={close} BackupSheet={() => null} toastAfterReload={toast} />
);
const erase = async () => {
  await press('Continue without a backup');
  await fireEvent.changeText(screen.getByLabelText('Type "erase everything" to confirm'), 'erase everything');
  await press('Erase everything');
};

async function recoveryScreen(options?: FakeOptions) {
  await render(
    <ThemeProvider>
      <RecoveryScreen recovery={fake(options).recovery} checks={['integrity_check']} clock={testClock(ANCHOR_TIMESTAMP)} onReload={close} />
    </ThemeProvider>,
  );
}
const recoveryRestore = async () => {
  await press('Choose a file, restore from backup');
  await press('Choose a file');
};
const startAgain = async () => {
  await press('Erase and start again');
  await fireEvent.changeText(screen.getByLabelText('Type "start again" to confirm'), 'start again');
  await fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Erase and start again' }));
};

describe.each<[string, [string, () => Promise<void>][]]>([
  [
    'Backup sheet',
    [
      ['first use', async () => {
        await over(backupSheet);
        await heading('Export a backup file');
        expect(screen.getByRole('button', { name: 'Choose a folder' })).toBeEnabled();
      }],
      ['Loading', async () => {
        await over(backupSheet, fake({ how: 'hang' }));
        await press('Choose a folder');
        await shows('Saving the backup…');
      }],
      ['Error', async () => {
        await over(backupSheet, fake({ how: 'fail' }));
        await press('Choose a folder');
        await shows(REFUSED);
      }],
      ['Complete', async () => {
        await over(backupSheet, fake(), d02World);
        await press('Choose a folder');
        await shows('Backup saved as backup.json');
      }],
    ],
  ],
  [
    'Restore sheet',
    [
      ['first use', async () => {
        await over(restoreSheet);
        await heading('Restore from a backup?');
        expect(screen.getByRole('button', { name: 'Choose a file' })).toBeEnabled();
      }],
      ['Loading', async () => {
        await over(restoreSheet, fake({ how: 'hang' }));
        await press('Choose a file');
        await shows('Checking the file…');
      }],
      ['Error', async () => {
        await over(restoreSheet, fake({ how: 'fail' }));
        await press('Choose a file');
        await shows(REFUSED);
        expect(screen.getByRole('button', { name: 'Choose a different file' })).toBeEnabled();
      }],
      ['Complete', async () => {
        await over(restoreSheet, fake(), d02World);
        await press('Choose a file');
        await waitFor(() => expect(screen.getByRole('button', { name: 'Replace and restore' })).toBeEnabled(), { timeout: 10000 });
        expect(screen.getByLabelText('Transactions, 3')).toBeOnTheScreen();
      }],
    ],
  ],
  [
    'Export sheet',
    [
      ['first use', async () => {
        await over(exportSheet);
        await heading('Export a spreadsheet');
        expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
      }],
      ['Empty', async () => {
        await over(exportSheet, fake({ rows: 0 }));
        await press('Export');
        await shows('Saved five files with 0 transactions.');
      }],
      ['Loading', async () => {
        await over(exportSheet, fake({ how: 'hang' }));
        await press('Export');
        await shows('Exporting…');
      }],
      ['Partial', async () => {
        // Some of the five files may be written before this refusal.
        const fakes = fake();
        fakes.portability.csv.exportCsv = async () => err(storageError('file_write_failed'));
        await over(exportSheet, fakes);
        await press('Export');
        await shows('Some files may already be in the folder.');
      }],
      ['Error', async () => {
        await over(exportSheet, fake({ how: 'fail' }));
        await press('Export');
        await shows(REFUSED);
        expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
      }],
      ['Complete', async () => {
        await over(exportSheet, fake(), d02World);
        await press('Export');
        await shows('Saved five files with 3 transactions.');
      }],
    ],
  ],
  [
    'Import screen',
    [
      ['first use', async () => {
        await importScreen();
        await shows(/^Choose up to five CSV files/);
        expect(screen.getByRole('button', { name: 'Choose files' })).toBeEnabled();
      }],
      ['Empty', async () => {
        await importScreen({ preview: preview({ read: 0, added: 0 }) });
        await press('Choose files');
        await shows('These files hold no rows.');
      }],
      ['Partial', async () => {
        await importScreen({
          preview: preview({ added: 2, invalid: [{ file: 'transactions', row: 4, id: null, reason: 'invalid_text' }] }),
        });
        await press('Choose files');
        await shows('Transactions, row 4');
        expect(screen.getByRole('button', { name: 'Add 2 rows' })).toBeEnabled();
      }],
      ['Loading, reading', async () => {
        await importScreen({ how: 'hang' });
        await press('Choose files');
        await shows('Reading the files…');
      }],
      ['Error', async () => {
        await importScreen({ how: 'fail' });
        await press('Choose files');
        await shows(REFUSED);
        expect(screen.getByRole('button', { name: 'Choose files' })).toBeEnabled();
      }],
      ['Complete', async () => {
        await importScreen({}, d02World);
        await press('Choose files');
        await press('Add 3 rows');
        await heading('Import finished');
      }],
    ],
  ],
  [
    'Erase sheet',
    [
      ['first use', async () => {
        await over(eraseSheet());
        await heading('Back up first');
        expect(screen.getByRole('button', { name: 'Back up now' })).toBeEnabled();
      }],
      ['Loading', async () => {
        await over(eraseSheet(), fake({ how: 'hang' }));
        await erase();
        await shows('Erasing…');
      }],
      ['Error', async () => {
        await over(eraseSheet(), fake({ how: 'fail' }));
        await erase();
        await shows(REFUSED);
        await heading('Erase everything?');
      }],
      ['Complete', async () => {
        const toast = jest.fn();
        await over(eraseSheet(toast), fake(), d02World);
        await erase();
        await waitFor(() => expect(toast).toHaveBeenCalledWith('Everything erased'));
      }],
    ],
  ],
  [
    'Recovery screen',
    [
      ['Partial', async () => {
        await recoveryScreen({ unreadTables: ['payees'] });
        await press('Choose a folder, save what can be read');
        await shows('Could not read: Payees.');
      }],
      ['Complete', async () => {
        await recoveryScreen();
        await heading('Save what can be read');
        await heading('Restore from backup');
        await heading('Erase and start again');
      }],
      ['Loading', async () => {
        await recoveryScreen({ how: 'hang' });
        await press('Choose a folder, save what can be read');
        await shows('Saving what can be read…');
      }],
      ['Error', async () => {
        await recoveryScreen({ how: 'fail' });
        await press('Choose a folder, save what can be read');
        await shows(REFUSED);
      }],
    ],
  ],
  [
    'Recovery restore sheet',
    [
      ['first use', async () => {
        await recoveryScreen();
        await press('Choose a file, restore from backup');
        await heading('Restore from a backup?');
        expect(screen.getByRole('button', { name: 'Choose a file' })).toBeEnabled();
      }],
      ['Loading', async () => {
        await recoveryScreen({ how: 'hang' });
        await recoveryRestore();
        await shows('Checking the file…');
      }],
      ['Error', async () => {
        await recoveryScreen({ how: 'fail' });
        await recoveryRestore();
        await shows(REFUSED);
      }],
      ['Complete', async () => {
        await recoveryScreen();
        await recoveryRestore();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Replace and restore' })).toBeEnabled(), { timeout: 10000 });
      }],
    ],
  ],
  [
    'Start again sheet',
    [
      ['first use', async () => {
        await recoveryScreen();
        await press('Erase and start again');
        await heading('Start again?');
      }],
      ['Loading', async () => {
        await recoveryScreen({ how: 'hang' });
        await startAgain();
        await shows('Starting again…');
      }],
      ['Error', async () => {
        await recoveryScreen({ how: 'fail' });
        await startAgain();
        await shows(REFUSED);
      }],
    ],
  ],
  [
    'Newer version screen',
    [
      ['Complete', async () => {
        await render(
          <ThemeProvider>
            <NewerVersionScreen />
          </ThemeProvider>,
        );
        await heading(storageError('newer_schema').message);
      }],
    ],
  ],
])('T-70, Phase 7: %s', (_surface, states) => {
  it.each(states)('%s', async (_state, run) => {
    await run();
  });
});

describe('T-72: Back returns to the screen that opened the current one', () => {
  async function app(world: () => Promise<AppServices> = d02World, services?: AppServices) {
    services ??= await world();
    const ref = createNavigationContainerRef<RootTabParamList>();
    await render(
      <ThemeProvider>
        <ServicesProvider services={services} reload={() => {}}>
          <RootNavigator navigationRef={ref} />
        </ServicesProvider>
      </ThemeProvider>,
    );
    return ref;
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

  const gone = (name: string) => expect(screen.queryByRole('header', { name })).toBeNull();
  /** A matched payment on a bill screen: the row is titled with its date. */
  const pressMatched = async () => fireEvent.press((await screen.findAllByRole('button', { name: /^\d{1,2} \w{3}.*₹/ }))[0]!);

  it('Plan → Regular bills → Bill → a matched transaction, then Back three times: Plan', async () => {
    const ref = await app(d02bWorld);
    // The Plan screen has its own "Regular bills" section header, so the route name tells the two screens apart.
    const on = (name: string) => waitFor(() => expect(ref.getCurrentRoute()!.name).toBe(name));
    await pressTab('Plan');
    await header('Plan');
    await press(/View, add or edit what repeats regularly$/);
    await on('Commitments');
    await press(/^Rent, /);
    await header('Bill');
    await pressMatched();
    await header('Transaction');

    await press('Back');
    await header('Bill');
    await press('Back');
    await on('Commitments');
    await press('Back');
    await on('Plan');
    await header('Plan');
    expect(screen.getByRole('tab', { name: 'Plan' })).toBeSelected();
  });

  it('Reports → Limits → Category, then Back: Limits, not the hub', async () => {
    await app(d02bWorld);
    await pressTab('Reports');
    await press(/^Limits, /);
    await header('Limits');
    await press(/^Eating Out, /);
    await header('Eating Out');

    await press('Back');
    await header('Limits');
    gone('Reports');
    expect(screen.getByRole('tab', { name: 'Reports' })).toBeSelected();
  });

  it('Reports → Limits → Change limits → Regular bills: the button on the Reports stack goes there', async () => {
    await app(d02bWorld);
    await pressTab('Reports');
    await press(/^Limits, /);
    await press('Change limits');
    await header('Spending limits');
    await press('Regular bills');
    await header('Regular bills');

    await press('Back');
    await header('Spending limits');
    expect(screen.getByRole('tab', { name: 'Reports' })).toBeSelected();
  });

  it('Settings → Spending limits, then Back: Settings', async () => {
    await app(d02bWorld);
    await pressTab('Settings');
    await press(/^Spending limits, /);
    await header('Spending limits');

    await press('Back');
    await header('Settings');
    gone('Spending limits');
    expect(screen.getByRole('tab', { name: 'Settings' })).toBeSelected();
  });

  it('L5: Onboarding (on the Settings stack) → "Add a bill" → the bill form, then Back: Onboarding', async () => {
    await app(d02bWorld);
    await pressTab('Settings');
    await press(/^Getting started, /);
    await header('Getting started');
    await press('Next — what repeats');
    await press('Add a bill');
    await header('New regular bill');

    await press('Back');
    await header('Getting started');
    expect(screen.getByRole('button', { name: 'Add a bill' })).toBeOnTheScreen();
    gone('New regular bill');
  });

  // TransactionDetail is on all five stacks, so its "Bill" row and the bill's "Edit details" work on each.
  it.each([
    ['Home', 'HomeTab'],
    ['Transactions', 'TransactionsTab'],
    ['Reports', 'ReportsTab'],
    ['Plan', 'PlanTab'],
    ['Settings', 'SettingsTab'],
  ] as const)('%s stack: a transaction → its Bill row → the bill → Edit details, then Back twice', async (label, stack) => {
    const services = await d02bWorld();
    const rent = (await services.commitments.list()).find((b) => b.commitment.name === 'Rent')!;
    const paid = (await services.commitments.detail(rent.commitment.id))!.matched[0]!.transactionId!;
    const ref = await app(d02bWorld, services);
    await act(async () => ref.navigate(stack, { screen: 'TransactionDetail', params: { id: paid }, initial: false }));
    await press(/^Bill, Rent /);
    await header('Bill');
    await press('Edit details');
    await header('Edit bill');

    await press('Back');
    await header('Bill');
    await press('Back');
    await header('Transaction');
    expect(screen.getByRole('tab', { name: label })).toBeSelected();
  });

  /* Phase 7 (brief §4). The newer-version screen and the recovery screen are roots: there is nothing to go back to. */
  async function yourData() {
    await app(d02World, { ...(await d02World()), ...fake() });
    await pressTab('Settings');
    await press(/^Your data, /);
    await header('Your data');
  }
  const inSheet = () => within(screen.getByTestId('sheet'));
  const closers = {
    'its Close button': async () => fireEvent.press(inSheet().getByRole('button', { name: 'Close' })),
    'Android back': async () => fireEvent(screen.getByTestId('sheet-modal'), 'requestClose'),
  };
  const WAYS = Object.keys(closers) as (keyof typeof closers)[];

  it('Settings → Your data, then Back: Settings', async () => {
    await yourData();
    await press('Back');
    await header('Settings');
    gone('Your data');
    expect(screen.getByRole('tab', { name: 'Settings' })).toBeSelected();
  });

  it('Your data → Import, then Back: Your data', async () => {
    await yourData();
    await press(/^Import a spreadsheet/);
    await header('Import a spreadsheet');
    await press('Back');
    await header('Your data');
    gone('Import a spreadsheet');
    expect(screen.getByRole('tab', { name: 'Settings' })).toBeSelected();
  });

  describe.each([
    ['Backup', /^Export a backup file/, 'Export a backup file'],
    ['Export', /^Export a spreadsheet/, 'Export a spreadsheet'],
    ['Restore', /^Restore from backup/, 'Restore from a backup?'],
    ['Erase', /^Erase everything/, 'Back up first'],
  ])('%s sheet', (_name, row, title) => {
    it.each(WAYS)('%s returns to Your data', async (way) => {
      await yourData();
      await press(row);
      await header(title);
      await closers[way]();
      expect(screen.queryByTestId('sheet')).toBeNull();
      await header('Your data');
      expect(screen.getByRole('tab', { name: 'Settings' })).toBeSelected();
    });
  });

  it.each(WAYS)('Erase → "Back up now", then %s: the erase prompt, not Your data', async (way) => {
    await yourData();
    await press(/^Erase everything/);
    await press('Back up now');
    await header('Export a backup file');
    await closers[way]();
    await header('Back up first');
  });

  it.each(WAYS)('Export → the "From" date sheet, then %s: the export sheet', async (way) => {
    await yourData();
    await press(/^Export a spreadsheet/);
    await fireEvent.press(await screen.findByRole('radio', { name: 'A period' }));
    await press('From, not chosen');
    await header('From');
    await closers[way]();
    await header('Export a spreadsheet');
    expect(screen.getByRole('button', { name: 'From, not chosen' })).toBeOnTheScreen();
  });

  describe.each([
    ['Restore', 'Choose a file, restore from backup', 'Restore from a backup?'],
    ['Start again', 'Erase and start again', 'Start again?'],
  ])('Recovery %s sheet', (_name, opener, title) => {
    it.each(WAYS)('%s returns to the recovery screen', async (way) => {
      await recoveryScreen();
      await press(opener);
      await header(title);
      await closers[way]();
      expect(screen.queryByTestId('sheet')).toBeNull();
      await header('Save what can be read');
    });
  });
});
