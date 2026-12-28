/** @jest-environment node */
/// <reference types="node" />
/**
 * `DatabaseFiles` on both adapters. `expo-sqlite` is native, so a fake over `node:sqlite` keeps the
 * SDK 58 call shapes and the two rules the adapter depends on: `deleteDatabaseAsync` rejects for a
 * missing file and for an open database (read from the installed native module).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { storageError } from '../../../domain/errors';
import { ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { seededIdGenerator } from '../../../testfixtures/ids';
import { initializeDatabase } from '../../bootstrap';
import { canonicalDump } from '../../dump';
import { createExpoDatabaseFiles } from '../expoSqliteDatabase';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase } from '../sqlDatabase';

const mockFake = {
  directory: '',
  openCount: new Map<string, number>(),
  deleteError: undefined as Error | undefined,
  /** The native backup reports success after a busy step, with nothing copied. */
  silentBackup: false,
  /** A database whose table reads fail, as a damaged one does. */
  unreadable: '',
};

jest.mock('expo-sqlite', () => {
  const { DatabaseSync, backup } = require('node:sqlite');
  const { existsSync, rmSync } = require('node:fs');
  const { join } = require('node:path');
  class MockSQLiteDatabase {
    readonly raw;
    readonly dbName;
    constructor(name: string) {
      this.dbName = name;
      this.raw = new DatabaseSync(join(mockFake.directory, name));
      mockFake.openCount.set(name, (mockFake.openCount.get(name) ?? 0) + 1);
    }
    async execAsync(source: string) {
      this.raw.exec(source);
    }
    async runAsync(source: string, params: (string | number | null)[] = []) {
      return { changes: Number(this.raw.prepare(source).run(...params).changes) };
    }
    async getFirstAsync(source: string, params: (string | number | null)[] = []) {
      const row = this.raw.prepare(source).get(...params);
      return row === undefined ? null : { ...row };
    }
    async getAllAsync(source: string, params: (string | number | null)[] = []) {
      if (mockFake.unreadable === this.dbName) throw new Error('database disk image is malformed');
      return this.raw
        .prepare(source)
        .all(...params)
        .map((r: object) => ({ ...r }));
    }
    async closeAsync() {
      this.raw.close();
      mockFake.openCount.set(this.dbName, (mockFake.openCount.get(this.dbName) ?? 1) - 1);
    }
  }
  return {
    openDatabaseAsync: async (name: string) => new MockSQLiteDatabase(name),
    async deleteDatabaseAsync(name: string) {
      if (mockFake.deleteError) throw mockFake.deleteError;
      if ((mockFake.openCount.get(name) ?? 0) > 0) {
        throw new Error(`Unable to delete database '${name}' that is currently open. Close it prior to deletion.`);
      }
      const path = join(mockFake.directory, name);
      if (!existsSync(path)) throw new Error(`Database '${path}' not found`);
      for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(path + suffix, { force: true });
    },
    async backupDatabaseAsync({ sourceDatabase, destDatabase }: { sourceDatabase: any; destDatabase: any }) {
      if (mockFake.silentBackup) return;
      await backup(sourceDatabase.raw, join(mockFake.directory, destDatabase.dbName));
    },
  };
});

const LIVE = 'live.db';

const adapters: [string, (directory: string) => DatabaseFiles][] = [
  ['node:sqlite', (directory) => createNodeDatabaseFiles(directory, LIVE)],
  ['expo-sqlite', () => createExpoDatabaseFiles(LIVE)],
];

