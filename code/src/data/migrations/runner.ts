/**
 * The migration runner (doc 27 §3 and §5, PL7-15). In order: refuse a newer or an already failed version →
 * pre-flight checks → fingerprint → safety copy → one transaction per step, each checked and compared before its
 * COMMIT, which also stores the new version. So a killed run leaves a checked state, and the next open goes on.
 * A failure rolls the step back, copies the safety copy onto the database and leaves a `migration_failed_v<n>`
 * row in the diagnostics log; the same target version is then never tried again.
 *
 * An error `cause` holds codes only, never a message: a message could echo user data (doc 20 §3).
 */
import { fingerprint, sameFingerprint, type Fingerprint } from '../../domain/portability/fingerprint';
import { storageError } from '../../domain/errors';
import { err, ok, type Result } from '../../domain/result';
import type { Clock, IsoTimestamp } from '../../domain/time';
import { DUMP_TABLES } from '../dump';
import { errorCode } from '../errorCode';
import { accountRepository } from '../repositories/accountRepository';
import { diagnosticsRepository } from '../repositories/diagnosticsRepository';
import { storedSchemaVersion } from '../repositories/metaRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import type { DatabaseFiles, SqlDatabase, SqlExecutor } from '../sqlite/sqlDatabase';
import { checkDatabase, isBlocking } from '../startupChecks';
import { latestVersion, MIGRATIONS, stepsBetween, type Migration } from './registry';

const KEEP_COPY_MS = 7 * 24 * 60 * 60 * 1000;

/** The copy taken before a migration to `version`, beside the live database. */
export const safetyCopyName = (version: number): string => `pre-migration-v${version}.db`;

/** A check after a step did not hold. The reason is a code. */
class StepRefused extends Error {}

function reasonOf(e: unknown): string {
  if (e instanceof StepRefused) return e.message;
  const { message } = e as { message?: unknown };
  // These two are thrown as their own message by this app, so the message is a code.
  if (message === 'database_copy_unverified' || message === 'migration_chain_broken') return message;
  return errorCode(e);
}

/** The blocking startup checks that fail, or null. It writes nothing. */
async function failedChecks(ex: SqlExecutor): Promise<string | null> {
  const findings = await checkDatabase(ex, { integrity: true });
  const blocking = findings.filter((f) => isBlocking(f.check)).map((f) => f.check);
  return blocking.length === 0 ? null : blocking.join(',');
}

interface Evidence {
  figures: Fingerprint;
  /** Rows per canonical table that the schema holds. */
  rows: Map<string, number>;
}

