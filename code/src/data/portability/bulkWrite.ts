/**
 * The Writer's bulk path (Phase 7 Task 12; PL7-4, PL7-5, PL7-14, PL7-19, PL7-23, PL7-29). The Writer calls these
 * inside its queued transaction; each throws to roll back.
 *
 * Replace and erase run: `PRAGMA defer_foreign_keys = ON` -> delete the user rows in PL7-19 order -> (replace)
 * insert the staging rows in LOAD_ORDER and rowid order, the preferences row by UPDATE, then the device facts ->
 * `checkDatabase(tx, { integrity: false })` (foreign keys included) and INV-08 over every stored bill row ->
 * (replace) `portableDump(live) === portableDump(staging)` -> the change count equals `total_changes()` -> one
 * `canonical_version` bump. The delete order fires no cascade or SET NULL, so the count is exact; a fired action
 * would add an undeclared change and fail it. Backs go before their parents: measured on node:sqlite, deferred keys
 * also defer `ON DELETE RESTRICT` to COMMIT (the plan's PL7-19 said it is checked at once), so the order is what keeps
 * the delete safe if the deferral is ever dropped.
 *
 * Deletes keep the four system rows by their fixed IDs, never by `is_system` (Task 10 data review). Every failure
 * carries a code, a table name and one record ID: never a value (PL7-24).
 */
import type { DomainError } from '../../domain/errors';
import type { IsoTimestamp } from '../../domain/time';
import { SYSTEM_ROW_IDS } from '../dump';
import { metaRepository, storedDeviceFacts } from '../repositories/metaRepository';
import { preferencesRepository } from '../repositories/preferencesRepository';
import { SCHEMA_VERSION } from '../schema/v1';
import { errorCode } from '../errorCode';
import type { SqlDatabase, SqlExecutor, SqlValue } from '../sqlite/sqlDatabase';
import { checkDatabase, findingTable, isBlocking } from '../startupChecks';
import { storedOccurrenceFailure, totalChanges } from '../writeChecks';
import { insertSnapshot, portableDump, readSnapshot, SnapshotRefused, tableSpecs } from './snapshot';

/** The named points of the bulk path, in order. Erase reaches only `after_deletes` and `check`. */
export const BULK_STEPS = ['after_deletes', 'after_inserts', 'check', 'dump_compare'] as const;
export type BulkStep = (typeof BULK_STEPS)[number];

/** Test seams (plan "Test seams"): production code passes none. */
export interface BulkSeams {
  /** Throws `InjectedFault` when the path reaches this step, after `pause`. */
  failAt?: BulkStep | null;
  /** Awaited at each step, so a test or a child process can stop there. */
  pause?: (step: BulkStep) => Promise<void>;
}

export class InjectedFault extends Error {
  constructor() {
    super('InjectedFault');
    this.name = 'InjectedFault';
  }
}

/** A check failed after the writes. `code` is a check or rule code; no value from a row is kept. */
export class BulkCheckFailed extends Error {
  constructor(
    readonly code: string,
    readonly table: string | null,
    readonly recordId: string | null,
  ) {
    super(code);
    this.name = 'BulkCheckFailed';
  }
}

/** The staging read refused (`snapshot_invalid`): its error is returned unchanged. */
export class BulkRefused extends Error {
  constructor(readonly error: DomainError) {
    super(error.rule);
    this.name = 'BulkRefused';
  }
}

async function reach(seams: BulkSeams | undefined, step: BulkStep): Promise<void> {
  await seams?.pause?.(step);
  if (seams?.failAt === step) throw new InjectedFault();
}

const marks = (values: readonly unknown[]): string => values.map(() => '?').join(', ');

/**
 * One DELETE of the PL7-19 order. Table names and predicates are constants of this file; the system IDs are bound.
 * `as` is the key of the removed count.
 */
interface DeleteStep {
  table: string;
  as: string;
  where: string;
  params: readonly SqlValue[];
}

const everyRow = (table: string): DeleteStep => ({ table, as: table, where: '1 = 1', params: [] });
const notSystem = (table: string): DeleteStep => ({
  table,
  as: table,
  where: `id NOT IN (${marks(SYSTEM_ROW_IDS[table])})`,
  params: SYSTEM_ROW_IDS[table],
});

