import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import { storageError } from '../domain/errors';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoTimestamp } from '../domain/time';
import { errorCode } from './errorCode';
import { ddlFor, latestVersion, MIGRATIONS, type Migration } from './migrations/registry';
import { migrate } from './migrations/runner';
import { holdsAppTables, isEmptyDatabase } from './portability/recovery';
import { storedSchemaVersion } from './repositories/metaRepository';
import { systemSeedStatements } from './schema/v1';
import type { DatabaseFiles, SqlDatabase, SqlExecutor } from './sqlite/sqlDatabase';

const CATEGORY_INSERT_SQL =
  'INSERT INTO categories (id, name, icon, kind, essential_default, repeating_default, is_system, ' +
  'sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

/** The four system rows stamped `at`, and the one `app_meta` row. First open and restore staging share it. */
export async function seedSystemState(
  ex: SqlExecutor,
  meta: { at: IsoTimestamp; schemaVersion: number; installId: string },
): Promise<void> {
  for (const seed of systemSeedStatements(meta.at)) await ex.run(seed.sql, seed.params);
  await ex.run('INSERT INTO app_meta (id, schema_version, install_id, canonical_version) VALUES (1, ?, ?, 0)', [
    meta.schemaVersion,
    meta.installId,
  ]);
}

/**
 * First-open bootstrap (doc 14 §4, doc 03 §10, §11, §14). On an empty file, creates schema v1 and
 * every seed row in ONE transaction: if any step fails, nothing is left behind. On an existing
 * file, refuses a schema newer than this binary knows and changes nothing, and migrates an older one
 * (doc 27 §3). A migration needs `files`, and `db` must come from `files.open`.
 *
 * `seedDefaults: false` (tests only, PL7-27) leaves the system rows as the only categories and accounts.
 * `registry` is for tests; the app uses the shipped chain.
 */
export async function initializeDatabase(
  db: SqlDatabase,
  deps: {
    clock: Clock;
    newId: IdGenerator;
    seedDefaults?: boolean;
    files?: DatabaseFiles;
    registry?: readonly Migration[];
  },
): Promise<Result<{ created: boolean }>> {
  const registry = deps.registry ?? MIGRATIONS;
  const current = latestVersion(registry);
  try {
    if (await holdsAppTables(db)) {
      const stored = await storedSchemaVersion(db);
      if (stored === undefined) return err(storageError('startup_check_failed', 'app_meta_row_missing'));
      if (stored > current) return err(storageError('newer_schema'));
      if (stored < current) {
        if (!deps.files) return err(storageError('startup_check_failed', 'migration_files_missing'));
        const migrated = await migrate(db, deps.files, deps.clock, { registry });
        if (!migrated.ok) return err(migrated.error);
      }
      return ok({ created: false });
    }
    // A damaged first page reads as no schema over pages that still hold data: a new schema would be written over them.
    if (!(await isEmptyDatabase(db))) return err(storageError('startup_check_failed', 'schema_unreadable'));

    await db.transaction(async (tx) => {
      const at = deps.clock.nowTimestamp();
      await ddlFor(current, registry)(tx);
      await seedSystemState(tx, { at, schemaVersion: current, installId: deps.newId() });
      await tx.run('INSERT INTO preferences (id) VALUES (1)');
      let sortOrder = 0;
      for (const c of deps.seedDefaults === false ? [] : DEFAULT_CATEGORIES) {
        sortOrder += 1;
        await tx.run(CATEGORY_INSERT_SQL, [
          c.id,
          c.name,
          c.icon,
          c.kind,
          c.essentialDefault ? 1 : 0,
          c.repeatingDefault ? 1 : 0,
          0,
          sortOrder,
          at,
          at,
        ]);
      }
    });
    return ok({ created: true });
  } catch (e) {
    // The cause is a code only, never a message: a message could echo user data (doc 20 §3).
    return err(storageError('write_failed', errorCode(e)));
  }
}
