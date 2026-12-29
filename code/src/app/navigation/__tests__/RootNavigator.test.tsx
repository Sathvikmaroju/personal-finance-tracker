/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createNavigationContainerRef } from '@react-navigation/native';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { AppServices } from '../../../application/createServices';
import { ServicesProvider } from '../../ServicesContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { StyleSheet } from 'react-native';
import { RootNavigator } from '../RootNavigator';
import type { RootTabParamList } from '../routes';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// The Home screen is tested in its own suite; it needs real services.
jest.mock('../../screens/home/HomeScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { HomeScreen: () => <MockText>Home screen</MockText> };
});

// The built screens are tested in their own suites; here only their route registration is under test.
jest.mock('../../screens/accounts/AccountsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { AccountsScreen: () => <MockText>Accounts screen</MockText> };
});
jest.mock('../../screens/settings/CategoriesScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { CategoriesScreen: () => <MockText>Categories screen</MockText> };
});
jest.mock('../../screens/settings/CategoryEditorScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { CategoryEditorScreen: () => <MockText>Category editor screen</MockText> };
});

jest.mock('../../screens/accounts/AccountEditorScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { AccountEditorScreen: () => <MockText>Account editor screen</MockText> };
});
jest.mock('../../screens/settings/AccountSetupScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { AccountSetupScreen: () => <MockText>Account set-up screen</MockText> };
});

jest.mock('../../screens/transactions/TransactionsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { TransactionsScreen: () => <MockText>Transactions list screen</MockText> };
});

jest.mock('../../screens/accounts/OutsideScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { OutsideScreen: () => <MockText>Outside screen</MockText> };
});

jest.mock('../../screens/accounts/AccountDetailScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { AccountDetailScreen: () => <MockText>Account detail screen</MockText> };
});

jest.mock('../../screens/transactions/TransactionDetailScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { TransactionDetailScreen: () => <MockText>Transaction detail screen</MockText> };
});

jest.mock('../../screens/settings/SettingsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { SettingsScreen: () => <MockText>Settings screen</MockText> };
});

jest.mock('../../screens/onboarding/OnboardingScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { OnboardingScreen: () => <MockText>Onboarding screen</MockText> };
});

jest.mock('../../screens/reports/ReportsHubScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { ReportsHubScreen: () => <MockText>Reports hub screen</MockText> };
});
jest.mock('../../screens/reports/OverviewScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { OverviewScreen: () => <MockText>Overview screen</MockText> };
});
jest.mock('../../screens/reports/WhereItGoesScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { WhereItGoesScreen: () => <MockText>Where it goes screen</MockText> };
});
jest.mock('../../screens/reports/SplitScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { SplitScreen: () => <MockText>Split screen</MockText> };
});
jest.mock('../../screens/reports/CategoryReportScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { CategoryReportScreen: () => <MockText>Category report screen</MockText> };
});
jest.mock('../../screens/reports/DrillListScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { DrillListScreen: () => <MockText>Drill list screen</MockText> };
});
jest.mock('../../screens/settings/AboutScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { AboutScreen: () => <MockText>About screen</MockText> };
});
jest.mock('../../screens/settings/LimitationsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { LimitationsScreen: () => <MockText>Limitations screen</MockText> };
});

jest.mock('../../screens/data/YourDataScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { YourDataScreen: () => <MockText>Your data screen</MockText> };
});
jest.mock('../../screens/data/ImportScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { ImportScreen: () => <MockText>Import screen</MockText> };
});

jest.mock('../../screens/plan/PlanScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { PlanScreen: () => <MockText>Plan screen</MockText> };
});
jest.mock('../../screens/plan/CommitmentsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { CommitmentsScreen: () => <MockText>Bills list screen</MockText> };
});
jest.mock('../../screens/plan/CommitmentEditorScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { CommitmentEditorScreen: () => <MockText>Bill form screen</MockText> };
});
jest.mock('../../screens/plan/BillScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { BillScreen: () => <MockText>Bill screen</MockText> };
});
jest.mock('../../screens/plan/LimitsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { LimitsScreen: () => <MockText>Limits list screen</MockText> };
});
jest.mock('../../screens/reports/LimitsReportScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { LimitsReportScreen: () => <MockText>Limits report screen</MockText> };
});

