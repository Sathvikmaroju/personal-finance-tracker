/**
 * Recovery and the startup outcome (Phase 7 Task 18b; PL7-16, D-C6, D-C8, D-C9, D-C11; doc 14 §9).
 *
 * The damaged database is the person's only copy. Nothing here repairs it. Its bytes are copied or moved to
 * `recovery-damaged.db` before anything is written over it, and only "start again" (or erase) deletes that copy.
 *
 * No call opens or probes `recovery-damaged.db` while it may hold moved bytes: opening a missing database beside a
 * lone `-wal` deletes the `-wal`. Its state is read by size only (`asideState`).
 *
 * Nothing is logged into a damaged database (PL7-16, D-C12): a log row goes only into one that passes its checks, or
 * that this code has just written. Failures hold codes only, never a file name, path or value (PL7-24).
 */
import { initializeDatabase } from '../data/bootstrap';
import { errorCode } from '../data/errorCode';
import { latestVersion, MIGRATIONS, type Migration } from '../data/migrations/registry';
import { safetyCopyName } from '../data/migrations/runner';
import {
  holdsAppTables,
  isEmptyDatabase,
  isReadable,
  readDeviceFacts,
  readRawRows,
  writeDeviceFacts,
  type DeviceFacts,
  type RawRow,
} from '../data/portability/recovery';
import { DAMAGED_NAME, STAGING_NAME } from '../data/portability/snapshot';
import { storedSchemaVersion } from '../data/repositories/metaRepository';
import { createSerialisedLock } from '../data/sqlite/serialisedLock';
import type { DatabaseFiles, SqlDatabase } from '../data/sqlite/sqlDatabase';
import { checkAtStartup, runStartupChecks } from '../data/startupChecks';
import { constraintViolation, storageError, type DomainError } from '../domain/errors';
import { decodeHeader } from '../domain/portability/backupFormat';
import { parseCsv, writeCsv } from '../domain/portability/csv';
import {
  ACCOUNT_COLUMNS,
  CATEGORY_COLUMNS,
  COMMITMENT_COLUMNS,
  PAYEE_COLUMNS,
  rawRecord,
  TRANSACTION_COLUMNS,
} from '../domain/portability/csvRows';
import type { CsvSheet } from '../domain/portability/types';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoTimestamp } from '../domain/time';
import { APP_VERSION } from './appVersion';
import { MAX_BACKUP_BYTES } from './backupService';
import type { FilePort, FileRef, FolderRef } from './files/filePort';

export const RESET_CONFIRM_WORD = 'start again'; // Phase 7 brief NC7-84; compared after trim and lower-case


export type StartupOutcome = { kind: 'ok' } | { kind: 'recovery'; checks: readonly string[] } | { kind: 'newer' };

export interface BackupDetails {
  createdAt: IsoTimestamp;
  transactions: number;
  schemaVersion: number;
  checksum: string;
}

/** `BackupService.inspect` and `.stage` (Task 16). Neither may need, or touch, the live database. */
export interface BackupReader {
  inspect(file: FileRef): Promise<Result<BackupDetails>>;
  /** Decodes, loads and fully checks the backup in the staging database (PL7-5). */
  stage(text: string): Promise<Result<SqlDatabase>>;
}

export interface SalvageResult {
  files: readonly FileRef[];
  unreadTables: readonly string[];
  skippedRows: number;
}

export type RestoreEnd = 'unchecked' | undefined;

export interface RecoveryService {
  pickFolder(): Promise<Result<FolderRef | null>>;
  pickBackup(): Promise<Result<FileRef | null>>;
  inspect(file: FileRef): Promise<Result<BackupDetails>>;
  salvageCsv(folder: FolderRef): Promise<Result<SalvageResult>>;
  /**
   * Whether a restore can run here (D-C12): the move primitives exist (gate P7) and the saved-copy slot allows it.
   * When false the screen offers only "start again". It never rejects.
   */
  canRestore(): Promise<boolean>;
  /**
   * PL7-16 (2). The caller reloads on success. Refusal rules of its own: `restore_stale`, `newer_schema`,
   * `recovery_restore_unavailable`, `move_target_exists`, `move_partial`, the other `move_*`, `recovery_copy_failed`
   * and `restore_check_failed`. A refusal means the backup is not in place.
   * `unchecked`: this attempt cannot be repeated, and its result is not verified. Either the backup replaced the live
   * file and the checks after that did not pass, or the live database was copied aside and the copy onto it failed.
   * The caller reloads, claims nothing, and the startup checks decide what the person sees.
   */
  restoreFromBackup(file: FileRef, confirmed: { checksum: string }): Promise<Result<RestoreEnd>>;
  /** PL7-16 (3): deletes every copy of the data on the device and makes a new, empty database. */
  reset(typed: string): Promise<Result<void>>;
}

