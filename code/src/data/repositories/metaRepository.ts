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
