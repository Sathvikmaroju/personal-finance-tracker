/// <reference types="node" />
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import fs from 'node:fs';
import path from 'node:path';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, Text, TextInput } from 'react-native';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import type { AppServices } from '../../application/createServices';
import type { CategoryRowView, DayView } from '../../application/reportService';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { SYSTEM_IDS, type Transaction } from '../../domain/entities';
import { isNegative, paise } from '../../domain/money';
import type { DrillQuery, MonthKey } from '../../domain/reports';
import type { Result } from '../../domain/result';
import { buildD02 } from '../../testfixtures/d02';
import { buildD09 } from '../../testfixtures/d09';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { ToastHost } from '../components/ToastHost';
import { Fab } from '../components/Fab';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { formatMoneyRow, MASKED_LABEL } from '../format/money';
import { StackHeader } from '../navigation/StackHeader';
import { ServicesProvider } from '../ServicesContext';
import { AccountDetailScreen } from '../screens/accounts/AccountDetailScreen';
import { OutsideScreen } from '../screens/accounts/OutsideScreen';
import { AccountEditorScreen } from '../screens/accounts/AccountEditorScreen';
import { AccountsScreen } from '../screens/accounts/AccountsScreen';
import { AccountPickerSheet } from '../screens/add/AccountPickerSheet';
import { AddSheetHost, useAddSheet } from '../screens/add/AddSheetHost';
import { CategoryPickerSheet } from '../screens/add/CategoryPickerSheet';
import { CreateCategorySheet } from '../screens/add/CreateCategorySheet';
import { DateSheet } from '../screens/add/DateSheet';
import { LinkedAmountSheet } from '../screens/add/LinkedAmountSheet';
import { OutsideLabelSheet } from '../screens/add/OutsideLabelSheet';
import { QuickAccountSheet } from '../screens/add/QuickAccountSheet';
import { TimeSheet } from '../screens/add/TimeSheet';
import { HomeScreen } from '../screens/home/HomeScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { CategoryReportScreen } from '../screens/reports/CategoryReportScreen';
import { DrillListScreen } from '../screens/reports/DrillListScreen';
import { OverviewScreen } from '../screens/reports/OverviewScreen';
import { ReportsHubScreen } from '../screens/reports/ReportsHubScreen';
import { SplitScreen } from '../screens/reports/SplitScreen';
import { WhereItGoesScreen } from '../screens/reports/WhereItGoesScreen';
import { AboutScreen } from '../screens/settings/AboutScreen';
import { AccountSetupScreen } from '../screens/settings/AccountSetupScreen';
import { CategoriesScreen } from '../screens/settings/CategoriesScreen';
import { CategoryEditorScreen } from '../screens/settings/CategoryEditorScreen';
import { LimitationsScreen } from '../screens/settings/LimitationsScreen';
import { MergeCategorySheet } from '../screens/settings/MergeCategorySheet';
import { RenameCategorySheet } from '../screens/settings/RenameCategorySheet';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { TransactionDetailScreen } from '../screens/transactions/TransactionDetailScreen';
import { TransactionsScreen } from '../screens/transactions/TransactionsScreen';
import { ThemeProvider } from '../theme/ThemeProvider';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.setTimeout(120000);

/**
 * Accessibility sweep over every screen and sheet of Phases 2 to 4 (phase-2 Task 44, phase-4 Task 26; doc 19;
 * brief §2.10; BD-46, D-05c, D-05e).
 * Each screen renders on real services over D-02 plus one private account, once with Hide all off and once with it on.
 * The checks read the rendered host tree (`toJSON`), the way a screen reader sees it:
 *  1. every pressable, switch and text input has an accessible role and a non-empty name;
 *  2. a masked amount leaves no digit or "₹" in the label that carries "Amount hidden", and the private figures
 *     never appear in any label or text on a screen that lists them;
 *  3. every money row (a transaction row) says "+", "−", "Moved", "owed", "in credit" or "Amount hidden";
 *  4. every screen has a header (role "header"), except Home, which has none by design (brief §5: "Home (no header)");
 *  5. no source file under src/app (outside src/app/theme) holds a literal `fontSize:` number.
 * The Phase 4 report screens add (doc 19 §4, §5, §8; C-13, P1-22, P1-23):
 *  6. a spoken money label says what the figure is for (a word or a date, never the figure alone), and a focus stop speaks every amount it shows, sign included;
 *  7. section and table headings are headers;
 *  8. every chart has its caption and a table of every value (the bar list is its own table, ND4-7), and every
 *     calendar day and month column has a label.
 * D-09 July is swept too, so that negative figures are proved to be spoken with their minus.
 */

type Tree = string | { type: string; props: Record<string, unknown>; children: Tree[] | null };

interface Control {
  kind: 'pressable' | 'switch' | 'input';
  role: string | undefined;
  name: string;
}

interface Snapshot {
  controls: Control[];
  headers: string[];
  /** Every spoken label and every text on the screen (the strings a screen reader or a reader of the screen meets). */
  labels: string[];
  texts: string[];
  /** Each labelled focus stop with the texts it shows: the label is all a screen reader says of them. */
  stops: { label: string; shown: string[] }[];
}

const asString = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function textOf(node: Tree): string {
  if (typeof node === 'string') return node;
  if (isHidden(node)) return '';
  return (node.children ?? []).map(textOf).join('');
}

function isHidden(node: Exclude<Tree, string>): boolean {
  const p = node.props;
  return p.importantForAccessibility === 'no-hide-descendants' || p.accessibilityElementsHidden === true || p['aria-hidden'] === true;
}

/** The strings a node shows, one per `Text`, so two figures side by side never run together. */
function shownTexts(node: Tree): string[] {
  if (typeof node === 'string') return [node];
  if (isHidden(node)) return [];
  return node.type === 'Text' ? [textOf(node)] : (node.children ?? []).flatMap(shownTexts);
}

