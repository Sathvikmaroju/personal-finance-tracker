/**
 * The SQL of the recovery actions (PL7-16, D-C9, D-C12). The database may be damaged: every read of it here is
 * best-effort, and nothing here writes to it. The one write goes into the staging database. Table names are the
 * constants of the caller and of `DUMP_TABLES`, never text from a file.
 */
import { isValidTimestamp, type IsoTimestamp } from '../../domain/time';
import { canonicalDump } from '../dump';
import { storedDeviceFacts } from '../repositories/metaRepository';
import type { SqlDatabase, SqlExecutor, SqlValue } from '../sqlite/sqlDatabase';

export async function holdsAppTables(ex: SqlExecutor): Promise<boolean> {
  const found = await ex.get(`SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'app_meta'`);
  return found !== undefined;
}

/**
 * No schema and no page beyond the first: an empty file, as an open that wrote nothing leaves it. A damaged first
 * page can read as no schema over pages that still hold data, so the page count is asked too.
 */
export async function isEmptyDatabase(ex: SqlExecutor): Promise<boolean> {
  const schema = await ex.get<{ n: number }>('SELECT COUNT(*) AS n FROM sqlite_master');
  const size = await ex.get<{ page_count: number }>('PRAGMA page_count');
  return schema?.n === 0 && size !== undefined && size.page_count <= 1;
}

/** True when SQLite can read the schema and every canonical row: what a verified copy of the file needs. */
export async function isReadable(ex: SqlExecutor): Promise<boolean> {
  return canonicalDump(ex).then(
    () => true,
    () => false,
  );
}

/** What a restore keeps from this device (PL7-4). A field that cannot be read is absent. */
export interface DeviceFacts {
  installId?: string;
  canonicalVersion?: number;
  lastMigrationAt?: IsoTimestamp | null;
  lastBackupAt?: IsoTimestamp | null;
}

const storedTime = (v: unknown): IsoTimestamp | null | undefined =>
  v === null || (typeof v === 'string' && isValidTimestamp(v)) ? v : undefined;

export async function readDeviceFacts(ex: SqlExecutor): Promise<DeviceFacts> {
  // Each read on its own: a damaged file may answer one and not the other. Every value is checked, as stored.
  const meta = await storedDeviceFacts(ex).catch(() => undefined);
  const prefs = await ex.get<Record<string, unknown>>('SELECT last_backup_at FROM preferences WHERE id = 1').catch(() => undefined);
  const id: unknown = meta?.installId;
  const version: unknown = meta?.canonicalVersion;
  return {
    installId: typeof id === 'string' && id.length === 36 ? id : undefined,
    canonicalVersion: Number.isSafeInteger(version) && (version as number) >= 0 ? (version as number) : undefined,
    lastMigrationAt: storedTime(meta?.lastMigrationAt),
    lastBackupAt: storedTime(prefs?.last_backup_at),
  };
}

/**
 * Writes the facts into the staging database, in one transaction, so that they arrive with the backup in the one
 * verified copy. `canonical_version` is the old value plus one, or 1 when it could not be read, so that it does not
 * go down.
 */
export async function writeDeviceFacts(db: SqlDatabase, facts: DeviceFacts): Promise<void> {
  await db.transaction(async (tx) => {
    const { changes } = await tx.run(
      'UPDATE app_meta SET install_id = COALESCE(?, install_id), canonical_version = ? WHERE id = 1',
      [facts.installId ?? null, (facts.canonicalVersion ?? 0) + 1],
    );
    if (changes !== 1) throw new Error('app_meta_row_missing');
    if (facts.lastMigrationAt !== undefined) {
      await tx.run('UPDATE app_meta SET last_migration_at = ? WHERE id = 1', [facts.lastMigrationAt]);
    }
    if (facts.lastBackupAt !== undefined) {
      await tx.run('UPDATE preferences SET last_backup_at = ? WHERE id = 1', [facts.lastBackupAt]);
    }
  });
}

export type RawRow = Readonly<Record<string, SqlValue>>;

/**
 * Every row of a table as stored, with no domain decode, in rowid order. When the whole read fails, the rows are
 * read one at a time and the failures counted. Null when nothing of the table can be read.
 */
export async function readRawRows(ex: SqlExecutor, table: string): Promise<{ rows: RawRow[]; skipped: number } | null> {
  try {
    return { rows: await ex.all<RawRow>(`SELECT * FROM ${table} ORDER BY rowid`), skipped: 0 };
  } catch {
    // one bad row or page: go on row by row
  }
  let rowids: { at: number }[];
  try {
    rowids = await ex.all<{ at: number }>(`SELECT rowid AS at FROM ${table} ORDER BY rowid`);
  } catch {
    return null;
  }
  const rows: RawRow[] = [];
  let skipped = 0;
  for (const { at } of rowids) {
    try {
      const row = await ex.get<RawRow>(`SELECT * FROM ${table} WHERE rowid = ?`, [at]);
      if (row !== undefined) rows.push(row);
    } catch {
      skipped += 1;
    }
  }
  // An index can list the rows of a table whose own pages are all lost.
  return rows.length === 0 && skipped > 0 ? null : { rows, skipped };
}
