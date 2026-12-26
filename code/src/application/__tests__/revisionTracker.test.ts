/** @jest-environment node */
/// <reference types="node" />
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { createWriter, type Writer } from '../../data/writer';
import type { AccountId, CategoryId, TransactionId } from '../../domain/entities';
import { paise } from '../../domain/money';
import { periodRange } from '../../domain/periods';
import { ok, type Result } from '../../domain/result';
import { testClock } from '../../testfixtures/clock';
import { seededIdGenerator } from '../../testfixtures/ids';
import { createServices, type AppServices } from '../createServices';
import { createRevisionTracker, observingWriter, type RevisionTracker } from '../revisionTracker';

/** RevisionTracker (doc 04 §4, doc 15 §5 step 5, PL4-11, INV-14). Accounts open in June; "today" is 2026-08-16. */
const JUNE = '2026-06-10';
const JULY = '2026-07-10';
const TODAY = '2026-08-16';
const NOW = '2026-08-16T12:00:00+05:30';

const unwrap = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
};

let db: SqlDatabase;
let clock: ReturnType<typeof testClock>;
let s: AppServices;
let writer: Writer;
let tracker: RevisionTracker;
let cash: AccountId;
let food: CategoryId;
let eating: CategoryId;

const monthStartDay = async () => 1;
const revised = (month: string, t: RevisionTracker = tracker) => t.isRevised(periodRange({ month }, TODAY, 1));
const marks = (t: RevisionTracker = tracker) => ['2026-06', '2026-07', '2026-08'].filter((m) => revised(m, t));

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  clock = testClock('2026-06-01T09:00:00+05:30');
  tracker = createRevisionTracker({ db, clock, monthStartDay });
  writer = observingWriter(createWriter(db, { clock }), (plan) => tracker.observe(plan));
  s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('revision'), writer }));
  cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(500000) }));
  const cats = await s.categories.list({ kind: 'out' });
  food = cats.find((c) => c.name === 'Food & Groceries')!.id;
  eating = cats.find((c) => c.name === 'Eating Out')!.id;
  clock.set(NOW);
});
afterEach(async () => {
  await db.close();
});

const spend = async (date: string): Promise<TransactionId> =>
  unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(1000), date, accountId: cash, categoryId: food }));
const get = async (id: TransactionId) => unwrap(await s.transactions.get(id));
/** Records a row, then starts a new tracker so only what follows is observed. */
const seeded = async (date: string) => {
  const id = await spend(date);
  tracker = createRevisionTracker({ db, clock, monthStartDay });
  return id;
};
const edit = async (id: TransactionId, over: { amount?: number; date?: string; note?: string; categoryId?: CategoryId }) => {
  const stored = await get(id);
  unwrap(
    await s.transactions.edit(id, {
      expectedUpdatedAt: stored.updatedAt,
      ...over,
      amount: over.amount === undefined ? undefined : paise(over.amount),
    }),
  );
};

