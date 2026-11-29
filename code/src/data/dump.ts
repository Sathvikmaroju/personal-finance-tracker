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

/**
 * One line per row, `<table>\t<JSON.stringify(values)>`, tables in DUMP_TABLES order, rows by id,
 * columns in `PRAGMA table_info` order, joined by `\n` with a trailing `\n`. Hashed in place of the
 * database file (doc 23 requirement 1). Values are dumped as stored, so nothing is rounded here.
 */
export async function canonicalDump(ex: SqlExecutor): Promise<string> {
  let out = '';
  for (const table of DUMP_TABLES) {
    const columns = await ex.all<{ name: string }>('SELECT name FROM pragma_table_info(?) ORDER BY cid', [table]);
    // `table` comes from the DUMP_TABLES constant; an identifier cannot be a bound parameter.
    const rows = await ex.all<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY id`);
    for (const row of rows) {
      out += `${table}\t${JSON.stringify(columns.map((c) => row[c.name]))}\n`;
    }
  }
  return out;
}
