/** @jest-environment node */
/// <reference types="node" />
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import type { Payee } from '../../domain/payees';
import { normalizePayeeName } from '../../domain/payees';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { createServices, type AppServices } from '../createServices';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
function counterIds(): IdGenerator {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}
function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

let db: SqlDatabase;
let s: AppServices;
beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  s = unwrap(await createServices({ db, clock, newId: counterIds() }));
});
afterEach(async () => {
  await db.close();
});

function payee(id: string, name: string, timesUsed: number, lastSeen: string, usual: string | null = null): Payee {
  return {
    id,
    name,
    normalizedName: normalizePayeeName(name),
    usualCategoryId: usual,
    timesUsed,
    firstSeen: '2026-01-01T00:00:00+05:30',
    lastSeen,
  };
}
const ts = (day: number) => `2026-08-${String(day).padStart(2, '0')}T10:00:00+05:30`;

test('findByNormalized matches across case, spaces and punctuation; getById round-trips', async () => {
  const repo = payeeRepository(db);
  const p = payee('p1', 'Cafe Mart!', 2, ts(1));
  await repo.insert(p);
  expect(await repo.findByNormalized(normalizePayeeName('  CAFE   mart '))).toEqual(p);
  expect(await repo.getById('p1')).toEqual(p);
  expect(await repo.getById('nope')).toBeNull();
});

test('update changes the row; snapshot is the column-keyed row', async () => {
  const repo = payeeRepository(db);
  await repo.insert(payee('p1', 'Fresh Mart', 1, ts(1)));
  await repo.update(payee('p1', 'Fresh Mart', 2, ts(2)));
  expect(await repo.snapshot('p1')).toMatchObject({ id: 'p1', times_used: 2, last_seen: ts(2), usual_category_id: null });
  expect(await repo.snapshot('nope')).toBeNull();
});

test('suggest is empty below 3 characters (C-08)', async () => {
  await payeeRepository(db).insert(payee('p1', 'Fresh Mart', 1, ts(1)));
  expect(await s.payees.suggest('fr', 5)).toEqual([]);
  expect(await s.payees.suggest(' f ', 5)).toEqual([]);
});

test('suggest ranks by times_used desc, then last_seen desc, and matches a prefix only', async () => {
  const repo = payeeRepository(db);
  await repo.insert(payee('p1', 'Fresh Mart', 2, ts(5)));
  await repo.insert(payee('p2', 'Fresco', 9, ts(1)));
  await repo.insert(payee('p3', 'Fresh Bakery', 2, ts(9)));
  await repo.insert(payee('p4', 'Mart Fresh', 50, ts(9)));
  const got = await s.payees.suggest('FRE', 5);
  expect(got.map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);
  expect((await s.payees.suggest('fre', 2)).map((p) => p.id)).toEqual(['p2', 'p3']);
});

test('suggest treats % and _ as plain characters', async () => {
  await payeeRepository(db).insert(payee('p1', '%%%', 1, ts(1)));
  await payeeRepository(db).insert(payee('p2', 'abcd', 1, ts(1)));
  expect((await s.payees.suggest('%%%', 5)).map((p) => p.id)).toEqual(['p1']);
});

test('recent(6) returns at most 6 payees, newest last_seen first (G-33)', async () => {
  const repo = payeeRepository(db);
  for (let i = 1; i <= 8; i++) await repo.insert(payee(`p${i}`, `Shop ${i}`, 1, ts(i)));
  const got = await s.payees.recent(6);
  expect(got.map((p) => p.id)).toEqual(['p8', 'p7', 'p6', 'p5', 'p4', 'p3']);
});

test('recent skips payees no longer in use (times_used 0)', async () => {
  const repo = payeeRepository(db);
  await repo.insert(payee('p1', 'Old', 0, ts(9)));
  await repo.insert(payee('p2', 'Live', 1, ts(1)));
  expect((await s.payees.recent(6)).map((p) => p.id)).toEqual(['p2']);
});

test('findByName finds the payee by its normalised name, however many others share its prefix', async () => {
  const repo = payeeRepository(db);
  await repo.insert(payee('p1', 'Fresh', 1, ts(1)));
  for (let i = 2; i <= 9; i++) await repo.insert(payee(`p${i}`, `Fresh Mart ${i}`, 5, ts(i)));
  expect((await s.payees.findByName('  FRESH! '))?.id).toBe('p1');
  expect(await s.payees.findByName('Fres')).toBeNull();
  expect(await s.payees.findByName('   ')).toBeNull();
});

test('usualCategoryFor returns the stored usual category, or null', async () => {
  const cat = (await s.categories.list())[0]!.id;
  const repo = payeeRepository(db);
  await repo.insert(payee('p1', 'Fresh Mart', 1, ts(1), cat));
  await repo.insert(payee('p2', 'Other', 1, ts(1)));
  expect(await s.payees.usualCategoryFor('p1')).toBe(cat);
  expect(await s.payees.usualCategoryFor('p2')).toBeNull();
  expect(await s.payees.usualCategoryFor('nope')).toBeNull();
});
