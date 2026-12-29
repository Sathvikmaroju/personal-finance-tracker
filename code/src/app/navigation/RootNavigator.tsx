import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  createNavigationContainerRef,
  DefaultTheme,
  NavigationContainer,
  type NavigationContainerRefWithCurrent,
  type Theme as NavigationTheme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo, type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fab } from '../components/Fab';
import { ToastHost } from '../components/ToastHost';
import { AccountDetailScreen } from '../screens/accounts/AccountDetailScreen';
import { AccountEditorScreen } from '../screens/accounts/AccountEditorScreen';
import { AccountsScreen } from '../screens/accounts/AccountsScreen';
import { OutsideScreen } from '../screens/accounts/OutsideScreen';
import { AddSheetHost, useAddSheet } from '../screens/add/AddSheetHost';
import { HomeScreen } from '../screens/home/HomeScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { BillScreen } from '../screens/plan/BillScreen';
import { CommitmentEditorScreen } from '../screens/plan/CommitmentEditorScreen';
import { CommitmentsScreen } from '../screens/plan/CommitmentsScreen';
import { ImportScreen } from '../screens/data/ImportScreen';
import { YourDataScreen } from '../screens/data/YourDataScreen';
import { LimitsScreen } from '../screens/plan/LimitsScreen';
import { PlanScreen } from '../screens/plan/PlanScreen';
import { CategoryReportScreen } from '../screens/reports/CategoryReportScreen';
import { DrillListScreen } from '../screens/reports/DrillListScreen';
import { LimitsReportScreen } from '../screens/reports/LimitsReportScreen';
import { OverviewScreen } from '../screens/reports/OverviewScreen';
import { ReportsHubScreen } from '../screens/reports/ReportsHubScreen';
import { SplitScreen } from '../screens/reports/SplitScreen';
import { WhereItGoesScreen } from '../screens/reports/WhereItGoesScreen';
import { AboutScreen } from '../screens/settings/AboutScreen';
import { AccountSetupScreen } from '../screens/settings/AccountSetupScreen';
import { CategoriesScreen } from '../screens/settings/CategoriesScreen';
import { CategoryEditorScreen } from '../screens/settings/CategoryEditorScreen';
import { LimitationsScreen } from '../screens/settings/LimitationsScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { TransactionDetailScreen } from '../screens/transactions/TransactionDetailScreen';
import { TransactionsScreen } from '../screens/transactions/TransactionsScreen';
import { useServices } from '../ServicesContext';
import { useTheme } from '../theme/ThemeProvider';
import { AppTabBar } from './AppTabBar';
import type {
  HomeStackParamList,
  PlanRoutes,
  PlanStackParamList,
  ReportRoutes,
  ReportsStackParamList,
  RootTabParamList,
  SettingsStackParamList,
  TransactionsStackParamList,
} from './routes';
import { StackHeader } from './StackHeader';
import { TabBarHeightProvider } from './TabBarHeight';

const Tabs = createBottomTabNavigator<RootTabParamList>();
const HomeStack = createNativeStackNavigator<HomeStackParamList>();
const TransactionsStack = createNativeStackNavigator<TransactionsStackParamList>();
const ReportsStack = createNativeStackNavigator<ReportsStackParamList>();
const PlanStack = createNativeStackNavigator<PlanStackParamList>();
const SettingsStack = createNativeStackNavigator<SettingsStackParamList>();

const stackScreenOptions = { header: StackHeader, animation: 'default' } as const;

/** The Home stack root (Task 39): the Home screen below the status bar; it has no stack header. */
function HomeRoot({ navigation }: { navigation: ComponentProps<typeof HomeScreen>['navigation'] }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.fill, { paddingTop: insets.top }]}>
      <HomeScreen navigation={navigation} />
    </View>
  );
}

