/** @jest-environment node */
/// <reference types="node" />
import type { Account, Category, Transaction } from '../../../domain/entities';
import { summarize } from '../../../domain/listing';
import { dailySpent, periodFigures } from '../../../domain/metrics/periodMetrics';
import { MoneyIntegrityError, paise } from '../../../domain/money';
import type { FigureRow } from '../../../domain/reports';
import type { Clock, IdGenerator } from '../../../domain/time';
import { countingExecutor } from '../../../testfixtures/countingExecutor';
import { initializeDatabase } from '../../bootstrap';
import { openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../sqlite/sqlDatabase';
import { accountRepository } from '../accountRepository';
import { categoryRepository } from '../categoryRepository';
import { payeeRepository } from '../payeeRepository';
import { transactionRepository, type TransactionPageFilter } from '../transactionRepository';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const account = (n: number, over: Partial<Account> = {}): Account => ({
  id: idFor(n),
  name: `Account ${n}`,
  icon: 'wallet',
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

const bank = account(101);
const cash = account(102, { subtype: 'cash' });
const card = account(103, { class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 });
const old = account(104, { isArchived: true });
const BANK = bank.id;
const CASH = cash.id;
const CARD = card.id;
const OLD = old.id;

const tx = (over: Partial<Transaction> & Pick<Transaction, 'id' | 'kind' | 'amount'>): Transaction => ({
  date: '2026-08-10',
  time: null,
  fromAccountId: null,
  toAccountId: null,
  categoryId: null,
  payeeId: null,
  note: null,
  essential: null,
  repeating: null,
  backOfId: null,
  commitmentId: null,
  groupId: null,
  outsideLabel: null,
  excludeFromTypical: false,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

let db: SqlDatabase;
let accounts: Account[];
let categories: Category[];
let food: string;
let rent: string;
let eating: string;
let salary: string;

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  expect((await initializeDatabase(db, { clock, newId: counterIds() })).ok).toBe(true);
  for (const a of [bank, cash, card, old]) await accountRepository(db).insert(a);
  accounts = await accountRepository(db).listAll();
  categories = await categoryRepository(db).listAll();
  const byName = (name: string): string => categories.find((c) => c.name === name)!.id;
  food = byName('Food & Groceries');
  rent = byName('Home & Rent');
  eating = byName('Eating Out');
  salary = categories.find((c) => c.kind === 'in')!.id;
  await payeeRepository(db).insert({
    id: 'udupi',
    name: 'Udupi',
    normalizedName: 'udupi',
    usualCategoryId: eating,
    timesUsed: 1,
    firstSeen: AT,
    lastSeen: AT,
  });
});
afterEach(async () => {
  await db.close();
});

const out = (n: number, categoryId: string, amount: number, over: Partial<Transaction> = {}): Transaction =>
  tx({ id: idFor(n), kind: 'out', amount: paise(amount), fromAccountId: BANK, categoryId, essential: true, repeating: false, ...over });
const back = (n: number, parent: Transaction, amount: number, over: Partial<Transaction> = {}): Transaction =>
  tx({ id: idFor(n), kind: 'back', amount: paise(amount), toAccountId: BANK, backOfId: parent.id, ...over });
const income = (n: number, amount: number, over: Partial<Transaction> = {}): Transaction =>
  tx({ id: idFor(n), kind: 'in', amount: paise(amount), toAccountId: BANK, categoryId: salary, ...over });
const move = (n: number, from: string, to: string, over: Partial<Transaction> = {}): Transaction =>
  tx({ id: idFor(n), kind: 'move', amount: paise(700), fromAccountId: from, toAccountId: to, ...over });
/** `side` 'from' took money out; 'to' put money in (asset) or reduced what is owed (card). */
const correction = (n: number, side: 'from' | 'to', accountId: string, amount: number, over: Partial<Transaction> = {}): Transaction =>
  tx({
    id: idFor(n),
    kind: 'correction',
    amount: paise(amount),
    ...(side === 'from' ? { fromAccountId: accountId } : { toAccountId: accountId }),
    categoryId: 'not_recorded',
    ...over,
  });
const start = (n: number, accountId: string, date: string): Transaction =>
  tx({ id: idFor(n), kind: 'start', amount: paise(100000), date, fromAccountId: 'starting_balance', toAccountId: accountId });

async function insert(...rows: Transaction[]): Promise<void> {
  for (const t of rows) await transactionRepository(db).insert(t);
}

const read = (s = '2026-08-01', e = '2026-08-31', hidden: readonly string[] = []) => transactionRepository(db).reportRows(s, e, hidden);
const pageIds = async (filter: TransactionPageFilter): Promise<string[]> =>
  (await transactionRepository(db).queryPage(filter, 1000)).map((e) => e.transaction.id).sort();
const idsOf = (...rows: Transaction[]): string[] => rows.map((t) => t.id).sort();

describe('reportRows', () => {
  test('returns every ReportRow field, with no parent on a row that is not money back', async () => {
    const meal = out(201, eating, 4000, { payeeId: 'udupi', essential: false });
    await insert(meal);
    expect(await read()).toEqual([
      {
        id: meal.id,
        kind: 'out',
        amount: 4000,
        date: '2026-08-10',
        fromAccountId: BANK,
        toAccountId: null,
        categoryId: eating,
        payeeId: 'udupi',
        essential: false,
        backOfId: null,
        parentCategoryId: null,
        parentPayeeId: null,
      },
    ]);
  });

  test("a back returns its purchase's category and payee when the purchase is in an earlier month", async () => {
    const meal = out(201, eating, 4000, { date: '2026-07-20', payeeId: 'udupi' });
    const refund = back(301, meal, 1500);
    await insert(meal, refund);
    const rows = await read();
    expect(rows.map((r) => r.id)).toEqual([refund.id]);
    expect(rows[0]).toMatchObject({ backOfId: meal.id, categoryId: null, parentCategoryId: eating, parentPayeeId: 'udupi' });
  });

  test("a back returns its purchase's category when the purchase is on an archived account", async () => {
    const meal = out(201, food, 4000, { fromAccountId: OLD, payeeId: 'udupi' });
    const refund = back(301, meal, 1500);
    await insert(meal, refund);
    const rows = await read('2026-08-01', '2026-08-31', [OLD]);
    expect(rows.map((r) => r.id)).toEqual([refund.id]);
    expect(rows[0]).toMatchObject({ parentCategoryId: food, parentPayeeId: 'udupi' });
  });

  test('leaves out rows that touch only a hidden account, and keeps a move between a hidden and a listed one', async () => {
    const onlyOld = out(201, food, 100, { fromAccountId: OLD });
    const intoOld = income(202, 200, { toAccountId: OLD });
    const moved = move(203, OLD, BANK);
    const listed = out(204, food, 300);
    await insert(onlyOld, intoOld, moved, listed);
    expect((await read('2026-08-01', '2026-08-31', [OLD])).map((r) => r.id).sort()).toEqual(idsOf(moved, listed));
    expect((await read()).map((r) => r.id).sort()).toEqual(idsOf(onlyOld, intoOld, moved, listed));
  });

  test('includes both end dates, leaves out the days around them and never returns a start row', async () => {
    const before = out(201, food, 100, { date: '2026-07-31' });
    const first = out(202, food, 100, { date: '2026-08-01' });
    const last = out(203, food, 100, { date: '2026-08-31' });
    const after = out(204, food, 100, { date: '2026-09-01' });
    await insert(before, first, last, after, start(205, CASH, '2026-08-05'));
    expect((await read()).map((r) => r.id).sort()).toEqual(idsOf(first, last));
  });

  test('reads 1,200 rows in 3 statements, each row once, with many rows on one date across a chunk boundary', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) =>
      out(1000 + i, food, i + 1, { date: i < 700 ? '2026-08-10' : `2026-08-${String(11 + (i % 7)).padStart(2, '0')}` }),
    );
    await insert(...rows);
    const counted = countingExecutor(db);
    const found = await transactionRepository(counted.executor).reportRows('2026-08-01', '2026-08-31', [OLD]);
    expect(counted.reads.map((r) => r.rows)).toEqual([500, 500, 200]);
    expect(found).toHaveLength(1200);
    expect(found.map((r) => r.id).sort()).toEqual(idsOf(...rows));

    // Every chunk, the keyset ones included, is answered by idx_tx_date in its own order.
    for (const statement of counted.reads) {
      const plan = (await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${statement.sql}`, statement.params))
        .map((p) => p.detail)
        .join(' | ');
      expect(plan).toMatch(/SEARCH t USING INDEX idx_tx_date \(date>\? AND date<\?\)/);
      expect(plan).not.toMatch(/TEMP B-TREE/);
    }
  });

  test('a stored non-integer amount fails loudly and is never rounded', async () => {
    await insert(out(201, food, 100));
    await db.exec('PRAGMA ignore_check_constraints = ON');
    await db.run('UPDATE transactions SET amount_paise = 1.5');
    await db.exec('PRAGMA ignore_check_constraints = OFF');
    await expect(read()).rejects.toThrow(MoneyIntegrityError);
  });
});

describe('reportRows with categoryIds (Task 30, Phase 4 M2)', () => {
  const only = async (ids: readonly string[], hidden: readonly string[] = []) =>
    (await transactionRepository(db).reportRows('2026-08-01', '2026-08-31', hidden, ids)).map((r) => r.id).sort();

  test("money back follows its purchase's category (BD-73): a back of a Food purchase is returned for Food and no other", async () => {
    const meal = out(201, food, 4000, { date: '2026-07-20' });
    const flat = out(202, rent, 9000);
    const dinner = out(203, eating, 500);
    const mealBack = back(301, meal, 100);
    const dinnerBack = back(302, dinner, 100);
    const lost = correction(204, 'from', CASH, 20);
    await insert(meal, flat, dinner, mealBack, dinnerBack, lost, income(205, 5000), move(206, BANK, CASH));
    expect(await only([food])).toEqual(idsOf(mealBack)); // the July purchase is outside the range
    expect(await only([eating])).toEqual(idsOf(dinner, dinnerBack));
    expect(await only([rent])).toEqual(idsOf(flat));
    expect(await only([food, rent])).toEqual(idsOf(flat, mealBack));
    expect(await only(['not_recorded'])).toEqual(idsOf(lost));
    expect(await only([salary])).toHaveLength(1);
    const [row] = await transactionRepository(db).reportRows('2026-08-01', '2026-08-31', [], [food]);
    expect(row).toMatchObject({ categoryId: null, parentCategoryId: food, backOfId: meal.id });
  });

  test('an empty categoryIds matches no rows: it is never read as no filter', async () => {
    await insert(out(201, food, 4000), income(202, 5000), move(203, BANK, CASH));
    expect(await only([])).toEqual([]);
  });

  test('keeps the hidden-account rule, the keyset across chunks and the date index', async () => {
    const mine = Array.from({ length: 1200 }, (_, i) =>
      out(1000 + i, food, i + 1, { date: i < 700 ? '2026-08-10' : `2026-08-${String(11 + (i % 7)).padStart(2, '0')}` }),
    );
    const others = Array.from({ length: 300 }, (_, i) => out(3000 + i, rent, i + 1));
    const hidden = out(4000, food, 1, { fromAccountId: OLD });
    await db.transaction(async (ex) => {
      for (const t of [...mine, ...others, hidden]) await transactionRepository(ex).insert(t);
    });
    const counted = countingExecutor(db);
    const found = await transactionRepository(counted.executor).reportRows('2026-08-01', '2026-08-31', [OLD], [food]);
    expect(counted.reads.map((r) => r.rows)).toEqual([500, 500, 200]);
    expect(found.map((r) => r.id).sort()).toEqual(idsOf(...mine));
    for (const statement of counted.reads) {
      const plan = (await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${statement.sql}`, statement.params))
        .map((p) => p.detail)
        .join(' | ');
      expect(plan).toMatch(/SEARCH t USING INDEX idx_tx_date \(date>\? AND date<\?\)/);
      expect(plan).not.toMatch(/TEMP B-TREE/);
    }
  });
});

