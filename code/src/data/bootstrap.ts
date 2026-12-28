import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import { storageError } from '../domain/errors';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator } from '../domain/time';
import { SCHEMA_V1_STATEMENTS, SCHEMA_VERSION, systemSeedStatements } from './schema/v1';
import type { SqlDatabase } from './sqlite/sqlDatabase';

const CATEGORY_INSERT_SQL =
  'INSERT INTO categories (id, name, icon, kind, essential_default, repeating_default, is_system, ' +
  'sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

/**
 * First-open bootstrap (doc 14 §4, doc 03 §10, §11, §14). On an empty file, creates schema v1 and
 * every seed row in ONE transaction: if any step fails, nothing is left behind. On an existing
 * file, refuses a schema newer than this binary knows and changes nothing.
 *
 * `seedDefaults: false` (tests only, PL7-27) leaves the system rows as the only categories and accounts.
 */
export async function initializeDatabase(
  db: SqlDatabase,
  deps: { clock: Clock; newId: IdGenerator; seedDefaults?: boolean },
): Promise<Result<{ created: boolean }>> {
  try {
    const hasMeta = await db.get(`SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'app_meta'`);
    if (hasMeta) {
      const meta = await db.get<{ schema_version: number }>('SELECT schema_version FROM app_meta WHERE id = 1');
      if (meta === undefined) return err(storageError('startup_check_failed', 'app_meta_row_missing'));
      if (meta.schema_version > SCHEMA_VERSION) return err(storageError('newer_schema'));
      return ok({ created: false });
    }

    await db.transaction(async (tx) => {
      const at = deps.clock.nowTimestamp();
      for (const statement of SCHEMA_V1_STATEMENTS) await tx.exec(statement);
      for (const seed of systemSeedStatements(at)) await tx.run(seed.sql, seed.params);
      await tx.run(
        'INSERT INTO app_meta (id, schema_version, install_id, canonical_version) VALUES (1, ?, ?, 0)',
        [SCHEMA_VERSION, deps.newId()],
      );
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
    const code = (e as { code?: unknown }).code;
    return err(storageError('write_failed', typeof code === 'string' ? code : e instanceof Error ? e.name : 'unknown'));
  }
}