/** Header titles that come from the params (Phase 4 brief §4). CategoryReport starts plain and takes the category name. */
const splitOptions = ({ route }: { route: { params: ReportRoutes['Split'] } }) => ({
  title: route.params.essential ? 'Must-pay' : 'Flexible',
});
const drillOptions = ({ route }: { route: { params: ReportRoutes['DrillList'] } }) => ({ title: route.params.title });
const categoryReportOptions = { title: 'Category' } as const;
/** Phase 5 brief §4. The bill and limit screens are on several stacks. */
const commitmentsOptions = { title: 'Regular bills' } as const;
const billOptions = { title: 'Bill' } as const;
const editorOptions = ({ route }: { route: { params?: PlanRoutes['CommitmentEditor'] } }) => ({
  title: route.params?.commitmentId ? 'Edit bill' : 'New regular bill',
});
const limitsOptions = { title: 'Spending limits' } as const;

/** Titles from brief §5. A name that the screen knows (an account or category) is set by that screen with `setOptions`. */
function HomeStackScreens() {
  return (
    <HomeStack.Navigator initialRouteName="Home" screenOptions={stackScreenOptions}>
      <HomeStack.Screen name="Home" component={HomeRoot} options={{ headerShown: false }} />
      <HomeStack.Screen name="Accounts" component={AccountsScreen} options={{ title: 'Accounts' }} />
      <HomeStack.Screen name="Outside" component={OutsideScreen} options={{ title: 'Somewhere else' }} />
      <HomeStack.Screen name="AccountDetail" component={AccountDetailScreen} options={{ title: 'Account' }} />
      <HomeStack.Screen
        name="AccountEditor"
        component={AccountEditorScreen}
        options={({ route }) => ({ title: route.params?.accountId ? 'Account' : 'Add an account' })}
      />
      <HomeStack.Screen name="TransactionList" component={TransactionsScreen} options={{ title: 'Transactions' }} />
      <HomeStack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
      <HomeStack.Screen name="Overview" component={OverviewScreen} options={{ title: 'Overview' }} />
      <HomeStack.Screen name="WhereItGoes" component={WhereItGoesScreen} options={{ title: 'Where it goes' }} />
      <HomeStack.Screen name="Split" component={SplitScreen} options={splitOptions} />
      <HomeStack.Screen name="CategoryReport" component={CategoryReportScreen} options={categoryReportOptions} />
      <HomeStack.Screen name="DrillList" component={DrillListScreen} options={drillOptions} />
      <HomeStack.Screen name="Bill" component={BillScreen} options={billOptions} />
      <HomeStack.Screen name="CommitmentEditor" component={CommitmentEditorScreen} options={editorOptions} />
    </HomeStack.Navigator>
  );
}

function TransactionsStackScreens() {
  return (
    <TransactionsStack.Navigator initialRouteName="Transactions" screenOptions={stackScreenOptions}>
      <TransactionsStack.Screen name="Transactions" component={TransactionsScreen} options={{ title: 'Transactions' }} />
      <TransactionsStack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
      <TransactionsStack.Screen name="Bill" component={BillScreen} options={billOptions} />
      <TransactionsStack.Screen name="CommitmentEditor" component={CommitmentEditorScreen} options={editorOptions} />
    </TransactionsStack.Navigator>
  );
}

