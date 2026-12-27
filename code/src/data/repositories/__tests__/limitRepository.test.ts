/** @jest-environment node */
import type { LimitId } from '../../../domain/entities';
import { MoneyIntegrityError, paise } from '../../../domain/money';
import type { SpendingLimit } from '../../../domain/planning';
import type { Clock } from '../../../domain/time';
import { initializeDatabase } from '../../bootstrap';
import { openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../sqlite/sqlDatabase';
import { limitRepository, limitSnapshot } from '../limitRepository';
import { rowSnapshotRepository } from '../rowSnapshotRepository';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const limit = (n: number, categoryId: string, over: Partial<SpendingLimit> = {}): SpendingLimit => ({
  id: idFor(n) as LimitId,
  categoryId,
  amount: paise(500000),
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

let db: SqlDatabase;
let food: string;
let fun: string;
const repo = () => limitRepository(db);

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  let n = 8000;
  expect((await initializeDatabase(db, { clock, newId: () => idFor(++n) })).ok).toBe(true);
  [food, fun] = (await db.all<{ id: string }>('SELECT id FROM categories WHERE is_system = 0 ORDER BY sort_order LIMIT 2')).map((r) => r.id);
});
afterEach(() => db.close());

test('insert, update, delete round trip; listActive skips the limits that are off', async () => {
  const mine = limit(1, food);
  const old = limit(2, fun, { isActive: false });
  await repo().insert(mine);
  await repo().insert(old);
  expect(await repo().listActive()).toEqual([mine]);
  expect(await repo().activeFor(food)).toEqual(mine);
  expect(await repo().activeFor(fun)).toBeNull();
  const raised = { ...mine, amount: paise(700000) };
  await repo().update(raised);
  expect(await repo().listActive()).toEqual([raised]);
  await repo().delete(mine.id);
  expect(await repo().listActive()).toEqual([]);
});

test('the snapshot is the stored row, every column', async () => {
  const mine = limit(1, food);
  await repo().insert(mine);
  expect(await rowSnapshotRepository(db).get('spending_limits', mine.id)).toEqual(limitSnapshot(mine));
});

test('a second active limit for one category is refused with the SQLite error', async () => {
  await repo().insert(limit(1, food));
  await expect(repo().insert(limit(2, food))).rejects.toThrow(/UNIQUE constraint failed: spending_limits\.category_id/);
});

test('activeFor uses the unique active-limit index', async () => {
  const seen: string[] = [];
  await limitRepository({ ...db, get: async (sql: string) => void seen.push(sql) as undefined }).activeFor(food);
  const plan = await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${seen[0]}`, [food]);
  expect(plan.map((p) => p.detail).join(' ')).toMatch(/uq_limit_active/);
});

test('a stored amount that is not whole paise throws', async () => {
  await repo().insert(limit(1, food));
  await db.exec('PRAGMA ignore_check_constraints = ON');
  await db.run('UPDATE spending_limits SET amount_paise = 1.5');
  await db.exec('PRAGMA ignore_check_constraints = OFF');
  await expect(repo().listActive()).rejects.toThrow(MoneyIntegrityError);
});