/** Occurrences, history, checks and limits before the transactions they name; backs before their parents (RESTRICT). */
function deleteOrder(opts: { payees: boolean; categories: boolean }): DeleteStep[] {
  return [
    everyRow('commitment_occurrences'),
    everyRow('commitment_amount_history'),
    everyRow('balance_checks'),
    everyRow('spending_limits'),
    { table: 'transactions', as: 'transactions', where: `kind = 'back'`, params: [] },
    everyRow('transactions'),
    everyRow('commitments'),
    ...(opts.payees ? [everyRow('payees')] : []),
    notSystem('accounts'),
    ...(opts.categories ? [notSystem('categories')] : []),
  ];
}

/** Each step's rows are counted before its DELETE, so the declared count does not come from the DELETE itself. */
async function deleteUserRows(tx: SqlExecutor, opts: { payees: boolean; categories: boolean }): Promise<Record<string, number>> {
  const removed: Record<string, number> = {};
  for (const step of deleteOrder(opts)) {
    const n = (await tx.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${step.table} WHERE ${step.where}`, step.params))!.n;
    await tx.run(`DELETE FROM ${step.table} WHERE ${step.where}`, step.params);
    removed[step.as] = (removed[step.as] ?? 0) + n;
  }
  return removed;
}

/** The startup checks that block an open, then INV-08 over every stored bill row with the rows it holds. */
async function assertChecks(tx: SqlExecutor): Promise<void> {
  const blocking = (await checkDatabase(tx, { integrity: false })).filter((f) => isBlocking(f.check));
  if (blocking.length > 0) {
    const first = blocking[0];
    throw new BulkCheckFailed(first.check, findingTable(first), first.recordIds[0] ?? null);
  }
  const failed = await storedOccurrenceFailure(tx);
  if (failed !== null) throw new BulkCheckFailed(failed.invariant, 'commitment_occurrences', failed.recordIds[0] ?? null);
}

async function assertCount(tx: SqlExecutor, before: number, declared: number): Promise<void> {
  if ((await totalChanges(tx)) - before !== declared) throw new BulkCheckFailed('plan_mismatch', null, null);
}

/**
 * Replaces every user row of the live database with the rows of `staging`, a database at this build's schema that
 * has passed `checkDatabase(staging, { integrity: true })` (PL7-5). Call inside the Writer's transaction.
 *
 * The device facts it keeps (PL7-4: `install_id`, `last_migration_at`, `last_backup_at`) are read here, inside the
 * transaction, so a backup time written just before the replace is not lost.
 */
export async function replaceAllIn(tx: SqlExecutor, staging: SqlExecutor, seams?: BulkSeams): Promise<void> {
  await tx.exec('PRAGMA defer_foreign_keys = ON');
  const meta = await storedDeviceFacts(tx);
  if (meta === undefined) throw new BulkCheckFailed('app_meta_missing', 'app_meta', null);
  const keep = {
    installId: meta.installId,
    lastMigrationAt: meta.lastMigrationAt,
    lastBackupAt: (await preferencesRepository(tx).get()).lastBackupAt,
  };
  // A missing row is a refusal; any other read error (a missing table, I/O) surfaces as itself.
  const stagingMeta = await staging.get<{ v: number }>('SELECT schema_version AS v FROM app_meta WHERE id = 1');
  if (stagingMeta?.v !== SCHEMA_VERSION) throw new BulkCheckFailed('staging_schema_version', 'app_meta', null);
  const read = await readSnapshot(staging);
  if (!read.ok) throw new BulkRefused(read.error);
  const snapshot = read.value;
  const specs = await tableSpecs(tx);

  const before = await totalChanges(tx);
  const removed = await deleteUserRows(tx, { payees: true, categories: true });
  await reach(seams, 'after_deletes');

  const inserted = await insertSnapshot(tx, snapshot, specs, { except: ['preferences'] });

  // The one preferences row, by UPDATE: every column from the backup but the device's last backup time (PL7-4).
  const prefs = snapshot.preferences;
  const idAt = prefs.columns.indexOf('id');
  if (prefs.rows.length !== 1 || prefs.rows[0][idAt] !== 1) throw new SnapshotRefused('backup_corrupt');
  const copied = specs.find((s) => s.name === 'preferences')!.columns.filter((c) => c !== 'id' && c !== 'last_backup_at');
  const { changes: prefsChanged } = await tx.run(
    `UPDATE preferences SET ${copied.map((c) => `${c} = ?`).join(', ')}, last_backup_at = ? WHERE id = 1`,
    [...copied.map((c) => prefs.rows[0][prefs.columns.indexOf(c)]), keep.lastBackupAt],
  );
  if (prefsChanged !== 1) throw new BulkCheckFailed('preferences_missing', 'preferences', null);
  const { changes: metaChanged } = await tx.run(
    'UPDATE app_meta SET schema_version = ?, install_id = ?, last_migration_at = ? WHERE id = 1',
    [SCHEMA_VERSION, keep.installId, keep.lastMigrationAt],
  );
  if (metaChanged !== 1) throw new BulkCheckFailed('app_meta_missing', 'app_meta', null);
  await reach(seams, 'after_inserts');

  await reach(seams, 'check');
  await assertChecks(tx);

  await reach(seams, 'dump_compare');
  if ((await portableDump(tx)) !== (await portableDump(staging))) throw new BulkCheckFailed('portable_dump_mismatch', null, null);

  const deleted = Object.values(removed).reduce((sum, n) => sum + n, 0);
  // + 2: the one preferences UPDATE and the one app_meta UPDATE above.
  await assertCount(tx, before, deleted + inserted + 2);
  await metaRepository(tx).bumpCanonicalVersion();
}

/**
 * Erase everything (PL7-14, FX-10): removes every user row but the categories, the preferences and, unless
 * `removePayees`, the payees. A kept payee loses what the erased entries counted, its use count and last use, so it
 * is no longer offered as recent (ND7-13). Call inside the Writer's transaction. Returns the rows removed, by table.
 */
export async function eraseUserDataIn(
  tx: SqlExecutor,
  opts: { removePayees: boolean },
  seams?: BulkSeams,
): Promise<Record<string, number>> {
  await tx.exec('PRAGMA defer_foreign_keys = ON');
  const before = await totalChanges(tx);
  const removed = await deleteUserRows(tx, { payees: opts.removePayees, categories: false });
  await reach(seams, 'after_deletes');

  // Counted before the UPDATE, as the deletes are; no row is left to count when the payees went.
  const kept = (await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM payees'))!.n;
  await tx.run('UPDATE payees SET times_used = 0, last_seen = first_seen');

  await reach(seams, 'check');
  await assertChecks(tx);

  await assertCount(tx, before, Object.values(removed).reduce((sum, n) => sum + n, kept));
  await metaRepository(tx).bumpCanonicalVersion();
  return removed;
}

/**
 * ND7-12: a DELETE leaves its rows in free pages and in the `-wal`. VACUUM rebuilds the file from the rows that are
 * left, and the TRUNCATE checkpoint writes that into the file and empties the `-wal`. Call after the erase has
 * committed, outside any transaction, with no write able to run. Null when done, else a code for the log. It does not
 * reject: the rows are already erased, so a failure here is not a failure of the erase.
 */
export async function removeErasedPages(db: SqlDatabase): Promise<string | null> {
  try {
    await db.exec('VACUUM');
    // A reader on another connection blocks the checkpoint without an error: `busy` is how it says so.
    const done = await db.get<{ busy: number }>('PRAGMA wal_checkpoint(TRUNCATE)');
    return done?.busy === 0 ? null : 'busy';
  } catch (e) {
    return errorCode(e);
  }
}

/**
 * The last backup time (PL7-23): one UPDATE of a device fact outside `portableDump`, with no `canonical_version`
 * bump, so a pending Undo survives a backup. Call inside the Writer's transaction.
 */
export async function recordBackupTimeIn(tx: SqlExecutor, at: IsoTimestamp): Promise<void> {
  const before = await totalChanges(tx);
  await tx.run('UPDATE preferences SET last_backup_at = ? WHERE id = 1', [at]);
  await assertCount(tx, before, 1);
}