describe('figureRows (the lean Home read)', () => {
  const figureFields = (rows: readonly FigureRow[]): string[] =>
    rows.map((r) => [r.date, r.kind, r.amount, r.fromAccountId, r.toAccountId].join('|')).sort();
  const lean = (hidden: readonly string[] = []) => transactionRepository(db).figureRows('2026-08-01', '2026-08-31', hidden);

  test('holds the same rows and figure fields as reportRows, hidden accounts and start rows included', async () => {
    const parent = out(201, food, 900, { date: '2026-07-15' });
    await insert(
      parent,
      out(202, eating, 100),
      out(203, food, 100, { fromAccountId: OLD }),
      back(204, parent, 40),
      income(205, 5000),
      move(206, OLD, BANK),
      correction(207, 'from', CASH, 20),
      correction(208, 'to', CARD, 30),
      start(209, CASH, '2026-08-05'),
      out(210, food, 100, { date: '2026-09-01' }),
    );
    for (const hidden of [[], [OLD]]) expect(figureFields(await lean(hidden))).toEqual(figureFields(await read('2026-08-01', '2026-08-31', hidden)));
    expect(await lean([OLD])).toHaveLength(6);
  });

  test('reads 4,500 rows in 3 statements of six columns and no join, each row once, across a chunk boundary', async () => {
    const rows = Array.from({ length: 4500 }, (_, i) =>
      out(1000 + i, food, i + 1, { date: i < 2500 ? '2026-08-10' : `2026-08-${String(11 + (i % 7)).padStart(2, '0')}` }),
    );
    await db.transaction(async (ex) => {
      for (const t of rows) await transactionRepository(ex).insert(t);
    });
    const counted = countingExecutor(db);
    const found = await transactionRepository(counted.executor).figureRows('2026-08-01', '2026-08-31', [OLD]);
    expect(counted.reads.map((r) => r.rows)).toEqual([2000, 2000, 500]);
    expect(figureFields(found)).toEqual(figureFields(await read('2026-08-01', '2026-08-31', [OLD])));
    for (const statement of counted.reads) {
      expect(new Set(statement.columnsPerRow)).toEqual(new Set([6]));
      expect(statement.sql).not.toMatch(/JOIN|categor/i);
      const plan = (await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${statement.sql}`, statement.params))
        .map((p) => p.detail)
        .join(' | ');
      expect(plan).toMatch(/SEARCH t USING INDEX idx_tx_date \(date>\? AND date<\?\)/);
      expect(plan).not.toMatch(/TEMP B-TREE/);
    }
  });

  test('a stored non-integer amount fails loudly and is never rounded', async () => {
    await insert(out(201, food, 100));
    await db.exec('PRAGMA ignore_check_constraints = ON');
    await db.run('UPDATE transactions SET amount_paise = 1.5');
    await db.exec('PRAGMA ignore_check_constraints = OFF');
    await expect(lean()).rejects.toThrow(MoneyIntegrityError);
  });
});

describe('firstAndLastEntry', () => {
  test('is null and null with no entries, and ignores start rows', async () => {
    const repo = transactionRepository(db);
    expect(await repo.firstAndLastEntry()).toEqual({ first: null, last: null });
    await insert(start(201, BANK, '2026-01-01'), start(202, CASH, '2026-12-01'));
    expect(await repo.firstAndLastEntry()).toEqual({ first: null, last: null });
    await insert(out(203, food, 100, { date: '2026-03-05' }), out(204, food, 100, { date: '2026-08-09' }), income(205, 5, { date: '2026-02-02' }));
    expect(await repo.firstAndLastEntry()).toEqual({ first: '2026-02-02', last: '2026-08-09' });
  });
});

describe('queryPage drill scopes', () => {
  test('scope received lists money in and an asset to-side correction, not an owed-less one', async () => {
    const salaryRow = income(201, 5000);
    const found = correction(202, 'to', CASH, 40);
    const owedLess = correction(203, 'to', CARD, 30);
    const lost = correction(204, 'from', CASH, 20);
    await insert(salaryRow, found, owedLess, lost, out(205, food, 100), move(206, BANK, CASH), start(207, CASH, '2026-08-01'));
    expect(await pageIds({ scope: 'received' })).toEqual(idsOf(salaryRow, found));
  });

  test("scope spent equals kind 'out'", async () => {
    const meal = out(201, food, 4000);
    const refund = back(301, meal, 100);
    const lost = correction(204, 'from', CASH, 20);
    await insert(meal, refund, lost, income(202, 5000), correction(205, 'to', CASH, 40), move(206, BANK, CASH));
    expect(await pageIds({ scope: 'spent' })).toEqual(idsOf(meal, refund, lost));
    expect(await pageIds({ scope: 'spent' })).toEqual(await pageIds({ kind: 'out' }));
  });

  test('categoryIds lists the rows of every id, and the back of a purchase in one of them', async () => {
    const meal = out(201, food, 4000, { date: '2026-07-20' });
    const flat = out(202, rent, 9000);
    const dinner = out(203, eating, 500);
    const refund = back(301, meal, 100);
    const dinnerRefund = back(302, dinner, 100);
    await insert(meal, flat, dinner, refund, dinnerRefund, income(204, 5000), correction(205, 'from', CASH, 20));
    expect(await pageIds({ scope: 'spent', categoryIds: [food, rent] })).toEqual(idsOf(meal, flat, refund));
  });

  test('an empty categoryIds matches no rows: it is never read as no filter', async () => {
    const meal = out(201, food, 4000);
    await insert(meal, back(301, meal, 100), income(202, 5000));
    expect(await pageIds({ categoryIds: [] })).toEqual([]);
    expect(await pageIds({ scope: 'spent', categoryIds: [] })).toEqual([]);
    expect(await pageIds({ scope: 'received', categoryIds: [] })).toEqual([]);
  });

  // Doc 28 Phase 4 "Done when": the rows behind a figure add up to it.
  test.each([
    ['archived-only rows hidden', [OLD]],
    ['every account listed', [] as string[]],
  ])('the drill rows sum to the figure the domain computes over the report rows (%s)', async (_name, hidden) => {
    const july = out(201, food, 100000, { date: '2026-07-20', payeeId: 'udupi' });
    const onOld = out(202, rent, 90000, { fromAccountId: OLD });
    const meal = out(203, food, 4000, { date: '2026-08-03' });
    const flat = out(204, rent, 250000, { date: '2026-08-03' });
    const dinner = out(205, eating, 700, { fromAccountId: CARD, essential: false });
    await insert(
      july,
      onOld,
      meal,
      flat,
      dinner,
      back(301, july, 30000),
      back(302, onOld, 1000, { date: '2026-08-11' }),
      back(303, meal, 500, { toAccountId: OLD }),
      income(206, 500000),
      income(207, 11, { toAccountId: OLD }),
      correction(208, 'to', CASH, 40),
      correction(209, 'to', CARD, 30),
      correction(210, 'from', CASH, 20, { date: '2026-08-11' }),
      correction(211, 'from', OLD, 9),
      move(212, OLD, BANK),
      start(213, CASH, '2026-08-01'),
    );
    const range = { start: '2026-08-01', end: '2026-08-31' };
    const rows = await read(range.start, range.end, hidden);
    const figures = periodFigures(rows, accounts, categories);
    const drill = async (filter: TransactionPageFilter) =>
      summarize(
        (await transactionRepository(db).queryPage({ ...range, hideAccountIds: hidden, ...filter }, 1000)).map((e) => e.transaction),
        accounts,
      );

    expect((await drill({ scope: 'spent' })).spent).toBe(figures.spent);
    expect((await drill({ scope: 'received' })).received).toBe(figures.received);
    expect(figures.categories).toHaveLength(3);
    for (const c of figures.categories) {
      expect((await drill({ scope: 'spent', categoryIds: [c.categoryId] })).spent).toBe(c.amount);
    }
    const mustPay = figures.mustPayCategoryIds;
    expect(mustPay.length).toBeGreaterThan(0); // so the Must-pay check below can never pass as 0 = 0
    const flexible = figures.categories.filter((c) => !c.mustPay).map((c) => c.categoryId);
    expect((await drill({ scope: 'spent', categoryIds: mustPay })).spent).toBe(figures.mustPay);
    expect((await drill({ scope: 'spent', categoryIds: flexible })).spent).toBe(figures.flexible);
    for (const day of dailySpent(rows, range)) {
      expect((await drill({ scope: 'spent', start: day.date, end: day.date })).spent).toBe(day.spent);
    }
  });
});

describe('firstAndLastEntry with hidden accounts (PL4-9, Task 8)', () => {
  test('leaves out rows that touch only hidden accounts, as reportRows does; a move to a listed account stays', async () => {
    const repo = transactionRepository(db);
    await insert(
      out(201, food, 100, { date: '2026-03-05', fromAccountId: OLD }),
      out(202, food, 100, { date: '2026-05-10' }),
      out(203, food, 100, { date: '2026-09-01', fromAccountId: OLD }),
      move(204, OLD, BANK, { date: '2026-04-01' }),
    );
    expect(await repo.firstAndLastEntry()).toEqual({ first: '2026-03-05', last: '2026-09-01' });
    expect(await repo.firstAndLastEntry([OLD])).toEqual({ first: '2026-04-01', last: '2026-05-10' });
    expect(await repo.firstAndLastEntry([])).toEqual({ first: '2026-03-05', last: '2026-09-01' });
  });
});

describe('entryDates (R-02 chips, review G1)', () => {
  test('distinct dates of visible entries, newest first: no start row, no row that touches only hidden accounts', async () => {
    await insert(
      out(201, food, 100, { date: '2026-05-10' }),
      out(202, food, 100, { date: '2026-05-10' }),
      out(203, food, 100, { date: '2026-03-05', fromAccountId: OLD }),
      move(204, OLD, BANK, { date: '2026-02-01' }),
      income(205, 5, { date: '2026-08-09' }),
      start(206, CASH, '2026-01-01'),
    );
    expect(await transactionRepository(db).entryDates([OLD])).toEqual(['2026-08-09', '2026-05-10', '2026-02-01']);
    expect(await transactionRepository(db).entryDates([])).toEqual(['2026-08-09', '2026-05-10', '2026-03-05', '2026-02-01']);
  });
});
