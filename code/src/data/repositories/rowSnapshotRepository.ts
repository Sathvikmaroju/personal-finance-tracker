/**
 * Row snapshots (phase-2 Task 7 review item 1; Task 18 adds apply): read one row of a snapshot table as a plain
 * column-keyed object, so the Writer can check each declared `otherRows` entry against what is stored.
 */
import type { RowSnapshot, SnapshotTable } from '../../domain/changeSet';
import type { SqlExecutor } from '../sqlite/sqlDatabase';

// A Record keyed by the union, so adding a table to `SnapshotTable` fails to compile until it is listed here.
const SNAPSHOT_TABLES: Record<SnapshotTable, true> = {
  accounts: true,
  categories: true,
  payees: true,
  commitments: true,
  spending_limits: true,
  preferences: true,
};

export interface RowSnapshotRepository {
  /** The row with `id` in `table`, every column, or null. Throws for a table outside the snapshot allowlist. */
  get(table: SnapshotTable, id: string): Promise<RowSnapshot | null>;
}

export function rowSnapshotRepository(ex: SqlExecutor): RowSnapshotRepository {
  return {
    async get(table, id) {
      // The table name is the only text put into the SQL, and only a name from the allowlist gets there.
      if (!Object.prototype.hasOwnProperty.call(SNAPSHOT_TABLES, table)) throw new Error('not a snapshot table');
      const row = await ex.get<Record<string, string | number | null>>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
      return row === undefined ? null : { ...row };
    },
  };
}
