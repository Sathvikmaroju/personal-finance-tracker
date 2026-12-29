/** The thin async SQL port (engineering doc 25 §11). Two adapters: `node:sqlite` in Jest, `expo-sqlite` on the device. */
import { storageError } from '../../domain/errors';
import { err, ok, type Result } from '../../domain/result';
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
  /** Whether a handle from `open` is held for `name`, so that a caller closes only what it opened. */
  isOpen(name: string): boolean;
  /** Closes the live handle, if open, and opens a new one (PL7-16). */
  reopenLive(): Promise<SqlDatabase>;
  /**
   * Moves the bytes of a database that cannot be read out of the way (PL7-16, D-C6): `<name>-wal`,
   * `<name>-journal`, then `<name>`, to the same suffixes of `toName`. `moved` lists the source
   * files that were there. Refusals, in `error.rule`: `move_database_open` (a handle on `name`),
   * `move_target_exists` (any of the three targets; nothing moved), `move_size_mismatch` and
   * `move_failed`. Every refusal leaves the files as they were: files already moved are renamed
   * back (D-C8), because opening `toName` or `name` beside a lone `-wal` deletes it. If that fails
   * too, the rule is `move_partial` and `cause` lists what is still under `toName`
   * (`move_partial:main,-wal`).
   * Absent where the platform has no file primitives (the device until gate P7).
   */
  moveAside?(name: string, toName: string): Promise<Result<{ moved: readonly string[] }>>;
  /** Which files are there under each name, by size only. It opens nothing. Absent like `moveAside`. */
  asideState?(name: string, toName: string): Promise<AsideState>;
  /**
   * Renames what is under `toName` back to `name`, as after a move that a killed process left half
   * done. The caller says that it was one: nothing here tells these files from an older incident's.
   * Refusals: `move_database_open` (a handle on either name), `move_partial` (as `moveAside`; also,
   * with nothing moved, when both names have a database) and `move_failed`. Absent like `moveAside`.
   */
  undoMoveAside?(name: string, toName: string): Promise<Result<void>>;
  /**
   * Deletes `<name>-wal` and `<name>-journal`, never the database: the device `remove` leaves them when the main file
   * is missing. A lone sidecar can be moved damaged data, so only "start again" and erase call this (D-C9).
   * Refusals: `move_database_open` and `move_failed`. Absent like `moveAside`.
   */
  removeSidecars?(name: string): Promise<Result<void>>;
}

export type AsideFile = 'main' | '-wal' | '-journal';
export interface AsideState {
  name: readonly AsideFile[];
  toName: readonly AsideFile[];
}

/** The file primitives `moveAside` and `removeSidecars` need, by file name in the adapter's database folder. */
export interface DatabaseFileMover {
  /** `null` when there is no such file. */
  size(fileName: string): Promise<number | null>;
  /** A rename. `moveAside` has checked that `toName` is free. */
  move(fromName: string, toName: string): Promise<void>;
  /** A missing file is done. */
  remove(fileName: string): Promise<void>;
}

/** What each adapter supplies. `exists` and `delete` are only called for a name with no open handle. */
export interface DatabaseFileBackend {
  open(name: string): Promise<SqlDatabase>;
  copy(from: SqlDatabase, to: SqlDatabase): Promise<void>;
  exists(name: string): Promise<boolean>;
  delete(name: string): Promise<void>;
  mover?: DatabaseFileMover;
}

/** Sidecars first: SQLite deletes a `-wal` or hot journal that sits beside a zero-page file (PL7-16). */
const MOVE_ORDER = ['-wal', '-journal', ''];

/** The message is the recovery restore's own line; `rule` says which check refused. */
const refuseMove = (rule: string, code?: unknown) =>
  err({ ...storageError('recovery_copy_failed', code === undefined ? rule : `${rule}:${String(code)}`), rule });

const codeOf = (suffix: string) => (suffix === '' ? 'main' : suffix) as AsideFile;

