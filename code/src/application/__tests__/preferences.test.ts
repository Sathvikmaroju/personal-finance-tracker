/** @jest-environment node */
/// <reference types="node" />
import { metaRepository } from '../../data/repositories/metaRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { paise, type Money } from '../../domain/money';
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
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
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

test('get returns the defaults of a fresh install (BD-34)', async () => {
  expect(await s.preferences.get()).toEqual({
    hideAll: false,
    theme: 'light',
    palette: 'sage',
    monthStartDay: 1,
    yearStartMonth: 1,
    showNotes: true,
    decimals: 2,
    onboardingDone: false,
    bufferPaise: 0,
    lastBackupAt: null,
  });
});

test('setHideAll(true) persists and bumps canonical_version by 1', async () => {
  const before = await metaRepository(db).canonicalVersion();
  unwrap(await s.preferences.setHideAll(true));
  expect((await s.preferences.get()).hideAll).toBe(true);
  expect(await metaRepository(db).canonicalVersion()).toBe(before + 1);
  unwrap(await s.preferences.setHideAll(false));
  expect((await s.preferences.get()).hideAll).toBe(false);
  expect(await metaRepository(db).canonicalVersion()).toBe(before + 2);
});

test('setOnboardingDone persists and bumps canonical_version by 1', async () => {
  const before = await metaRepository(db).canonicalVersion();
  unwrap(await s.preferences.setOnboardingDone());
  expect((await s.preferences.get()).onboardingDone).toBe(true);
  expect(await metaRepository(db).canonicalVersion()).toBe(before + 1);
});

test('setBuffer persists and bumps canonical_version by 1; zero is allowed (PL5-13)', async () => {
  const before = await metaRepository(db).canonicalVersion();
  unwrap(await s.preferences.setBuffer(paise(200000)));
  expect((await s.preferences.get()).bufferPaise).toBe(200000);
  expect(await metaRepository(db).canonicalVersion()).toBe(before + 1);
  unwrap(await s.preferences.setBuffer(paise(0)));
  expect((await s.preferences.get()).bufferPaise).toBe(0);
});

test.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2])('setBuffer refuses %p and writes nothing', async (bad) => {
  const before = await metaRepository(db).canonicalVersion();
  const result = await s.preferences.setBuffer(bad as Money);
  expect(result).toMatchObject({ ok: false, error: { rule: 'amount_positive' } });
  expect((await s.preferences.get()).bufferPaise).toBe(0);
  expect(await metaRepository(db).canonicalVersion()).toBe(before);
});

test('a write changes only its own column', async () => {
  const before = await db.get<Record<string, unknown>>('SELECT * FROM preferences WHERE id = 1');
  unwrap(await s.preferences.setHideAll(true));
  const after = await db.get<Record<string, unknown>>('SELECT * FROM preferences WHERE id = 1');
  expect({ ...after, hide_all: before!.hide_all }).toEqual(before);
  expect(after!.hide_all).toBe(1);
});

test('a read of a row with hide_all = 2 throws RowDecodeError', async () => {
  await db.exec('PRAGMA ignore_check_constraints = ON');
  await db.run('UPDATE preferences SET hide_all = 2 WHERE id = 1');
  await db.exec('PRAGMA ignore_check_constraints = OFF');
  await expect(s.preferences.get()).rejects.toMatchObject({ name: 'RowDecodeError' });
});

test('the service has no setter for theme, palette or decimals: G-60 is open', () => {
  expect(Object.keys(s.preferences).sort()).toEqual(['get', 'setBuffer', 'setHideAll', 'setOnboardingDone']);
});

test('setBuffer takes the entry cap and refuses one paisa more (Phase 7 T02)', async () => {
  unwrap(await s.preferences.setBuffer(paise(99_999_999_999)));
  const before = await metaRepository(db).canonicalVersion();
  const result = await s.preferences.setBuffer(paise(100_000_000_000));
  expect(result).toMatchObject({ ok: false, error: { field: 'buffer', rule: 'amount_too_large' } });
  expect((await s.preferences.get()).bufferPaise).toBe(99_999_999_999);
  expect(await metaRepository(db).canonicalVersion()).toBe(before);
});