function snapshot(): Snapshot {
  const out: Snapshot = { controls: [], headers: [], labels: [], texts: [], stops: [] };
  const walk = (node: Tree) => {
    if (typeof node === 'string') {
      out.texts.push(node);
      return;
    }
    if (isHidden(node)) return;
    const p = node.props;
    const role = asString(p.accessibilityRole) ?? asString(p.role);
    const label = asString(p.accessibilityLabel) ?? asString(p['aria-label']);
    if (label !== undefined) out.labels.push(label);
    if (label !== undefined && (typeof p.onClick === 'function' || p.accessible === true)) out.stops.push({ label, shown: shownTexts(node) });
    if (role === 'header' || role === 'heading') out.headers.push(label ?? textOf(node));
    if (typeof p.onClick === 'function') {
      out.controls.push({ kind: 'pressable', role, name: label ?? textOf(node) });
    } else if (node.type === 'RCTSwitch') {
      out.controls.push({ kind: 'switch', role, name: label ?? '' });
    } else if (node.type === 'TextInput') {
      out.controls.push({ kind: 'input', role: role ?? 'text', name: label ?? asString(p.placeholder) ?? '' });
    }
    (node.children ?? []).forEach(walk);
  };
  const json = screen.toJSON() as Tree | Tree[] | null;
  (Array.isArray(json) ? json : json === null ? [] : [json]).forEach(walk);
  return out;
}

/** Digits that belong to a date in a spoken label: "16 Aug", "16 Aug 2025", "3:05 pm". They are not amounts. */
const DATE_PART = /\b\d{1,2} [A-Z][a-z]{2}( \d{4})?\b|\b\d{1,2}:\d{2}( [ap]m)?\b/gi;
/**
 * Doc 19 §4 doubles the sign with a word in the spoken label ("spent", "received"), because a screen reader reads a
 * bare "−" unreliably. So the word counts as the sign; the visible text carries the "+" or "−" itself.
 */
const MONEY_WORDS = /[+−]|\b(spent|received|came back|moved|Moved|owed)\b|in credit|Amount hidden/;

interface Options {
  /** Home has no header by design (brief §5). */
  noHeader?: boolean;
  /** Labels of controls that show a rupee figure and are not transaction rows (a hero, an account row, a summary). */
  notTransactionRows?: RegExp;
  /** True on a screen that lists transaction rows: each one must carry a sign word. */
  transactionRows?: boolean;
  /** Private figures that must not appear in any label or text (the screen masks them). */
  hidden?: string[];
  /** True on a report screen: each money label has a word, and each focus stop speaks the amounts it shows. */
  figures?: boolean;
  /** Headings that must be headers, besides the screen's title. */
  headers?: (string | RegExp)[];
  /** Each must match a spoken label. */
  spoken?: RegExp[];
  /** How many spoken labels match: every day, column or table row of a chart. */
  counts?: [RegExp, number][];
  /** Chart captions (C-13), and other lines that must be on screen. */
  texts?: (string | RegExp)[];
}

const AMOUNT = /[+−]?₹\d+(,\d+)*(\.\d\d)?/g;
/** A transaction row doubles its sign with a word instead (check 3), so its label carries the bare amount. */
const TRANSACTION_ROW = /^(₹[\d,.]+|Amount hidden) (spent|received|came back|moved),/;
const matches = (want: string | RegExp, text: string) => (typeof want === 'string' ? text === want : want.test(text));

function problems(s: Snapshot, o: Options = {}): string[] {
  const found: string[] = [];
  for (const c of s.controls) {
    if (c.role === undefined || c.role === 'none') found.push(`no role: ${c.kind} "${c.name}"`);
    if (c.name.trim() === '') found.push(`empty name: ${c.kind} with role ${c.role}`);
  }
  if (!o.noHeader && s.headers.length === 0) found.push('no header');
  for (const label of s.labels) {
    if (label.includes(MASKED_LABEL)) {
      const rest = label.replace(DATE_PART, '');
      if (/\d|₹/.test(rest)) found.push(`masked label holds a digit or a rupee sign: "${label}"`);
    }
  }
  for (const figure of o.hidden ?? []) {
    for (const text of [...s.labels, ...s.texts]) if (text.includes(figure)) found.push(`private figure ${figure} shown in "${text}"`);
  }
  if (o.transactionRows) {
    for (const c of s.controls) {
      if (c.kind !== 'pressable' || !/₹|Amount hidden/.test(c.name)) continue;
      if (o.notTransactionRows?.test(c.name)) continue;
      if (!MONEY_WORDS.test(c.name)) found.push(`money row without a sign word: "${c.name}"`);
    }
  }
  if (o.figures) {
    for (const label of s.labels) {
      if (label.includes('₹') && !/[A-Za-z]{2}/.test(label.replace(AMOUNT, ''))) {
        found.push(`money label with no word: "${label}"`);
      }
    }
    for (const { label, shown } of s.stops) {
      if (TRANSACTION_ROW.test(label)) continue;
      for (const amount of shown.flatMap((text) => text.match(AMOUNT) ?? [])) {
        if (!label.includes(amount)) found.push(`${amount} is shown but not spoken: "${label}"`);
      }
    }
  }
  for (const want of o.headers ?? []) if (!s.headers.some((h) => matches(want, h))) found.push(`not a header: ${want}`);
  for (const want of o.spoken ?? []) if (!s.labels.some((l) => want.test(l))) found.push(`nothing spoken matches ${want}`);
  for (const [want, n] of o.counts ?? []) {
    const got = s.labels.filter((l) => want.test(l)).length;
    if (got !== n) found.push(`${got} labels match ${want}, expected ${n}`);
  }
  for (const want of o.texts ?? []) if (!s.texts.some((t) => matches(want, t))) found.push(`not on screen: ${want}`);
  return found;
}

const unwrap = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
};

