/**
 * Typed route params for the three tab stacks (phase-2 Task 22, BD-29, BD-35, brief §5).
 * Every param is serializable, because React Navigation may persist or log navigation state.
 */
import type { NavigatorScreenParams } from '@react-navigation/native';
import type { CategoryKind, TransactionKind } from '../../domain/entities';
import type { PeriodKey } from '../../domain/periods';

/** The drill-down list's own filter (FX-01, BD-40). Task 24 owns the query filter this maps onto. */
export type TransactionListFilter = {
  period: PeriodKey;
  kind?: TransactionKind | CategoryKind;
  accountId?: string;
  categoryId?: string;
  payeeId?: string;
};

export type HomeStackParamList = {
  Home: undefined;
  Accounts: undefined;
  Outside: undefined;
  AccountDetail: { accountId: string };
  AccountEditor: { accountId?: string } | undefined;
  TransactionList: { filter: TransactionListFilter };
  TransactionDetail: { id: string };
};

export type TransactionsStackParamList = {
  Transactions: undefined;
  TransactionDetail: { id: string };
};

export type SettingsStackParamList = {
  Settings: undefined;
  AccountSetup: undefined;
  AccountEditor: { accountId?: string } | undefined;
  Categories: undefined;
  CategoryEditor: { categoryId?: string } | undefined;
  Onboarding: undefined;
};

/** Tab route names differ from the stack roots (`Home`, `Transactions`, `Settings`), so a bare `navigate('Home')` is never ambiguous. */
export type RootTabParamList = {
  HomeTab: NavigatorScreenParams<HomeStackParamList>;
  TransactionsTab: NavigatorScreenParams<TransactionsStackParamList>;
  SettingsTab: NavigatorScreenParams<SettingsStackParamList>;
};

declare global {
  // The documented way to type `useNavigation()` without a generic (React Navigation 7, TypeScript guide).
  namespace ReactNavigation {
    interface RootParamList extends RootTabParamList {}
  }
}