describe('RevisionTracker', () => {
  test('opening an account (a start row) in a month that then closes marks nothing', () => {
    expect(marks()).toEqual([]);
  });

  test('a backdated insert into a past month marks it', async () => {
    await spend(JUNE);
    expect(marks()).toEqual(['2026-06']);
  });

  test('a write in the current period marks nothing, also after that period closes', async () => {
    await spend(TODAY);
    clock.set('2026-09-02T12:00:00+05:30');
    expect(marks()).toEqual([]);
  });

  test('money back dated today on a purchase from last month marks last month only', async () => {
    const id = await seeded(JULY);
    unwrap(await s.transactions.recordMoneyBack(id, paise(500), TODAY, cash));
    expect(marks()).toEqual(['2026-07']);
  });

  test('an edit that moves a row from June to July marks both', async () => {
    const id = await seeded(JUNE);
    await edit(id, { date: JULY });
    expect(marks()).toEqual(['2026-06', '2026-07']);
  });

  test('a note-only edit of a June row marks nothing', async () => {
    const id = await seeded(JUNE);
    await edit(id, { note: 'bus' });
    expect(marks()).toEqual([]);
  });

  test('an amount edit in a past month marks it', async () => {
    const id = await seeded(JUNE);
    await edit(id, { amount: 2000 });
    expect(marks()).toEqual(['2026-06']);
  });

  test('a category edit in a past month marks it', async () => {
    const id = await seeded(JUNE);
    await edit(id, { categoryId: eating });
    expect(marks()).toEqual(['2026-06']);
  });

  test('a delete marks its month', async () => {
    const id = await seeded(JUNE);
    unwrap(await s.transactions.delete(id, false));
    expect(marks()).toEqual(['2026-06']);
  });

  test('deleting an account whose only row is a June start row marks nothing', async () => {
    unwrap(await s.accounts.delete(cash));
    expect(marks()).toEqual([]);
  });

  test('an undo of an amount edit marks the same month', async () => {
    const id = await seeded(JUNE);
    await edit(id, { amount: 2000 });
    tracker = createRevisionTracker({ db, clock, monthStartDay });
    unwrap(await s.undo.apply());
    expect(marks()).toEqual(['2026-06']);
  });

  test('a failed write marks nothing', async () => {
    const result = await s.transactions.record({ chip: 'Spent', amount: paise(0), date: JUNE, accountId: cash, categoryId: food });
    expect(result.ok).toBe(false);
    expect(marks()).toEqual([]);
  });

  test('a new tracker over the same database reports nothing revised (not persisted)', async () => {
    await spend(JUNE);
    expect(marks(createRevisionTracker({ db, clock, monthStartDay }))).toEqual([]);
  });
});

describe('observingWriter', () => {
  const emptyPlan = { touchedAccountIds: [], insertedTransactions: [] };

  test('`write` calls onCommit once, after the commit', async () => {
    const seen: number[] = [];
    const observed = observingWriter(createWriter(db, { clock }), async (plan) => {
      seen.push(plan.insertedTransactions.length);
    });
    unwrap(await observed.write(emptyPlan, async () => undefined));
    expect(seen).toEqual([0]);
  });

  test('a refused `run` does not call onCommit', async () => {
    const onCommit = jest.fn(async () => undefined);
    const observed = observingWriter(createWriter(db, { clock }), onCommit);
    const result = await observed.run(async () => ({ ok: false, error: { kind: 'ConstraintViolation', rule: 'x' } }) as never);
    expect(result.ok).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
  });

  test('a committed write is still reported as ok when onCommit fails, and the failure is reported, not dropped', async () => {
    const report = jest.fn();
    const observed = observingWriter(
      createWriter(db, { clock }),
      async () => {
        throw new Error('read failed');
      },
      report,
    );
    const result = await observed.run(async () => ok({ plan: emptyPlan, run: async () => 7 }));
    expect(unwrap(result).value).toBe(7);
    expect(report).toHaveBeenCalledWith('Error');
  });

  test('a write with no transaction rows does not read the month start day', async () => {
    const monthStartDay = jest.fn(async () => 1);
    const t2 = createRevisionTracker({ db, clock, monthStartDay });
    await t2.observe({ touchedAccountIds: [], insertedTransactions: [], otherRows: [] });
    expect(monthStartDay).not.toHaveBeenCalled();
  });

  test('a write dated today or later does not read the month start day: no start day puts it in a closed period (Task 8 perf pin)', async () => {
    const monthStartDay = jest.fn(async () => 1);
    const t2 = createRevisionTracker({ db, clock, monthStartDay });
    const row = await get(await spend(TODAY));
    await t2.observe({ touchedAccountIds: [cash], insertedTransactions: [row] });
    expect(monthStartDay).not.toHaveBeenCalled();
    await t2.observe({ touchedAccountIds: [cash], insertedTransactions: [{ ...row, date: JULY }] });
    expect(monthStartDay).toHaveBeenCalledTimes(1);
    expect(revised('2026-07', t2)).toBe(true);
  });
});