// Records the props the app gives the container, to prove it passes no `linking`.
const mockContainerProps: Record<string, unknown>[] = [];
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { forwardRef, createElement } = jest.requireActual('react');
  const Wrapped = actual.NavigationContainer;
  const Recording = forwardRef((props: Record<string, unknown>, ref: unknown) => {
    mockContainerProps.push(props);
    return createElement(Wrapped, { ...props, ref });
  });
  return { ...actual, NavigationContainer: Recording };
});

const services = {} as AppServices;
const ref = createNavigationContainerRef<RootTabParamList>();

async function renderApp() {
  return render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <RootNavigator navigationRef={ref} />
      </ServicesProvider>
    </ThemeProvider>,
  );
}

const tab = (name: string) => screen.getByRole('tab', { name });

describe('RootNavigator', () => {
  beforeEach(() => {
    mockContainerProps.length = 0;
  });

  it('shows exactly five tabs, Home, Transactions, Reports, Plan and Settings, in a tab list (C-01, BD-35)', async () => {
    await renderApp();
    // A tab list is a group, not one accessible element, so it is found by its label.
    expect(screen.getByLabelText('Sections').props.accessibilityRole).toBe('tablist');
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Home', 'Transactions', 'Reports', 'Plan', 'Settings']);
  });

  it('moves the add button up with the measured tab bar height (brief §2.3, FX-25)', async () => {
    await renderApp();
    const fabBottom = () => (StyleSheet.flatten(screen.getByRole('button', { name: 'Add a transaction' }).props.style) as { bottom: number }).bottom;
    expect(fabBottom()).toBe(66 + 8);
    // At 200 % text the tab labels wrap and the bar grows to 120 dp.
    await fireEvent(screen.getByLabelText('Sections'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 120 } } });
    expect(fabBottom()).toBe(120 + 8);
  });

  it('starts on Home with the Home screen (Task 39) and no header', async () => {
    await renderApp();
    expect(tab('Home')).toBeSelected();
    expect(tab('Transactions')).not.toBeSelected();
    expect(screen.getByText('Home screen')).toBeOnTheScreen();
    expect(screen.queryByRole('header')).toBeNull();
  });

  it('selects a tab when it is pressed and shows that stack with its own header title', async () => {
    await renderApp();
    await fireEvent.press(tab('Transactions'));
    expect(tab('Transactions')).toBeSelected();
    expect(tab('Home')).not.toBeSelected();
    expect(screen.getByRole('header', { name: 'Transactions' })).toBeOnTheScreen();

    await fireEvent.press(tab('Settings'));
    expect(tab('Settings')).toBeSelected();
    expect(screen.getByRole('header', { name: 'Settings' })).toBeOnTheScreen();
  });

  it('keeps a screen pushed on Home when the user switches to Settings and back', async () => {
    await renderApp();
    await act(async () => ref.navigate('HomeTab', { screen: 'Accounts' }));
    expect(await screen.findByRole('header', { name: 'Accounts' })).toBeOnTheScreen();

    await fireEvent.press(tab('Settings'));
    expect(screen.getByRole('header', { name: 'Settings' })).toBeOnTheScreen();
    await fireEvent.press(tab('Home'));

    expect(screen.getByRole('header', { name: 'Accounts' })).toBeOnTheScreen();
    expect(screen.queryByText('Home screen')).toBeNull();
  });

  it('gives each tab its own back stack: Back from a pushed screen returns to that stack root', async () => {
    await renderApp();
    await act(async () => ref.navigate('SettingsTab', { screen: 'Categories', initial: false }));
    expect(await screen.findByRole('header', { name: 'Categories' })).toBeOnTheScreen();

    await fireEvent.press(tab('Home'));
    expect(screen.getByText('Home screen')).toBeOnTheScreen();

    await fireEvent.press(tab('Settings'));
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByRole('header', { name: 'Settings' })).toBeOnTheScreen());
  });

  it('first re-tap of the active tab keeps its stack; a second re-tap within 1.5 s resets it (PC-2)', async () => {
    await renderApp();
    await act(async () => ref.navigate('HomeTab', { screen: 'Accounts' }));
    expect(await screen.findByRole('header', { name: 'Accounts' })).toBeOnTheScreen();

    await fireEvent.press(tab('Home'));
    // The default stack behaviour pops on the next frame, so wait past it before asserting the stack stayed.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.getByRole('header', { name: 'Accounts' })).toBeOnTheScreen();

    await fireEvent.press(tab('Home'));
    await waitFor(() => expect(screen.getByText('Home screen')).toBeOnTheScreen());
    expect(screen.queryByRole('header', { name: 'Accounts' })).toBeNull();
  });

  it('routes Accounts, Categories and CategoryEditor to their built screens (Tasks 27, 28)', async () => {
    await renderApp();
    await act(async () => ref.navigate('HomeTab', { screen: 'Accounts' }));
    expect(await screen.findByText('Accounts screen')).toBeOnTheScreen();
    await act(async () => ref.navigate('SettingsTab', { screen: 'Categories', initial: false }));
    expect(await screen.findByText('Categories screen')).toBeOnTheScreen();
    await act(async () => ref.navigate('SettingsTab', { screen: 'CategoryEditor', params: {}, initial: false }));
    expect(await screen.findByText('Category editor screen')).toBeOnTheScreen();
  });

  it('routes Outside to its screen with the header "Somewhere else" (Phase 3 T25)', async () => {
    await renderApp();
    await act(async () => ref.navigate('HomeTab', { screen: 'Outside' }));
    expect(await screen.findByText('Outside screen')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Somewhere else' })).toBeOnTheScreen();
  });

  it('routes AccountEditor (Home and Settings) and AccountSetup to their built screens (Task 31)', async () => {
    await renderApp();
    await act(async () => ref.navigate('HomeTab', { screen: 'AccountEditor', params: {} }));
    expect(await screen.findByText('Account editor screen')).toBeOnTheScreen();
    await act(async () => ref.navigate('SettingsTab', { screen: 'AccountSetup', initial: false }));
    expect(await screen.findByText('Account set-up screen')).toBeOnTheScreen();
    await act(async () => ref.navigate('SettingsTab', { screen: 'AccountEditor', params: {}, initial: false }));
    expect(await screen.findByText('Account editor screen')).toBeOnTheScreen();
  });

  it('shows the Transactions list as the Transactions tab root and as the Home drill-down (Task 30)', async () => {
    await renderApp();
    await fireEvent.press(tab('Transactions'));
    expect(await screen.findByText('Transactions list screen')).toBeOnTheScreen();
    await fireEvent.press(tab('Home'));
    await act(async () => ref.navigate('HomeTab', { screen: 'TransactionList', params: { filter: { period: 'this' } } }));
    expect(await screen.findByText('Transactions list screen')).toBeOnTheScreen();
  });

  it('routes AccountDetail to its built screen (Task 37)', async () => {
    await renderApp();
    await act(async () => ref.navigate('HomeTab', { screen: 'AccountDetail', params: { accountId: 'a1' } }));
    expect(await screen.findByText('Account detail screen')).toBeOnTheScreen();
  });

  it('routes TransactionDetail in the Home and Transactions stacks to its built screen (Task 36)', async () => {
    await renderApp();
    await act(async () => ref.navigate('HomeTab', { screen: 'TransactionDetail', params: { id: 't1' } }));
    expect(await screen.findByText('Transaction detail screen')).toBeOnTheScreen();
    await fireEvent.press(tab('Transactions'));
    await act(async () => ref.navigate('TransactionsTab', { screen: 'TransactionDetail', params: { id: 't1' } }));
    expect(await screen.findByText('Transaction detail screen')).toBeOnTheScreen();
  });

  it('shows the Settings screen as the Settings tab root (Task 40)', async () => {
    await renderApp();
    await fireEvent.press(tab('Settings'));
    expect(await screen.findByText('Settings screen')).toBeOnTheScreen();
  });

  it('first launch: opens Onboarding in the Settings stack, with Settings underneath (Task 42, prototype tab settings)', async () => {
    await render(
      <ThemeProvider>
        <ServicesProvider services={services}>
          <RootNavigator navigationRef={ref} startWithOnboarding />
        </ServicesProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByText('Onboarding screen')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByRole('header', { name: 'Settings' })).toBeOnTheScreen());
  });

  it('after onboarding is done: starts on Home, no Onboarding', async () => {
    await renderApp();
    expect(await screen.findByText('Home screen')).toBeOnTheScreen();
    expect(screen.queryByText('Onboarding screen')).toBeNull();
  });

  it('shows the hub as the Reports tab root under the header "Reports", with no Back (BD-35)', async () => {
    await renderApp();
    await fireEvent.press(tab('Reports'));
    expect(tab('Reports')).toBeSelected();
    expect(await screen.findByText('Reports hub screen')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Reports' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  const month = { month: 'this' } as const;
  const query = { range: { start: '2026-08-01', end: '2026-08-31' }, scope: 'spent' } as const;
  // Brief §4: route, params, header title, the screen it opens. A category name is set by its screen.
  const REPORT_ROUTES = [
    ['Overview', month, 'Overview', 'Overview screen'],
    ['WhereItGoes', month, 'Where it goes', 'Where it goes screen'],
    ['Split', { ...month, essential: true }, 'Must-pay', 'Split screen'],
    ['Split', { ...month, essential: false }, 'Flexible', 'Split screen'],
    ['CategoryReport', { ...month, categoryId: 'c1' }, 'Category', 'Category report screen'],
    ['DrillList', { query, title: 'Money spent' }, 'Money spent', 'Drill list screen'],
    ['TransactionDetail', { id: 't1' }, 'Transaction', 'Transaction detail screen'],
  ] as const;
  const ACCOUNT_ROUTES = [
    ['Accounts', undefined, 'Accounts', 'Accounts screen'],
    ['Outside', undefined, 'Somewhere else', 'Outside screen'],
    ['AccountDetail', { accountId: 'a1' }, 'Account', 'Account detail screen'],
    ['AccountEditor', undefined, 'Add an account', 'Account editor screen'],
    ['AccountEditor', { accountId: 'a1' }, 'Account', 'Account editor screen'],
    ['TransactionList', { filter: { period: 'all' } }, 'Transactions', 'Transactions list screen'],
  ] as const;
  // Phase 5 brief §4.
  const BILL_ROUTES = [
    ['Bill', { commitmentId: 'b1' }, 'Bill', 'Bill screen'],
    ['CommitmentEditor', undefined, 'New regular bill', 'Bill form screen'],
    ['CommitmentEditor', { commitmentId: 'b1' }, 'Edit bill', 'Bill form screen'],
  ] as const;
  const PLAN_ROUTES = [
    ...BILL_ROUTES,
    ['Commitments', undefined, 'Regular bills', 'Bills list screen'],
    ['Limits', undefined, 'Spending limits', 'Limits list screen'],
  ] as const;
  const SETTINGS_ROUTES = [
    ['About', undefined, 'About', 'About screen'],
    ['Limitations', undefined, 'What this cannot do', 'Limitations screen'],
    ['CategoryReport', { ...month, categoryId: 'c1' }, 'Category', 'Category report screen'],
    ['TransactionDetail', { id: 't1' }, 'Transaction', 'Transaction detail screen'],
  ] as const;
  const ROUTES = [
    ...REPORT_ROUTES.map((r) => ['HomeTab', ...r] as const),
    ...REPORT_ROUTES.map((r) => ['ReportsTab', ...r] as const),
    // The hub's "Check a balance" opens Accounts on the Reports stack, with everything Accounts leads to.
    ...ACCOUNT_ROUTES.map((r) => ['ReportsTab', ...r] as const),
    ...SETTINGS_ROUTES.map((r) => ['SettingsTab', ...r] as const),
    // TransactionDetail's "Bill" row, and AccountEditor's "See the bill", work on every stack.
    ...BILL_ROUTES.map((r) => ['HomeTab', ...r] as const),
    ...BILL_ROUTES.map((r) => ['TransactionsTab', ...r] as const),
    ...PLAN_ROUTES.map((r) => ['ReportsTab', ...r] as const),
    ...PLAN_ROUTES.map((r) => ['PlanTab', ...r] as const),
    ...PLAN_ROUTES.map((r) => ['SettingsTab', ...r] as const),
    ['ReportsTab', 'LimitsReport', undefined, 'Limits', 'Limits report screen'] as const,
    ...ACCOUNT_ROUTES.map((r) => ['PlanTab', ...r] as const),
    ['PlanTab', 'CategoryReport', { ...month, categoryId: 'c1' }, 'Category', 'Category report screen'] as const,
    ['PlanTab', 'TransactionDetail', { id: 't1' }, 'Transaction', 'Transaction detail screen'] as const,
    ['PlanTab', 'DrillList', { query, title: 'Money spent' }, 'Money spent', 'Drill list screen'] as const,
  ];

  it.each(ROUTES)('%s registers %s %j under the header "%s"', async (stack, name, params, title, content) => {
    await renderApp();
    await act(async () => ref.navigate(stack, { screen: name, params, initial: false } as never));
    expect(await screen.findByText(content)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Back' })).toBeOnTheScreen();
  });

  it('resets the Reports stack to the hub on a second re-tap, as the other tabs (PC-2)', async () => {
    await renderApp();
    await act(async () => ref.navigate('ReportsTab', { screen: 'Overview', params: { month: 'this' }, initial: false }));
    expect(await screen.findByRole('header', { name: 'Overview' })).toBeOnTheScreen();
    await fireEvent.press(tab('Reports'));
    await fireEvent.press(tab('Reports'));
    await waitFor(() => expect(screen.getByText('Reports hub screen')).toBeOnTheScreen());
    expect(screen.queryByRole('header', { name: 'Overview' })).toBeNull();
  });

  it('shows the Plan screen as the Plan tab root under the header "Plan", with no Back (BD-35)', async () => {
    await renderApp();
    await fireEvent.press(tab('Plan'));
    expect(tab('Plan')).toBeSelected();
    expect(await screen.findByText('Plan screen')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Plan' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('resets the Plan stack to Plan on a second re-tap, as the other tabs (PC-2)', async () => {
    await renderApp();
    await act(async () => ref.navigate('PlanTab', { screen: 'Commitments', initial: false }));
    expect(await screen.findByRole('header', { name: 'Regular bills' })).toBeOnTheScreen();
    await fireEvent.press(tab('Plan'));
    await fireEvent.press(tab('Plan'));
    await waitFor(() => expect(screen.getByText('Plan screen')).toBeOnTheScreen());
    expect(screen.queryByRole('header', { name: 'Regular bills' })).toBeNull();
  });

  it('gives the navigation container no linking prop, so deep linking is off (BD-29)', async () => {
    await renderApp();
    expect(mockContainerProps.length).toBeGreaterThan(0);
    for (const props of mockContainerProps) expect(props).not.toHaveProperty('linking');
  });
});

/**
 * Every `navigate` and `push` a screen makes, on every stack that can show that screen (Phase 5 T27). A route missing
 * from a stack leaves the press doing nothing, which no screen test sees: their navigation is a mock.
 */
const TARGETS: Record<string, readonly string[]> = {
  Home: ['AccountEditor', 'Accounts', 'Overview'],
  Accounts: ['AccountDetail', 'AccountEditor', 'Outside'],
  Outside: ['TransactionDetail'],
  AccountDetail: ['AccountEditor', 'TransactionDetail', 'TransactionList'],
  AccountEditor: ['Bill'],
  TransactionList: ['TransactionDetail'],
  Transactions: ['TransactionDetail'],
  TransactionDetail: ['Bill', 'TransactionDetail'],
  Overview: ['CategoryReport', 'DrillList', 'Split', 'WhereItGoes'],
  WhereItGoes: ['CategoryReport', 'DrillList', 'Split'],
  Split: ['CategoryReport'],
  CategoryReport: ['CategoryReport', 'TransactionDetail'],
  DrillList: ['TransactionDetail'],
  ReportsHub: ['Accounts', 'LimitsReport', 'Overview'],
  LimitsReport: ['CategoryReport', 'Limits'],
  Plan: ['AccountEditor', 'Accounts', 'CommitmentEditor', 'Commitments', 'Limits'],
  Commitments: ['Bill', 'CommitmentEditor'],
  CommitmentEditor: [],
  Bill: ['CommitmentEditor', 'TransactionDetail'],
  Limits: ['Commitments'],
  Settings: ['About', 'AccountEditor', 'AccountSetup', 'Categories', 'Commitments', 'Limits', 'Onboarding', 'YourData'],
  YourData: ['ImportReview'],
  ImportReview: [],
  AccountSetup: ['AccountEditor'],
  Categories: ['CategoryEditor'],
  CategoryEditor: ['CategoryReport'],
  Onboarding: ['AccountEditor', 'Bill', 'CommitmentEditor'],
  About: ['Limitations'],
  Limitations: [],
};

const ACCOUNTS = ['Accounts', 'Outside', 'AccountDetail', 'AccountEditor', 'TransactionList'];
const REPORTS = ['Overview', 'WhereItGoes', 'Split', 'CategoryReport', 'DrillList', 'TransactionDetail'];
const BILLS = ['Bill', 'CommitmentEditor'];
const PLANS = [...BILLS, 'Commitments', 'Limits'];
const STACKS = [
  ['HomeTab', ['Home', ...ACCOUNTS, ...REPORTS, ...BILLS]],
  ['TransactionsTab', ['Transactions', 'TransactionDetail', ...BILLS]],
  ['ReportsTab', ['ReportsHub', 'LimitsReport', ...REPORTS, ...ACCOUNTS, ...PLANS]],
  ['PlanTab', ['Plan', ...PLANS, ...ACCOUNTS, 'CategoryReport', 'TransactionDetail', 'DrillList']],
  [
    'SettingsTab',
    ['Settings', 'AccountSetup', 'AccountEditor', 'Categories', 'CategoryEditor', 'Onboarding', 'About', 'Limitations', 'YourData', 'ImportReview', 'CategoryReport', 'TransactionDetail', ...PLANS],
  ],
] as const;
const WALKS = STACKS.flatMap(([stack, routes]) =>
  routes.flatMap((source) => TARGETS[source]!.map((target) => [stack, source, target] as const)),
);

/** One set of params that satisfies every route's header. */
const PARAMS = {
  month: { month: 'this' },
  essential: true,
  title: 'Money spent',
  id: 't1',
  accountId: 'a1',
  categoryId: 'c1',
  commitmentId: 'b1',
  filter: { period: 'all' },
};

describe('every navigate target is registered on every stack that shows its source', () => {
  it.each(STACKS)('%s registers exactly its screens', async (stack, routes) => {
    await renderApp();
    await act(async () => ref.navigate(stack as never));
    const nested = ref.getRootState()!.routes.find((r) => r.name === stack)!.state!;
    expect([...(nested.routeNames as string[])].sort()).toEqual([...routes].sort());
  });

  it.each(WALKS)('%s: %s opens %s', async (stack, source, target) => {
    await renderApp();
    await act(async () => ref.navigate(stack, { screen: source, params: PARAMS, initial: false } as never));
    expect(ref.getCurrentRoute()!.name).toBe(source);
    await act(async () => ref.navigate({ name: target, params: PARAMS } as never));
    expect(ref.getCurrentRoute()!.name).toBe(target);
    const root = ref.getRootState()!;
    expect(root.routes[root.index]!.name).toBe(stack);
  });

  it('TARGETS lists what the sources navigate to, so a new call cannot miss the walk', () => {
    const app = join(__dirname, '..', '..');
    const found: Record<string, string[]> = {};
    for (const dir of ['screens', 'components']) {
      for (const file of readdirSync(join(app, dir), { recursive: true, encoding: 'utf8' })) {
        if (!file.endsWith('.tsx') || file.includes('__tests__')) continue;
        const source = readFileSync(join(app, dir, file), 'utf8');
        const names = [...source.matchAll(/\.(?:navigate|push)\(\s*'([A-Z]\w*)'/g)].map((m) => m[1]!);
        // A tab name leaves the stack: it is the tab navigator's route, not this stack's.
        const targets = [...new Set(names.filter((name) => !name.endsWith('Tab')))].sort();
        if (targets.length > 0) found[basename(file, '.tsx').replace(/Screen$/, '')] = targets;
      }
    }
    // The Transactions screen is two routes: the tab root and the account's "See all transactions".
    const expected = Object.fromEntries(
      Object.entries(TARGETS)
        .filter(([route, targets]) => targets.length > 0 && route !== 'TransactionList')
        .map(([route, targets]) => [route, [...targets].sort()]),
    );
    expect(found).toEqual(expected);
  });
});