/** The message is the recovery restore's own line; `rule` says what refused, and the screen picks its words by it. */
const refusal = (rule: string, code: string = rule): { ok: false; error: DomainError } =>
  err({ ...storageError('recovery_copy_failed', code), rule });

async function closeQuietly(db: SqlDatabase): Promise<void> {
  await db.close().catch(() => undefined);
}

/**
 * Whether there is a database under the live name, without opening it where the platform can tell that. A lone
 * sidecar is not one.
 */
async function hasDatabase(files: DatabaseFiles, name: string): Promise<boolean> {
  return files.asideState ? (await files.asideState(name, DAMAGED_NAME)).name.includes('main') : files.exists(name);
}

/**
 * Runs `use` on the live database. A handle that this call opened is closed again; one that a running session holds
 * stays open. Null when there is no database, or it cannot be opened or used.
 */
async function withLive<T>(files: DatabaseFiles, name: string, use: (db: SqlDatabase) => Promise<T>): Promise<T | null> {
  let opened: SqlDatabase | undefined;
  try {
    if (!(await hasDatabase(files, name))) return null; // opening would create it
    const held = files.isOpen(name);
    const db = await files.open(name);
    if (!held) opened = db;
    return await use(db);
  } catch {
    return null;
  } finally {
    if (opened !== undefined) await closeQuietly(opened);
  }
}

/**
 * Finishes what a killed move-aside left (D-C9). Run it at startup before anything opens or writes the live name.
 * - Only sidecars aside, beside a live database without them: they are moved back, never removed.
 * - A database aside and none live: the move finished and nothing replaced it. That is recovery, not a fresh install.
 * - A database under both names: a restore that finished, unless the live one has no app tables (a restore killed
 *   while it copied). This is the one case that opens the live database.
 * - Anything else is `unknown`, and nothing moves.
 */
export async function resolveSplitMove(
  files: DatabaseFiles,
  liveName: string,
): Promise<'clean' | 'rejoined' | 'aside_complete' | 'unknown'> {
  if (!files.asideState || !files.undoMoveAside) return 'clean'; // nothing was ever moved
  const { name: live, toName: aside } = await files.asideState(liveName, DAMAGED_NAME);
  if (aside.length === 0) return 'clean';
  if (aside.includes('main')) {
    if (live.length === 0) return 'aside_complete';
    if (!live.includes('main')) return 'unknown';
    const whole = await withLive(files, liveName, holdsAppTables);
    return whole === null ? 'unknown' : whole ? 'clean' : 'aside_complete';
  }
  if (!live.includes('main') || aside.some((file) => live.includes(file))) return 'unknown';
  return (await files.undoMoveAside(liveName, DAMAGED_NAME)).ok ? 'rejoined' : 'unknown';
}

const recovery = (...checks: string[]): { outcome: StartupOutcome; db: null } => ({
  outcome: { kind: 'recovery', checks },
  db: null,
});

/**
 * Opens the live database for the app: the split move first, then the bootstrap (and any migration) and the startup
 * checks. The database is open only when the outcome is `ok`. Nothing is thrown.
 */
