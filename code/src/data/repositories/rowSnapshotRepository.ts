/**
 * Row snapshots (phase-2 Task 7 review item 1; Task 18 adds apply): read one row of a snapshot table as a plain
 * column-keyed object, so the Writer can check each declared `otherRows` entry against what is stored.
 */
import type { RowChange, RowSnapshot, SnapshotTable } from '../../domain/changeSet';
import type { SqlExecutor } from '../sqlite/sqlDatabase';

// A Record keyed by the union, so adding a table to `SnapshotTable` fails to compile until it is listed here.
const SNAPSHOT_TABLES: Record<SnapshotTable, true> = {
  accounts: true,
  categories: true,
  payees: true,
  commitments: true,
  commitment_amount_history: true,
  commitment_occurrences: true,
  spending_limits: true,
  preferences: true,
  balance_checks: true,
};

export interface RowSnapshotRepository {
  /** The row with `id` in `table`, every column, or null. Throws for a table outside the snapshot allowlist. */
  get(table: SnapshotTable, id: string): Promise<RowSnapshot | null>;
  /**
   * Writes `change.after` (phase-2 Task 18, undo): inserts it when `before` is null, deletes the row with `change.id`
   * when `after` is null, otherwise sets every column of `after` except `id` on that row. Exactly one row must change.
   * Throws for a table outside the allowlist, or for a column name that is not a plain identifier or not a column of
   * the table (read from `PRAGMA table_info`), before any write.
   */
  restore(change: RowChange): Promise<void>;
}

/** The two names put into SQL as text, never a value: the table from the allowlist, each column a plain identifier. */
function checkedTable(table: SnapshotTable): SnapshotTable {
  if (!Object.prototype.hasOwnProperty.call(SNAPSHOT_TABLES, table)) throw new Error('not a snapshot table');
  return table;
}

/** Each table's real columns, read once: the schema does not change while the app runs. */
const tableColumns = new Map<SnapshotTable, ReadonlySet<string>>();

async function checkedColumns(ex: SqlExecutor, table: SnapshotTable, row: RowSnapshot): Promise<string[]> {
  const columns = Object.keys(row);
  for (const c of columns) if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error('not a column name');
  let known = tableColumns.get(table);
  if (known === undefined) {
    known = new Set((await ex.all<{ name: string }>('SELECT name FROM pragma_table_info(?)', [table])).map((r) => r.name));
    tableColumns.set(table, known);
  }
  for (const c of columns) if (!known.has(c)) throw new Error('not a column name');
  return columns;
}

export function rowSnapshotRepository(ex: SqlExecutor): RowSnapshotRepository {
  return {
    async get(table, id) {
      // The table name is the only text put into the SQL, and only a name from the allowlist gets there.
      const row = await ex.get<Record<string, string | number | null>>(`SELECT * FROM ${checkedTable(table)} WHERE id = ?`, [id]);
      return row === undefined ? null : { ...row };
    },
    async restore(change) {
      const table = checkedTable(change.table);
      const { before, after } = change;
      let changes: number;
      if (after === null) {
        ({ changes } = await ex.run(`DELETE FROM ${table} WHERE id = ?`, [change.id]));
      } else {
        const columns = await checkedColumns(ex, table, after);
        // String(): the preferences row's id is the INTEGER 1, its change id the text '1'.
        if (String(after.id) !== change.id) throw new Error('snapshot id differs from the change id');
        if (before === null) {
          const marks = columns.map(() => '?').join(', ');
          ({ changes } = await ex.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${marks})`, columns.map((c) => after[c] ?? null)));
        } else {
          const set = columns.filter((c) => c !== 'id');
          ({ changes } = await ex.run(`UPDATE ${table} SET ${set.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [
            ...set.map((c) => after[c] ?? null),
            change.id,
          ]));
        }
      }
      if (changes !== 1) throw new Error('restore changed an unexpected number of rows');
    },
  };
}
