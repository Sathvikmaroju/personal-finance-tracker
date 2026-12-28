/** @jest-environment node */
/// <reference types="node" />
import { DEFAULT_CATEGORIES } from '../../domain/defaultCategories';
import type { Clock, IdGenerator } from '../../domain/time';
import { initializeDatabase } from '../bootstrap';
import { openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../sqlite/sqlDatabase';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };

const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`; // 36 chars

function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const deps = () => ({ clock, newId: counterIds() });

/**
 * The ids shipped to new installs (Phase 7 T03, OQ7-3), written out so that a changed id fails here. A CSV from one
 * install names a default category by id in another: never edit a value, only add one for a new category.
 */
const DEFAULT_CATEGORY_IDS: readonly string[] = [
  '7f200e44-4537-4bc1-b8f5-5b442ce79d2f',
  '6f7237ae-511f-4e0e-8d16-750902ac687e',
  '585ade7a-ad3a-42e2-91cb-9f111ea5d891',
  '83921945-2d34-49bb-b2a4-95d654b8a28a',
  'aa179796-731a-43d1-8eda-b072af27bd8e',
  '8cfec9da-5270-4962-8996-d1f962bce603',
  '9ede68c7-3795-49f7-aaaf-a9534ce4f4d4',
  'e40ca3fb-028b-4cc7-9c99-5f52ecb3e874',
  '617037a3-d4b9-483b-9129-105f69fa4e23',
  '04d7ae3d-8347-44c4-97f4-4934d0901844',
  '0099f10f-2642-48f1-a687-15a1dc91cc93',
  '354221b1-9bd0-4275-a923-339ec68fd5b4',
  '113c1763-283f-4d20-bbde-b1a0954450cc',
  '7a8e8180-c814-49bd-a270-de5186e60b61',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const userCategoryIds = async (db: SqlDatabase): Promise<string[]> =>
  (await db.all<{ id: string }>('SELECT id FROM categories WHERE is_system = 0 ORDER BY sort_order')).map((r) => r.id);

/** The database, with the `nth` category insert of a transaction failing with `message`. */
function failingOnCategoryInsert(db: SqlDatabase, nth: number, message: string): { db: SqlDatabase; inserts: () => number } {
  let inserts = 0;
  return {
    inserts: () => inserts,
    db: {
      ...db,
      transaction: (fn) =>
        db.transaction((tx) =>
          fn({
            ...tx,
            run: (sql, params) => {
              if (sql.startsWith('INSERT INTO categories (id, name,') && ++inserts === nth) throw new Error(message);
              return tx.run(sql, params);
            },
          }),
        ),
    },
  };
}

test('bootstrap seeds a fresh database once', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  expect(await initializeDatabase(db, deps())).toEqual({ ok: true, value: { created: true } });
  expect(await initializeDatabase(db, deps())).toEqual({ ok: true, value: { created: false } });
  expect(await db.get('SELECT schema_version, canonical_version, length(install_id) AS n FROM app_meta')).toEqual({
    schema_version: 1,
    canonical_version: 0,
    n: 36,
  });
  expect(await db.get('SELECT decimals, month_start_day, theme, palette FROM preferences')).toEqual({
    decimals: 2,
    month_start_day: 1,
    theme: 'light',
    palette: 'sage',
  });
  expect(
    (await db.all<{ name: string }>('SELECT name FROM categories WHERE is_system = 0 ORDER BY sort_order')).map(
      (r) => r.name,
    ),
  ).toEqual(DEFAULT_CATEGORIES.map((c) => c.name));
  expect(await db.get('SELECT COUNT(*) AS n FROM accounts')).toEqual({ n: 2 });
});

test('bootstrap seeds the system rows, app_meta, preferences and ordered default categories exactly', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await initializeDatabase(db, deps());
  expect(await db.all('SELECT id, is_system, created_at FROM accounts ORDER BY id')).toEqual([
    { id: 'outside', is_system: 1, created_at: AT },
    { id: 'starting_balance', is_system: 1, created_at: AT },
  ]);
  expect(await db.all('SELECT id FROM categories WHERE is_system = 1 ORDER BY id')).toEqual([
    { id: 'interest' },
    { id: 'not_recorded' },
  ]);
  expect(await db.get('SELECT id, install_id FROM app_meta')).toEqual({ id: 1, install_id: idFor(1) });
  expect(await db.get('SELECT COUNT(*) AS n FROM preferences WHERE id = 1')).toEqual({ n: 1 });
  type Cat = {
    id: string;
    sort_order: number;
    name: string;
    kind: string;
    essential_default: number;
    repeating_default: number;
    created_at: string;
  };
  const cats = await db.all<Cat>(
    'SELECT id, sort_order, name, kind, essential_default, repeating_default, created_at ' +
      'FROM categories WHERE is_system = 0 ORDER BY sort_order',
  );
  expect(cats).toEqual(
    DEFAULT_CATEGORIES.map((c, i) => ({
      id: DEFAULT_CATEGORY_IDS[i],
      sort_order: i + 1,
      name: c.name,
      kind: c.kind,
      essential_default: c.essentialDefault ? 1 : 0,
      repeating_default: c.repeatingDefault ? 1 : 0,
      created_at: AT,
    })),
  );
  expect(cats).toHaveLength(14);
});

test('a newer schema is refused (doc 14 §4)', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await initializeDatabase(db, deps());
  await db.run('UPDATE app_meta SET schema_version = 2');
  const r = await initializeDatabase(db, deps());
  expect(r.ok === false && r.error.rule).toBe('newer_schema');
  expect(r.ok === false && r.error.message).toBe('This data was created by a newer version of the app');
  expect(await db.get('SELECT schema_version FROM app_meta')).toEqual({ schema_version: 2 });
});

test('bootstrap is all-or-nothing: a failure partway leaves nothing behind', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  const failing = failingOnCategoryInsert(db, 5, 'boom');
  const r = await initializeDatabase(failing.db, deps());
  expect(r.ok === false && r.error.rule).toBe('write_failed');
  expect(failing.inserts()).toBe(5);
  expect(await db.get(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'`)).toEqual({ n: 0 });
  // the same database can be bootstrapped afterwards
  expect(await initializeDatabase(db, deps())).toEqual({ ok: true, value: { created: true } });
});