export async function openForStartup(deps: {
  files: DatabaseFiles;
  liveName: string;
  clock: Clock;
  newId: IdGenerator;
  registry?: readonly Migration[];
}): Promise<{ outcome: StartupOutcome; db: SqlDatabase | null }> {
  const { files, liveName, clock, newId, registry } = deps;
  let db: SqlDatabase | undefined;
  let result: { outcome: StartupOutcome; db: SqlDatabase | null };
  try {
    const split = await resolveSplitMove(files, liveName);
    if (split === 'aside_complete' || split === 'unknown') return recovery(split);
    try {
      db = await files.open(liveName);
    } catch {
      return recovery('open_failed');
    }
    const booted = await initializeDatabase(db, { clock, newId, files, registry });
    if (!booted.ok) {
      const { error } = booted;
      const cause = error.type === 'StorageError' ? error.cause : error.rule;
      // An unverified safety copy is named by its rule first (recovery offers Retry for it), then by the fault code.
      const checks = error.rule === 'database_copy_unverified' ? [...new Set([error.rule, cause])] : [cause];
      result = error.rule === 'newer_schema' ? { outcome: { kind: 'newer' }, db: null } : recovery(...checks);
    } else {
      const blocking = await checkAtStartup(db, { clock });
      result = blocking.length > 0 ? recovery(...blocking) : { outcome: { kind: 'ok' }, db };
    }
  } catch (e) {
    result = recovery(errorCode(e));
  }
  if (result.db === null && db !== undefined) await closeQuietly(db);
  return result;
}

/** The five sheets of a CSV export, the reference sheets first, so that the transactions can carry their names. */
const SHEETS: readonly (readonly [CsvSheet, readonly string[]])[] = [
  ['accounts', ACCOUNT_COLUMNS],
  ['categories', CATEGORY_COLUMNS],
  ['payees', PAYEE_COLUMNS],
  ['commitments', COMMITMENT_COLUMNS],
  ['transactions', TRANSACTION_COLUMNS],
];

/** The name columns of a transaction row: for people only, and blank when the sheet they come from was not read. */
function withNames(rows: readonly RawRow[], sheets: ReadonlyMap<CsvSheet, readonly RawRow[]>): readonly RawRow[] {
  const names = (sheet: CsvSheet) => new Map((sheets.get(sheet) ?? []).map((r) => [r.id, r.name]));
  const accounts = names('accounts');
  const categories = names('categories');
  const payees = names('payees');
  return rows.map((row) => ({
    ...row,
    from_account_name: accounts.get(row.from_account_id) ?? null,
    to_account_name: accounts.get(row.to_account_id) ?? null,
    category_name: categories.get(row.category_id) ?? null,
    payee_name: payees.get(row.payee_id) ?? null,
  }));
}

