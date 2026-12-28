/** The thin async SQL port (engineering doc 25 §11). Two adapters: `node:sqlite` in Jest, `expo-sqlite` on the device. */
import { canonicalDump, DUMP_TABLES } from '../dump';

export type SqlValue = string | number | null;

export interface SqlExecutor {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  get<R>(sql: string, params?: readonly SqlValue[]): Promise<R | undefined>;
  all<R>(sql: string, params?: readonly SqlValue[]): Promise<R[]>;
}

export interface SqlDatabase extends SqlExecutor {
  /** Runs `BEGIN IMMEDIATE`, then `COMMIT`; or `ROLLBACK` and rethrows if `fn` throws. */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Whole-database operations for restore, migration and recovery (PL7-5, PL7-15, PL7-16). A name is
 * a file in the adapter's database folder, always a constant of this app, never text from a file.
 * The live handle must come from `open`, or `remove` and `reopenLive` cannot close it.
 */
export interface DatabaseFiles {
  /** Opens or creates the file, with the live database's pragmas. One handle per name until closed. */
  open(name: string): Promise<SqlDatabase>;
  /**
   * Replaces the whole contents of `to` with those of `from`. Both handles come from `open`.
   * Throws `database_copy_unverified` unless the two read the same afterwards. A destination that
   * reads differently is closed and removed, except the live database, which is never removed.
   */
  copy(from: SqlDatabase, to: SqlDatabase): Promise<void>;
  /** Opens `toName`, copies `from` onto it and closes it. Verified like `copy`. */
  copyToName(from: SqlDatabase, toName: string): Promise<void>;
  /** Closes an open handle first. A missing file is done (PL7-28). */
  remove(name: string): Promise<void>;
  /** By name only: `expo-sqlite` 58 cannot list files. A zero-byte file counts as missing and is removed. */
  exists(name: string): Promise<boolean>;
  /** Closes the live handle, if open, and opens a new one (PL7-16). */
  reopenLive(): Promise<SqlDatabase>;
}

/** What each adapter supplies. `exists` and `delete` are only called for a name with no open handle. */
export interface DatabaseFileBackend {
  open(name: string): Promise<SqlDatabase>;
  copy(from: SqlDatabase, to: SqlDatabase): Promise<void>;
  exists(name: string): Promise<boolean>;
  delete(name: string): Promise<void>;
}

/** The handle tracking that both adapters share, so Jest runs the same code as the device. */
export function createDatabaseFiles(backend: DatabaseFileBackend, liveName: string): DatabaseFiles {
  const handles = new Map<string, Promise<SqlDatabase>>();
  const names = new WeakMap<SqlDatabase, string>();

  const open = (name: string): Promise<SqlDatabase> => {
    let handle = handles.get(name);
    if (handle === undefined) {
      handle = backend.open(name).then((db) => {
        // The same object is returned, because `copy` looks the adapter's handle up by identity.
        const close = db.close;
        db.close = async () => {
          await close();
          handles.delete(name);
        };
        names.set(db, name);
        return db;
      });
      handles.set(name, handle);
      handle.catch(() => handles.delete(name));
    }
    return handle;
  };

  const closeIfOpen = async (name: string) => {
    const handle = handles.get(name);
    if (handle !== undefined) await (await handle).close();
  };

  const remove = async (name: string) => {
    await closeIfOpen(name);
    await backend.delete(name);
  };

  const copy = async (from: SqlDatabase, to: SqlDatabase) => {
    try {
      await backend.copy(from, to);
    } catch (e) {
      const name = names.get(to);
      if (e instanceof CopyMismatch && name !== undefined && name !== liveName) {
        // The mismatch is the error to report, even if the removal fails too.
        await remove(name).catch(() => undefined);
      }
      throw e;
    }
  };

  return {
    open,
    copy,
    async copyToName(from, toName) {
      const to = await open(toName);
      try {
        await copy(from, to);
      } finally {
        await closeIfOpen(toName); // a refused copy has already closed it
      }
    },
    remove,
    exists: async (name) => handles.has(name) || backend.exists(name),
    async reopenLive() {
      await closeIfOpen(liveName);
      return open(liveName);
    },
  };
}

/** What a native copy needs from a handle: the adapter's own object and the handle's lock. */
export interface NativeHandle<N> {
  native: N;
  serialised: <T>(task: () => Promise<T>) => Promise<T>;
  /** The handle without its lock, for reads made while the lock is held. */
  raw: SqlExecutor;
}

const COPY_UNVERIFIED = 'database_copy_unverified';

/** The destination was read, or could not be, and it is not a copy of a source that reads well. */
class CopyMismatch extends Error {
  constructor() {
    super(COPY_UNVERIFIED);
  }
}

/** The schema, and the canonical rows when the database holds the app's tables. */
async function contentsOf(ex: SqlExecutor): Promise<string> {
  const schema = await ex.all<{ name: string }>('SELECT type, name, sql FROM sqlite_master ORDER BY type, name');
  const present = new Set(schema.map((object) => object.name));
  const rows = DUMP_TABLES.every((table) => present.has(table)) ? await canonicalDump(ex) : '';
  return JSON.stringify(schema) + rows;
}

/**
 * The native backup ignores a busy or locked copy step and still reports success, so the copy is
 * read back. A source that cannot be read proves nothing about the destination, which is kept.
 */
async function assertCopied(source: SqlExecutor, destination: SqlExecutor): Promise<void> {
  const expected = await contentsOf(source).catch(() => {
    throw new Error(COPY_UNVERIFIED);
  });
  const actual = await contentsOf(destination).catch(() => undefined);
  if (actual !== expected) throw new CopyMismatch();
}

/**
 * Runs a native copy and verifies it while holding both handles' locks, so no statement or
 * transaction overlaps either.
 */
export async function withBothLocked<N>(
  handles: WeakMap<SqlDatabase, NativeHandle<N>>,
  from: SqlDatabase,
  to: SqlDatabase,
  copy: (source: N, destination: N) => Promise<void>,
): Promise<void> {
  if (from === to) throw new Error('database_copy_same_handle'); // it would wait for its own lock
  const source = handles.get(from);
  const destination = handles.get(to);
  if (source === undefined || destination === undefined) throw new Error('database_copy_unknown_handle');
  await source.serialised(() =>
    destination.serialised(async () => {
      await copy(source.native, destination.native);
      await assertCopied(source.raw, destination.raw);
    }),
  );
}
