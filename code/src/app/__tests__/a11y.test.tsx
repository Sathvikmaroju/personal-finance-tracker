/// <reference types="node" />
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import fs from 'node:fs';
import path from 'node:path';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, Text, TextInput } from 'react-native';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import type { AppServices } from '../../application/createServices';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { SYSTEM_IDS, type Transaction } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import { buildD02 } from '../../testfixtures/d02';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { ToastHost } from '../components/ToastHost';
import { Fab } from '../components/Fab';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { MASKED_LABEL } from '../format/money';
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
import { AccountSetupScreen } from '../screens/settings/AccountSetupScreen';
import { CategoriesScreen } from '../screens/settings/CategoriesScreen';
import { CategoryEditorScreen } from '../screens/settings/CategoryEditorScreen';
import { MergeCategorySheet } from '../screens/settings/MergeCategorySheet';
import { RenameCategorySheet } from '../screens/settings/RenameCategorySheet';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { TransactionDetailScreen } from '../screens/transactions/TransactionDetailScreen';
import { TransactionsScreen } from '../screens/transactions/TransactionsScreen';
import { ThemeProvider } from '../theme/ThemeProvider';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.setTimeout(120000);

/**
 * Accessibility sweep over every Phase 2 screen and sheet (phase-2 Task 44; doc 19; brief §2.10; BD-46, D-05c, D-05e).
 * Each screen renders on real services over D-02 plus one private account, once with Hide all off and once with it on.
 * The checks read the rendered host tree (`toJSON`), the way a screen reader sees it:
 *  1. every pressable, switch and text input has an accessible role and a non-empty name;
 *  2. a masked amount leaves no digit or "₹" in the label that carries "Amount hidden", and the private figures
 *     never appear in any label or text on a screen that lists them;
 *  3. every money row (a transaction row) says "+", "−", "Moved", "owed", "in credit" or "Amount hidden";
 *  4. every screen has a header (role "header"), except Home, which has none by design (brief §5: "Home (no header)");
 *  5. no source file under src/app (outside src/app/theme) holds a literal `fontSize:` number.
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

function snapshot(): Snapshot {
  const out: Snapshot = { controls: [], headers: [], labels: [], texts: [] };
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
}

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
});
afterAll(async () => {
  await loaded.db.close();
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

function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <AddSheetHost>{children}</AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );
}

const stack = (title: string, make: (nav: MockNavigation) => ReactElement) => (
  <Providers>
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

function resolveOptions(c: Case): Options {
  return typeof c.options === 'function' ? c.options() : (c.options ?? {});
}

/** Sheets are headed by their own title; the screens by the stack header (or by none on Home). */
describe.each([false, true])('Phase 2 accessibility sweep, Hide all %s', (hideAll) => {
  beforeAll(async () => {
    unwrap(await services.preferences.setHideAll(hideAll));
  });

  it.each(CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const utils = await render(c.element());
    await c.ready();
    if (c.then) await c.then();
    await settled();
    const found = problems(snapshot(), resolveOptions(c));
    utils.unmount();
    expect(found).toEqual([]);
  });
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
    const s: Snapshot = { controls: [{ kind: 'pressable', role: 'button', name: 'Eating Out, ₹42' }], headers: ['x'], labels: [], texts: [] };
    expect(problems(s, { transactionRows: true })).toEqual(['money row without a sign word: "Eating Out, ₹42"']);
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
