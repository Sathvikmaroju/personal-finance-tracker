import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { CONNECTION_PRAGMAS } from './pragmas';
import { createSerialisedLock } from './serialisedLock';
import type { SqlDatabase, SqlExecutor, SqlValue } from './sqlDatabase';

/*
 * `expo-sqlite`'s own `withExclusiveTransactionAsync` opens a NEW connection for the transaction,
 * and SQLite pragmas are per connection: that connection would run with `foreign_keys` OFF, and
 * `PRAGMA foreign_keys` cannot be changed once `BEGIN` has run. So this adapter keeps ONE
 * connection (pragmas applied once, at open) and serialises every call itself.
 */

function executorFor(db: SQLiteDatabase): SqlExecutor {
  return {
    exec: (sql) => db.execAsync(sql),
    async run(sql, params = []) {
      const result = await db.runAsync(sql, [...params]);
      return { changes: result.changes };
    },
    async get<R>(sql: string, params: readonly SqlValue[] = []) {
      const row = await db.getFirstAsync<R>(sql, [...params]);
      return row ?? undefined;
    },
    all: <R>(sql: string, params: readonly SqlValue[] = []) => db.getAllAsync<R>(sql, [...params]),
  };
}

/**
 * Opens (or creates) the named database in the app's SQLite folder and applies
 * `CONNECTION_PRAGMAS` before returning (doc 14 §1, doc 30 §5).
 *
 * Every call on the returned handle waits for any open transaction to end, so no statement from
 * outside a transaction can run inside it. A `fn` passed to `transaction` must use the `tx` it
 * receives, never the handle: the handle would wait for the transaction `fn` is part of.
 */
export async function openExpoSqliteDatabase(name: string): Promise<SqlDatabase> {
  const db = await openDatabaseAsync(name);
  try {
    for (const pragma of CONNECTION_PRAGMAS) await db.execAsync(pragma);
  } catch (e) {
    await db.closeAsync().catch(() => undefined);
    throw e;
  }
  const raw = executorFor(db);
  const serialised = createSerialisedLock();
  return {
    exec: (sql) => serialised(() => raw.exec(sql)),
    run: (sql, params) => serialised(() => raw.run(sql, params)),
    get: <R>(sql: string, params?: readonly SqlValue[]) => serialised(() => raw.get<R>(sql, params)),
    all: <R>(sql: string, params?: readonly SqlValue[]) => serialised(() => raw.all<R>(sql, params)),
    transaction: <T>(fn: (tx: SqlExecutor) => Promise<T>) =>
      serialised(async () => {
        await raw.exec('BEGIN IMMEDIATE');
        try {
          const value = await fn(raw);
          await raw.exec('COMMIT');
          return value;
        } catch (e) {
          try {
            await raw.exec('ROLLBACK');
          } catch {
            // SQLite may already have rolled back; never let that mask the original error.
          }
          throw e;
        }
      }),
    close: () => serialised(() => db.closeAsync()),
  };
}
