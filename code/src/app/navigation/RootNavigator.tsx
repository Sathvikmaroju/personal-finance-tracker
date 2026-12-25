import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  createNavigationContainerRef,
  DefaultTheme,
  NavigationContainer,
  type NavigationContainerRefWithCurrent,
  type RouteProp,
  type Theme as NavigationTheme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo, type ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fab } from '../components/Fab';
import { ToastHost } from '../components/ToastHost';
import { AccountDetailScreen } from '../screens/accounts/AccountDetailScreen';
import { AccountEditorScreen } from '../screens/accounts/AccountEditorScreen';
import { AccountsScreen } from '../screens/accounts/AccountsScreen';
import { AddSheetHost, useAddSheet } from '../screens/add/AddSheetHost';
import { HomeScreen } from '../screens/home/HomeScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { AccountSetupScreen } from '../screens/settings/AccountSetupScreen';
import { CategoriesScreen } from '../screens/settings/CategoriesScreen';
import { CategoryEditorScreen } from '../screens/settings/CategoryEditorScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { TransactionDetailScreen } from '../screens/transactions/TransactionDetailScreen';
import { TransactionsScreen } from '../screens/transactions/TransactionsScreen';
import { useServices } from '../ServicesContext';
import { useTheme } from '../theme/ThemeProvider';
import { AppTabBar } from './AppTabBar';
import type { HomeStackParamList, RootTabParamList, SettingsStackParamList, TransactionsStackParamList } from './routes';
import { StackHeader } from './StackHeader';

const Tabs = createBottomTabNavigator<RootTabParamList>();
const HomeStack = createNativeStackNavigator<HomeStackParamList>();
const TransactionsStack = createNativeStackNavigator<TransactionsStackParamList>();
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

/**
 * Stand-in for a screen a later task builds. It shows the route name so navigation is visible and testable.
 * Each later task replaces its route's `component`; the title comes from the stack's `options`.
 */
function PendingScreen({ route }: { route: RouteProp<Record<string, object | undefined>> }) {
  const { colors, type } = useTheme();
  return (
    <View style={[styles.fill, styles.center, { backgroundColor: colors.bg }]}>
      <Text style={{ fontSize: type.body.size, lineHeight: type.body.lineHeight, color: colors.n600 }}>
        {`${route.name} screen is not built yet`}
      </Text>
    </View>
  );
}

/** Titles from brief §5. A name that the screen knows (an account or category) is set by that screen with `setOptions`. */
function HomeStackScreens() {
  return (
    <HomeStack.Navigator initialRouteName="Home" screenOptions={stackScreenOptions}>
      <HomeStack.Screen name="Home" component={HomeRoot} options={{ headerShown: false }} />
      <HomeStack.Screen name="Accounts" component={AccountsScreen} options={{ title: 'Accounts' }} />
      <HomeStack.Screen name="AccountDetail" component={AccountDetailScreen} options={{ title: 'Account' }} />
      <HomeStack.Screen
        name="AccountEditor"
        component={AccountEditorScreen}
        options={({ route }) => ({ title: route.params?.accountId ? 'Account' : 'Add an account' })}
      />
      <HomeStack.Screen name="TransactionList" component={TransactionsScreen} options={{ title: 'Transactions' }} />
      <HomeStack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
    </HomeStack.Navigator>
  );
}

function TransactionsStackScreens() {
  return (
    <TransactionsStack.Navigator initialRouteName="Transactions" screenOptions={stackScreenOptions}>
      <TransactionsStack.Screen name="Transactions" component={TransactionsScreen} options={{ title: 'Transactions' }} />
      <TransactionsStack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
    </TransactionsStack.Navigator>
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
 * The navigation shell (phase-2 Task 22, BD-29, BD-35): three tabs, one native stack per tab, so each tab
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
              <Tabs.Screen name="SettingsTab" component={SettingsStackScreens} options={{ title: 'Settings' }} />
            </Tabs.Navigator>
          </NavigationContainer>
          <AddFab />
        </View>
      </AddSheetHost>
    </ToastHost>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
