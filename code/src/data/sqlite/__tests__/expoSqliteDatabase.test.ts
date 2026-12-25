/** @jest-environment node */
/// <reference types="node" />
/**
 * The adapter runs against `expo-sqlite`'s documented API. `expo-sqlite` is native, so this test
 * replaces it with a thin fake over `node:sqlite` that keeps the SDK 58 call shapes:
 * `openDatabaseAsync`, `execAsync`, `runAsync`, `getFirstAsync`, `getAllAsync`, `closeAsync`.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openExpoSqliteDatabase } from '../expoSqliteDatabase';
import type { SqlDatabase } from '../sqlDatabase';

jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  const toParams = (p: unknown) => (Array.isArray(p) ? p : []);
  class MockSQLiteDatabase {
    private readonly raw;
    constructor(name: string) {
      this.raw = new DatabaseSync(name);
    }
    async execAsync(source: string) {
      this.raw.exec(source);
    }
    async runAsync(source: string, params?: unknown) {
      const r = this.raw.prepare(source).run(...toParams(params));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    }
    async getFirstAsync(source: string, params?: unknown) {
      const row = this.raw.prepare(source).get(...toParams(params));
      return row === undefined ? null : { ...row };
    }
    async getAllAsync(source: string, params?: unknown) {
      return this.raw
        .prepare(source)
        .all(...toParams(params))
        .map((r: object) => ({ ...r }));
    }
    async closeAsync() {
      this.raw.close();
    }
  }
  return { openDatabaseAsync: async (name: string) => new MockSQLiteDatabase(name) };
});

let db: SqlDatabase;

beforeEach(async () => {
  db = await openExpoSqliteDatabase(':memory:');
  await db.exec('CREATE TABLE parent (id INTEGER PRIMARY KEY)');
  await db.exec('CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent(id), label TEXT)');
});
afterEach(async () => {
  await db.close();
});

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('openExpoSqliteDatabase', () => {
  it('applies the connection pragmas at open', async () => {
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    expect(await db.get('PRAGMA synchronous')).toEqual({ synchronous: 2 });
    expect(await db.get('PRAGMA busy_timeout')).toEqual({ timeout: 5000 });
  });

  it('turns on WAL for a file database (":memory:" reports "memory")', async () => {
    const file = await openExpoSqliteDatabase(join(mkdtempSync(join(tmpdir(), 'pf-')), 'a.db'));
    expect(await file.get('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
    await file.close();
  });

  it('makes a nested call on the handle inside a transaction wait, never run', async () => {
    const stuck = db; // its transaction never ends, so it can never close: give afterEach a fresh handle
    db = await openExpoSqliteDatabase(':memory:');
    let nested: Promise<unknown> | undefined;
    void stuck.transaction(async () => {
      nested = stuck.get('SELECT 1 AS one');
      await nested;
    });
    for (let i = 0; i < 20 && nested === undefined; i++) await tick();
    expect(nested).toBeDefined();
    let settled = false;
    nested!.then(
      () => (settled = true),
      () => (settled = true),
    );
    await tick();
    await tick();
    expect(settled).toBe(false);
  });

  it('binds parameters and returns plain row objects', async () => {
    await db.run('INSERT INTO parent (id) VALUES (?)', [1]);
    expect(await db.run('INSERT INTO child (id, parent_id, label) VALUES (?, ?, ?)', [1, 1, 'a'])).toEqual({ changes: 1 });
    await db.run('INSERT INTO child (id, parent_id, label) VALUES (?, ?, ?)', [2, 1, null]);
    const row = await db.get<{ id: number; label: string | null }>('SELECT id, label FROM child WHERE id = ?', [1]);
    expect(row).toEqual({ id: 1, label: 'a' });
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
    const rows = await db.all<{ id: number; label: string | null }>('SELECT id, label FROM child ORDER BY id');
    expect(rows).toEqual([
      { id: 1, label: 'a' },
      { id: 2, label: null },
    ]);
  });

  it('returns undefined, not null, when get finds no row', async () => {
    expect(await db.get('SELECT id FROM child WHERE id = ?', [99])).toBeUndefined();
  });

  it('enforces foreign keys', async () => {
    await expect(db.run('INSERT INTO child (id, parent_id) VALUES (1, 42)')).rejects.toThrow(/FOREIGN KEY/);
  });

  it('commits a transaction that returns', async () => {
    const value = await db.transaction(async (tx) => {
      await tx.run('INSERT INTO parent (id) VALUES (?)', [7]);
      return 'done';
    });
    expect(value).toBe('done');
    expect(await db.all('SELECT id FROM parent')).toEqual([{ id: 7 }]);
  });

  it('rolls back and rethrows the original error when fn throws', async () => {
    const boom = new Error('boom');
    await expect(
      db.transaction(async (tx) => {
        await tx.run('INSERT INTO parent (id) VALUES (?)', [7]);
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(await db.all('SELECT id FROM parent')).toEqual([]);
  });

  it('keeps the original error when ROLLBACK itself fails', async () => {
    const boom = new Error('boom');
    await expect(
      db.transaction(async (tx) => {
        await tx.exec('ROLLBACK'); // the transaction has ended, so the adapter's own ROLLBACK now fails
        throw boom;
      }),
    ).rejects.toBe(boom);
  });

  it('makes a statement outside a transaction wait until the transaction ends', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const inTx = db.transaction(async (tx) => {
      await tx.run('INSERT INTO parent (id) VALUES (?)', [1]);
      await gate;
      await tx.run('INSERT INTO parent (id) VALUES (?)', [2]);
    });
    await tick();
    let seen: unknown[] | undefined;
    const outside = db.all('SELECT id FROM parent ORDER BY id').then((rows) => (seen = rows));
    await tick();
    expect(seen).toBeUndefined(); // it waits, so it never sees half a transaction
    release();
    await inTx;
    await outside;
    expect(seen).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it('runs two transactions one after the other', async () => {
    const log: string[] = [];
    const slow = db.transaction(async (tx) => {
      log.push('a start');
      await tick();
      await tx.run('INSERT INTO parent (id) VALUES (?)', [1]);
      log.push('a end');
    });
    const fast = db.transaction(async (tx) => {
      log.push('b start');
      await tx.run('INSERT INTO parent (id) VALUES (?)', [2]);
      log.push('b end');
    });
    await Promise.all([slow, fast]);
    expect(log).toEqual(['a start', 'a end', 'b start', 'b end']);
  });

  it('keeps accepting work after a failed transaction', async () => {
    await expect(db.transaction(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await db.transaction(async (tx) => {
      await tx.run('INSERT INTO parent (id) VALUES (?)', [3]);
    });
    expect(await db.all('SELECT id FROM parent')).toEqual([{ id: 3 }]);
  });
});
