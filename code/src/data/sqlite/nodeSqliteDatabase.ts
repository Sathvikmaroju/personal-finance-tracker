import { DatabaseSync } from 'node:sqlite';
import { CONNECTION_PRAGMAS } from './pragmas';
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
  return {
    ...executor,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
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
    },
    async close() {
      db.close();
    },
  };
}
