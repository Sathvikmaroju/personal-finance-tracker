/** @jest-environment node */
/// <reference types="node" />
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNodeSqliteDatabase } from '../nodeSqliteDatabase';
import { CONNECTION_PRAGMAS } from '../pragmas';

function fileDb() {
  return openNodeSqliteDatabase(join(mkdtempSync(join(tmpdir(), 'pf-')), 'a.db'));
}

test('pragmas on a file database (WAL needs a file; :memory: reports "memory")', async () => {
  const db = fileDb();
  expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
  expect(await db.get('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
  expect(await db.get('PRAGMA synchronous')).toEqual({ synchronous: 2 }); // FULL
  expect(await db.get('PRAGMA busy_timeout')).toEqual({ timeout: 5000 }); // key as SQLite names it; the value is fixed
  await db.close();
});

test('CONNECTION_PRAGMAS lists the four doc 14 §1 pragmas', () => {
  expect(CONNECTION_PRAGMAS).toEqual([
    'PRAGMA foreign_keys = ON',
    'PRAGMA journal_mode = WAL',
    'PRAGMA synchronous = FULL',
    'PRAGMA busy_timeout = 5000',
  ]);
});

test('transaction commits on success and returns the callback value', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
  const changes = await db.transaction(async (tx) => (await tx.run('INSERT INTO t (v) VALUES (?)', ['a'])).changes);
  expect(changes).toBe(1);
  expect(await db.all('SELECT v FROM t')).toEqual([{ v: 'a' }]);
});

test('transaction rolls back on throw', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
  await expect(
    db.transaction(async (tx) => {
      await tx.run('INSERT INTO t (v) VALUES (?)', ['a']);
      throw new Error('x');
    }),
  ).rejects.toThrow('x');
  expect(await db.all('SELECT * FROM t')).toEqual([]);
  // the connection is usable again: no transaction is left open
  await db.transaction(async (tx) => {
    await tx.run('INSERT INTO t (v) VALUES (?)', ['b']);
  });
  expect(await db.all('SELECT v FROM t')).toEqual([{ v: 'b' }]);
});

test('get returns undefined for no row; get and all return plain objects (not null-prototype)', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
  expect(await db.get('SELECT * FROM t')).toBeUndefined();
  await db.run('INSERT INTO t (v) VALUES (?)', ['a']);
  const one = await db.get<{ id: number; v: string }>('SELECT * FROM t');
  const many = await db.all<{ id: number; v: string }>('SELECT * FROM t');
  expect(Object.getPrototypeOf(one)).toBe(Object.prototype);
  expect(Object.getPrototypeOf(many[0])).toBe(Object.prototype);
  expect(many).toEqual([{ id: 1, v: 'a' }]);
});

test('a failing statement rejects', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await expect(db.run('INSERT INTO missing VALUES (1)')).rejects.toThrow();
});

/** Resolves 'pending' if `p` has not settled after a few macrotasks, else 'settled'. */
async function stillPending(p: Promise<unknown>): Promise<'pending' | 'settled'> {
  let settled = false;
  p.then(
    () => (settled = true),
    () => (settled = true),
  );
  for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r));
  return settled ? 'settled' : 'pending';
}

// The device adapter serialises every call, so a callback that uses the db handle instead of `tx`
// waits for its own transaction forever. The Jest adapter must behave the same, or such a bug
// would pass here and hang on the phone.
test('a nested call on the handle inside a transaction waits (as on the device) instead of running', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await db.exec('CREATE TABLE n (v INTEGER)');
  let nested: Promise<unknown> | undefined;
  void db.transaction(async (tx) => {
    await tx.run('INSERT INTO n (v) VALUES (1)');
    nested = db.get('SELECT v FROM n');
    await nested;
  });
  for (let i = 0; i < 20 && nested === undefined; i++) await new Promise<void>((r) => setImmediate(r));
  expect(nested).toBeDefined();
  expect(await stillPending(nested!)).toBe('pending');
});

test('a nested transaction on the handle also waits, so the outer transaction stays open', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  let nested: Promise<unknown> | undefined;
  void db.transaction(async () => {
    nested = db.transaction(async () => undefined);
    await nested;
  });
  for (let i = 0; i < 20 && nested === undefined; i++) await new Promise<void>((r) => setImmediate(r));
  expect(nested).toBeDefined();
  expect(await stillPending(nested!)).toBe('pending');
});

test('statements outside a transaction wait for it, and transactions run one at a time', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await db.exec('CREATE TABLE n (v INTEGER)');
  const log: string[] = [];
  const a = db.transaction(async (tx) => {
    log.push('a start');
    await new Promise<void>((r) => setImmediate(r));
    await tx.run('INSERT INTO n (v) VALUES (1)');
    log.push('a end');
  });
  const b = db.transaction(async (tx) => {
    log.push('b start');
    await tx.run('INSERT INTO n (v) VALUES (2)');
    log.push('b end');
  });
  await Promise.all([a, b]);
  expect(log).toEqual(['a start', 'a end', 'b start', 'b end']);
});
