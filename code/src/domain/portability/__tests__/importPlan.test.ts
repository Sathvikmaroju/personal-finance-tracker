import { seededIdGenerator } from '../../../testfixtures/ids';
import { MAX_BALANCE_PAISE, MAX_ENTRY_PAISE } from '../../amountBounds';
import { unpaidCardPaid } from '../../commitments/cardDues';
import { resolveOccurrences } from '../../commitments/matching';
import { previousDueDate } from '../../commitments/schedule';
import { SYSTEM_IDS, type Account, type Category, type CommitmentId, type OccurrenceId, type Transaction } from '../../entities';
import { addMoney, paise, ZERO_MONEY, type Money } from '../../money';
import { normalizePayeeName, type Payee } from '../../payees';
import type { Commitment, MatchCandidate, StoredOccurrence } from '../../planning';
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
  transactionRecord,
} from '../csvRows';
import { planDigest, planImport, type BillStateForKeep, type ImportContext, type ImportPlan } from '../importPlan';
import type { CsvFile, CsvRecord } from '../types';

const ids = seededIdGenerator('pf-tracker-v1:importPlan');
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
const system = (id: string, name: string): Account =>
  account({ id, name, icon: 'wallet', class: 'system', subtype: 'system', countsAsAvailable: false, isSystem: true, sortOrder: 0 });

const category = (over: Partial<Category> = {}): Category => ({
  id: ids(),
  name: 'Food & Groceries',
  icon: 'food',
  kind: 'out',
  essentialDefault: true,
  repeatingDefault: false,
  isSystem: false,
  sortOrder: 1,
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

const START = system(SYSTEM_IDS.startingBalance, 'StartingBalance');
const OUTSIDE = system(SYSTEM_IDS.outside, 'Somewhere else (not tracked)');
const BANK = account();
const CASH = account({ name: 'Cash', icon: 'cash', subtype: 'cash' });
const CARD = account({ name: 'Card', icon: 'card', class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 5 });
const OLD = account({ name: 'Old wallet', icon: 'wallet', subtype: 'upi_wallet', isArchived: true });
const INTEREST = category({ id: SYSTEM_IDS.interest, name: 'Interest & charges', icon: 'interest', isSystem: true });
const NOT_RECORDED = category({ id: SYSTEM_IDS.notRecorded, name: 'Not recorded', icon: 'not_recorded', isSystem: true });
const FOOD = category();
const SALARY = category({ name: 'Salary', icon: 'salary', kind: 'in', essentialDefault: false });
const MART = payee('Fresh Mart');

const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: ids(),
  kind: 'out',
  amount: paise(25000),
  date: '2026-08-10',
  time: null,
  fromAccountId: BANK.id,
  toAccountId: null,
  categoryId: FOOD.id,
  payeeId: null,
  note: null,
  essential: true,
  repeating: false,
  backOfId: null,
  commitmentId: null,
  groupId: null,
  outsideLabel: null,
  excludeFromTypical: false,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});
const plain = { categoryId: null, essential: null, repeating: null } as const;
const move = (to: string, over: Partial<Transaction> = {}): Transaction => tx({ kind: 'move', toAccountId: to, ...plain, ...over });
const received = (to: string, over: Partial<Transaction> = {}): Transaction =>
  tx({ kind: 'in', fromAccountId: null, toAccountId: to, categoryId: SALARY.id, essential: null, repeating: null, ...over });
const back = (parentId: string, over: Partial<Transaction> = {}): Transaction =>
  tx({ kind: 'back', fromAccountId: null, toAccountId: BANK.id, backOfId: parentId, date: '2026-08-12', ...plain, ...over });

