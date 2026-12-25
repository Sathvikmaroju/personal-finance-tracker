import { DatabaseSync } from 'node:sqlite';
import { CONNECTION_PRAGMAS } from './pragmas';
import { createSerialisedLock } from './serialisedLock';
import type { SqlDatabase, SqlExecutor, SqlValue } from './sqlDatabase';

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
  for (const pragma of CONNECTION_PRAGMAS) db.exec(pragma);
  const executor = executorFor(db);
  // Serialise like the device adapter (see serialisedLock.ts); the callback gets the raw `executor`.
  const serialised = createSerialisedLock();
  return {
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
}