/** The private account's figures are odd, so no D-02 amount can equal them by chance. */
const WALLET_OPENING = paise(753100);
const WALLET_RECEIVED = paise(124700);
const PRIVATE_FIGURES = ['7,531', '1,247', '8,778'];

let loaded: LoadedDataset;
let services: AppServices;
let walletId: string;
let bankId: string;
let cardId: string;
let rows: Transaction[];
let receivedIntoWalletId: string;
let movedId: string;
let spentWithBackId: string;
let spentPlainId: string;
let foodId: string;
let shoppingId: string;
/** The D-02 figures of the current month behind their report drills. */
let spentQuery: DrillQuery;
let receivedQuery: DrillQuery;
let refundQuery: DrillQuery;
/** D-09: the July of more money back than spending, with one of its negative categories and days. */
let refunds: LoadedDataset;
let backCategory: CategoryRowView;
let backCategoryName: string;
let backDay: DayView;
/** A private account whose latest check is a fix, so account detail offers "Undo this fix" (Phase 3, BD-58). */
let fixedId: string;
/** Its balances before and after the fix. The gap itself (313) stays visible on a private account (D-05c). */
const FIXED_FIGURES = ['6,421', '6,108'];

beforeAll(async () => {
  loaded = await loadDataset(buildD02());
  services = loaded.services;
  walletId = unwrap(await services.accounts.create({ name: 'Wallet', subtype: 'cash', openingBalance: WALLET_OPENING, isPrivate: true }));
  const salary = (await services.categories.list({ kind: 'in' }))[0]!;
  const date = services.clock.today();
  receivedIntoWalletId = unwrap(
    await services.transactions.record({ chip: 'Received', amount: WALLET_RECEIVED, date, accountId: walletId, categoryId: salary.id }),
  );
  bankId = loaded.accountIds['Bank']!;
  cardId = loaded.accountIds['Card']!;
  rows = await transactionRepository(loaded.db).listAll();
  const backsOf = (id: string) => rows.filter((r) => r.backOfId === id);
  spentWithBackId = rows.find((r) => r.kind === 'out' && backsOf(r.id).length === 1)!.id;
  spentPlainId = rows.find((r) => r.kind === 'out' && r.payeeId !== null && backsOf(r.id).length === 0)!.id;
  movedId = rows.find((r) => r.kind === 'move' && r.fromAccountId !== SYSTEM_IDS.startingBalance)!.id;
  const categories = await services.categories.list({ kind: 'out' });
  foodId = categories.find((c) => c.name.startsWith('Food'))!.id;
  shoppingId = categories.find((c) => c.name === 'Shopping')!.id;
  const tin = unwrap(await services.accounts.create({ name: 'Tin', subtype: 'cash', openingBalance: paise(642100), isPrivate: true }));
  const prompt = unwrap(await services.balanceChecks.prepare(tin));
  unwrap(await services.balanceChecks.submit(tin, paise(610800), prompt.appBalance));
  fixedId = tin;
  const month = await services.reports.overview('this');
  spentQuery = month.spent.drillQuery!;
  receivedQuery = month.received.drillQuery!;
  refunds = await loadDataset(buildD09());
  const july = await refunds.services.reports.overview(JULY);
  refundQuery = july.spent.drillQuery!;
  backCategory = july.categories.find((c) => isNegative(c.amount.value!))!;
  backCategoryName = (await refunds.services.categories.list()).find((c) => c.id === backCategory.categoryId)!.name;
  backDay = july.daily.find((d) => isNegative(d.spent.value!))!;
});
afterAll(async () => {
  await loaded.db.close();
  await refunds.db.close();
});
beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

function mockNavigation() {
  return {
    navigate: jest.fn(),
    push: jest.fn(),
    goBack: jest.fn(),
    popToTop: jest.fn(),
    setOptions: jest.fn(),
    addListener: jest.fn(() => () => {}),
    isFocused: jest.fn(() => true),
    getState: jest.fn(() => ({ routeNames: [] as string[] })),
  };
}
type MockNavigation = Omit<ReturnType<typeof mockNavigation>, 'setOptions'> & { setOptions: (options: Record<string, unknown>) => void };

/**
 * Stands in for the native stack: the real `StackHeader` shows the options the screen sets (title, Hide all switch),
 * with a Back button, exactly as `RootNavigator` draws it.
 */
function StackHost({ title, children }: { title: string; children: (nav: MockNavigation) => ReactNode }) {
  const [options, setOptions] = useState<Record<string, unknown>>({ title });
  const nav = useMemo(() => {
    const base = mockNavigation();
    return {
      ...base,
      setOptions: (next: Record<string, unknown>) => {
        base.setOptions(next);
        setOptions((prev) => ({ ...prev, ...next }));
      },
    };
  }, []);
  return (
    <>
      <StackHeader
        {...({ navigation: nav, route: { key: 'k', name: title }, options, back: { title: 'Back' } } as unknown as NativeStackHeaderProps)}
      />
      {children(nav)}
    </>
  );
}

function Providers({ children, on = services }: { children: ReactNode; on?: AppServices }) {
  return (
    <ThemeProvider>
      <ServicesProvider services={on}>
        <ToastHost>
          <AddSheetHost>{children}</AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );
}

const stack = (title: string, make: (nav: MockNavigation) => ReactElement, on?: AppServices) => (
  <Providers on={on}>
    <StackHost title={title}>{(nav) => make(nav)}</StackHost>
  </Providers>
);

/** Waits until the loading skeleton and the "loading" progress bars are gone. */
async function settled() {
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
}

interface Case {
  name: string;
  element: () => ReactElement;
  /** Resolves when the screen has its data (a text or role that only the loaded screen has). */
  ready: () => Promise<unknown>;
  /** Presses the control that opens a sheet or a state worth auditing as well. */
  then?: () => Promise<unknown>;
  options?: Options | (() => Options);
}