export function createRecoveryService(deps: {
  files: DatabaseFiles;
  liveName: string;
  filePort: FilePort;
  backup: BackupReader;
  clock: Clock;
  newId: IdGenerator;
  /** For tests; the app uses the shipped chain. */
  registry?: readonly Migration[];
  /** The queue of these actions. The app start passes its own, so that `close` can wait for them. */
  lock?: ReturnType<typeof createSerialisedLock>;
}): RecoveryService {
  const { files, liveName, filePort, backup, clock, newId } = deps;
  const registry = deps.registry ?? MIGRATIONS;
  // One action at a time: two restores would share the staging file and the saved name.
  const exclusive = deps.lock ?? createSerialisedLock();

  const isNewer = async () =>
    (await withLive(files, liveName, async (db) => ((await storedSchemaVersion(db)) ?? 0) > latestVersion(registry))) ===
    true;

  /**
   * PL7-16 (2) (c): saves the live database under the damaged name, which the caller has seen is empty. A database
   * that SQLite can read is copied. One that it cannot is moved, byte for byte.
   */
  async function setAside(): Promise<Result<{ moved: boolean; facts: DeviceFacts }>> {
    let facts: DeviceFacts = {};
    if (await hasDatabase(files, liveName)) {
      let live: SqlDatabase | undefined;
      try {
        live = await files.open(liveName);
      } catch {
        // cannot be opened: move it
      }
      if (live !== undefined) {
        try {
          facts = await readDeviceFacts(live);
          try {
            await files.copyToName(live, DAMAGED_NAME);
            return ok({ moved: false, facts });
          } catch (e) {
            await files.remove(DAMAGED_NAME); // only what this copy made: the name was empty
            // A readable database stays where it is. The fault is elsewhere, such as a full device.
            if (await isReadable(live)) return refusal('recovery_copy_failed', errorCode(e));
          }
        } finally {
          await closeQuietly(live);
        }
      }
    }
    const moved = await files.moveAside!(liveName, DAMAGED_NAME);
    return moved.ok ? ok({ moved: true, facts }) : err(moved.error);
  }

  /**
   * The slot rule (D-C12).
   * - `skip`: there is nothing to save. The saved copy holds a database, and there is no live one or an empty one
   *   (a killed or failed restore). The saved copy is not touched.
   * - `save`: the slot is free, so the live database goes into it first.
   * - Otherwise the refusal rule. An earlier saved copy, or a lone sidecar of one, is never written over or removed
   *   by a restore (`move_target_exists`). An empty live file with nothing saved has no known cause, since a killed
   *   restore always leaves a saved copy, so it is left as it is (`recovery_copy_failed`).
   */
  async function slotRule(): Promise<'skip' | 'save' | 'move_target_exists' | 'recovery_copy_failed'> {
    const { name, toName } = await files.asideState!(liveName, DAMAGED_NAME);
    const saved = toName.includes('main');
    if (name.length === 0 && saved) return 'skip';
    const empty = name.includes('main') && (await withLive(files, liveName, isEmptyDatabase)) === true;
    if (empty && saved) return 'skip';
    if (toName.length > 0) return 'move_target_exists';
    return empty ? 'recovery_copy_failed' : 'save';
  }

  /**
   * Whether the move primitives may be blind to the live database. Native `exists` of `expo-file-system` answers false
   * when its permission check fails, not only for a missing file, so the database layer is asked too. A lone sidecar is
   * not probed: opening a missing database beside it deletes it.
   */
  async function liveUnseen(): Promise<boolean> {
    const { name } = await files.asideState!(liveName, DAMAGED_NAME);
    return !name.includes('main') && (name.length > 0 || (await files.exists(liveName)));
  }

  /** PL7-16 (2) (c) to (e), with `staging` already checked. */
  async function putInPlace(staging: SqlDatabase): Promise<Result<RestoreEnd>> {
    // Before the slot rule: both its answers that go on would write over a live database that only looks absent.
    if (await liveUnseen()) return refusal('recovery_restore_unavailable', 'mover_unseen');
    const rule = await slotRule();
    if (rule !== 'skip' && rule !== 'save') return refusal(rule);
    // With nothing to save, the live file holds only what this attempt puts there, as after a move.
    let moved = true;
    let facts: DeviceFacts = {};
    if (rule === 'save') {
      const aside = await setAside();
      if (!aside.ok) return aside;
      ({ moved, facts } = aside.value);
    }
    try {
      await writeDeviceFacts(staging, facts);
      await files.copy(staging, await files.open(liveName));
    } catch (e) {
      // The live database was copied aside, so another attempt would only meet `move_target_exists`. Neither file is
      // touched here: the next start decides from what it finds.
      if (!moved) return ok('unchecked');
      // Without the new file the next start sees the saved copy and opens recovery; a half-made one could pass for a
      // fresh install.
      await files.remove(liveName).catch(() => undefined);
      return refusal('recovery_copy_failed', errorCode(e));
    }
    // From here the backup is the live file and the old data is aside: no refusal could say that nothing changed, and
    // another restore would find the saved copy in its way. So a fault is not a refusal (PL7-16).
    try {
      const db = await files.reopenLive();
      return ok((await runStartupChecks(db, { clock })).ok ? undefined : 'unchecked');
    } catch {
      return ok('unchecked');
    }
  }

  async function restore(file: FileRef, confirmed: { checksum: string }): Promise<Result<RestoreEnd>> {
    // Without the move primitives a database that cannot be read cannot be saved first (gate P7).
    if (!files.moveAside || !files.asideState) return refusal('recovery_restore_unavailable');
    if (await isNewer()) return err(storageError('newer_schema'));
    const text = await filePort.readText(file, MAX_BACKUP_BYTES);
    if (!text.ok) return text;
    const header = decodeHeader(text.value);
    if (!header.ok) return header;
    if (header.value.checksum !== confirmed.checksum) return err(constraintViolation('restore_stale'));
    try {
      const staged = await backup.stage(text.value); // verifies the checksum against this same text
      if (!staged.ok) return staged;
      return await putInPlace(staged.value);
    } catch (e) {
      return refusal('recovery_copy_failed', errorCode(e));
    } finally {
      // Startup removes a leftover too (Task 19).
      await files.remove(STAGING_NAME).catch(() => undefined);
    }
  }

  async function salvage(folder: FolderRef): Promise<Result<SalvageResult>> {
    if (await isNewer()) return err(storageError('newer_schema'));
    const sheets = new Map<CsvSheet, readonly RawRow[]>();
    let skippedRows = 0;
    await withLive(files, liveName, async (db) => {
      for (const [sheet] of SHEETS) {
        const read = await readRawRows(db, sheet);
        if (read === null) continue;
        sheets.set(sheet, read.rows);
        skippedRows += read.skipped;
      }
    });

    const at = clock.nowTimestamp();
    const stamp = `${at.slice(0, 10)}-${at.slice(11, 13)}${at.slice(14, 16)}`;
    const written: FileRef[] = [];
    for (const [sheet, columns] of SHEETS) {
      const found = sheets.get(sheet);
      if (found === undefined) continue;
      const rows = sheet === 'transactions' ? withNames(found, sheets) : found;
      const header = {
        schema_version: String(latestVersion(registry)),
        app_version: APP_VERSION,
        exported_at: at,
        scope: 'all',
        rows: String(rows.length),
      };
      const file = await filePort.writeTextVerified(
        folder,
        `pf-export-${stamp}-${sheet}.csv`,
        'text/csv',
        writeCsv(header, columns, rows.map((row) => rawRecord(columns, row))),
        async (readBack) => {
          const parsed = parseCsv(readBack);
          return parsed.ok && parsed.value.records.length === rows.length;
        },
      );
      if (!file.ok) return file;
      written.push(file.value);
    }
    const unreadTables = SHEETS.map(([sheet]) => sheet).filter((sheet) => !sheets.has(sheet));
    return ok({ files: written, unreadTables, skippedRows });
  }

  async function startAgain(): Promise<Result<void>> {
    if (await isNewer()) return err(storageError('newer_schema'));
    try {
      // The live file first: a kill after it leaves the saved copy, which opens recovery again.
      await files.remove(liveName);
      await files.remove(DAMAGED_NAME);
      const sidecars = await files.removeSidecars?.(DAMAGED_NAME);
      if (sidecars && !sidecars.ok) return err(storageError('reset_failed', sidecars.error.rule));
      await files.remove(STAGING_NAME);
      // After a reset nothing would ever remove a safety copy (D-C11).
      for (let v = 2; v <= latestVersion(registry); v += 1) await files.remove(safetyCopyName(v));
      const db = await files.open(liveName);
      const made = await initializeDatabase(db, { clock, newId, files, registry: deps.registry });
      return made.ok ? ok(undefined) : err(storageError('reset_failed', made.error.rule));
    } catch (e) {
      return err(storageError('reset_failed', errorCode(e)));
    }
  }

  return {
    pickFolder: () => filePort.pickFolder(),
    async pickBackup() {
      const chosen = await filePort.pickFiles('backup', false);
      return chosen.ok ? ok(chosen.value[0] ?? null) : chosen;
    },
    inspect: (file) => backup.inspect(file),
    canRestore: () =>
      exclusive(async () => {
        if (!files.moveAside || !files.asideState) return false;
        try {
          if (await isNewer()) return false;
          const rule = await slotRule();
          return rule === 'skip' || rule === 'save';
        } catch {
          return false;
        }
      }),
    salvageCsv: (folder) => exclusive(() => salvage(folder)),
    restoreFromBackup: (file, confirmed) => exclusive(() => restore(file, confirmed)),
    async reset(typed) {
      if (typed.trim().toLowerCase() !== RESET_CONFIRM_WORD) return err(constraintViolation('confirm_mismatch'));
      return exclusive(startAgain);
    },
  };
}
