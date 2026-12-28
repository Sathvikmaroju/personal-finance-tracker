import { existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { CONNECTION_PRAGMAS } from './pragmas';
import { createSerialisedLock } from './serialisedLock';
import {
  createDatabaseFiles,
  withBothLocked,
  type DatabaseFiles,
  type NativeHandle,
  type SqlDatabase,
  type SqlExecutor,
  type SqlValue,
} from './sqlDatabase';

const natives = new WeakMap<SqlDatabase, NativeHandle<{ db: DatabaseSync; path: string }>>();

/** `node:sqlite` returns null-prototype row objects; spread each into a plain object. */
const plain = <R>(row: unknown): R => ({ ...(row as object) }) as R;

function executorFor(db: DatabaseSync): SqlExecutor {
  return {
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params = []) {
      const result = db.prepare(sql).run(...params);
      return { changes: Number(result.changes) };
    },
    async get<R>(sql: string, params: readonly SqlValue[] = []) {
      const row = db.prepare(sql).get(...params);
      return row === undefined ? undefined : plain<R>(row);
    },
    async all<R>(sql: string, params: readonly SqlValue[] = []) {
      return db
        .prepare(sql)
        .all(...params)
        .map((row) => plain<R>(row));
    },
  };
}

export function openNodeSqliteDatabase(path: string): SqlDatabase {
  const db = new DatabaseSync(path);
  try {
    for (const pragma of CONNECTION_PRAGMAS) db.exec(pragma);
  } catch (e) {
    db.close(); // an open handle would keep the file locked on Windows
    throw e;
  }
  const executor = executorFor(db);
  // Serialise like the device adapter (see serialisedLock.ts); the callback gets the raw `executor`.
  const serialised = createSerialisedLock();
  const handle: SqlDatabase = {
    exec: (sql) => serialised(() => executor.exec(sql)),
    run: (sql, params) => serialised(() => executor.run(sql, params)),
    get: <R>(sql: string, params?: readonly SqlValue[]) => serialised(() => executor.get<R>(sql, params)),
    all: <R>(sql: string, params?: readonly SqlValue[]) => serialised(() => executor.all<R>(sql, params)),
    transaction: <T>(fn: (tx: SqlExecutor) => Promise<T>) =>
      serialised(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const value = await fn(executor);
          db.exec('COMMIT');
          return value;
        } catch (e) {
          try {
            db.exec('ROLLBACK');
          } catch {
            // SQLite may already have rolled back; never let that mask the original error.
          }
          throw e;
        }
      }),
    close: () => serialised(async () => db.close()),
  };
  natives.set(handle, { native: { db, path }, serialised, raw: executor });
  return handle;
}

/** The device rule: only a zero-byte file (no page) counts as missing, and is removed. */
function databaseExists(path: string): boolean {
  if (!existsSync(path)) return false;
  let empty = false;
  const db = new DatabaseSync(path);
  try {
    empty = db.prepare('PRAGMA page_count').get()?.page_count === 0;
  } catch {
    // unreadable, so present
  } finally {
    db.close();
  }
  if (empty) rmSync(path);
  return !empty;
}

/** `DatabaseFiles` over one folder, for Jest. */
export function createNodeDatabaseFiles(directory: string, liveName: string): DatabaseFiles {
  return createDatabaseFiles(
    {
      open: async (name) => openNodeSqliteDatabase(join(directory, name)),
      copy: (from, to) =>
        withBothLocked(natives, from, to, async (source, destination) => {
          // `node:sqlite` copies to a path; the open destination handle sees the new contents.
          await backup(source.db, destination.path);
        }),
      exists: async (name) => databaseExists(join(directory, name)),
      async delete(name) {
        for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(join(directory, name + suffix), { force: true });
      },
      mover: {
        size: async (name) => statSync(join(directory, name), { throwIfNoEntry: false })?.size ?? null,
        // One folder, so a rename always works and needs no copy.
        move: async (from, to) => renameSync(join(directory, from), join(directory, to)),
        remove: async (name) => rmSync(join(directory, name), { force: true }),
      },
    },
    liveName,
  );
}