test('a failed seed reports a code only, never the error text (doc 20 §3)', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  const leaky = failingOnCategoryInsert(db, 2, 'Swiggy 34050 private note');
  const r = await initializeDatabase(leaky.db, deps());
  expect(leaky.inserts()).toBe(2); // the planted error was actually thrown
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(r.error.type).toBe('StorageError');
  expect(r.error.rule).toBe('write_failed');
  expect((r.error as { cause: string }).cause).toBe('Error');
});

test('bootstrap stores the prototype icon for each default category and the interest and not_recorded icons for system categories (BD-45)', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await initializeDatabase(db, deps());
  expect(
    (await db.all<{ icon: string }>('SELECT icon FROM categories WHERE is_system = 0 ORDER BY sort_order')).map((r) => r.icon),
  ).toEqual(DEFAULT_CATEGORIES.map((c) => c.icon));
  expect(await db.all('SELECT id, icon FROM categories WHERE is_system = 1 ORDER BY id')).toEqual([
    { id: 'interest', icon: 'interest' },
    { id: 'not_recorded', icon: 'not_recorded' },
  ]);
});

test('two fresh installs with different id seeds have the same 14 default category ids, each a UUID (OQ7-3)', async () => {
  const installs: string[][] = [];
  for (const first of [1, 500]) {
    const db = openNodeSqliteDatabase(':memory:');
    let n = first;
    await initializeDatabase(db, { clock, newId: () => idFor(n++) });
    expect(await db.get('SELECT install_id FROM app_meta')).toEqual({ install_id: idFor(first) });
    installs.push(await userCategoryIds(db));
  }
  expect(installs[0]).toEqual(DEFAULT_CATEGORY_IDS);
  expect(installs[1]).toEqual(DEFAULT_CATEGORY_IDS);
  expect(new Set(DEFAULT_CATEGORY_IDS).size).toBe(14);
  for (const id of installs[0]!) {
    expect(id).toMatch(UUID);
    expect(id).toHaveLength(36);
  }
});

test('seedDefaults false gives the system rows and no other category (PL7-27)', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  expect(await initializeDatabase(db, { ...deps(), seedDefaults: false })).toEqual({ ok: true, value: { created: true } });
  expect(await db.all('SELECT id, is_system FROM accounts ORDER BY id')).toEqual([
    { id: 'outside', is_system: 1 },
    { id: 'starting_balance', is_system: 1 },
  ]);
  expect(await db.all('SELECT id, is_system FROM categories ORDER BY id')).toEqual([
    { id: 'interest', is_system: 1 },
    { id: 'not_recorded', is_system: 1 },
  ]);
  expect(await db.get('SELECT schema_version, install_id FROM app_meta')).toEqual({ schema_version: 1, install_id: idFor(1) });
  expect(await db.get('SELECT COUNT(*) AS n FROM preferences')).toEqual({ n: 1 });
});

test('an existing database keeps its own category ids and rows when opened again (doc 27 §7)', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await initializeDatabase(db, deps());
  // an install from before the fixed ids: every default category has a random one
  await db.run(`UPDATE categories SET id = 'old-' || sort_order WHERE is_system = 0`);
  const before = await db.all('SELECT * FROM categories ORDER BY id');
  for (const seedDefaults of [true, false]) {
    expect(await initializeDatabase(db, { ...deps(), seedDefaults })).toEqual({ ok: true, value: { created: false } });
  }
  expect(await db.all('SELECT * FROM categories ORDER BY id')).toEqual(before);
  expect(await userCategoryIds(db)).toEqual(Array.from({ length: 14 }, (_, i) => `old-${i + 1}`));
});