/** The report screens (brief §4), and the account screens behind the hub's "Check a balance". */
function ReportsStackScreens() {
  return (
    <ReportsStack.Navigator initialRouteName="ReportsHub" screenOptions={stackScreenOptions}>
      <ReportsStack.Screen name="ReportsHub" component={ReportsHubScreen} options={{ title: 'Reports' }} />
      <ReportsStack.Screen name="Overview" component={OverviewScreen} options={{ title: 'Overview' }} />
      <ReportsStack.Screen name="WhereItGoes" component={WhereItGoesScreen} options={{ title: 'Where it goes' }} />
      <ReportsStack.Screen name="Split" component={SplitScreen} options={splitOptions} />
      <ReportsStack.Screen name="CategoryReport" component={CategoryReportScreen} options={categoryReportOptions} />
      <ReportsStack.Screen name="DrillList" component={DrillListScreen} options={drillOptions} />
      <ReportsStack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
      <ReportsStack.Screen name="Accounts" component={AccountsScreen} options={{ title: 'Accounts' }} />
      <ReportsStack.Screen name="Outside" component={OutsideScreen} options={{ title: 'Somewhere else' }} />
      <ReportsStack.Screen name="AccountDetail" component={AccountDetailScreen} options={{ title: 'Account' }} />
      <ReportsStack.Screen
        name="AccountEditor"
        component={AccountEditorScreen}
        options={({ route }) => ({ title: route.params?.accountId ? 'Account' : 'Add an account' })}
      />
      <ReportsStack.Screen name="TransactionList" component={TransactionsScreen} options={{ title: 'Transactions' }} />
      <ReportsStack.Screen name="LimitsReport" component={LimitsReportScreen} options={{ title: 'Limits' }} />
      <ReportsStack.Screen name="Commitments" component={CommitmentsScreen} options={commitmentsOptions} />
      <ReportsStack.Screen name="Bill" component={BillScreen} options={billOptions} />
      <ReportsStack.Screen name="CommitmentEditor" component={CommitmentEditorScreen} options={editorOptions} />
      <ReportsStack.Screen name="Limits" component={LimitsScreen} options={limitsOptions} />
    </ReportsStack.Navigator>
  );
}

function PlanStackScreens() {
  return (
    <PlanStack.Navigator initialRouteName="Plan" screenOptions={stackScreenOptions}>
      <PlanStack.Screen name="Plan" component={PlanScreen} options={{ title: 'Plan' }} />
      <PlanStack.Screen name="Commitments" component={CommitmentsScreen} options={commitmentsOptions} />
      <PlanStack.Screen name="Bill" component={BillScreen} options={billOptions} />
      <PlanStack.Screen name="CommitmentEditor" component={CommitmentEditorScreen} options={editorOptions} />
      <PlanStack.Screen name="Limits" component={LimitsScreen} options={limitsOptions} />
      <PlanStack.Screen name="Accounts" component={AccountsScreen} options={{ title: 'Accounts' }} />
      <PlanStack.Screen name="Outside" component={OutsideScreen} options={{ title: 'Somewhere else' }} />
      <PlanStack.Screen name="AccountDetail" component={AccountDetailScreen} options={{ title: 'Account' }} />
      <PlanStack.Screen
        name="AccountEditor"
        component={AccountEditorScreen}
        options={({ route }) => ({ title: route.params?.accountId ? 'Account' : 'Add an account' })}
      />
      <PlanStack.Screen name="TransactionList" component={TransactionsScreen} options={{ title: 'Transactions' }} />
      <PlanStack.Screen name="CategoryReport" component={CategoryReportScreen} options={categoryReportOptions} />
      <PlanStack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
      <PlanStack.Screen name="DrillList" component={DrillListScreen} options={drillOptions} />
    </PlanStack.Navigator>
  );
}