/** The suffixes that have a file under `name`, in move order. */
async function presentSuffixes(mover: DatabaseFileMover, name: string) {
  const present: string[] = [];
  for (const suffix of MOVE_ORDER) {
    if ((await mover.size(name + suffix)) !== null) present.push(suffix);
  }
  return present;
}

/**
 * Undoes the attempted moves, last first, and returns the codes of those it could not undo. It never
 * renames onto a file, and sidecars do not come back without their database.
 */
async function moveBack(mover: DatabaseFileMover, name: string, toName: string, attempted: readonly string[]) {
  const left: string[] = [];
  let databaseAway = false;
  for (const suffix of [...attempted].reverse()) {
    let aside = true; // assumed until both sizes are read
    let home = false;
    try {
      aside = (await mover.size(toName + suffix)) !== null;
      home = (await mover.size(name + suffix)) !== null;
      if (home && !aside) continue; // it never left
      if (aside && !home && !databaseAway) {
        await mover.move(toName + suffix, name + suffix);
        continue;
      }
    } catch {
      // Listed below: the caller's `move_partial` is the report.
    }
    left.push(codeOf(suffix));
    if (suffix === '' && !home) databaseAway = true;
  }
  return left;
}

async function moveFilesAside(mover: DatabaseFileMover, name: string, toName: string) {
  const attempted: string[] = [];
  const undo = async (rule: string, code?: unknown) => {
    const left = await moveBack(mover, name, toName, attempted);
    return left.length === 0 ? refuseMove(rule, code) : refuseMove('move_partial', left.join(','));
  };
  try {
    for (const suffix of MOVE_ORDER) {
      if ((await mover.size(toName + suffix)) !== null) return refuseMove('move_target_exists');
    }
    const moved: string[] = [];
    for (const suffix of MOVE_ORDER) {
      const size = await mover.size(name + suffix);
      if (size === null) continue;
      attempted.push(suffix); // before the move: one that throws may still have moved something
      await mover.move(name + suffix, toName + suffix);
      if ((await mover.size(toName + suffix)) !== size) return undo('move_size_mismatch');
      moved.push(name + suffix);
    }
    return ok({ moved });
  } catch (e) {
    return undo('move_failed', (e as { code?: unknown }).code);
  }
}

async function removeFileSidecars(mover: DatabaseFileMover, name: string) {
  try {
    for (const suffix of MOVE_ORDER.filter((s) => s !== '')) await mover.remove(name + suffix);
    return ok(undefined);
  } catch (e) {
    return refuseMove('move_failed', (e as { code?: unknown }).code);
  }
}

async function undoFilesAside(mover: DatabaseFileMover, name: string, toName: string) {
  try {
    const home = await presentSuffixes(mover, name);
    const aside = await presentSuffixes(mover, toName);
    // With a database under both names, the sidecars aside may belong to the one aside.
    const left =
      home.includes('') && aside.includes('')
        ? [...aside].reverse().map(codeOf) // the order `moveBack` lists them in
        : await moveBack(mover, name, toName, aside);
    return left.length === 0 ? ok(undefined) : refuseMove('move_partial', left.join(','));
  } catch (e) {
    return refuseMove('move_failed', (e as { code?: unknown }).code);
  }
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

  const { mover } = backend;
  const aside: Pick<DatabaseFiles, 'moveAside' | 'asideState' | 'undoMoveAside' | 'removeSidecars'> = mover
    ? {
        moveAside: async (name, toName) =>
          handles.has(name) ? refuseMove('move_database_open') : moveFilesAside(mover, name, toName),
        asideState: async (name, toName) => ({
          name: (await presentSuffixes(mover, name)).map(codeOf),
          toName: (await presentSuffixes(mover, toName)).map(codeOf),
        }),
        undoMoveAside: async (name, toName) =>
          handles.has(name) || handles.has(toName)
            ? refuseMove('move_database_open')
            : undoFilesAside(mover, name, toName),
        removeSidecars: async (name) =>
          handles.has(name) ? refuseMove('move_database_open') : removeFileSidecars(mover, name),
      }
    : {};

  return {
    open,
    copy,
    ...aside,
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
    isOpen: (name) => handles.has(name),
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