const bill = (over: Partial<Commitment> = {}): Commitment => ({
  id: ids() as CommitmentId,
  name: 'Groceries',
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

const NO_BILLS: BillStateForKeep = { commitments: [], stored: [], occurrences: [], candidates: [] };

const ctx = (over: Partial<ImportContext> = {}): ImportContext => ({
  schemaVersion: 1,
  today: TODAY,
  now: '12:00',
  accounts: [START, OUTSIDE, BANK, CASH, CARD, OLD],
  categories: [INTEREST, NOT_RECORDED, FOOD, SALARY],
  payees: [MART],
  commitments: [],
  existingTxIds: new Set(),
  parents: new Map(),
  existingGroupIds: new Set(),
  accountsWithStart: new Set(),
  balances: new Map(),
  billState: NO_BILLS,
  ...over,
});

const NAMES = { accounts: new Map(), categories: new Map(), payees: new Map() };

/** Through the real writer and parser, as an export file arrives. */
function file(columns: readonly string[], records: readonly CsvRecord[], fields: Record<string, string> = { schema_version: '1' }): CsvFile {
  const parsed = parseCsv(writeCsv(fields, columns, records));
  if (!parsed.ok) throw new Error('test file does not parse');
  return parsed.value;
}
const txFile = (...rows: (Transaction | CsvRecord)[]) =>
  file(TRANSACTION_COLUMNS, rows.map((r) => (Array.isArray(r) ? r : transactionRecord(r as Transaction, NAMES))));
const accountsFile = (...rows: Account[]) => file(ACCOUNT_COLUMNS, rows.map(accountRecord));
const categoriesFile = (...rows: Category[]) => file(CATEGORY_COLUMNS, rows.map(categoryRecord));
const payeesFile = (...rows: Payee[]) => file(PAYEE_COLUMNS, rows.map(payeeRecord));
const billsFile = (...rows: Commitment[]) => file(COMMITMENT_COLUMNS, rows.map(commitmentRecord));

const withCells = (t: Transaction, cells: Readonly<Record<string, string>>): CsvRecord => {
  const record = transactionRecord(t, NAMES);
  return TRANSACTION_COLUMNS.map((column, i) => cells[column] ?? record[i]!);
};

function plan(files: readonly CsvFile[], over: Partial<ImportContext> = {}, seed = 'plan'): ImportPlan {
  const result = planImport(files, ctx(over), seededIdGenerator(`pf-tracker-v1:importPlan:${seed}`));
  if (!result.ok) throw new Error(`refused: ${result.error.rule}`);
  return result.value;
}
const refusal = (files: readonly CsvFile[]): string | null => {
  const result = planImport(files, ctx(), ids);
  return result.ok ? null : result.error.rule;
};
/** `[row, reason]` per refused row. */
const reasons = (p: ImportPlan) => p.preview.invalid.map((i) => [i.row, i.reason]);
const planned = (p: ImportPlan) => p.transactions.map((t) => t.id);
const warned = (p: ImportPlan) => p.preview.warnings.map((w) => [w.row, w.warning]);

const stored = (parent: Transaction, backsTotal: Money = ZERO_MONEY) =>
  new Map([[parent.id, { kind: parent.kind, date: parent.date, amount: parent.amount, backsTotal }]]);

describe('the file as a whole', () => {
  it('raises no warning for the blank columns a spreadsheet adds', () => {
    const blank = file([...TRANSACTION_COLUMNS, '', ' '], [[...transactionRecord(tx(), NAMES), '', '']]);

    const result = plan([blank]);

    expect(result.preview.warnings).toEqual([]);
    expect(result.transactions).toHaveLength(1);
  });

  it('warns once for a named column that the app does not know', () => {
    const extra = file([...TRANSACTION_COLUMNS, 'colour'], [[...transactionRecord(tx(), NAMES), 'red'], [...transactionRecord(tx(), NAMES), '']]);

    expect(plan([extra]).preview.warnings).toEqual([{ file: 'transactions', row: 2, warning: 'unknown_column' }]);
  });

  it('refuses a file of a newer version, a sheet it does not know, a missing column and two sheets of one kind', () => {
    const records = [transactionRecord(tx(), NAMES)];
    const newer = file(TRANSACTION_COLUMNS, records, { schema_version: '2' });
    const short = file(TRANSACTION_COLUMNS.slice(1), records.map((r) => r.slice(1)));
    const foreign = parseCsv('a,b\r\n1,2\r\n');
    if (!foreign.ok) throw new Error('does not parse');

    expect(refusal([txFile(tx()), newer])).toBe('csv_newer');
    expect(refusal([short])).toBe('csv_missing_column');
    expect(refusal([foreign.value])).toBe('csv_unknown_sheet');
    expect(refusal([txFile(tx()), txFile(tx())])).toBe('csv_duplicate_sheet');
  });
});

describe('references', () => {
  it('refuses a row with an unknown account and fabricates nothing (T-114)', () => {
    const rows = [tx(), tx(), tx(), tx(), tx({ fromAccountId: ids() })];

    const result = plan([txFile(...rows)]);

    expect(result.preview.invalid).toEqual([{ file: 'transactions', row: 7, id: rows[4]!.id, reason: 'unknown_account' }]);
    expect(planned(result)).toEqual(rows.slice(0, 4).map((r) => r.id));
    expect(result.references.accounts).toEqual([]);
    expect(result.preview).toMatchObject({ read: 5, added: 4, skipped: 0 });
  });

  it('refuses an unknown category', () => {
    expect(reasons(plan([txFile(tx({ categoryId: ids() }))]))).toEqual([[3, 'unknown_category']]);
  });

  it('imports into the account that the ID names, whatever its name says (T-115)', () => {
    const row = tx();

    const result = plan([txFile(withCells(row, { from_account_name: 'Salary account' }))]);

    expect(result.transactions).toEqual([row]);
  });

  it('gives a row the reason of the refused account it uses', () => {
    const loan = account({ name: 'Car loan', class: 'owed', subtype: 'loan', countsAsAvailable: false, dueDay: 3 });
    const noDueDay = account({ name: 'Other card', class: 'owed', subtype: 'card', countsAsAvailable: false });

    const result = plan([accountsFile(loan, noDueDay), txFile(move(loan.id), tx({ fromAccountId: noDueDay.id }))]);

    expect(result.preview.invalid.filter((i) => i.file === 'transactions').map((i) => i.reason)).toEqual([
      'loan_row',
      'card_without_due_day',
    ]);
  });

  it('gives a row the reason of the refused category it uses', () => {
    const clash = category({ name: 'food & groceries' });

    const result = plan([categoriesFile(clash), txFile(tx({ categoryId: clash.id }))]);

    expect(result.preview.invalid.map((i) => [i.file, i.reason])).toEqual([
      ['categories', 'name_clash'],
      ['transactions', 'name_clash'],
    ]);
  });

  it('clears a payee and a bill that it cannot resolve, and keeps the row', () => {
    const clash = payee('fresh mart');
    const rows = [tx({ payeeId: ids() }), tx({ payeeId: clash.id }), tx({ commitmentId: ids() }), tx({ payeeId: MART.id })];

    const result = plan([payeesFile(clash), txFile(...rows)]);

    expect(result.transactions.map((t) => [t.payeeId, t.commitmentId])).toEqual([
      [null, null],
      [null, null],
      [null, null],
      [MART.id, null],
    ]);
    expect(result.preview.warnings.filter((w) => w.file === 'transactions').map((w) => [w.row, w.warning])).toEqual([
      [3, 'payee_cleared'],
      [4, 'payee_cleared'],
      [5, 'bill_cleared'],
    ]);
  });

  it('keeps the link to a payee and a bill that the files bring', () => {
    const cafe = payee('Cafe');
    const rent = bill({ name: 'Rent' });
    const row = tx({ payeeId: cafe.id, commitmentId: rent.id });

    const result = plan([payeesFile(cafe), billsFile(rent), txFile(row)]);

    expect(result.transactions).toEqual([row]);
    expect(result.preview).toMatchObject({ read: 3, added: 3, skipped: 0 });
  });
});

describe('rows', () => {
  it('skips an ID that is already here and refuses the second use of an ID in the file', () => {
    const here = tx();
    const twice = tx();

    const result = plan([txFile(here, twice, twice)], { existingTxIds: new Set([here.id]) });

    expect(planned(result)).toEqual([twice.id]);
    expect(reasons(result)).toEqual([[5, 'duplicate_in_file']]);
    expect(result.preview).toMatchObject({ read: 3, added: 1, skipped: 1 });
  });

  it('refuses a future date, and a time after now today (D-21)', () => {
    const result = plan([txFile(tx({ date: '2026-08-17' }), tx({ date: TODAY, time: '12:01' }), tx({ date: TODAY, time: '12:00' }))]);

    expect(reasons(result)).toEqual([
      [3, 'future_date'],
      [4, 'future_date'],
    ]);
    expect(result.transactions).toHaveLength(1);
  });

  it('applies the entry rules of each kind', () => {
    const result = plan([
      txFile(
        tx({ categoryId: SALARY.id }),
        move(BANK.id),
        tx({ kind: 'in' }),
        received(SYSTEM_IDS.startingBalance),
        tx({ fromAccountId: OLD.id }),
      ),
    ]);

    expect(reasons(result).slice(0, 4)).toEqual([
      [3, 'invalid_shape'],
      [4, 'invalid_shape'],
      [5, 'invalid_shape'],
      [6, 'invalid_shape'],
    ]);
  });

  it('refuses an amount over the cap, and a correction over the balance cap (OQ7-2)', () => {
    const correction = (amount: Money) => tx({ amount, categoryId: SYSTEM_IDS.notRecorded, kind: 'correction', essential: null, repeating: null });

    const result = plan([
      txFile(
        tx({ amount: addMoney(MAX_ENTRY_PAISE, paise(1)) }),
        tx({ amount: MAX_ENTRY_PAISE }),
        correction(addMoney(MAX_BALANCE_PAISE, paise(1))),
        correction(MAX_BALANCE_PAISE),
      ),
    ]);

    expect(reasons(result)).toEqual([
      [3, 'amount_too_large'],
      [5, 'amount_too_large'],
    ]);
  });

  it('refuses a second starting balance of one account', () => {
    const start = (to: string) => tx({ kind: 'start', fromAccountId: SYSTEM_IDS.startingBalance, toAccountId: to, ...plain });

    const result = plan([txFile(start(BANK.id), start(BANK.id), start(CASH.id))], { accountsWithStart: new Set([CASH.id]) });

    expect(reasons(result)).toEqual([
      [4, 'invalid_shape'],
      [5, 'invalid_shape'],
    ]);
  });
});

describe('sums past the safe range of paise', () => {
  const large = (n: number) => Array.from({ length: n }, () => move(CASH.id, { amount: MAX_BALANCE_PAISE }));

  it('refuses the whole import instead of throwing', () => {
    const result = planImport([txFile(...large(91))], ctx(), ids);

    expect(result.ok ? null : [result.error.type, result.error.rule]).toEqual(['ValidationError', 'csv_total_too_large']);
  });

  it('refuses it when the sum passes the range with the balance already there', () => {
    const rows = [move(OLD.id, { amount: MAX_BALANCE_PAISE })];

    const result = planImport([txFile(...rows)], ctx({ balances: new Map([[OLD.id, paise(Number.MAX_SAFE_INTEGER)]]) }), ids);

    expect(result.ok ? null : result.error.rule).toBe('csv_total_too_large');
  });

  it('refuses it when the balance of an account that is not archived passes the range', () => {
    const rows = [move(CASH.id, { amount: MAX_BALANCE_PAISE })];

    const result = planImport([txFile(...rows)], ctx({ balances: new Map([[CASH.id, paise(Number.MAX_SAFE_INTEGER)]]) }), ids);

    expect(result.ok ? null : result.error.rule).toBe('csv_total_too_large');
  });

  it('plans sums that stay inside it', () => {
    expect(plan([txFile(...large(90))]).transactions).toHaveLength(90);
  });
});

describe('money back (T-117)', () => {
  it('imports a back that stands above its purchase, and inserts it after', () => {
    const purchase = tx();
    const refund = back(purchase.id);
    const other = tx();

    const result = plan([txFile(refund, purchase, other)]);

    expect(planned(result)).toEqual([purchase.id, other.id, refund.id]);
  });

  it('resolves a purchase that is skipped as already here', () => {
    const purchase = tx();
    const refund = back(purchase.id);

    const result = plan([txFile(purchase, refund)], { existingTxIds: new Set([purchase.id]), parents: stored(purchase) });

    expect(planned(result)).toEqual([refund.id]);
    expect(result.preview).toMatchObject({ added: 1, skipped: 1 });
  });

  it('refuses the later back when the total passes the purchase, counting the backs already here', () => {
    const purchase = tx({ amount: paise(1000) });
    const backs = [back(purchase.id, { amount: paise(150) }), back(purchase.id, { amount: paise(51) }), back(purchase.id, { amount: paise(50) })];

    const result = plan([txFile(...backs)], { existingTxIds: new Set([purchase.id]), parents: stored(purchase, paise(800)) });

    expect(reasons(result)).toEqual([[4, 'over_refund']]);
    expect(planned(result)).toEqual([backs[0]!.id, backs[2]!.id]);
  });

  it('adds up the backs of a purchase in the file', () => {
    const purchase = tx({ amount: paise(1000) });

    const result = plan([txFile(back(purchase.id, { amount: paise(600) }), purchase, back(purchase.id, { amount: paise(401) }))]);

    expect(reasons(result)).toEqual([[5, 'over_refund']]);
  });

  it('says that the purchase has its own problem when its row in the file is refused', () => {
    const negative = tx();
    const unknown = tx({ fromAccountId: ids() });
    const future = tx({ date: '2026-08-17' });

    const result = plan([
      txFile(withCells(negative, { amount_paise: '-100' }), back(negative.id), unknown, back(unknown.id), future, back(future.id)),
    ]);

    expect(reasons(result)).toEqual([
      [3, 'invalid_amount'],
      [4, 'parent_invalid'],
      [5, 'unknown_account'],
      [6, 'parent_invalid'],
      [7, 'future_date'],
      [8, 'parent_invalid'],
    ]);
  });

  it('refuses a back with no purchase, with the wrong purchase, or dated before it', () => {
    const purchase = tx({ date: '2026-08-10' });
    const salary = received(BANK.id);
    const here = tx({ date: '2026-08-10' });

    const result = plan(
      [txFile(back(ids()), purchase, back(purchase.id, { date: '2026-08-09' }), salary, back(salary.id), back(here.id, { date: '2026-08-09' }))],
      { existingTxIds: new Set([here.id]), parents: stored(here) },
    );

    expect(reasons(result)).toEqual([
      [3, 'unknown_parent'],
      [5, 'invalid_date'],
      [7, 'invalid_shape'],
      [8, 'invalid_date'],
    ]);
  });
});

describe('groups (T-116, EX-03)', () => {
  it('refuses a group_id that only one row holds', () => {
    const result = plan([txFile(move(CASH.id, { groupId: ids() }))]);

    expect(reasons(result)).toEqual([[3, 'partial_group']]);
    expect(result.transactions).toEqual([]);
  });

  it('imports a group of two rows in the file', () => {
    const groupId = ids();

    expect(plan([txFile(move(CASH.id, { groupId }), tx({ groupId }))]).transactions).toHaveLength(2);
  });

  it('imports a row whose group is already in the database', () => {
    const groupId = ids();
    const here = tx({ groupId });
    const fresh = tx({ groupId });

    const result = plan([txFile(here, fresh)], { existingTxIds: new Set([here.id]), existingGroupIds: new Set([groupId]) });

    expect(planned(result)).toEqual([fresh.id]);
    expect(result.preview.invalid).toEqual([]);
  });

  it('does not count a row of the database that no longer reads as a missing member', () => {
    const groupId = ids();
    const here = tx({ groupId });
    const fresh = tx({ groupId });

    const result = plan([txFile(withCells(here, { amount_paise: '-1' }), fresh)], {
      existingTxIds: new Set([here.id]),
      existingGroupIds: new Set([groupId]),
    });

    expect(reasons(result)).toEqual([[3, 'invalid_amount']]);
    expect(planned(result)).toEqual([fresh.id]);
  });

  it.each([
    ['its amount', { amount_paise: '-1' }, 'invalid_amount'],
    ['its account', { from_account_id: '9b2f0000-0000-4000-8000-000000000001' }, 'unknown_account'],
    ['its date', { date: '2026-08-17' }, 'future_date'],
  ])('refuses every member when one is refused for %s', (_, cells, reason) => {
    const groupId = ids();
    const members = [move(CASH.id, { groupId }), tx({ groupId }), withCells(tx({ groupId }), cells)];

    const result = plan([txFile(...members)]);

    expect(reasons(result)).toEqual([
      [3, 'partial_group'],
      [4, 'partial_group'],
      [5, reason],
    ]);
  });

  it('does not count a second use of an ID as a missing member', () => {
    const groupId = ids();
    const first = move(CASH.id, { groupId });

    const result = plan([txFile(first, tx({ groupId }), first)]);

    expect(reasons(result)).toEqual([[5, 'duplicate_in_file']]);
  });

  it('counts a second use of an ID under another group as a missing member of that group', () => {
    const groupId = ids();
    const first = tx();

    const result = plan([txFile(first, move(CASH.id, { groupId }), tx({ groupId }), { ...first, groupId })]);

    expect(reasons(result)).toEqual([
      [4, 'partial_group'],
      [5, 'partial_group'],
      [6, 'duplicate_in_file'],
    ]);
  });

  it('refuses the money back of a purchase that its group takes out, and a group that a refused back leaves short', () => {
    const groupId = ids();
    const purchase = tx({ groupId });
    const second = ids();
    const lone = back(ids(), { groupId: second });

    const result = plan([
      txFile(purchase, tx({ groupId, fromAccountId: ids() }), back(purchase.id), lone, tx({ groupId: second }), tx({ groupId: second })),
    ]);

    expect(reasons(result)).toEqual([
      [3, 'partial_group'],
      [4, 'unknown_account'],
      [5, 'parent_invalid'],
      [6, 'unknown_parent'],
      [7, 'partial_group'],
      [8, 'partial_group'],
    ]);
  });
});

describe('archived accounts (PL7-11d, EX-01)', () => {
  it('imports rows that leave an archived account at zero', () => {
    const result = plan([txFile(received(OLD.id, { amount: paise(100) }), move(BANK.id, { fromAccountId: OLD.id, amount: paise(100) }))]);

    expect(result.preview.invalid).toEqual([]);
    expect(result.transactions).toHaveLength(2);
  });

  it('refuses every row that touches an archived account that would not end at zero', () => {
    const result = plan([txFile(received(OLD.id, { amount: paise(100) }), tx(), move(BANK.id, { fromAccountId: OLD.id, amount: paise(40) }))]);

    expect(reasons(result)).toEqual([
      [3, 'archived_not_zero'],
      [5, 'archived_not_zero'],
    ]);
    expect(result.transactions).toHaveLength(1);
  });

  it('counts the balance that is already there', () => {
    const rows = [received(OLD.id, { amount: paise(100) })];

    expect(plan([txFile(...rows)], { balances: new Map([[OLD.id, paise(-100)]]) }).transactions).toHaveLength(1);
  });

  it('holds a new archived account from the file to the same rule', () => {
    const closed = account({ name: 'Closed', isArchived: true });

    const result = plan([accountsFile(closed), txFile(received(closed.id))]);

    expect(reasons(result)).toEqual([[3, 'archived_not_zero']]);
    expect(result.references.accounts).toHaveLength(1);
  });

  it('checks again after rows are taken out: another archived account, a group and a back', () => {
    const other = account({ name: 'Closed', isArchived: true });
    const groupId = ids();
    const purchase = tx({ groupId });
    const rows = [
      // `other` ends at zero only with the move from OLD, which OLD takes out.
      move(other.id, { fromAccountId: OLD.id, amount: paise(100) }),
      move(BANK.id, { fromAccountId: other.id, amount: paise(100) }),
      received(OLD.id, { amount: paise(100), groupId }),
      received(OLD.id, { amount: paise(1) }),
      purchase,
      back(purchase.id),
    ];

    const result = plan([accountsFile(other), txFile(...rows)]);

    expect(reasons(result)).toEqual([
      [3, 'archived_not_zero'],
      [4, 'archived_not_zero'],
      [5, 'archived_not_zero'],
      [6, 'archived_not_zero'],
      [7, 'partial_group'],
      [8, 'parent_invalid'],
    ]);
    expect(result.transactions).toEqual([]);
  });
});

const accountsById = new Map([START, OUTSIDE, BANK, CASH, CARD, OLD].map((a) => [a.id, a]));

/** What the bill reader gives for these bills and payments. */
function billState(
  commitments: readonly Commitment[],
  candidates: readonly MatchCandidate[],
  rows: readonly StoredOccurrence[] = [],
  cardDue: Money = ZERO_MONEY,
) {
  const occurrences = resolveOccurrences({
    commitments,
    stored: rows,
    candidates,
    accountsById,
    cardAmountDueAt: () => cardDue,
    today: TODAY,
    monthStartDay: 1,
    to: '2027-09-20',
  });
  return { commitments, stored: rows, occurrences, candidates };
}
const occurrence = (state: BillStateForKeep, id: CommitmentId, due: string) =>
  state.occurrences.find((o) => o.commitmentId === id && o.dueDate === due);

const candidate = (over: Partial<MatchCandidate> = {}): MatchCandidate => ({
  id: ids(),
  kind: 'out',
  date: '2026-08-04',
  amount: paise(150000),
  payeeId: MART.id,
  categoryId: FOOD.id,
  fromAccountId: BANK.id,
  toAccountId: null,
  ...over,
});

describe('bill matches (BD-75, PL7-11i)', () => {
  const groceries = bill();
  const paid = candidate();
  const before = billState([groceries], [paid]);
  const martBill = bill({ name: 'Mart', payeeId: MART.id, anchor: '2026-08-06' });
  const over: Partial<ImportContext> = { commitments: [groceries], billState: before };

  it('stores the match of a bill whose payment an imported bill could take', () => {
    expect(occurrence(before, groceries.id, '2026-08-05')?.transactionId).toBe(paid.id);
    expect(occurrence(billState([groceries, martBill], [paid]), groceries.id, '2026-08-05')?.transactionId).toBeNull();

    const result = plan([billsFile(martBill)], over);

    expect(result.keptMatches).toEqual({
      insert: [
        {
          id: expect.any(String),
          commitmentId: groceries.id,
          dueDate: '2026-08-05',
          expected: paise(150000),
          status: 'matched',
          transactionId: paid.id,
          matchedAt: null,
        },
      ],
      update: [],
      remove: [],
    });
    const after = billState([groceries, martBill], [paid], result.keptMatches.insert);
    expect(occurrence(after, groceries.id, '2026-08-05')?.transactionId).toBe(paid.id);
  });

  it('stores one row for a match that two imported bills could take', () => {
    const second = bill({ name: 'Mart again', payeeId: MART.id });

    expect(plan([billsFile(martBill, second)], over).keptMatches.insert).toHaveLength(1);
  });

  it('matches an open stored row in place', () => {
    const open: StoredOccurrence = {
      id: ids() as OccurrenceId,
      commitmentId: groceries.id,
      dueDate: '2026-08-05',
      expected: paise(150000),
      status: 'upcoming',
      transactionId: null,
      matchedAt: null,
    };

    const result = plan([billsFile(martBill)], { commitments: [groceries], billState: billState([groceries], [paid], [open]) });

    expect(result.keptMatches.insert).toEqual([]);
    expect(result.keptMatches.update).toEqual([{ ...open, status: 'matched', transactionId: paid.id }]);
  });

  it('stores nothing for an import with no new bill and no card row', () => {
    expect(plan([txFile(tx({ payeeId: MART.id, amount: paise(150000) }))], over).keptMatches).toEqual({
      insert: [],
      update: [],
      remove: [],
    });
  });

  const cardBill = bill({ name: 'Card payment', kind: 'move', categoryId: null, toAccountId: CARD.id, expected: paise(1000000), anchor: '2026-08-10' });
  const payment = candidate({ kind: 'move', date: '2026-08-09', amount: paise(500000), payeeId: null, categoryId: null, toAccountId: CARD.id });
  const cardBefore = billState([cardBill], [payment], [], paise(500000));
  const cardOver: Partial<ImportContext> = { commitments: [cardBill], billState: cardBefore };
  const matches = (p: ImportPlan) => p.keptMatches.insert.map((r) => [r.commitmentId, r.dueDate, r.transactionId]);
  const kept = [[cardBill.id, '2026-08-10', payment.id]];

  it('stores the card payment match when the import adds any row', () => {
    expect(occurrence(cardBefore, cardBill.id, '2026-08-10')?.transactionId).toBe(payment.id);

    expect(matches(plan([txFile(tx({ fromAccountId: CARD.id, date: '2026-08-02' }))], cardOver))).toEqual(kept);
    expect(matches(plan([txFile(tx())], cardOver))).toEqual(kept);
  });

  it('stores it for a new bill too, but not for one that is turned off', () => {
    expect(matches(plan([billsFile(bill({ name: 'Rent' }))], cardOver))).toEqual(kept);
    expect(matches(plan([billsFile(bill({ name: 'Rent', isActive: false }))], cardOver))).toEqual([]);
  });

  it('stores nothing when the import adds no row and no bill', () => {
    const here = tx();

    expect(matches(plan([txFile(here)], { ...cardOver, existingTxIds: new Set([here.id]) }))).toEqual([]);
  });

  it('keeps the card month when an imported cash payment pays a bill of that card', () => {
    const onCard = bill({ accountId: CARD.id });
    const paidByMove = { ...payment, amount: paise(550000) };
    const stateOf = (candidates: readonly MatchCandidate[], rows: readonly StoredOccurrence[] = []) => {
      const commitments = [onCard, cardBill];
      const occurrences = resolveOccurrences({
        commitments,
        stored: rows,
        candidates,
        accountsById,
        // What the card owed, with the unpaid bills it pays (cardDues.ts).
        cardAmountDueAt: (_, due, cardPaid) => addMoney(paise(400000), unpaidCardPaid(cardPaid, previousDueDate(due), due)),
        today: TODAY,
        monthStartDay: 1,
        to: '2027-09-20',
      });
      return { commitments, stored: rows, occurrences, candidates };
    };
    const before = stateOf([paidByMove]);
    const cash = tx({ amount: paise(150000), date: '2026-08-04' });
    const added = candidate({ id: cash.id, payeeId: null, date: cash.date });
    expect(occurrence(before, cardBill.id, '2026-08-10')?.transactionId).toBe(paidByMove.id);
    expect(occurrence(stateOf([paidByMove, added]), cardBill.id, '2026-08-10')).toMatchObject({
      status: 'overdue',
      transactionId: null,
    });

    const result = plan([txFile(cash)], { commitments: [onCard, cardBill], billState: before });

    const after = stateOf([paidByMove, added], result.keptMatches.insert);
    expect(occurrence(after, cardBill.id, '2026-08-10')?.transactionId).toBe(paidByMove.id);
  });

  it.each([
    ['matched', payment.id],
    ['skipped', null],
  ] as const)('leaves a stored %s row of a card bill as it is', (status, transactionId) => {
    const row: StoredOccurrence = {
      id: ids() as OccurrenceId,
      commitmentId: cardBill.id,
      dueDate: '2026-08-10',
      expected: paise(1000000),
      status,
      transactionId,
      matchedAt: null,
    };

    const result = plan([txFile(tx())], { commitments: [cardBill], billState: billState([cardBill], [payment], [row], paise(500000)) });

    expect(result.keptMatches).toEqual({ insert: [], update: [], remove: [] });
  });

  it('matches an open stored row of a card bill in place', () => {
    const open: StoredOccurrence = {
      id: ids() as OccurrenceId,
      commitmentId: cardBill.id,
      dueDate: '2026-08-10',
      expected: paise(1000000),
      status: 'upcoming',
      transactionId: null,
      matchedAt: null,
    };

    const result = plan([txFile(tx())], { commitments: [cardBill], billState: billState([cardBill], [payment], [open], paise(500000)) });

    expect(result.keptMatches.update).toEqual([{ ...open, status: 'matched', transactionId: payment.id }]);
    expect(result.keptMatches.insert).toEqual([]);
  });
});

describe('the preview and its digest', () => {
  const groceries = bill();
  const paid = candidate();
  const martBill = bill({ name: 'Mart', payeeId: MART.id, anchor: '2026-08-06' });
  const rows = [tx({ payeeId: MART.id }), tx(), tx({ fromAccountId: ids() })];
  const files = [billsFile(martBill), txFile(...rows)];
  const over: Partial<ImportContext> = { commitments: [groceries], billState: billState([groceries], [paid]) };
  const digest = (more: Partial<ImportContext> = {}, seed = 'plan') => plan(files, { ...over, ...more }, seed).preview.digest;

  it('totals every sheet', () => {
    expect(plan(files, over).preview).toMatchObject({ read: 4, added: 3, skipped: 0 });
  });

  it('has one digest for one result, whatever new IDs the plan draws', () => {
    const first = plan(files, over, 'one');
    const second = plan(files, over, 'two');

    expect(second.references.history[0]!.id).not.toBe(first.references.history[0]!.id);
    expect(second.keptMatches.insert[0]!.id).not.toBe(first.keptMatches.insert[0]!.id);
    expect(second.preview.digest).toBe(first.preview.digest);
    expect(planDigest(first)).toBe(first.preview.digest);
  });

  it('changes the digest when a planned row, a cleared link, a reason or a kept match changes', () => {
    const base = digest();

    expect(digest({ existingTxIds: new Set([rows[1]!.id]) })).not.toBe(base);
    expect(digest({ payees: [] })).not.toBe(base);
    expect(digest({ today: '2026-08-09' })).not.toBe(base);
    expect(digest({ billState: NO_BILLS })).not.toBe(base);
    expect(digest({ billState: billState([groceries], [candidate()]) })).not.toBe(base);
  });

  it('adds nothing when the same files are planned again (T-74)', () => {
    const first = plan(files, over);
    const added = first.references;

    const again = plan(files, {
      ...over,
      commitments: [groceries, ...added.commitments],
      existingTxIds: new Set(planned(first)),
    });

    expect(again.preview).toMatchObject({ read: 4, added: 0, skipped: 3 });
    expect(again.transactions).toEqual([]);
    expect(again.keptMatches.insert).toEqual([]);
    expect(reasons(again)).toEqual(reasons(first));
  });

  it('lists refused rows of the reference sheets before those of the transactions, each with its row', () => {
    const loan = account({ name: 'Car loan', class: 'owed', subtype: 'loan', countsAsAvailable: false, dueDay: 3 });

    const result = plan([accountsFile(loan), txFile(tx(), tx({ date: '2026-08-17' }), move(loan.id))]);

    expect(result.preview.invalid.map((i) => [i.file, i.row, i.reason])).toEqual([
      ['accounts', 3, 'loan_row'],
      ['transactions', 4, 'future_date'],
      ['transactions', 5, 'loan_row'],
    ]);
    expect(warned(result)).toEqual([]);
  });
});
