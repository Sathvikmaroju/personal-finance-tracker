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

test('a nested transaction rejects and the outer one rolls back', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  await db.exec('CREATE TABLE n (v INTEGER)');
  await expect(
    db.transaction(async (tx) => {
      await tx.run('INSERT INTO n (v) VALUES (1)');
      await db.transaction(async () => undefined);
    }),
  ).rejects.toThrow(/within a transaction/);
  expect(await db.all('SELECT * FROM n')).toEqual([]);
  await db.transaction(async (tx) => {
    await tx.run('INSERT INTO n (v) VALUES (2)');
  }); // no transaction was left open
  expect(await db.all('SELECT v FROM n')).toEqual([{ v: 2 }]);
});