async function evidenceOf(ex: SqlExecutor): Promise<Evidence> {
  const present = await ex.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`);
  const names = new Set(present.map((t) => t.name));
  const rows = new Map<string, number>();
  for (const table of DUMP_TABLES.filter((t) => names.has(t))) {
    rows.set(table, (await ex.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n);
  }
  const figures = fingerprint(await accountRepository(ex).listAll(), await transactionRepository(ex).listAll());
  return { figures, rows };
}

/** One step in one transaction. Anything that does not hold throws, which rolls the step back. */
async function applyStep(
  db: SqlDatabase,
  step: Migration,
  before: Evidence,
  completedAt: IsoTimestamp | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    await step.up(tx);
    const failed = await failedChecks(tx);
    if (failed !== null) throw new StepRefused(`check:${failed}`);
    const after = await evidenceOf(tx);
    if (!sameFingerprint(before.figures, after.figures)) throw new StepRefused('fingerprint');
    // A step may add rows. It never takes one away (doc 27 §4).
    for (const [table, count] of before.rows) {
      if ((after.rows.get(table) ?? -1) < count) throw new StepRefused('row_count');
    }
    await tx.run('DELETE FROM monthly_rollups'); // a cache, rebuilt on demand (doc 27 §3 step 7)
    const { changes } = await tx.run(
      'UPDATE app_meta SET schema_version = ?, last_migration_at = COALESCE(?, last_migration_at) WHERE id = 1',
      [step.to, completedAt],
    );
    if (changes !== 1) throw new StepRefused('app_meta_row_missing');
  });
}

async function withDatabase<T>(files: DatabaseFiles, name: string, use: (db: SqlDatabase) => Promise<T>): Promise<T> {
  const db = await files.open(name);
  try {
    return await use(db);
  } finally {
    await db.close();
  }
}

/**
 * A verified copy of `db` under `name`. A readable copy of an EARLIER version is kept instead: a killed run left
 * it, and it is the state before the whole migration.
 */
async function takeSafetyCopy(db: SqlDatabase, files: DatabaseFiles, name: string, from: number): Promise<void> {
  if (await files.exists(name)) {
    const held = await withDatabase(files, name, storedSchemaVersion).catch(() => undefined);
    if (held !== undefined && held < from) return;
    await files.remove(name);
  }
  await files.copyToName(db, name);
}

/**
 * Puts the safety copy back and marks the failure. Each is done even if the other cannot be. Returns the codes of
 * what could not be done.
 */
async function recover(
  db: SqlDatabase,
  files: DatabaseFiles,
  clock: Clock,
  target: number,
  copyName: string | null,
): Promise<string[]> {
  const failures: string[] = [];
  if (copyName !== null) {
    try {
      // Opening a missing name creates an empty file, which must never be copied onto the data.
      if (!(await files.exists(copyName))) throw new StepRefused('safety_copy_missing');
      await withDatabase(files, copyName, (copy) => files.copy(copy, db));
    } catch (e) {
      failures.push(reasonOf(e));
    }
  }
  try {
    await diagnosticsRepository(db).log({
      event: 'startup_check_failure',
      rule: `migration_failed_v${target}`,
      tableName: null,
      recordId: null,
      loggedAt: clock.nowTimestamp(),
      durationMs: null,
    });
  } catch (e) {
    // Without the row the next open tries again, so the cause says so.
    failures.push(`marker_not_written:${reasonOf(e)}`);
  }
  return failures;
}

/**
 * Brings `db` to the latest version of `registry`. `db` comes from `files.open`, so it can be copied.
 * `safetyCopy: false` is restore staging: the file is thrown away on any failure.
 *
 * Errors: `newer_schema` (nothing written); `database_copy_unverified` (no safety copy, so no step ran);
 * `startup_check_failed` for anything else, which the caller takes to recovery.
 */
export async function migrate(
  db: SqlDatabase,
  files: DatabaseFiles,
  clock: Clock,
  opts: { registry?: readonly Migration[]; safetyCopy?: boolean } = {},
): Promise<Result<{ from: number; to: number }>> {
  const registry = opts.registry ?? MIGRATIONS;
  const target = latestVersion(registry);
  const refused = (cause: string) => err(storageError('startup_check_failed', cause));
  try {
    const from = await storedSchemaVersion(db);
    if (from === undefined) return refused('app_meta_row_missing');
    if (from > target) return err(storageError('newer_schema'));
    if (from === target) return ok({ from, to: target });

    const marker = `migration_failed_v${target}`;
    if (await db.get('SELECT 1 AS found FROM diagnostics_log WHERE rule = ?', [marker])) return refused(marker);
    const steps = stepsBetween(from, target, registry);
    const broken = await failedChecks(db);
    if (broken !== null) return refused(`preflight:${broken}`);
    const before = await evidenceOf(db);

    const copyName = opts.safetyCopy !== false ? safetyCopyName(target) : null;
    if (copyName !== null) {
      try {
        await takeSafetyCopy(db, files, copyName, from);
      } catch (e) {
        return err(storageError('database_copy_unverified', reasonOf(e)));
      }
    }

    try {
      for (const step of steps) {
        await applyStep(db, step, before, step.to === target ? clock.nowTimestamp() : null);
      }
    } catch (e) {
      const reason = reasonOf(e);
      const failures = await recover(db, files, clock, target, copyName);
      return refused([marker, reason, ...failures].join(':'));
    }
    return ok({ from, to: target });
  } catch (e) {
    return refused(reasonOf(e));
  }
}

/**
 * Removes the safety copies of migrations that succeeded seven days ago or more (doc 27 §3). `expo-sqlite`
 * cannot list files, so it goes by name up to the stored version: the copy of a later, failed upgrade stays.
 */
export async function pruneSafetyCopies(db: SqlDatabase, files: DatabaseFiles, clock: Clock): Promise<void> {
  const meta = await db.get<{ schema_version: number; last_migration_at: string | null }>(
    'SELECT schema_version, last_migration_at FROM app_meta WHERE id = 1',
  );
  if (!meta?.last_migration_at) return;
  // A time that cannot be read, or one ahead of the clock, keeps the copies.
  if (!(Date.parse(clock.nowTimestamp()) - Date.parse(meta.last_migration_at) >= KEEP_COPY_MS)) return;
  for (let version = 2; version <= meta.schema_version; version += 1) await files.remove(safetyCopyName(version));
}
