/** @jest-environment node */
/// <reference types="node" />
/** Money-back rows in the list reads (phase-3 Task 9, doc 04 §4): the purchase's category and payee, and refund amounts. */
import type { Account, Transaction } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import type { Clock, IdGenerator } from '../../../domain/time';
import { countingExecutor } from '../../../testfixtures/countingExecutor';
import { initializeDatabase } from '../../bootstrap';
import { openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../sqlite/sqlDatabase';
import { accountRepository } from '../accountRepository';
import { categoryRepository } from '../categoryRepository';
import { payeeRepository } from '../payeeRepository';
import { transactionRepository } from '../transactionRepository';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const BANK = idFor(101);
const bank: Account = {
  id: BANK,
  name: 'Bank',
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
};

const tx = (over: Partial<Transaction> & Pick<Transaction, 'id' | 'kind' | 'amount'>): Transaction => ({
  date: '2026-08-16',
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
let food: string;
let eating: string;

const purchase = (n: number, categoryId: string, payeeId: string | null, amount = 4000): Transaction =>
  tx({ id: idFor(n), kind: 'out', amount: paise(amount), fromAccountId: BANK, categoryId, payeeId, essential: true, repeating: false });
const back = (n: number, parent: Transaction, amount: number): Transaction =>
  tx({ id: idFor(n), kind: 'back', amount: paise(amount), toAccountId: BANK, backOfId: parent.id });

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  expect((await initializeDatabase(db, { clock, newId: counterIds() })).ok).toBe(true);
  const cats = await categoryRepository(db).list();
  food = cats.find((c) => c.name === 'Food & Groceries')!.id;
  eating = cats.find((c) => c.name === 'Eating Out')!.id;
  await accountRepository(db).insert(bank);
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

describe('queryPage with money back', () => {
  test("a back row carries its purchase's category and payee name; its own category stays null", async () => {
    const repo = transactionRepository(db);
    const meal = purchase(201, eating, 'udupi');
    const plain = purchase(202, food, null);
    await repo.insert(meal);
    await repo.insert(plain);
    await repo.insert(back(301, meal, 2000));
    await repo.insert(back(302, plain, 100));
    const entries = await repo.queryPage({}, 10);
    const by = new Map(entries.map((e) => [e.transaction.id, e] as const));
    expect(by.get(idFor(301))).toMatchObject({ parentCategoryId: eating, parentPayeeName: 'Udupi', payeeName: null });
    expect(by.get(idFor(301))!.transaction.categoryId).toBeNull();
    expect(by.get(idFor(302))).toMatchObject({ parentCategoryId: food, parentPayeeName: null });
    expect(by.get(idFor(201))).toMatchObject({ parentCategoryId: null, parentPayeeName: null, payeeName: 'Udupi' });
  });

  test("the category filter matches a row's own category or its purchase's", async () => {
    const repo = transactionRepository(db);
    const meal = purchase(201, eating, 'udupi');
    const plain = purchase(202, food, null);
    await repo.insert(meal);
    await repo.insert(plain);
    await repo.insert(back(301, meal, 2000));
    await repo.insert(back(302, plain, 100));
    const ids = async (categoryId: string) => (await repo.queryPage({ categoryId }, 10)).map((e) => e.transaction.id).sort();
    expect(await ids(eating)).toEqual([idFor(201), idFor(301)]);
    expect(await ids(food)).toEqual([idFor(202), idFor(302)]);
  });
});

describe('backAmountsFor', () => {
  test('returns one parent id and amount per back row of the asked parents only', async () => {
    const repo = transactionRepository(db);
    const meal = purchase(201, eating, null);
    const other = purchase(202, food, null);
    const alone = purchase(203, food, null);
    for (const t of [meal, other, alone]) await repo.insert(t);
    await repo.insert(back(301, meal, 1500));
    await repo.insert(back(302, meal, 500));
    await repo.insert(back(303, other, 100));
    const found = await repo.backAmountsFor([meal.id, alone.id]);
    expect(found.map((b) => [b.parentId, b.amount]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
      [meal.id, 500],
      [meal.id, 1500],
    ]);
  });

  test('reads in chunks of 500 ids and reads nothing for no ids', async () => {
    const repo = transactionRepository(db);
    const first = purchase(201, eating, null);
    const last = purchase(202, food, null);
    await repo.insert(first);
    await repo.insert(last);
    await repo.insert(back(301, first, 10));
    await repo.insert(back(302, last, 20));
    const counted = countingExecutor(db);
    const reading = transactionRepository(counted.executor);
    expect(await reading.backAmountsFor([])).toEqual([]);
    expect(counted.reads).toEqual([]);
    const ids = [first.id, ...Array.from({ length: 1100 }, (_, i) => idFor(5000 + i)), last.id];
    const found = await reading.backAmountsFor(ids);
    expect(counted.reads.map((r) => r.params.length)).toEqual([500, 500, 102]);
    expect(found.map((b) => b.parentId).sort()).toEqual([first.id, last.id]);
  });
});
