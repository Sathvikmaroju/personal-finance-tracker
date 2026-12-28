/**
 * The forward-only migration chain (doc 27 §2, PL7-15). It is empty while the schema is version 1.
 *
 * Before the first step is added here, check each of these:
 * - Additive only: a nullable column, a new table or an index. No `amount_paise`, `date`, `kind` or account
 *   reference of a row changes. A table rebuild is not safe with `foreign_keys = ON`.
 * - Raise `SCHEMA_VERSION` (`schema/v1.ts`) with it; a test compares the two.
 * - A change to `systemSeedStatements` (`schema/v1.ts`) needs a step that UPDATEs the stored system rows of
 *   existing installs, because a restore compares the device's system rows with freshly seeded ones.
 *   `v1.test.ts` pins the seed values. The fields a restore compares exactly (class, subtype, kind, `is_system`)
 *   must not change, or older backups are refused.
 * - The runner reads older schemas with this build's code: the startup checks and the fingerprint read through
 *   the repositories, and restore staging seeds through `seedSystemState` at an old version. A repository or seed
 *   that names a new column fails on the old schema. The "every released version" test in `runner.test.ts` shows it.
 * - A new canonical table joins `DUMP_TABLES`. While older files lack it, `withBothLocked` verifies their
 *   copy by schema only (`sqlite/sqlDatabase.ts`, `contentsOf`): make it compare the tables that are there.
 */
import { SCHEMA_V1_STATEMENTS } from '../schema/v1';
import type { SqlExecutor } from '../sqlite/sqlDatabase';

export interface Migration {
  from: number;
  /** Always `from + 1`: versions are never skipped (doc 27 §1). */
  to: number;
  up(ex: SqlExecutor): Promise<void>;
}

export const MIGRATIONS: readonly Migration[] = [];

/** The version a build with this chain writes. */
export function latestVersion(registry: readonly Migration[] = MIGRATIONS): number {
  return registry.reduce((latest, step) => Math.max(latest, step.to), 1);
}

/** The steps that take `from` to `to`, in order. Throws `migration_chain_broken` when one is missing. */
export function stepsBetween(from: number, to: number, registry: readonly Migration[]): Migration[] {
  const steps: Migration[] = [];
  for (let version = from; version < to; version += 1) {
    const step = registry.find((m) => m.from === version && m.to === version + 1);
    if (step === undefined) throw new Error('migration_chain_broken');
    steps.push(step);
  }
  return steps;
}

/** Creates the empty schema of `version`: the v1 statements, then each step up to it. The one schema path. */
export function ddlFor(version: number, registry: readonly Migration[] = MIGRATIONS): (ex: SqlExecutor) => Promise<void> {
  return async (ex) => {
    for (const statement of SCHEMA_V1_STATEMENTS) await ex.exec(statement);
    for (const step of stepsBetween(1, version, registry)) await step.up(ex);
  };
}
