import { seededIdGenerator } from '../../../testfixtures/ids';
import { MAX_BALANCE_PAISE, MAX_ENTRY_PAISE } from '../../amountBounds';
import { SYSTEM_IDS, type Account, type Category, type CommitmentId } from '../../entities';
import { paise } from '../../money';
import { normalizePayeeName, type Payee } from '../../payees';
import type { Commitment } from '../../planning';
import { parseCsv, writeCsv } from '../csv';
import {
  ACCOUNT_COLUMNS,
  accountRecord,
  CATEGORY_COLUMNS,
  categoryRecord,
  COMMITMENT_COLUMNS,
  commitmentRecord,
  PAYEE_COLUMNS,
  payeeRecord,
  TRANSACTION_COLUMNS,
} from '../csvRows';
import { planReferences, type ReferenceContext } from '../importReferences';
import type { CsvFile, CsvRecord } from '../types';

const ids = seededIdGenerator('pf-tracker-v1:importReferences');
const AT = '2026-08-01T10:00:00+05:30';
const TODAY = '2026-08-16';

const account = (over: Partial<Account> = {}): Account => ({
  id: ids(),
  name: 'Bank',
  icon: 'bank',
  class: 'asset',
  subtype: 'bank',
  countsAsAvailable: true,
  dueDay: null,
  isSystem: false,
  isArchived: false,
  isPrivate: false,
  sortOrder: 1,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const card = (over: Partial<Account> = {}): Account =>
  account({ name: 'Card', icon: 'card', class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 5, ...over });

const category = (over: Partial<Category> = {}): Category => ({
  id: ids(),
  name: 'Pets',
  icon: 'tag',
  kind: 'out',
  essentialDefault: false,
  repeatingDefault: false,
  isSystem: false,
  sortOrder: 20,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const payee = (name: string, over: Partial<Payee> = {}): Payee => ({
  id: ids(),
  name,
  normalizedName: normalizePayeeName(name),
  usualCategoryId: null,
  timesUsed: 1,
  firstSeen: AT,
  lastSeen: AT,
  ...over,
});

const bill = (over: Partial<Commitment> = {}): Commitment => ({
  id: ids() as CommitmentId,
  name: 'Rent',
  kind: 'out',
  payeeId: null,
  categoryId: FOOD.id,
  accountId: null,
  toAccountId: null,
  expected: paise(150000),
  cadence: 'monthly',
  anchor: '2026-08-05',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const system = (id: string, over: Partial<Account> = {}): Account =>
  account({ id, name: id, icon: 'wallet', class: 'system', subtype: 'system', countsAsAvailable: false, isSystem: true, sortOrder: 0, ...over });

const BANK = account();
const FOOD = category({ name: 'Food & Groceries', icon: 'food' });
const INTEREST = category({ id: SYSTEM_IDS.interest, name: 'Interest & charges', icon: 'interest', isSystem: true });
const NOT_RECORDED = category({ id: SYSTEM_IDS.notRecorded, name: 'Not recorded', icon: 'not_recorded', isSystem: true });
const START = system(SYSTEM_IDS.startingBalance, { name: 'StartingBalance' });
const OUTSIDE = system(SYSTEM_IDS.outside, { name: 'Somewhere else (not tracked)' });
const MART = payee('Fresh Mart');

const ctx = (over: Partial<ReferenceContext> = {}): ReferenceContext => ({
  accounts: [START, OUTSIDE, BANK],
  categories: [INTEREST, NOT_RECORDED, FOOD],
  payees: [MART],
  commitments: [],
  today: TODAY,
  ...over,
});

/** Through the real writer and parser, as an export file arrives. */
function file(columns: readonly string[], records: readonly CsvRecord[], header: boolean = true): CsvFile {
  const text = writeCsv({ scope: 'all' }, columns, records);
  const parsed = parseCsv(header ? text : text.slice(text.indexOf('\r\n') + 2));
  if (!parsed.ok) throw new Error('test file does not parse');
  return parsed.value;
}

const accountsFile = (...rows: Account[]) => file(ACCOUNT_COLUMNS, rows.map(accountRecord));
const categoriesFile = (...rows: Category[]) => file(CATEGORY_COLUMNS, rows.map(categoryRecord));
const payeesFile = (...rows: Payee[]) => file(PAYEE_COLUMNS, rows.map(payeeRecord));
const billsFile = (...rows: Commitment[]) => file(COMMITMENT_COLUMNS, rows.map(commitmentRecord));

/** One record with one cell replaced. */
const withCell = (columns: readonly string[], record: CsvRecord, column: string, value: string): CsvRecord =>
  record.map((cell, i) => (columns[i] === column ? value : cell));

const plan = (files: readonly CsvFile[], over: Partial<ReferenceContext> = {}) =>
  planReferences(files, ctx(over), seededIdGenerator('pf-tracker-v1:importReferences:plan'));

describe('accounts', () => {
  it('adds a new account and makes it resolvable', () => {
    const wallet = account({ name: 'Wallet', icon: 'wallet', subtype: 'upi_wallet' });

    const result = plan([accountsFile(wallet)]);

    expect(result.accounts).toEqual([wallet]);
    expect(result.resolvable.accounts.has(wallet.id)).toBe(true);
    expect(result.resolvable.accounts.has(BANK.id)).toBe(true);
    expect([result.read, result.skipped, result.issues]).toEqual([1, 0, []]);
  });

  it('refuses a loan account with its row number and keeps its ID as refused', () => {
    const loan = account({ name: 'Loan', icon: 'bank', class: 'owed', subtype: 'loan', countsAsAvailable: false });

    const result = plan([accountsFile(loan)]);

    expect(result.issues).toEqual([{ file: 'accounts', row: 3, id: loan.id, reason: 'loan_row' }]);
    expect([...result.refused]).toEqual([loan.id]);
    expect(result.accounts).toEqual([]);
    expect(result.resolvable.accounts.has(loan.id)).toBe(false);
  });

  it('refuses a card without a due day', () => {
    const bare = card({ dueDay: null });

    const result = plan([accountsFile(bare)]);

    expect(result.issues).toEqual([{ file: 'accounts', row: 3, id: bare.id, reason: 'card_without_due_day' }]);
    expect(result.refused.has(bare.id)).toBe(true);
  });

  it('refuses an active name that clashes, without regard to case', () => {
    const clash = account({ name: 'BANK' });

    const result = plan([accountsFile(clash)]);

    expect(result.issues).toEqual([{ file: 'accounts', row: 3, id: clash.id, reason: 'name_clash' }]);
    expect(result.refused.has(clash.id)).toBe(true);
  });

  it('refuses the second of two new active accounts with one name', () => {
    const first = account({ name: 'Cash Box' });
    const second = account({ name: 'cash box' });

    const result = plan([accountsFile(first, second)]);

    expect(result.accounts).toEqual([first]);
    expect(result.issues).toEqual([{ file: 'accounts', row: 4, id: second.id, reason: 'name_clash' }]);
  });

  it('lets an archived account share a name: the unique name is for active accounts only', () => {
    const old = account({ name: 'Bank', isArchived: true, countsAsAvailable: false });

    const result = plan([accountsFile(old)]);

    expect(result.issues).toEqual([]);
    expect(result.accounts).toEqual([old]);
  });

  it('refuses an icon the app does not have', () => {
    const odd = account({ name: 'Odd', icon: 'rocket' });

    expect(plan([accountsFile(odd)]).issues).toEqual([{ file: 'accounts', row: 3, id: odd.id, reason: 'invalid_shape' }]);
  });
});

describe('categories', () => {
  it('refuses a new category whose name clashes, without regard to case', () => {
    const clash = category({ name: 'food & groceries' });

    const result = plan([categoriesFile(clash)]);

    expect(result.issues).toEqual([{ file: 'categories', row: 3, id: clash.id, reason: 'name_clash' }]);
    expect(result.refused.has(clash.id)).toBe(true);
    expect(result.resolvable.categories.has(clash.id)).toBe(false);
  });

  it('refuses the name of a system category', () => {
    const clash = category({ name: 'Not recorded' });

    expect(plan([categoriesFile(clash)]).issues.map((i) => i.reason)).toEqual(['name_clash']);
  });

  it('refuses an icon the app does not have, and adds the rest', () => {
    const odd = category({ name: 'Odd', icon: 'rocket' });
    const pets = category();

    const result = plan([categoriesFile(odd, pets)]);

    expect(result.categories).toEqual([pets]);
    expect(result.issues).toEqual([{ file: 'categories', row: 3, id: odd.id, reason: 'invalid_shape' }]);
  });
});

describe('names, as the app compares them: trimmed of every white space', () => {
  it.each([
    ['a tab', '\t'],
    ['a no-break space', '\u00a0'],
  ])('refuses a category that differs only by %s', (_, mark) => {
    const after = category({ name: `Food & Groceries${mark}` });
    const before = category({ name: `${mark}food & groceries` });

    const result = plan([categoriesFile(after, before)]);

    expect(result.categories).toEqual([]);
    expect(result.issues.map((i) => i.reason)).toEqual(['name_clash', 'name_clash']);
  });

  it.each([
    ['a tab', '\t'],
    ['a no-break space', '\u00a0'],
  ])('refuses an active account that differs only by %s', (_, mark) => {
    const after = account({ name: `Bank${mark}` });
    const before = account({ name: `${mark}bank` });

    const result = plan([accountsFile(after, before)]);

    expect(result.accounts).toEqual([]);
    expect(result.issues.map((i) => i.reason)).toEqual(['name_clash', 'name_clash']);
  });

  it('stores a new name trimmed, and clashes a later row with it', () => {
    const pets = category({ name: 'Pets\u00a0' });
    const again = category({ name: 'pets' });
    const wallet = account({ name: 'Wallet\t', icon: 'wallet', subtype: 'upi_wallet' });
    const second = account({ name: 'wallet' });

    const result = plan([categoriesFile(pets, again), accountsFile(wallet, second)]);

    expect(result.categories.map((c) => c.name)).toEqual(['Pets']);
    expect(result.accounts.map((a) => a.name)).toEqual(['Wallet']);
    expect(result.issues.map((i) => [i.file, i.row, i.reason])).toEqual([
      ['categories', 4, 'name_clash'],
      ['accounts', 4, 'name_clash'],
    ]);
  });

  it('refuses a name of white space only', () => {
    const result = plan([categoriesFile(category({ name: '\t\u00a0' })), accountsFile(account({ name: '\u00a0' }))]);

    expect(result.issues.map((i) => i.reason)).toEqual(['invalid_shape', 'invalid_shape']);
  });
});

describe('existing and repeated IDs', () => {
  it('skips an existing ID and keeps the stored row, even when the file renames it (T-115)', () => {
    const renamed = { ...BANK, name: 'Salary bank' };

    const result = plan([accountsFile(renamed)]);

    expect([result.read, result.skipped]).toEqual([1, 1]);
    expect(result.accounts).toEqual([]);
    expect(result.issues).toEqual([]);
    expect(result.resolvable.accounts.has(BANK.id)).toBe(true);
  });

  it('matches an existing ID that a spreadsheet wrote in capitals', () => {
    const upper = withCell(ACCOUNT_COLUMNS, accountRecord(BANK), 'id', BANK.id.toUpperCase());

    expect(plan([file(ACCOUNT_COLUMNS, [upper])]).skipped).toBe(1);
  });

  it('skips the system rows and always resolves the four system IDs', () => {
    const empty = { accounts: [], categories: [], payees: [] };

    const result = plan([accountsFile(START, OUTSIDE), categoriesFile(INTEREST, NOT_RECORDED)], empty);

    expect([result.read, result.skipped, result.issues]).toEqual([4, 4, []]);
    expect(result.accounts).toEqual([]);
    expect(result.categories).toEqual([]);
    expect([...result.resolvable.accounts].sort()).toEqual([SYSTEM_IDS.outside, SYSTEM_IDS.startingBalance].sort());
    expect([...result.resolvable.categories].sort()).toEqual([SYSTEM_IDS.interest, SYSTEM_IDS.notRecorded].sort());
  });

  it('refuses the later row of a repeated ID', () => {
    const first = category();
    const again = { ...first, name: 'Pets again' };

    const result = plan([categoriesFile(first, again)]);

    expect(result.categories).toEqual([first]);
    expect(result.issues).toEqual([{ file: 'categories', row: 4, id: first.id, reason: 'duplicate_in_file' }]);
    expect(result.refused.has(first.id)).toBe(false);
  });

  it('refuses an ID that is not a UUID, and reports no ID for it', () => {
    const record = withCell(CATEGORY_COLUMNS, categoryRecord(category()), 'id', 'food-1');

    const result = plan([file(CATEGORY_COLUMNS, [record])]);

    expect(result.issues).toEqual([{ file: 'categories', row: 3, id: null, reason: 'invalid_id' }]);
    expect(result.refused.size).toBe(0);
  });
});

describe('rows that a spreadsheet damaged', () => {
  it('refuses a row with a NUL and a blank row by number, and adds the others', () => {
    const bad = category({ name: 'Bad\u0000name' });
    const good = category({ name: 'Garden' });

    const result = plan([file(CATEGORY_COLUMNS, [categoryRecord(bad), [''], categoryRecord(good)])]);

    expect(result.issues).toEqual([
      { file: 'categories', row: 3, id: bad.id, reason: 'invalid_text' },
      { file: 'categories', row: 4, id: null, reason: 'invalid_shape' },
    ]);
    expect(result.categories).toEqual([good]);
    expect(result.read).toBe(3);
  });
});

describe('payees', () => {
  it('skips a name clash, notes it and clears the ID for the rows that use it', () => {
    const clash = payee('FRESH  MART.');

    const result = plan([payeesFile(clash)]);

    expect(result.payees).toEqual([]);
    expect([result.read, result.skipped, result.issues]).toEqual([1, 1, []]);
    expect(result.notes).toEqual([{ file: 'payees', row: 3, warning: 'payee_name_clash' }]);
    expect([...result.clearedPayees]).toEqual([clash.id]);
    expect(result.resolvable.payees.has(clash.id)).toBe(false);
  });

  it('clears the second of two new payees with one match key', () => {
    const first = payee('Corner Shop');
    const second = payee('corner shop!');

    const result = plan([payeesFile(first, second)]);

    expect(result.payees).toEqual([first]);
    expect([...result.clearedPayees]).toEqual([second.id]);
  });

  it('stores a name trimmed, as entry does', () => {
    const swiggy = payee('Swiggy\t');

    const result = plan([payeesFile(swiggy)]);

    expect(result.payees).toEqual([{ ...swiggy, name: 'Swiggy' }]);
  });

  it('keeps the usual category when it resolves and drops it when it does not', () => {
    const pets = category();
    const kept = payee('Vet', { usualCategoryId: pets.id });
    const lost = payee('Stall', { usualCategoryId: ids() });

    const result = plan([payeesFile(kept, lost), categoriesFile(pets)]);

    expect(result.payees).toEqual([kept, { ...lost, usualCategoryId: null }]);
  });

  it('does not mark an unreadable payee row as refused: rows that use it only lose the payee', () => {
    const broken = withCell(PAYEE_COLUMNS, payeeRecord(payee('Broken')), 'times_used', 'many');

    const result = plan([file(PAYEE_COLUMNS, [broken])]);

    expect(result.issues.map((i) => i.reason)).toEqual(['invalid_shape']);
    expect(result.refused.size).toBe(0);
  });
});

describe('bills', () => {
  it('gives each new bill exactly one first history row, dated today', () => {
    const rent = bill({ payeeId: MART.id, accountId: BANK.id });

    const result = plan([billsFile(rent)]);

    expect(result.issues).toEqual([]);
    expect(result.commitments).toEqual([rent]);
    expect(result.history).toEqual([
      { id: expect.any(String), commitmentId: rent.id, amount: 150000, effectiveFrom: TODAY, createdAt: AT },
    ]);
    expect(result.resolvable.commitments.has(rent.id)).toBe(true);
  });

  it('adds no history for a bill that is already here', () => {
    const rent = bill();

    const result = plan([billsFile(rent)], { commitments: [rent] });

    expect([result.commitments, result.history, result.skipped]).toEqual([[], [], 1]);
  });

  it('resolves accounts, categories and payees that the same files add, in any file order', () => {
    const pets = category();
    const wallet = account({ name: 'Wallet', icon: 'wallet', subtype: 'upi_wallet' });
    const vet = payee('Vet');
    const food = bill({ categoryId: pets.id, accountId: wallet.id, payeeId: vet.id });

    const result = plan([billsFile(food), accountsFile(wallet), payeesFile(vet), categoriesFile(pets)]);

    expect(result.issues).toEqual([]);
    expect(result.commitments).toEqual([food]);
  });

  it('accepts a move to Outside and a date that the add screen would not offer', () => {
    const move = bill({ kind: 'move', categoryId: null, accountId: BANK.id, toAccountId: OUTSIDE.id, anchor: '2019-01-28' });

    const result = plan([billsFile(move)]);

    expect(result.issues).toEqual([]);
    expect(result.commitments).toEqual([move]);
  });

  it('clears a payee that does not resolve, with a warning', () => {
    const clash = payee('fresh mart');
    const unknown = bill({ name: 'Water', payeeId: ids() });
    const cleared = bill({ payeeId: clash.id });

    const result = plan([billsFile(unknown, cleared), payeesFile(clash)]);

    expect(result.commitments).toEqual([
      { ...unknown, payeeId: null },
      { ...cleared, payeeId: null },
    ]);
    expect(result.notes).toEqual([
      { file: 'payees', row: 3, warning: 'payee_name_clash' },
      { file: 'commitments', row: 3, warning: 'payee_cleared' },
      { file: 'commitments', row: 4, warning: 'payee_cleared' },
    ]);
  });

  it('refuses a bill on a refused row with the reason of that row (PL7-11a, c)', () => {
    const loan = account({ name: 'Loan', icon: 'bank', class: 'owed', subtype: 'loan', countsAsAvailable: false });
    const clash = category({ name: 'food & groceries' });

    const result = plan([
      accountsFile(loan),
      categoriesFile(clash),
      billsFile(bill({ accountId: loan.id }), bill({ categoryId: clash.id })),
    ]);

    expect(result.issues.filter((i) => i.file === 'commitments').map((i) => [i.row, i.reason])).toEqual([
      [3, 'loan_row'],
      [4, 'name_clash'],
    ]);
    expect(result.commitments).toEqual([]);
    expect(result.history).toEqual([]);
  });

  it('names an unknown account and an unknown category', () => {
    const result = plan([billsFile(bill({ accountId: ids() }), bill({ categoryId: ids() }))]);

    expect(result.issues.map((i) => i.reason)).toEqual(['unknown_account', 'unknown_category']);
  });

  it('takes the amount cap of its kind: entry for spending, balance for a move', () => {
    const atCap = bill({ expected: MAX_ENTRY_PAISE });
    const over = bill({ expected: paise(MAX_ENTRY_PAISE + 1) });
    const move = { kind: 'move' as const, categoryId: null, toAccountId: OUTSIDE.id };
    const bigMove = bill({ ...move, expected: MAX_BALANCE_PAISE });
    const overMove = bill({ ...move, expected: paise(MAX_BALANCE_PAISE + 1) });

    const result = plan([billsFile(atCap, over, bigMove, overMove)]);

    expect(result.commitments).toEqual([atCap, bigMove]);
    expect(result.issues.map((i) => [i.row, i.reason])).toEqual([
      [4, 'amount_too_large'],
      [6, 'amount_too_large'],
    ]);
  });

  it('refuses a due day after the twenty-eighth, an income category and a system account', () => {
    const salary = category({ name: 'Salary', icon: 'salary', kind: 'in' });

    const result = plan(
      [billsFile(bill({ anchor: '2026-08-29' }), bill({ categoryId: salary.id }), bill({ accountId: START.id }))],
      { categories: [FOOD, salary] },
    );

    expect(result.issues.map((i) => i.reason)).toEqual(['invalid_date', 'invalid_shape', 'invalid_shape']);
  });

  it('keeps a paused bill on an archived account, as the app can hold it, and refuses an active one', () => {
    const old = account({ name: 'Old', isArchived: true, countsAsAvailable: false });
    const paused = bill({ accountId: old.id, isActive: false });
    const active = bill({ accountId: old.id });

    const result = plan([billsFile(paused, active)], { accounts: [START, OUTSIDE, BANK, old] });

    expect(result.commitments).toEqual([paused]);
    expect(result.issues).toEqual([{ file: 'commitments', row: 4, id: active.id, reason: 'invalid_shape' }]);
  });
});

describe('file notes and re-planning', () => {
  it('counts rows from 2 and warns when a file has no comment header', () => {
    const clash = category({ name: 'food & groceries' });

    const result = plan([file(CATEGORY_COLUMNS, [categoryRecord(clash)], false)]);

    expect(result.notes).toEqual([{ file: 'categories', row: 1, warning: 'no_header' }]);
    expect(result.issues.map((i) => i.row)).toEqual([2]);
  });

  it('warns once for an unknown column and ignores blank trailing ones', () => {
    const extra = file([...CATEGORY_COLUMNS, 'colour', ''], [[...categoryRecord(category()), 'red', '']]);
    const blank = file([...PAYEE_COLUMNS, ''], [[...payeeRecord(payee('Vet')), '']]);

    const result = plan([extra, blank]);

    expect(result.notes).toEqual([{ file: 'categories', row: 2, warning: 'unknown_column' }]);
  });

  it('warns for text that a spreadsheet would run', () => {
    const record = withCell(CATEGORY_COLUMNS, categoryRecord(category()), 'name', '=SUM(A1)');

    const result = plan([file(CATEGORY_COLUMNS, [record])]);

    expect(result.categories.map((c) => c.name)).toEqual(['=SUM(A1)']);
    expect(result.notes).toEqual([{ file: 'categories', row: 3, warning: 'formula_text' }]);
  });

  it('leaves the transaction file to the transaction plan', () => {
    const result = plan([file(TRANSACTION_COLUMNS, [TRANSACTION_COLUMNS.map(() => 'x')])]);

    expect([result.read, result.issues, result.notes]).toEqual([0, [], []]);
  });

  it('adds nothing when the same files are planned against their own result (T-74)', () => {
    const pets = category();
    const wallet = account({ name: 'Wallet', icon: 'wallet', subtype: 'upi_wallet' });
    const vet = payee('Vet', { usualCategoryId: pets.id });
    const rent = bill({ categoryId: pets.id, accountId: wallet.id, payeeId: vet.id });
    const files = [categoriesFile(pets), accountsFile(wallet), payeesFile(vet), billsFile(rent)];
    const first = plan(files);
    const before = ctx();

    const second = plan(files, {
      accounts: [...before.accounts, ...first.accounts],
      categories: [...before.categories, ...first.categories],
      payees: [...before.payees, ...first.payees],
      commitments: first.commitments,
    });

    expect([second.accounts, second.categories, second.payees, second.commitments, second.history]).toEqual([[], [], [], [], []]);
    expect([second.read, second.skipped, second.issues]).toEqual([4, 4, []]);
  });
});
