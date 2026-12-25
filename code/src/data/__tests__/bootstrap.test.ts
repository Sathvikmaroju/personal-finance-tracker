/** @jest-environment node */
/// <reference types="node" />
import { DEFAULT_CATEGORIES } from '../../domain/defaultCategories';
import type { Clock, IdGenerator } from '../../domain/time';
import { initializeDatabase } from '../bootstrap';
import { openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };

const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`; // 36 chars

function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const deps = () => ({ clock, newId: counterIds() });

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
      id: idFor(i + 2),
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
  let calls = 0;
  const failing: IdGenerator = () => {
    calls += 1;
    if (calls === 6) throw new Error('boom');
    return idFor(calls);
  };
  const r = await initializeDatabase(db, { clock, newId: failing });
  expect(r.ok === false && r.error.rule).toBe('write_failed');
  expect(calls).toBe(6);
  expect(await db.get(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'`)).toEqual({ n: 0 });
  // the same database can be bootstrapped afterwards
  expect(await initializeDatabase(db, deps())).toEqual({ ok: true, value: { created: true } });
});

test('a failed seed reports a code only, never the error text (doc 20 §3)', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  let n = 0;
  const base = deps();
  const leaky = {
    ...base,
    newId: () => {
      n += 1;
      if (n === 3) throw new Error('Swiggy 34050 private note');
      return base.newId();
    },
  };
  const r = await initializeDatabase(db, leaky);
  expect(n).toBe(3); // the planted error was actually thrown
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
