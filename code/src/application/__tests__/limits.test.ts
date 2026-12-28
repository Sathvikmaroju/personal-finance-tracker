/** @jest-environment node */
/// <reference types="node" />
/**
 * LimitService (Phase 5 Task 13; F-12, G-47, P5-1, P5-3, PL5-17 to PL5-19, T-40, T-109, T-110). Rows go straight into
 * the repositories, so each case states exactly what is stored.
 */
import { accountRepository } from '../../data/repositories/accountRepository';
import { categoryRepository } from '../../data/repositories/categoryRepository';
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase, SqlValue } from '../../data/sqlite/sqlDatabase';
import { createWriter } from '../../data/writer';
import type { Account, Category, CategoryId, CommitmentId, Transaction } from '../../domain/entities';
import { ERROR_MESSAGES } from '../../domain/errors';
import { paise, type Money } from '../../domain/money';
import type { Commitment } from '../../domain/planning';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { countingExecutor } from '../../testfixtures/countingExecutor';
import { createServices, type AppServices } from '../createServices';
import { createLimitService, readLimitRows, type LimitService } from '../limitService';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}
function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

const BANK = idFor(901);
const OLD = idFor(902);
const account = (id: string, over: Partial<Account> = {}): Account => ({
  id,
  name: `Account ${id.slice(-3)}`,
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

let db: SqlDatabase;
let s: AppServices;
let limits: LimitService;
let categories: Category[];
let txCount: number;

const cat = (name: string): CategoryId => categories.find((c) => c.name === name)!.id;

async function store(over: Partial<Transaction> & Pick<Transaction, 'date'>): Promise<Transaction> {
  txCount += 1;
  const row: Transaction = {
    id: idFor(1000 + txCount),
    kind: 'out',
    amount: paise(100),
    time: null,
    fromAccountId: BANK,
    toAccountId: null,
    categoryId: cat('Transport'),
    payeeId: null,
    note: null,
    essential: false,
    repeating: false,
    backOfId: null,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: AT,
    updatedAt: AT,
    ...over,
  };
  await transactionRepository(db).insert(row);
  return row;
}
const back = (of: Transaction, amount: number, date: string) =>
  store({ kind: 'back', date, amount: paise(amount), backOfId: of.id, fromAccountId: null, toAccountId: BANK, categoryId: null, essential: null, repeating: null });

/** Ten small Transport rows, so the month qualifies (doc 07 §2). */
async function qualify(month: string): Promise<void> {
  for (let day = 1; day <= 10; day += 1) await store({ date: `${month}-${String(day).padStart(2, '0')}` });
}
const spendOn = (name: string, date: string, amount: number, over: Partial<Transaction> = {}) =>
  store({ date, amount: paise(amount), categoryId: cat(name), ...over });

const bill = (over: Partial<Commitment>): Commitment => ({
  id: idFor(800) as CommitmentId,
  name: 'Insurance',
  kind: 'out',
  payeeId: null,
  categoryId: cat('Health'),
  accountId: BANK,
  toAccountId: null,
  expected: paise(1200000),
  cadence: 'annual',
  anchor: '2026-06-05',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

beforeEach(async () => {
  txCount = 0;
  db = openNodeSqliteDatabase(':memory:');
  const newId = counterIds();
  const writer = createWriter(db, { clock });
  s = unwrap(await createServices({ db, clock, newId, writer }));
  limits = createLimitService({ db, writer, clock, newId });
  categories = await categoryRepository(db).listAll();
  await accountRepository(db).insert(account(BANK));
  await accountRepository(db).insert(account(OLD, { isArchived: true }));
});
afterEach(async () => {
  await db.close();
});

const activeRows = () => db.all<{ category_id: string; amount_paise: number }>('SELECT category_id, amount_paise FROM spending_limits');

describe('writes', () => {
  test('T-109: a repeating category is refused with its message', async () => {
    const result = await limits.set(cat('Home & Rent'), paise(500000));
    expect(result).toMatchObject({
      ok: false,
      error: { rule: 'limit_on_repeating_category', message: ERROR_MESSAGES.limit_on_repeating_category },
    });
    expect(await activeRows()).toEqual([]);
  });

  test('a Money in or system category is limit_category_ineligible; an unknown one is not_found', async () => {
    const system = categories.find((c) => c.isSystem)!.id;
    for (const id of [cat('Salary'), system]) {
      expect(await limits.set(id, paise(100))).toMatchObject({ ok: false, error: { rule: 'limit_category_ineligible' } });
    }
    expect(await limits.set(idFor(999), paise(100))).toMatchObject({ ok: false, error: { rule: 'not_found' } });
  });

  test.each([0, -100, 1.5])('an amount of %p is refused', async (bad) => {
    expect(await limits.set(cat('Health'), bad as Money)).toMatchObject({ ok: false, error: { rule: 'amount_positive' } });
    expect(await activeRows()).toEqual([]);
  });

  test('P5-3: a Must-pay category that does not repeat takes a limit', async () => {
    unwrap(await limits.set(cat('Food & Groceries'), paise(600000)));
    expect(await activeRows()).toEqual([{ category_id: cat('Food & Groceries'), amount_paise: 600000 }]);
  });

  test('T-110: create twice is limit_exists; set twice updates the one row', async () => {
    const first = unwrap(await limits.create(cat('Health'), paise(100000)));
    expect(await limits.create(cat('Health'), paise(200000))).toMatchObject({ ok: false, error: { rule: 'limit_exists' } });
    expect(unwrap(await limits.set(cat('Health'), paise(200000)))).toBe(first);
    expect(unwrap(await limits.set(cat('Health'), paise(300000)))).toBe(first);
    expect(await activeRows()).toEqual([{ category_id: cat('Health'), amount_paise: 300000 }]);
  });

  test('remove then set works; removing no limit is not_found', async () => {
    unwrap(await limits.set(cat('Health'), paise(100000)));
    const version = await metaRepository(db).canonicalVersion();
    unwrap(await limits.remove(cat('Health')));
    expect(await activeRows()).toEqual([]);
    expect(await metaRepository(db).canonicalVersion()).toBe(version + 1);
    expect(await limits.remove(cat('Health'))).toMatchObject({ ok: false, error: { rule: 'not_found' } });
    unwrap(await limits.set(cat('Health'), paise(200000)));
    expect(await activeRows()).toEqual([{ category_id: cat('Health'), amount_paise: 200000 }]);
  });
});

describe('the cap on a limit (Phase 7 T02, OQ7-2)', () => {
  test('a limit takes ₹99,99,99,999.99 and refuses one paisa more, writing nothing', async () => {
    unwrap(await limits.set(cat('Health'), paise(99_999_999_999)));
    const before = await metaRepository(db).canonicalVersion();
    expect(await limits.set(cat('Health'), paise(100_000_000_000))).toMatchObject({
      ok: false,
      error: { field: 'amount', rule: 'amount_too_large' },
    });
    expect(await metaRepository(db).canonicalVersion()).toBe(before);
  });
});

describe('readLimitRows and overview', () => {
  test('spent is the category figure of the Overview: backs, fixes and archived-only rows alike', async () => {
    const bought = await spendOn('Health', '2026-08-03', 500000);
    await spendOn('Health', '2026-08-04', 70000, { fromAccountId: OLD });
    await back(bought, 100000, '2026-08-05');
    await store({ date: '2026-08-06', kind: 'correction', amount: paise(30000), categoryId: 'not_recorded', essential: null, repeating: null });
    await spendOn('Health', '2026-07-30', 999);
    unwrap(await limits.set(cat('Health'), paise(800000)));
    unwrap(await limits.set(cat('Shopping'), paise(100000)));

    const rows = await readLimitRows(db, { clock, monthStartDay: 1 }, { month: '2026-08' });
    const health = await s.reports.category({ month: '2026-08' }, cat('Health'));
    expect(rows.map((r) => [r.categoryId, r.spent])).toEqual([
      [cat('Health'), health!.spent.value],
      [cat('Shopping'), 0],
    ]);
    expect(rows[0]!.spent).toBe(400000);

    const overview = await limits.overview();
    expect(overview.rows).toEqual(rows);
    expect(overview.onTrack).toEqual({ ok: 2, total: 2, over: 0 });
  });

  test('lists every eligible category without a limit, Flexible first, and counts the over ones', async () => {
    await spendOn('Shopping', '2026-08-03', 200000);
    unwrap(await limits.set(cat('Shopping'), paise(100000)));
    const overview = await limits.overview();
    expect(overview.onTrack).toEqual({ ok: 0, total: 1, over: 1 });
    expect(overview.withoutLimit).toEqual(
      ['Eating Out', 'Entertainment', 'Family & Gifts', 'Other', 'Transport', 'Food & Groceries', 'Health'].map((name) => ({
        categoryId: cat(name),
        typical: null,
      })),
    );
  });
});

describe('typical (PL5-19)', () => {
  const typicalOf = async (name: string) => (await limits.sheet(cat(name))).typical;

  /** Health by month: April 2,000, May 3,000, June 1,000 (paise × 100). */
  async function threeMonths(): Promise<void> {
    await spendOn('Health', '2026-04-20', 200000);
    await qualify('2026-04');
    await qualify('2026-05');
    await spendOn('Health', '2026-05-20', 300000);
    await qualify('2026-06');
    await spendOn('Health', '2026-06-20', 100000);
  }

  test('two qualifying months give no typical; the third does', async () => {
    await spendOn('Health', '2026-05-20', 300000);
    await qualify('2026-05');
    await qualify('2026-06');
    await spendOn('Health', '2026-06-20', 100000);
    await spendOn('Health', '2026-07-20', 500000); // July has one entry: it does not qualify.
    expect(await typicalOf('Health')).toBeNull();
    await qualify('2026-04');
    await spendOn('Health', '2026-04-20', 200000);
    expect(await typicalOf('Health')).toBe(200000);
  });

  test('the sheet and the overview give the same typical and its options', async () => {
    await threeMonths();
    unwrap(await limits.set(cat('Food & Groceries'), paise(700000)));
    expect(await limits.sheet(cat('Health'))).toEqual({
      categoryId: cat('Health'),
      current: null,
      typical: 200000,
      options: [
        { amount: 200000, isTypical: true },
        { amount: 250000, isTypical: false },
        { amount: 500000, isTypical: false },
        { amount: 1000000, isTypical: false },
      ],
      eligible: true,
    });
    expect((await limits.sheet(cat('Food & Groceries'))).current).toBe(700000);
    expect((await limits.sheet(cat('Home & Rent'))).eligible).toBe(false);
    const without = (await limits.overview()).withoutLimit;
    expect(without.find((c) => c.categoryId === cat('Health'))!.typical).toBe(200000);
  });

  test('T-40: a payment matched to a yearly bill is left out, with its money back', async () => {
    await threeMonths();
    await commitmentRepository(db).insert(bill({ anchor: '2026-04-05' }));
    const premium = await spendOn('Health', '2026-04-05', 1200000);
    expect(await typicalOf('Health')).toBe(200000);
    await back(premium, 150000, '2026-05-25');
    expect(await typicalOf('Health')).toBe(200000);
  });

  test('T28b: the typical month reads nothing of a card, with a move-to-card bill open', async () => {
    const CARD = idFor(903);
    await accountRepository(db).insert(account(CARD, { class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 }));
    await commitmentRepository(db).insert(
      bill({ name: 'Card bill', kind: 'move', categoryId: null, toAccountId: CARD, cadence: 'monthly', anchor: '2026-08-20' }),
    );
    await threeMonths();
    const counted = countingExecutor(db);
    const reading = createLimitService({ db: counted.executor, writer: createWriter(counted.executor, { clock }), clock, newId: counterIds() });
    expect((await reading.sheet(cat('Health'))).typical).toBe(200000);
    await reading.overview();
    // The bills were resolved, so the absence below is not for want of a read.
    expect(counted.reads.filter((r) => /FROM commitments\b/.test(r.sql))).toHaveLength(2);
    expect(counted.reads.filter((r) => /^SELECT (date, )?amount_paise/.test(r.sql))).toEqual([]);
  });

  test('T28b: two writes during the bill read are caught by the outer retry, never thrown', async () => {
    await threeMonths();
    let writes = 0;
    const moving: SqlDatabase = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) => db.run(sql, params),
      get: <R,>(sql: string, params?: readonly SqlValue[]) => db.get<R>(sql, params),
      async all<R>(sql: string, params?: readonly SqlValue[]) {
        const rows = await db.all<R>(sql, params);
        if (/FROM commitments\b/.test(sql) && writes < 2) {
          writes += 1;
          await metaRepository(db).bumpCanonicalVersion();
        }
        return rows;
      },
      transaction: (fn) => db.transaction(fn),
      close: () => db.close(),
    };
    const reading = createLimitService({ db: moving, writer: createWriter(db, { clock }), clock, newId: counterIds() });
    expect(await reading.overview()).toEqual(await limits.overview());
    expect(writes).toBe(2);
  });

  test('a payment matched to a monthly bill stays in', async () => {
    await threeMonths();
    await commitmentRepository(db).insert(bill({ cadence: 'monthly' }));
    await spendOn('Health', '2026-06-05', 1200000);
    expect(await typicalOf('Health')).toBe(300000);
  });

  test('exclude_from_typical on a purchase leaves out the purchase and its money back', async () => {
    await threeMonths();
    const oneOff = await spendOn('Health', '2026-06-25', 900000, { excludeFromTypical: true });
    await back(oneOff, 90000, '2026-06-26');
    expect(await typicalOf('Health')).toBe(200000);
  });
});
