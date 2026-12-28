import { SYSTEM_IDS } from '../domain/entities';
import type { SqlExecutor } from './sqlite/sqlDatabase';

/**
 * Tables in the canonical logical dump (doc 23, T-93). Excludes `monthly_rollups`, a discardable
 * cache, and `diagnostics_log`, a local log: neither is canonical data.
 */
export const DUMP_TABLES = [
  'accounts',
  'categories',
  'payees',
  'transactions',
  'commitments',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
  'preferences',
  'app_meta',
] as const;

/** What a backup file holds (PL7-3): the canonical tables without `app_meta`, which is the device's own. */
export const BACKUP_TABLES: readonly string[] = DUMP_TABLES.filter((table) => table !== 'app_meta');

/** The rows every install seeds for itself (doc 03 §14), by table. */
export const SYSTEM_ROW_IDS: Readonly<Record<string, readonly string[]>> = {
  accounts: [SYSTEM_IDS.startingBalance, SYSTEM_IDS.outside],
  categories: [SYSTEM_IDS.interest, SYSTEM_IDS.notRecorded],
};

type Row = Record<string, unknown>;

/** A table's columns in schema order. */
export async function columnsOf(ex: SqlExecutor, table: string): Promise<string[]> {
  const columns = await ex.all<{ name: string }>('SELECT name FROM pragma_table_info(?) ORDER BY cid', [table]);
  return columns.map((column) => column.name);
}

async function dumpRows(ex: SqlExecutor, tables: readonly string[], shown: (table: string, row: Row) => Row): Promise<string> {
  let out = '';
  for (const table of tables) {
    const columns = await columnsOf(ex, table);
    // `table` comes from the DUMP_TABLES constant; an identifier cannot be a bound parameter.
    const rows = await ex.all<Row>(`SELECT * FROM ${table} ORDER BY id`);
    for (const row of rows) {
      const values = shown(table, row);
      out += `${table}\t${JSON.stringify(columns.map((c) => values[c]))}\n`;
    }
  }
  return out;
}

/**
 * One line per row, `<table>\t<JSON.stringify(values)>`, tables in DUMP_TABLES order, rows by id,
 * columns in `PRAGMA table_info` order, joined by `\n` with a trailing `\n`. Hashed in place of the
 * database file (doc 23 requirement 1). Values are dumped as stored, so nothing is rounded here.
 */
export async function canonicalDump(ex: SqlExecutor): Promise<string> {
  return dumpRows(ex, DUMP_TABLES, (_table, row) => row);
}

/**
 * What two devices must agree on after a restore (PL7-18): `canonicalDump` without `app_meta`, with the
 * last backup time and the system rows' first-launch times blanked, then each table's IDs in rowid order
 * (PL7-17), one `rowid\t<table>\t<JSON ids>` line per table.
 */
export async function portableDump(ex: SqlExecutor): Promise<string> {
  let out = await dumpRows(ex, BACKUP_TABLES, (table, row) => {
    if (table === 'preferences') return { ...row, last_backup_at: null };
    if (SYSTEM_ROW_IDS[table]?.includes(row.id as string)) return { ...row, created_at: null, updated_at: null };
    return row;
  });
  for (const table of BACKUP_TABLES) {
    const rows = await ex.all<{ id: unknown }>(`SELECT id FROM ${table} ORDER BY rowid`);
    out += `rowid\t${table}\t${JSON.stringify(rows.map((row) => row.id))}\n`;
  }
  return out;
}
