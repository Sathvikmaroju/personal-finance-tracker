import type { IsoTimestamp } from '../../domain/time';
import type { SqlExecutor } from '../sqlite/sqlDatabase';

export interface MetaRepository {
  schemaVersion(): Promise<number>;
  canonicalVersion(): Promise<number>;
  /** Adds one to `canonical_version` and returns the new value (doc 15 §4). Call inside the write transaction. */
  bumpCanonicalVersion(): Promise<number>;
}

async function readOne(ex: SqlExecutor, column: 'schema_version' | 'canonical_version'): Promise<number> {
  const row = await ex.get<{ v: number }>(`SELECT ${column} AS v FROM app_meta WHERE id = 1`);
  if (row === undefined) throw new Error('app_meta row is missing');
  return row.v;
}

/** The stored schema version, or `undefined` with no `app_meta` row: what startup and migration ask. */
export async function storedSchemaVersion(ex: SqlExecutor): Promise<number | undefined> {
  return (await ex.get<{ v: number }>('SELECT schema_version AS v FROM app_meta WHERE id = 1'))?.v;
}

/**
 * The `app_meta` facts a restore keeps or carries forward (PL7-4, D-C12), as stored, or `undefined` with no row. The
 * one reader: the bulk path and recovery (which checks each value, since its file may be damaged) both use it.
 */
export async function storedDeviceFacts(
  ex: SqlExecutor,
): Promise<{ installId: string; canonicalVersion: number; lastMigrationAt: IsoTimestamp | null } | undefined> {
  const row = await ex.get<{ install_id: string; canonical_version: number; last_migration_at: string | null }>(
    'SELECT install_id, canonical_version, last_migration_at FROM app_meta WHERE id = 1',
  );
  return row === undefined
    ? undefined
    : { installId: row.install_id, canonicalVersion: row.canonical_version, lastMigrationAt: row.last_migration_at };
}

export function metaRepository(ex: SqlExecutor): MetaRepository {
  return {
    schemaVersion: () => readOne(ex, 'schema_version'),
    canonicalVersion: () => readOne(ex, 'canonical_version'),
    async bumpCanonicalVersion() {
      const { changes } = await ex.run('UPDATE app_meta SET canonical_version = canonical_version + 1 WHERE id = 1');
      if (changes !== 1) throw new Error('app_meta row is missing');
      return readOne(ex, 'canonical_version');
    },
  };
}