const ALL_TIME = { params: { filter: { period: 'all' as const } } };

const OPENER = 'Open sheet under test';

/** A test-only button that opens the real add sheet from `AddSheetHost`, in the chip the case names. */
function AddOpener({ chip }: { chip: 'Spent' | 'Received' | 'Moved' }) {
  const { open } = useAddSheet();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={OPENER} onPress={() => open({ chip })}>
      <Text>open</Text>
    </Pressable>
  );
}

/** Presses the button that opens a sheet and waits for the sheet's own header. */
const pressAndWait = (name: string | RegExp, header: string | RegExp) => async () => {
  await fireEvent.press(await screen.findByRole('button', { name }));
  await screen.findByRole('header', { name: header });
};

/** The add sheet over its opener, with the chip's account list loaded. */
const addSheet = (chip: 'Spent' | 'Received' | 'Moved'): Case => ({
  name: `Add sheet: ${chip}`,
  element: () => (
    <Providers>
      <AddOpener chip={chip} />
    </Providers>
  ),
  ready: async () => screen.getByLabelText(OPENER),
  then: async () => {
    await fireEvent.press(screen.getByLabelText(OPENER));
    await screen.findAllByRole('radio');
  },
});

const CASES: Case[] = [
  {
    name: 'Home',
    element: () => (
      <Providers>
        <HomeScreen navigation={mockNavigation() as never} />
      </Providers>
    ),
    ready: () => screen.findByText('Money available'),
    options: { noHeader: true },
  },
  {
    name: 'Accounts',
    element: () => stack('Accounts', (nav) => <AccountsScreen navigation={nav as never} />),
    ready: () => screen.findByText('What you have'),
    options: { hidden: PRIVATE_FIGURES },
  },
  {
    name: 'AccountDetail (private account)',
    element: () => stack('Account', (nav) => <AccountDetailScreen navigation={nav as never} route={{ params: { accountId: walletId } } as never} />),
    ready: () => screen.findAllByText('Wallet'),
    options: { transactionRows: true, hidden: PRIVATE_FIGURES },
  },
  {
    name: 'AccountDetail (bank)',
    element: () => stack('Account', (nav) => <AccountDetailScreen navigation={nav as never} route={{ params: { accountId: bankId } } as never} />),
    ready: () => screen.findByText('Bank'),
    options: { transactionRows: true },
  },
  {
    name: 'AccountDetail (card)',
    element: () => stack('Account', (nav) => <AccountDetailScreen navigation={nav as never} route={{ params: { accountId: cardId } } as never} />),
    ready: () => settled(),
    options: { transactionRows: true },
  },
  {
    name: 'AccountDetail with "Undo this fix" (private account)',
    element: () => stack('Account', (nav) => <AccountDetailScreen navigation={nav as never} route={{ params: { accountId: fixedId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Undo this fix' }),
    options: { transactionRows: true, hidden: FIXED_FIGURES },
  },
  {
    name: 'Somewhere else (Outside per label)',
    element: () => stack('Somewhere else', (nav) => <OutsideScreen navigation={nav as never} />),
    ready: () => screen.findByRole('header', { name: 'Put in, somewhere untracked' }),
    then: async () => {
      screen.getByRole('button', { name: 'Put money somewhere untracked' });
    },
  },
  {
    name: 'AccountEditor (new)',
    element: () => stack('Add an account', (nav) => <AccountEditorScreen navigation={nav as never} route={{ params: undefined } as never} />),
    ready: () => screen.findAllByLabelText(/name/i),
  },
  {
    name: 'AccountEditor (edit, private)',
    element: () =>
      stack('Account', (nav) => <AccountEditorScreen navigation={nav as never} route={{ params: { accountId: walletId } } as never} />),
    ready: () => screen.findByDisplayValue('Wallet'),
    options: { hidden: PRIVATE_FIGURES },
  },
  {
    name: 'AccountSetup',
    element: () => stack('Account set-up', (nav) => <AccountSetupScreen navigation={nav as never} route={{} as never} />),
    ready: () => screen.findAllByText('Wallet'),
    options: { hidden: PRIVATE_FIGURES },
  },
  ...[
    ['Choose month', 'Choose a month'],
    ['Category filter, all categories', 'Filter by category'],
    ['Filter by account', 'Filter by account'],
    ['Filter by payee', 'Filter by payee'],
  ].map(
    ([button, header]): Case => ({
      name: `Transactions filter sheet: ${button}`,
      element: () => stack('Transactions', (nav) => <TransactionsScreen navigation={nav as never} route={ALL_TIME} />),
      ready: () => screen.findByTestId('transaction-list'),
      then: pressAndWait(button!, header!),
    }),
  ),
  {
    name: 'Transactions (with filter bar)',
    element: () => stack('Transactions', (nav) => <TransactionsScreen navigation={nav as never} route={ALL_TIME} />),
    ready: () => screen.findByTestId('transaction-list'),
    options: { transactionRows: true, notTransactionRows: /transactions?\b.*·/ },
  },
  {
    name: 'TransactionDetail (Received into the private account)',
    element: () => stack('Transaction', (nav) => <TransactionDetailScreen navigation={nav as never} route={{ params: { id: receivedIntoWalletId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Edit' }),
    options: { hidden: PRIVATE_FIGURES },
  },
  {
    name: 'TransactionDetail (Spent with money back)',
    element: () => stack('Transaction', (nav) => <TransactionDetailScreen navigation={nav as never} route={{ params: { id: spentWithBackId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Edit' }),
    options: { transactionRows: true },
  },
  {
    name: 'TransactionDetail: edit sheet over a Spent row',
    element: () => stack('Transaction', (nav) => <TransactionDetailScreen navigation={nav as never} route={{ params: { id: spentPlainId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Edit' }),
    then: async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
      await screen.findAllByRole('radio');
    },
  },
  {
    name: 'TransactionDetail: delete sheet',
    element: () => stack('Transaction', (nav) => <TransactionDetailScreen navigation={nav as never} route={{ params: { id: spentWithBackId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Delete' }),
    then: async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
      await screen.findByRole('button', { name: 'Keep it' });
    },
  },
  {
    name: 'TransactionDetail (Spent)',
    element: () => stack('Transaction', (nav) => <TransactionDetailScreen navigation={nav as never} route={{ params: { id: spentPlainId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Edit' }),
  },
  {
    name: 'TransactionDetail (Moved)',
    element: () => stack('Transaction', (nav) => <TransactionDetailScreen navigation={nav as never} route={{ params: { id: movedId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Edit' }),
  },
  {
    name: 'Settings',
    element: () => stack('Settings', (nav) => <SettingsScreen navigation={nav as never} route={{} as never} />),
    ready: () => settled(),
  },
  {
    name: 'Categories',
    element: () => stack('Categories', (nav) => <CategoriesScreen navigation={nav as never} route={{} as never} />),
    ready: () => screen.findByText('Create a category'),
  },
  {
    name: 'CategoryEditor (new)',
    element: () => stack('New category', (nav) => <CategoryEditorScreen navigation={nav as never} route={{ params: undefined } as never} />),
    ready: () => screen.findAllByLabelText(/name/i),
  },
  {
    name: 'CategoryEditor (edit) with the Merge section',
    element: () =>
      stack('Category', (nav) => <CategoryEditorScreen navigation={nav as never} route={{ params: { categoryId: foodId } } as never} />),
    ready: () => screen.findByText('Merge'),
  },
  {
    name: 'CategoryEditor: merge sheet from the Merge section',
    element: () =>
      stack('Category', (nav) => <CategoryEditorScreen navigation={nav as never} route={{ params: { categoryId: foodId } } as never} />),
    ready: () => screen.findByText('Merge'),
    then: async () => {
      await fireEvent.press(screen.getAllByRole('button', { name: /^Merge into / })[0]!);
      await screen.findByRole('header', { name: /^Merge .* into .*?$/ });
    },
  },
  {
    name: 'Onboarding',
    element: () => stack('Getting started', (nav) => <OnboardingScreen navigation={nav as never} />),
    ready: () => screen.findAllByText('Wallet'),
    options: { hidden: PRIVATE_FIGURES },
  },
  {
    name: 'Add button (FAB)',
    element: () => (
      <Providers>
        <Fab onPress={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByRole('button', { name: 'Add a transaction' }),
    options: { noHeader: true },
  },
  // Sheets
  addSheet('Spent'),
  addSheet('Received'),
  addSheet('Moved'),
  {
    name: 'Category picker sheet',
    element: () => (
      <Providers>
        <CategoryPickerSheet visible kind="out" selectedId={foodId as never} onPick={() => {}} onCreate={() => {}} onClose={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByRole('header', { name: 'Category' }),
  },
  {
    name: 'Account picker sheet (with Somewhere else)',
    element: () => (
      <Providers>
        <AccountPickerSheet visible field="to" selectedId={bankId as never} allowOutside onAdd={() => {}} onPick={() => {}} onClose={() => {}} />
      </Providers>
    ),
    ready: () => screen.findAllByText('Wallet'),
    options: { hidden: PRIVATE_FIGURES },
  },
  {
    name: 'Date sheet',
    element: () => (
      <Providers>
        <DateSheet visible selected="2026-08-10" today="2026-08-16" onPick={() => {}} onClose={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByRole('header', { name: 'When was it?' }),
  },
  {
    name: 'Time sheet',
    element: () => (
      <Providers>
        <TimeSheet visible time="09:30" date="2026-08-10" today="2026-08-16" nowTime="14:00" onSet={() => {}} onClose={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByRole('header', { name: 'What time?' }),
  },
  {
    name: 'Linked amount sheet',
    element: () => (
      <Providers>
        <LinkedAmountSheet visible records={['money back of ₹500 on 12 Aug']} onSave={() => {}} onBack={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByRole('header', { name: 'Change a linked amount?' }),
  },
  {
    name: 'Merge sheet',
    element: () => (
      <Providers>
        <MergeCategorySheet visible source={{ id: foodId, name: 'Food' }} target={{ id: shoppingId, name: 'Shopping' }} onClose={() => {}} onMerged={() => {}} />
      </Providers>
    ),
    ready: async () => {
      await screen.findByRole('header', { name: /merge/i });
      await settled();
    },
  },
  {
    name: 'Confirm sheet',
    element: () => (
      <Providers>
        <ConfirmSheet visible title="Delete this?" body={'This removes the entry.\nUndo is offered.'} confirmLabel="Delete" onConfirm={() => {}} onClose={() => {}} message="Try again." />
      </Providers>
    ),
    ready: () => screen.findByRole('header', { name: 'Delete this?' }),
  },
  {
    name: 'Rename category sheet',
    element: () => (
      <Providers>
        <RenameCategorySheet visible category={{ id: foodId, name: 'Food', updatedAt: '2026-08-16T12:00:00+05:30' as never }} onClose={() => {}} onRenamed={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByDisplayValue('Food'),
  },
  {
    name: 'Create category sheet',
    element: () => (
      <Providers>
        <CreateCategorySheet visible kind="out" initialName="Pets" onBack={() => {}} onCreated={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByDisplayValue('Pets'),
  },
  {
    name: 'Quick account sheet',
    element: () => (
      <Providers>
        <QuickAccountSheet visible field="from" savesEntry={false} onBack={() => {}} onCreated={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByRole('header', { name: 'Add an account first' }),
  },
  {
    name: 'Outside label sheet',
    element: () => (
      <Providers>
        <OutsideLabelSheet visible label="" onChange={() => {}} onClose={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByRole('header', { name: 'What is it for?' }),
  },
  {
    name: 'Outside label sheet with a typed label',
    element: () => (
      <Providers>
        <OutsideLabelSheet visible label="Gold scheme" onChange={() => {}} onClose={() => {}} />
      </Providers>
    ),
    ready: () => screen.findByDisplayValue('Gold scheme'),
    then: async () => {
      screen.getByLabelText('Your own label');
      screen.getByRole('button', { name: 'Use this label' });
    },
  },
  {
    name: 'Balance check sheet from account detail, with a difference typed',
    element: () => stack('Account', (nav) => <AccountDetailScreen navigation={nav as never} route={{ params: { accountId: bankId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Check this balance' }),
    then: async () => {
      await pressAndWait('Check this balance', 'Check Bank')();
      // Hide all leaves nothing to type: the sheet says why instead (OQ3-3).
      if ((await services.preferences.get()).hideAll) {
        await screen.findByLabelText(`App thinks you have, ${MASKED_LABEL}`);
        return;
      }
      await fireEvent.changeText(await screen.findByLabelText('Actual amount counted'), '1');
      await screen.findByText(/less than expected|more than expected/);
      screen.getByRole('button', { name: /^Record .*₹/ });
    },
  },
  {
    name: 'Money came back sheet with an amount typed',
    element: () => stack('Transaction', (nav) => <TransactionDetailScreen navigation={nav as never} route={{ params: { id: spentPlainId } } as never} />),
    ready: () => screen.findByRole('button', { name: 'Mark money came back' }),
    then: async () => {
      await pressAndWait('Mark money came back', 'Money came back')();
      await fireEvent.changeText(screen.getByLabelText('Amount that came back'), '1');
    },
  },
  {
    name: 'Settings: balance check chooser',
    element: () => stack('Settings', (nav) => <SettingsScreen navigation={nav as never} route={{} as never} />),
    ready: () => settled(),
    then: async () => {
      await pressAndWait(/^Balance check/, 'Check which account?')();
      await screen.findByRole('button', { name: /^Tin/ });
    },
    options: { hidden: [...PRIVATE_FIGURES, ...FIXED_FIGURES] },
  },
];

const JULY: MonthKey = { month: '2026-07' };
const signed = (value: number) => formatMoneyRow(paise(value), value < 0 ? '−' : 'none');
/** A string as a pattern: amounts carry "+" and ".". */
const exact = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

const overview = (month: MonthKey, on?: AppServices) =>
  stack('Overview', (nav) => <OverviewScreen navigation={nav as never} route={{ params: { month } }} />, on);
const whereItGoes = (month: MonthKey, on?: AppServices) =>
  stack('Where it goes', (nav) => <WhereItGoesScreen navigation={nav as never} route={{ params: { month } }} />, on);
const split = (month: MonthKey, essential: boolean, on?: AppServices) =>
  stack(essential ? 'Must-pay' : 'Flexible', (nav) => <SplitScreen navigation={nav as never} route={{ params: { month, essential } }} />, on);
const categoryScreen = (month: MonthKey, categoryId: () => string, on?: AppServices) =>
  stack('Category', (nav) => <CategoryReportScreen navigation={nav as never} route={{ params: { month, categoryId: categoryId() } }} />, on);
const drillList = (query: () => DrillQuery, title: string, on?: AppServices) =>
  stack(title, (nav) => <DrillListScreen navigation={nav as never} route={{ params: { query: query(), title } }} />, on);

/** The first of the buttons with this name: a summary row and a must-pay row share "Money spent". */
const button = async (name: RegExp) => (await screen.findAllByRole('button', { name }))[0]!;
const openPanel = (name: RegExp, header: string) => async () => {
  await fireEvent.press(await button(name));
  await screen.findByRole('header', { name: header });
  await screen.findByLabelText(/^Period, /);
};
const openTable = async () => {
  await fireEvent.press(screen.getByRole('button', { name: 'View as table' }));
};

const CATEGORY_CAPTION_TEXT = 'Compare categories to see where the money went.';
const DAILY_CAPTION_TEXT = 'See which days cost the most.';
const COLUMNS_CAPTION_TEXT = 'Compare this category month by month.';
/** A bar is one focus stop that says its name, amount, share and group. */
const BAR = /^[^,]+, ₹[\d,.]+, \d+% of spending, (Must-pay|Flexible)$/;
const AUG_DAY = /^\d{1,2} Aug, (₹[\d,.]+ spent|nothing spent|not yet)$/;
const AUG_ROW = /^\d{1,2} Aug, ₹[\d,.]+$/;
const COLUMN = /^[A-Z][a-z]+ \d{4}: −?₹[\d,.]+$/;
const COLUMN_ROW = /^[A-Z][a-z]{2} \d{4}, −?₹[\d,.]+$/;
const COLUMN_BUTTONS = /^[A-Z][a-z]+ \d{4}: /;

const PHASE4_CASES: Case[] = [
  {
    name: "Home's Spent block",
    element: () => (
      <Providers>
        <HomeScreen navigation={mockNavigation() as never} />
      </Providers>
    ),
    ready: () => button(/^Spent this month, /),
    options: { noHeader: true, figures: true, spoken: [/^Spent this month, ₹[\d,.]+\. .*Opens the month\.$/] },
  },
  {
    name: 'Reports hub',
    element: () => stack('Reports', (nav) => <ReportsHubScreen navigation={nav as never} />),
    ready: () => button(/^Overview/),
    options: { figures: true, headers: ['Reports'], spoken: [/^Overview, ₹[\d,.]+ spent so far$/] },
  },
  {
    name: 'Overview: summary, bars and calendar with its table',
    element: () => overview('this'),
    ready: () => button(/^Money spent, /),
    then: async () => {
      await fireEvent.press(screen.getByRole('button', { name: /^3 Aug, / }));
      await openTable();
    },
    options: {
      figures: true,
      headers: ['The month so far', 'Every category', 'Must-pay and flexible', 'Daily spending', 'Day', 'Spent'],
      texts: [CATEGORY_CAPTION_TEXT, DAILY_CAPTION_TEXT, /^3 Aug: ₹[\d,.]+ spent$/],
      spoken: [BAR, /^Not recorded, ₹313, /, /^Money received, ₹/, /^Kept, .*, \+₹/, /^Must-pay, .*, ₹/],
      counts: [
        [AUG_DAY, 31],
        [AUG_ROW, 16],
      ],
    },
  },
  {
    name: 'Overview: the Kept panel',
    element: () => overview('this'),
    ready: () => button(/^Money spent, /),
    then: openPanel(/^Kept, /, 'Kept'),
    options: { figures: true, spoken: [/^Money received, ₹[\d,.]+$/, /^Money spent, ₹[\d,.]+$/, /^Kept, \+₹/] },
  },
  {
    name: 'Overview: the Spent but not recorded panel',
    element: () => overview('this'),
    ready: () => button(/^Money spent, /),
    then: openPanel(/^Spent but not recorded, /, 'Spent but not recorded'),
    options: { figures: true, spoken: [/^Found on 16 Aug, ₹313$/, /^Spent but not recorded, ₹313$/] },
  },
  {
    name: 'Where it goes',
    element: () => whereItGoes('this'),
    ready: () => button(/^Top three categories in /),
    options: {
      figures: true,
      headers: ['Every category', 'Must-pay and flexible'],
      texts: [CATEGORY_CAPTION_TEXT],
      spoken: [/^Top three categories in Aug 2026, \d+%$/, BAR, /^This month$/, /^Money spent, .*, ₹/],
    },
  },
  {
    name: 'Where it goes: the top three panel',
    element: () => whereItGoes('this'),
    ready: () => button(/^Top three categories in /),
    then: openPanel(/^Top three categories in /, 'Top three categories'),
    options: { figures: true, spoken: [/^Categorised spending, ₹/, /^Share of the top three, \d+%$/] },
  },
  ...[true, false].map(
    (essential): Case => ({
      name: `Split page: ${essential ? 'Must-pay' : 'Flexible'}`,
      element: () => split('this', essential),
      ready: () => screen.findByRole('header', { name: 'Categories' }),
      options: {
        figures: true,
        headers: ['Categories'],
        texts: [CATEGORY_CAPTION_TEXT],
        spoken: [/^[^,]+, ₹[\d,.]+, \d+% of all spending$/],
      },
    }),
  ),
  {
    name: 'Category screen: columns and their table',
    element: () => categoryScreen('this', () => foodId),
    ready: () => button(COLUMN_BUTTONS),
    then: openTable,
    options: {
      figures: true,
      transactionRows: true,
      notTransactionRows: COLUMN_BUTTONS,
      headers: ['Food & Groceries in Aug 2026', /^\d+ transactions$/, 'Month', 'Spent'],
      texts: [COLUMNS_CAPTION_TEXT],
      counts: [
        [COLUMN, 6],
        [COLUMN_ROW, 6],
      ],
    },
  },
  {
    name: 'Drill list: money spent',
    element: () => drillList(() => spentQuery, 'Money spent'),
    ready: () => screen.findByTestId('drill-list'),
    options: {
      figures: true,
      transactionRows: true,
      headers: ['Money spent', 'Today'],
      texts: [/^\d+ transactions · ₹[\d,.]+ spent/],
    },
  },
  {
    name: 'Drill list: money received, with the private row',
    element: () => drillList(() => receivedQuery, 'Money received'),
    ready: () => screen.findByTestId('drill-list'),
    options: {
      figures: true,
      transactionRows: true,
      headers: ['Money received', 'Today'],
      spoken: [/^Amount hidden received, /],
      hidden: PRIVATE_FIGURES,
    },
  },
  {
    name: 'About',
    element: () => stack('About', (nav) => <AboutScreen navigation={nav as never} route={{} as never} />),
    ready: () => screen.findByRole('button', { name: 'What this cannot do' }),
    options: { headers: ['Principles'] },
  },
  {
    name: 'Limitations list',
    element: () => stack('What this cannot do', (nav) => <LimitationsScreen navigation={nav as never} route={{} as never} />),
    ready: () => screen.findByRole('header', { name: 'Known limits' }),
    options: { headers: ['Known limits'], spoken: [/^One currency, Rupees only$/] },
  },
];

/** D-09 July: ₹38,000 spent against ₹42,000 back, so Spent and several categories and days are below zero. */
const REFUND_CASES: Case[] = [
  {
    name: 'Overview: a negative month, its bars, days and table',
    element: () => overview(JULY, refunds.services),
    ready: () => button(/^Money spent, /),
    then: openTable,
    options: () => ({
      figures: true,
      headers: ['Every category', 'Daily spending'],
      texts: ['−₹4,000', CATEGORY_CAPTION_TEXT, DAILY_CAPTION_TEXT],
      spoken: [
        /^Money spent, −₹4,000$/,
        new RegExp(`^${backCategoryName}, ${signed(backCategory.amount.value!)}, .*More came back`),
        new RegExp(`^\\d{1,2} Jul, ${signed(backDay.spent.value!)} spent$`),
        new RegExp(`^\\d{1,2} Jul, ${signed(backDay.spent.value!)}$`),
      ],
      counts: [
        [/^\d{1,2} Jul, (−?₹[\d,.]+ spent|nothing spent)$/, 31],
        [/^\d{1,2} Jul, −?₹[\d,.]+$/, 31],
      ],
    }),
  },
  {
    name: 'Overview: the Kept panel of a negative month',
    element: () => overview(JULY, refunds.services),
    ready: () => button(/^Money spent, /),
    then: openPanel(/^Kept, /, 'Kept'),
    options: { figures: true, spoken: [/^Money spent, −₹4,000$/] },
  },
  {
    name: 'Where it goes in a negative month',
    element: () => whereItGoes(JULY, refunds.services),
    ready: () => button(/^Top three categories in /),
    options: () => ({
      figures: true,
      spoken: [new RegExp(`^${backCategoryName}, ${signed(backCategory.amount.value!)}, `), /^Money spent, .*, −₹4,000$/],
    }),
  },
  {
    name: 'Split page with a negative category',
    element: () => stack('Split', (nav) => <SplitScreen navigation={nav as never} route={{ params: { month: JULY, essential: backCategory.mustPay } }} />, refunds.services),
    ready: () => screen.findByRole('header', { name: 'Categories' }),
    options: () => ({ figures: true, spoken: [new RegExp(`^${backCategoryName}, ${signed(backCategory.amount.value!)}, `)] }),
  },
  {
    name: 'Category screen of a negative category',
    element: () => categoryScreen(JULY, () => backCategory.categoryId, refunds.services),
    ready: () => button(COLUMN_BUTTONS),
    then: openTable,
    options: () => ({
      figures: true,
      transactionRows: true,
      notTransactionRows: COLUMN_BUTTONS,
      texts: [exact(signed(backCategory.amount.value!))],
      spoken: [exact(`July 2026: ${signed(backCategory.amount.value!)}`), exact(`Jul 2026, ${signed(backCategory.amount.value!)}`)],
    }),
  },
  {
    name: 'Drill list of a negative month',
    element: () => drillList(() => refundQuery, 'Money spent', refunds.services),
    ready: () => screen.findByTestId('drill-list'),
    options: { figures: true, transactionRows: true, texts: [/· −₹4,000 spent \(net of ₹42,000 came back\)$/] },
  },
];

function resolveOptions(c: Case): Options {
  return typeof c.options === 'function' ? c.options() : (c.options ?? {});
}

async function audit(c: Case) {
  const utils = await render(c.element());
  await c.ready();
  if (c.then) await c.then();
  await settled();
  const found = problems(snapshot(), resolveOptions(c));
  utils.unmount();
  expect(found).toEqual([]);
}

/** Sheets are headed by their own title; the screens by the stack header (or by none on Home). */
describe.each([false, true])('Phase 2 accessibility sweep, Hide all %s', (hideAll) => {
  beforeAll(async () => {
    unwrap(await services.preferences.setHideAll(hideAll));
  });

  it.each(CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => audit(c));
});

describe.each([false, true])('Phase 4 accessibility sweep, Hide all %s', (hideAll) => {
  beforeAll(async () => {
    unwrap(await services.preferences.setHideAll(hideAll));
  });

  it.each(PHASE4_CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => audit(c));
});

describe('Phase 4 accessibility sweep over D-09 July', () => {
  it.each(REFUND_CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => audit(c));
});

describe('the audit itself', () => {
  it('flags a pressable with no role or name, an unlabelled input, a masked label with digits, and a missing header', async () => {
    await render(
      <>
        <Pressable onPress={() => {}} />
        <Pressable disabled onPress={() => {}} />
        <Pressable accessibilityRole="button" onPress={() => {}}>
          <Text>   </Text>
        </Pressable>
        <TextInput />
        <Pressable accessibilityRole="button" accessibilityLabel="Amount hidden, ₹5,000" onPress={() => {}} />
      </>,
    );
    expect(problems(snapshot())).toEqual([
      'no role: pressable ""',
      'empty name: pressable with role undefined',
      'no role: pressable ""',
      'empty name: pressable with role undefined',
      'empty name: pressable with role button',
      'empty name: input with role text',
      'no header',
      'masked label holds a digit or a rupee sign: "Amount hidden, ₹5,000"',
    ]);
  });

  it('sees the masked label of the private account, so the masking check is not vacuous', async () => {
    unwrap(await services.preferences.setHideAll(false));
    await render(stack('Accounts', (nav) => <AccountsScreen navigation={nav as never} />));
    await screen.findByText('What you have');
    expect(snapshot().labels).toContain('Wallet, Private · Cash · never checked, Amount hidden');
  });

  it('flags a money row with no sign word', () => {
    const s: Snapshot = { controls: [{ kind: 'pressable', role: 'button', name: 'Eating Out, ₹42' }], headers: ['x'], labels: [], texts: [], stops: [] };
    expect(problems(s, { transactionRows: true })).toEqual(['money row without a sign word: "Eating Out, ₹42"']);
  });

  it('flags a bare figure, a dropped minus, a heading that is no header and a chart without its values', () => {
    const s: Snapshot = {
      controls: [],
      headers: ['x'],
      labels: ['₹42', 'Money spent, ₹4,000'],
      texts: [],
      stops: [{ label: 'Money spent, ₹4,000', shown: ['Money spent', '−₹4,000'] }],
    };
    expect(problems(s, { figures: true, headers: ['Day'], counts: [[/^\d Aug, /, 2]], texts: ['A caption'] })).toEqual([
      'money label with no word: "₹42"',
      '−₹4,000 is shown but not spoken: "Money spent, ₹4,000"',
      'not a header: Day',
      '0 labels match /^\\d Aug, /, expected 2',
      'not on screen: A caption',
    ]);
  });
});

describe('no literal font size in src/app (tokens only, doc 13)', () => {
  const root = path.resolve(__dirname, '..');
  const theme = path.join(root, 'theme') + path.sep;
  const files: string[] = [];
  const collect = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') collect(full);
      } else if (/\.tsx?$/.test(entry.name)) {
        files.push(full);
      }
    }
  };
  collect(root);

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it('has no `fontSize:` followed by a number outside src/app/theme', () => {
    const offenders: string[] = [];
    for (const file of files) {
      if (file.startsWith(theme)) continue; // The token file itself holds the numbers.
      fs.readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/fontSize\s*:\s*\d/.test(line)) offenders.push(`${path.relative(root, file)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
