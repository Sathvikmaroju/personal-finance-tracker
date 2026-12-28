/**
 * Whole-database snapshots (PL7-3, PL7-5, PL7-17): read for a backup, load into a staging database for a
 * restore. SQL is built from the schema's table and column names only; a file's names are compared with
 * them and a file's values are bound parameters.
 */
import { storageError } from '../../domain/errors';
import { isCell } from '../../domain/portability/backupFormat';
import type { Snapshot, TableRows, TableSpec } from '../../domain/portability/types';
import { err, ok, type Result } from '../../domain/result';
import type { IsoTimestamp } from '../../domain/time';
import { seedSystemState } from '../bootstrap';
import { BACKUP_TABLES, columnsOf, SYSTEM_ROW_IDS } from '../dump';
import type { DatabaseFiles, SqlDatabase, SqlExecutor, SqlValue } from '../sqlite/sqlDatabase';

export { BACKUP_TABLES, portableDump } from '../dump';

/** The backup tables, parents before the rows that refer to them. */
export const LOAD_ORDER: readonly string[] = [
  'preferences',
  'accounts',
  'categories',
  'payees',
  'commitments',
  'transactions',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
];

/** One name, removed before each use, because a killed restore can leave the file (PL7-28). */
export const STAGING_NAME = 'restore-staging.db';

/** Where recovery keeps the damaged database (PL7-16). Only "start again" and erase remove it. */
export const DAMAGED_NAME = 'recovery-damaged.db';

/** `app_meta` needs an install ID of 36 characters. The restore keeps the live one (PL7-4). */
const STAGING_INSTALL_ID = '00000000-0000-0000-0000-000000000000';

/** The system rows' fields that a file may not differ in (PL7-4). Their other values stay the device's. */
const SYSTEM_FIXED: Readonly<Record<string, readonly string[]>> = {
  accounts: ['class', 'subtype', 'is_system'],
  categories: ['kind', 'is_system'],
};

/** The snapshot does not fit this database. The rule is a `BackupRefusal`; no file text is kept. */
export class SnapshotRefused extends Error {
  constructor(readonly rule: 'backup_corrupt' | 'backup_unknown_table') {
    super(rule);
    this.name = 'SnapshotRefused';
  }
}

/**
 * The backup tables this database holds, with their columns. A schema of an older version may lack a table of
 * today (it then has no columns), and a backup of that age need not have it.
 */
export async function tableSpecs(ex: SqlExecutor): Promise<TableSpec[]> {
  const specs: TableSpec[] = [];
  for (const name of BACKUP_TABLES) {
    const columns = await columnsOf(ex, name);
    if (columns.length > 0) specs.push({ name, columns });
  }
  return specs;
}

/**
 * Every backup table, rows in rowid order. A cell that is not text, a safe integer or NULL refuses the
 * whole read, so the encoder never writes NaN as NULL or a fraction as money. For a consistent copy, call
 * it inside one transaction.
 */
export async function readSnapshot(ex: SqlExecutor): Promise<Result<Snapshot>> {
  const snapshot: Record<string, TableRows> = {};
  for (const { name, columns } of await tableSpecs(ex)) {
    const found = await ex.all<Record<string, unknown>>(`SELECT ${columns.join(', ')} FROM ${name} ORDER BY rowid`);
    const rows: SqlValue[][] = [];
    for (const row of found) {
      const cells = columns.map((column) => row[column]);
      // Table and row ID only: the cause goes to the diagnostics log (PL7-24).
      if (!cells.every(isCell)) return err(storageError('snapshot_invalid', `${name} ${String(row.id)}`));
      rows.push(cells);
    }
    snapshot[name] = { columns, rows };
  }
  return ok(snapshot);
}

/**
 * Refuses a table or column the database does not have, a table of the database that the snapshot lacks, and
 * a table that does not give each column once.
 */
function assertShape(snapshot: Snapshot, specs: readonly TableSpec[]): void {
  for (const [name, table] of Object.entries(snapshot)) {
    const spec = specs.find((s) => s.name === name);
    if (!spec || !LOAD_ORDER.includes(name) || !table.columns.every((c) => spec.columns.includes(c))) {
      throw new SnapshotRefused('backup_unknown_table');
    }
    const width = spec.columns.length;
    const whole = table.columns.length === width && new Set(table.columns).size === width;
    if (!whole || !table.rows.every((row) => row.length === width)) throw new SnapshotRefused('backup_corrupt');
  }
  // A missing table would load as empty.
  if (!specs.every((spec) => Object.hasOwn(snapshot, spec.name))) throw new SnapshotRefused('backup_corrupt');
}