async function seed(db: SqlDatabase, idSeed: string): Promise<void> {
  const result = await initializeDatabase(db, { clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator(idSeed) });
  expect(result).toEqual({ ok: true, value: { created: true } });
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe.each(adapters)('DatabaseFiles on %s', (_adapter, create) => {
  let directory: string;
  let files: DatabaseFiles;
  let opened: SqlDatabase[];

  const track = async (handle: Promise<SqlDatabase>) => {
    const db = await handle;
    opened.push(db);
    return db;
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pf-files-'));
    mockFake.directory = directory;
    mockFake.openCount.clear();
    mockFake.deleteError = undefined;
    mockFake.silentBackup = false;
    mockFake.unreadable = '';
    files = create(directory);
    opened = [];
  });

  afterEach(async () => {
    for (const db of opened) await db.close().catch(() => undefined);
    rmSync(directory, { recursive: true, force: true });
  });

  it('opens with the same pragmas as the live database', async () => {
    const db = await track(files.open('restore-staging.db'));
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    expect(await db.get('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
    expect(await db.get('PRAGMA synchronous')).toEqual({ synchronous: 2 });
    expect(await db.get('PRAGMA busy_timeout')).toEqual({ timeout: 5000 });
  });

  it('gives one handle per name while it is open, and a new one after close', async () => {
    const first = await track(files.open('a.db'));
    expect(await track(files.open('a.db'))).toBe(first);
    await first.close();
    const second = await track(files.open('a.db'));
    expect(second).not.toBe(first);
    expect(await second.get('SELECT 1 AS one')).toEqual({ one: 1 });
  });

  it('copies every row onto another database', async () => {
    const from = await track(files.open(LIVE));
    await seed(from, 'from');
    const to = await track(files.open('b.db'));
    await files.copy(from, to);
    expect(await canonicalDump(to)).toBe(await canonicalDump(from));
  });

  it('replaces the contents of an open database, and reopenLive reads them', async () => {
    const live = await track(files.open(LIVE));
    await seed(live, 'old');
    await live.exec('CREATE TABLE only_in_live (v INTEGER)');
    const staging = await track(files.open('restore-staging.db'));
    await seed(staging, 'new');
    const expected = await canonicalDump(staging);
    expect(await canonicalDump(live)).not.toBe(expected);

    await files.copy(staging, live);
    const reopened = await track(files.reopenLive());

    expect(reopened).not.toBe(live);
    expect(await canonicalDump(reopened)).toBe(expected);
    expect(await reopened.get("SELECT name FROM sqlite_master WHERE name = 'only_in_live'")).toBeUndefined();
    await expect(live.get('SELECT 1')).rejects.toThrow();
  });

  it('copies only after an open transaction on either side has ended', async () => {
    const from = await track(files.open('from.db'));
    await from.exec('CREATE TABLE t (v INTEGER)');
    const to = await track(files.open('to.db'));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const writing = from.transaction(async (tx) => {
      await tx.run('INSERT INTO t (v) VALUES (1)');
      await gate;
      await tx.run('INSERT INTO t (v) VALUES (2)');
    });
    let copied = false;
    const copying = files.copy(from, to).then(() => (copied = true));
    for (let i = 0; i < 10; i++) await tick();
    expect(copied).toBe(false);
    release();
    await Promise.all([writing, copying]);
    expect(await to.all('SELECT v FROM t ORDER BY v')).toEqual([{ v: 1 }, { v: 2 }]);
  });

  it('refuses to copy a database onto itself or from a handle it did not open', async () => {
    const db = await track(files.open('a.db'));
    await expect(files.copy(db, db)).rejects.toThrow('database_copy_same_handle');
    const foreign = { ...db };
    await expect(files.copy(foreign, db)).rejects.toThrow('database_copy_unknown_handle');
  });

  it('copyToName writes a closed database that exists until it is removed', async () => {
    const from = await track(files.open(LIVE));
    await seed(from, 'from');
    expect(await files.exists('pre-migration-v2.db')).toBe(false);

    await files.copyToName(from, 'pre-migration-v2.db');

    expect(await files.exists('pre-migration-v2.db')).toBe(true);
    const copy = await track(files.open('pre-migration-v2.db'));
    expect(await canonicalDump(copy)).toBe(await canonicalDump(from));
    await copy.close();
    await files.remove('pre-migration-v2.db');
    expect(await files.exists('pre-migration-v2.db')).toBe(false);
  });

  it('exists leaves no file behind for a missing name', async () => {
    expect(await files.exists('nothing.db')).toBe(false);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('exists is true for an unreadable file and does not delete it', async () => {
    writeFileSync(join(directory, 'damaged.db'), 'not a database '.repeat(1000));
    expect(await files.exists('damaged.db')).toBe(true);
    expect(existsSync(join(directory, 'damaged.db'))).toBe(true);
    await expect(files.open('damaged.db')).rejects.toThrow(/not a database/);
    await files.remove('damaged.db'); // the failed open left no handle behind
    expect(readdirSync(directory)).toEqual([]);
  });

  it('reports and keeps a database whose schema table reads empty but which has pages', async () => {
    const path = join(directory, 'wiped.db');
    const raw = new DatabaseSync(path);
    raw.exec('CREATE TABLE money (v INTEGER); INSERT INTO money VALUES (1)');
    raw.close();
    // Wipe the b-tree header of page 1: a leaf page with no cells. The data page is still there.
    const bytes = readFileSync(path);
    bytes.set([0x0d, 0, 0, 0, 0, 0x10, 0x00, 0], 100);
    writeFileSync(path, bytes);
    const check = new DatabaseSync(path);
    expect(check.prepare('SELECT count(*) AS n FROM sqlite_master').get()).toEqual(expect.objectContaining({ n: 0 }));
    expect(check.prepare('PRAGMA page_count').get()).toEqual(expect.objectContaining({ page_count: 2 }));
    check.close();

    expect(await files.exists('wiped.db')).toBe(true);
    expect(readFileSync(path).equals(bytes)).toBe(true);
  });

  it('exists treats a zero-byte file as missing and removes it', async () => {
    writeFileSync(join(directory, 'zero.db'), '');
    expect(await files.exists('zero.db')).toBe(false);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('remove deletes the file and its WAL', async () => {
    const db = await track(files.open('a.db'));
    await db.exec('CREATE TABLE t (v INTEGER)');
    await db.close();
    writeFileSync(join(directory, 'a.db-wal'), '');
    writeFileSync(join(directory, 'a.db-shm'), '');
    await files.remove('a.db');
    expect(readdirSync(directory)).toEqual([]);
  });

  it('remove treats a missing name as done', async () => {
    await expect(files.remove('nothing.db')).resolves.toBeUndefined();
    expect(readdirSync(directory)).toEqual([]);
  });

  it('remove closes an open database first', async () => {
    const db = await track(files.open('a.db'));
    await db.exec('CREATE TABLE t (v INTEGER)');
    await files.remove('a.db');
    expect(readdirSync(directory)).toEqual([]);
    await expect(db.get('SELECT 1')).rejects.toThrow();
  });
});

describe('a native backup that reports success and copies nothing', () => {
  let directory: string;
  let files: DatabaseFiles;
  let live: SqlDatabase;

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'pf-files-'));
    Object.assign(mockFake, { directory, deleteError: undefined, silentBackup: false, unreadable: '' });
    mockFake.openCount.clear();
    files = createExpoDatabaseFiles(LIVE);
    live = await files.open(LIVE);
    await seed(live, 'old');
    mockFake.silentBackup = true;
  });

  afterEach(async () => {
    await live.close().catch(() => undefined);
    rmSync(directory, { recursive: true, force: true });
  });

  it('refuses copyToName, deletes the bad destination and leaves the source', async () => {
    const before = await canonicalDump(live);
    await expect(files.copyToName(live, 'pre-migration-v2.db')).rejects.toThrow('database_copy_unverified');
    expect(existsSync(join(directory, 'pre-migration-v2.db'))).toBe(false);
    expect(await canonicalDump(live)).toBe(before);
    expect(storageError('database_copy_unverified').rule).toBe('database_copy_unverified');
  });

  it('refuses a copy over different rows, deletes the destination and leaves the source', async () => {
    mockFake.silentBackup = false;
    const staging = await files.open('restore-staging.db');
    await seed(staging, 'new');
    mockFake.silentBackup = true;
    const before = await canonicalDump(live);
    await expect(files.copy(live, staging)).rejects.toThrow('database_copy_unverified');
    expect(existsSync(join(directory, 'restore-staging.db'))).toBe(false);
    await expect(staging.get('SELECT 1')).rejects.toThrow();
    expect(await canonicalDump(live)).toBe(before);
  });

  it('never deletes the live database, even when it is the bad destination', async () => {
    const staging = await files.open('restore-staging.db');
    await seed(staging, 'new');
    const before = await canonicalDump(live);
    await expect(files.copy(staging, live)).rejects.toThrow('database_copy_unverified');
    expect(existsSync(join(directory, LIVE))).toBe(true);
    expect(await canonicalDump(live)).toBe(before);
    await staging.close();
  });

  it('keeps the destination when the source cannot be read, so a damaged copy is not thrown away', async () => {
    mockFake.silentBackup = false;
    mockFake.unreadable = LIVE;
    await expect(files.copyToName(live, 'recovery-damaged.db')).rejects.toThrow('database_copy_unverified');
    expect(existsSync(join(directory, 'recovery-damaged.db'))).toBe(true);
  });
});

describe('DatabaseFiles.remove on expo-sqlite', () => {
  it('rethrows a delete failure that is not "missing"', async () => {
    mockFake.openCount.clear();
    mockFake.deleteError = new Error("Unable to delete the database file for 'a.db' database");
    await expect(createExpoDatabaseFiles(LIVE).remove('a.db')).rejects.toBe(mockFake.deleteError);
    mockFake.deleteError = undefined;
  });
});

it('createNodeDatabaseFiles opens in its directory', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'pf-files-'));
  const db = await createNodeDatabaseFiles(directory, LIVE).open(LIVE);
  await db.exec('CREATE TABLE t (v INTEGER)');
  await db.close();
  const again = openNodeSqliteDatabase(join(directory, LIVE));
  expect(await again.all('SELECT v FROM t')).toEqual([]);
  await again.close();
  rmSync(directory, { recursive: true, force: true });
});