function SettingsStackScreens() {
  return (
    <SettingsStack.Navigator initialRouteName="Settings" screenOptions={stackScreenOptions}>
      <SettingsStack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
      <SettingsStack.Screen name="AccountSetup" component={AccountSetupScreen} options={{ title: 'Account set-up' }} />
      <SettingsStack.Screen
        name="AccountEditor"
        component={AccountEditorScreen}
        options={({ route }) => ({ title: route.params?.accountId ? 'Account' : 'Add an account' })}
      />
      <SettingsStack.Screen name="Categories" component={CategoriesScreen} options={{ title: 'Categories' }} />
      <SettingsStack.Screen
        name="CategoryEditor"
        component={CategoryEditorScreen}
        options={({ route }) => ({ title: route.params?.categoryId ? 'Category' : 'New category' })}
      />
      <SettingsStack.Screen name="Onboarding" component={OnboardingScreen} options={{ title: 'Getting started' }} />
      <SettingsStack.Screen name="YourData" component={YourDataScreen} options={{ title: 'Your data' }} />
      <SettingsStack.Screen name="ImportReview" component={ImportScreen} options={{ title: 'Import a spreadsheet' }} />
      <SettingsStack.Screen name="CategoryReport" component={CategoryReportScreen} options={categoryReportOptions} />
      <SettingsStack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
      <SettingsStack.Screen name="About" component={AboutScreen} options={{ title: 'About' }} />
      <SettingsStack.Screen name="Limitations" component={LimitationsScreen} options={{ title: 'What this cannot do' }} />
      <SettingsStack.Screen name="Commitments" component={CommitmentsScreen} options={commitmentsOptions} />
      <SettingsStack.Screen name="Bill" component={BillScreen} options={billOptions} />
      <SettingsStack.Screen name="CommitmentEditor" component={CommitmentEditorScreen} options={editorOptions} />
      <SettingsStack.Screen name="Limits" component={LimitsScreen} options={limitsOptions} />
    </SettingsStack.Navigator>
  );
}

/** C-02: the add button, once above the tabs, on every tab and child screen (D-08). */
function AddFab() {
  const { open, fabRef } = useAddSheet();
  return <Fab ref={fabRef} onPress={() => open()} />;
}

type Props = {
  /** Lets a caller (a test, and later the add-sheet host) drive navigation from outside the tree. */
  navigationRef?: NavigationContainerRefWithCurrent<RootTabParamList>;
  /** First launch (S-31, Task 42): open Onboarding in the Settings stack once the container is ready. */
  startWithOnboarding?: boolean;
};

/**
 * The navigation shell (phase-2 Task 22, BD-29, BD-35): five tabs, one native stack per tab, so each tab
 * keeps its own back stack while the user switches tabs (doc 25 §8, doc 09 §7). There is no `linking`
 * prop: deep linking is off (BD-29).
 */
export function RootNavigator({ navigationRef, startWithOnboarding = false }: Props) {
  const { colors, mode } = useTheme();
  const ownRef = useMemo(() => createNavigationContainerRef<RootTabParamList>(), []);
  const ref = navigationRef ?? ownRef;
  // The prototype keeps onboarding inside the Settings tab with the tabs shown; Settings stays underneath (initial: false).
  const onReady = () => {
    if (startWithOnboarding) ref.navigate('SettingsTab', { screen: 'Onboarding', initial: false });
  };

  const navigationTheme = useMemo<NavigationTheme>(
    () => ({
      dark: mode === 'dark',
      colors: {
        primary: colors.acc600,
        background: colors.bg,
        card: colors.surface,
        text: colors.n900,
        border: colors.divider,
        notification: colors.acc600,
      },
      fonts: DefaultTheme.fonts,
    }),
    [colors, mode],
  );

  return (
    <TabBarHeightProvider>
      <ToastHost>
        <AddSheetHost>
          <View style={styles.fill}>
            <NavigationContainer ref={ref} theme={navigationTheme} onReady={onReady}>
              <Tabs.Navigator
                initialRouteName="HomeTab"
                tabBar={(props) => <AppTabBar {...props} />}
                screenOptions={{ headerShown: false }}
              >
                <Tabs.Screen name="HomeTab" component={HomeStackScreens} options={{ title: 'Home' }} />
                <Tabs.Screen name="TransactionsTab" component={TransactionsStackScreens} options={{ title: 'Transactions' }} />
                <Tabs.Screen name="ReportsTab" component={ReportsStackScreens} options={{ title: 'Reports' }} />
                <Tabs.Screen name="PlanTab" component={PlanStackScreens} options={{ title: 'Plan' }} />
                <Tabs.Screen name="SettingsTab" component={SettingsStackScreens} options={{ title: 'Settings' }} />
              </Tabs.Navigator>
            </NavigationContainer>
            <AddFab />
          </View>
        </AddSheetHost>
      </ToastHost>
    </TabBarHeightProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