/**
 * The target must already hold its system rows, the file's copies must agree on the fixed fields, and no other
 * row of these tables may be marked as a system row.
 */
async function assertSystemRows(tx: SqlExecutor, snapshot: Snapshot): Promise<void> {
  for (const [name, fixed] of Object.entries(SYSTEM_FIXED)) {
    const table = snapshot[name];
    const idAt = table?.columns.indexOf('id');
    const markAt = table?.columns.indexOf('is_system');
    // Only 0 passes: the column would also turn the text '1' into a mark, and `categories` has no CHECK on it.
    if (table?.rows.some((row) => !SYSTEM_ROW_IDS[name].includes(row[idAt!] as string) && row[markAt!] !== 0)) {
      throw new SnapshotRefused('backup_corrupt');
    }
    for (const id of SYSTEM_ROW_IDS[name]) {
      const seeded = await tx.get<Record<string, SqlValue>>(`SELECT ${fixed.join(', ')} FROM ${name} WHERE id = ?`, [id]);
      if (seeded === undefined) throw new Error('snapshot_target_unseeded');
      for (const row of table?.rows ?? []) {
        if (row[table.columns.indexOf('id')] !== id) continue;
        if (fixed.some((column) => row[table.columns.indexOf(column)] !== seeded[column])) {
          throw new SnapshotRefused('backup_corrupt');
        }
      }
    }
  }
}

/**
 * Checks `snapshot` against `specs` and the target's system rows, then INSERTs every other row inside the
 * caller's transaction, tables in LOAD_ORDER, rows in snapshot order. Tables in `except` are checked but left
 * to the caller. The caller turns on deferred foreign keys. Returns the number of rows inserted.
 */
export async function insertSnapshot(
  tx: SqlExecutor,
  snapshot: Snapshot,
  specs: readonly TableSpec[],
  opts: { except?: readonly string[] } = {},
): Promise<number> {
  assertShape(snapshot, specs);
  await assertSystemRows(tx, snapshot);
  let inserted = 0;
  for (const name of LOAD_ORDER) {
    const spec = specs.find((s) => s.name === name);
    if (!spec || opts.except?.includes(name)) continue;
    const table = snapshot[name];
    const at = spec.columns.map((column) => table.columns.indexOf(column));
    const idAt = table.columns.indexOf('id');
    const sql = `INSERT INTO ${spec.name} (${spec.columns.join(', ')}) VALUES (${spec.columns.map(() => '?').join(', ')})`;
    for (const row of table.rows) {
      if (SYSTEM_ROW_IDS[name]?.includes(row[idAt] as string)) continue;
      await tx.run(sql, at.map((i) => row[i]));
      inserted += 1;
    }
  }
  return inserted;
}

/**
 * Writes `snapshot` into `db` in one transaction, tables in LOAD_ORDER, rows in snapshot order. The target
 * holds the four system rows and nothing else; the file's copies of them are checked, then skipped. Foreign
 * keys are checked at COMMIT. Throws, and writes nothing, on any refusal or failed row.
 */
export async function loadSnapshot(db: SqlDatabase, snapshot: Snapshot, specs: readonly TableSpec[]): Promise<void> {
  assertShape(snapshot, specs);
  await db.transaction(async (tx) => {
    await tx.exec('PRAGMA defer_foreign_keys = ON');
    await insertSnapshot(tx, snapshot, specs);
  });
}

/**
 * A fresh staging database for a restore (PL7-5): any leftover file is removed, then the schema, the four
 * system rows stamped `at` and one `app_meta` row are written in one transaction. A failure removes the file.
 */
export async function openStaging(
  files: DatabaseFiles,
  createSchema: (ex: SqlExecutor) => Promise<void>,
  opts: { schemaVersion: number; at: IsoTimestamp },
): Promise<SqlDatabase> {
  await files.remove(STAGING_NAME);
  const db = await files.open(STAGING_NAME);
  try {
    await db.transaction(async (tx) => {
      await createSchema(tx);
      await seedSystemState(tx, { ...opts, installId: STAGING_INSTALL_ID });
    });
  } catch (e) {
    // `remove` closes the handle first. The schema error is the one to report, even if the removal fails too.
    await files.remove(STAGING_NAME).catch(() => undefined);
    throw e;
  }
  return db;
}
