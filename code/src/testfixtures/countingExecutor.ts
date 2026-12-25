/**
 * Test-only read counter (phase-2 Task 4, P1-SR finding 2; reused by the Task 41 read-count gate).
 *
 * Wraps a `SqlExecutor` (or a `SqlDatabase`, whose `transaction` callback then gets a wrapped `tx`) and records,
 * for every `get` and `all` call, the SQL, its parameters, the rows returned and the columns of each row.
 * `exec` and `run` pass through uncounted. Counts are deterministic, unlike a wall-clock measure.
 */
import type { SqlDatabase, SqlExecutor, SqlValue } from '../data/sqlite/sqlDatabase';

export interface CountedRead {
  method: 'get' | 'all';
  sql: string;
  params: readonly SqlValue[];
  /** Rows returned by this call. */
  rows: number;
  /** The column count of each returned row, in order. */
  columnsPerRow: readonly number[];
}

export interface Counted<E extends SqlExecutor> {
  executor: E;
  /** Every read since the last `reset`, in call order. */
  reads: CountedRead[];
  reset(): void;
}

const columnsOf = (row: unknown): number => Object.keys(row as object).length;

function isDatabase(ex: SqlExecutor): ex is SqlDatabase {
  return typeof (ex as Partial<SqlDatabase>).transaction === 'function';
}

export function countingExecutor<E extends SqlExecutor>(ex: E): Counted<E> {
  const reads: CountedRead[] = [];

  const wrap = (inner: SqlExecutor): SqlExecutor => ({
    exec: (sql) => inner.exec(sql),
    run: (sql, params) => inner.run(sql, params),
    async get<R>(sql: string, params: readonly SqlValue[] = []) {
      const row = await inner.get<R>(sql, params);
      reads.push({ method: 'get', sql, params, rows: row === undefined ? 0 : 1, columnsPerRow: row === undefined ? [] : [columnsOf(row)] });
      return row;
    },
    async all<R>(sql: string, params: readonly SqlValue[] = []) {
      const rows = await inner.all<R>(sql, params);
      reads.push({ method: 'all', sql, params, rows: rows.length, columnsPerRow: rows.map(columnsOf) });
      return rows;
    },
  });

  let executor: SqlExecutor = wrap(ex);
  if (isDatabase(ex)) {
    const database: SqlDatabase = {
      ...executor,
      transaction: <T>(fn: (tx: SqlExecutor) => Promise<T>) => ex.transaction((tx) => fn(wrap(tx))),
      close: () => ex.close(),
    };
    executor = database;
  }

  return {
    executor: executor as E,
    reads,
    reset: () => {
      reads.length = 0;
    },
  };
}
