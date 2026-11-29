/** The thin async SQL port (engineering doc 25 §11). Two adapters: `node:sqlite` in Jest, `expo-sqlite` on the device. */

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
