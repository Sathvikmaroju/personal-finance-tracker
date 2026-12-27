/**
 * Typed route params for the tab stacks (phase-2 Task 22, BD-29, BD-35, brief §5).
 * Every param is serializable, because React Navigation may persist or log navigation state.
 */
import type { NavigatorScreenParams } from '@react-navigation/native';
import type { CategoryKind, TransactionKind } from '../../domain/entities';
import type { PeriodKey } from '../../domain/periods';
import type { DrillQuery, MonthKey } from '../../domain/reports';

/** The drill-down list's own filter (FX-01, BD-40). Task 24 owns the query filter this maps onto. */
export type TransactionListFilter = {
  period: PeriodKey;
  kind?: TransactionKind | CategoryKind;
  accountId?: string;
  categoryId?: string;
  payeeId?: string;
};

/**
 * The report screens (Phase 4 Task 1). They live on the Reports stack and on the Home stack, because Home's Spent
 * opens Overview where the user is (FX-14).
 */
export type ReportRoutes = {
  Overview: { month: MonthKey };
  WhereItGoes: { month: MonthKey };
  Split: { month: MonthKey; essential: boolean };
  CategoryReport: { month: MonthKey; categoryId: string };
  DrillList: { query: DrillQuery; title: string };
  TransactionDetail: { id: string };
};

/**
 * The account screens. They live on the Home stack and on the Reports stack (the hub's "Check a balance" opens
 * Accounts), with the list that AccountDetail's "See all transactions" opens.
 */
type AccountRoutes = {
  Accounts: undefined;
  Outside: undefined;
  AccountDetail: { accountId: string };
  AccountEditor: { accountId?: string } | undefined;
  TransactionList: { filter: TransactionListFilter };
};

/** The Plan screens (Phase 5 Task 2). They live on the Plan stack and on the Settings stack. */
export type PlanRoutes = {
  Commitments: undefined;
  CommitmentEditor: { commitmentId?: string } | undefined;
  Bill: { commitmentId: string };
  Limits: undefined;
};

export type HomeStackParamList = ReportRoutes & AccountRoutes & { Home: undefined };

export type TransactionsStackParamList = {
  Transactions: undefined;
  TransactionDetail: { id: string };
};

/** The category editor's "Spent" row opens CategoryReport on this stack, and its rows open TransactionDetail. */
export type SettingsStackParamList = Pick<ReportRoutes, 'CategoryReport' | 'TransactionDetail'> & PlanRoutes & {
  Settings: undefined;
  AccountSetup: undefined;
  AccountEditor: { accountId?: string } | undefined;
  Categories: undefined;
  CategoryEditor: { categoryId?: string } | undefined;
  Onboarding: undefined;
  About: undefined;
  Limitations: undefined;
};

export type ReportsStackParamList = ReportRoutes &
  AccountRoutes & { ReportsHub: undefined; LimitsReport: undefined; Limits: undefined };

export type PlanStackParamList = PlanRoutes &
  AccountRoutes &
  Pick<ReportRoutes, 'CategoryReport' | 'TransactionDetail' | 'DrillList'> & { Plan: undefined };

/** Tab route names differ from the stack roots (`Home`, `Transactions`, `ReportsHub`, `Settings`), so a bare `navigate('Home')` is never ambiguous. */
export type RootTabParamList = {
  HomeTab: NavigatorScreenParams<HomeStackParamList>;
  TransactionsTab: NavigatorScreenParams<TransactionsStackParamList>;
  ReportsTab: NavigatorScreenParams<ReportsStackParamList>;
  SettingsTab: NavigatorScreenParams<SettingsStackParamList>;
  /** Registered in Task 27. */
  PlanTab: NavigatorScreenParams<PlanStackParamList>;
};

declare global {
  // The documented way to type `useNavigation()` without a generic (React Navigation 7, TypeScript guide).
  namespace ReactNavigation {
    interface RootParamList extends RootTabParamList {}
  }
}
