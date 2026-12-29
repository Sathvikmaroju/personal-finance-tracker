/**
 * Backup, inspect and restore (Phase 7 Task 16; PL7-3 to PL7-6, PL7-17, PL7-23, PL7-24, PL7-28, D-C11; doc 26 §10).
 *
 * - `backup`: one consistent read of every backup table → the file → a verified write (the read-back is decoded in
 *   full and its checksum compared, PL7-6) → the backup time, with no `canonical_version` bump (PL7-23).
 * - `inspect`: the whole file is decoded, checksum included, so a half-written file is refused (EX-13).
 * - `restore`: the file must still be the one inspected → `stage` → `Writer.replaceAll` → the Undo slot is cleared.
 *   The staging file is removed on every path. The caller reloads the app (Task 19).
 * - `stage` (shared with recovery, Task 18b): a fresh staging database at the backup's version, loaded, counted
 *   against the header, migrated and checked. It never reads or writes the live database.
 *
 * Every file is untrusted: table and column names are compared with the schema of the file's version, built by
 * `ddlFor`. Errors and logs carry codes, table names and record IDs only (PL7-24).
 */
import { errorCode } from '../data/errorCode';
import { ddlFor, latestVersion, MIGRATIONS, type Migration } from '../data/migrations/registry';
import { migrate } from '../data/migrations/runner';
import {
  BACKUP_TABLES,
  loadSnapshot,
  openStaging,
  readSnapshot,
  SnapshotRefused,
  STAGING_NAME,
  tableSpecs,
} from '../data/portability/snapshot';
import { diagnosticsRepository } from '../data/repositories/diagnosticsRepository';
import { storedSchemaVersion } from '../data/repositories/metaRepository';
import type { DatabaseFiles, SqlDatabase } from '../data/sqlite/sqlDatabase';
import { checkDatabase, findingTable, isBlocking } from '../data/startupChecks';
import { storedOccurrenceFailure } from '../data/writeChecks';
import { causeOf, type Writer } from '../data/writer';
import { constraintViolation, storageError, type DomainError } from '../domain/errors';
import { BACKUP_FORMAT, decodeBackup, decodeHeader, encodeBackup } from '../domain/portability/backupFormat';
import { readableIdOf } from '../domain/portability/csvRows';
import type { BackupHeader, Hasher, Snapshot, TableSpec } from '../domain/portability/types';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IsoTimestamp } from '../domain/time';
import { APP_VERSION } from './appVersion';
import type { FilePort, FileRef, FolderRef } from './files/filePort';
import type { UndoService } from './undoService';

/** PL7-12: the device adapter holds the whole text in memory twice. */
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;

export interface BackupService {
  backup(folder: FolderRef): Promise<Result<{ file: FileRef; createdAt: IsoTimestamp }>>;
  /** The whole file is decoded; no staging database (doc 26 §10). */
  inspect(file: FileRef): Promise<Result<{ createdAt: IsoTimestamp; transactions: number; schemaVersion: number; checksum: string }>>;
  /** `restore_stale` if the file is not the one `inspect` read. */
  restore(file: FileRef, confirmed: { checksum: string }): Promise<Result<void>>;
  /**
   * A checked staging database at this build's version, from a backup's text. On success the caller owns it and
   * removes `STAGING_NAME` when done; on failure it is already removed.
   */
  stage(text: string): Promise<Result<SqlDatabase>>;
}

/** What `inspect` and `stage` need: no live database (recovery uses them while the live file may be damaged). */
export interface BackupReaderDeps {
  files: DatabaseFiles;
  filePort: FilePort;
  hasher: Hasher;
  clock: Clock;
  /** Tests only (T-119); the app uses the shipped chain. */
  registry?: readonly Migration[];
}

export interface BackupServiceDeps extends BackupReaderDeps {
  /** The live database. */
  db: SqlDatabase;
  writer: Writer;
  undo: UndoService;
}

/** A failed staging check, for the log: a check code, a table name and one record ID. */
interface Finding {
  check: string;
  table: string | null;
  recordId: string | null;
}

/** A staging step refused. The findings are logged by `restore`, never by `stage` (the live file may be damaged). */
class StageRefused extends Error {
  constructor(
    readonly error: DomainError,
    readonly findings: readonly Finding[] = [],
  ) {
    super(error.rule);
    this.name = 'StageRefused';
  }
}

/**
 * The empty schema `specsAt` reads table specs from. Its own name, so it never closes or removes a staging database
 * that a restore or recovery holds. It holds no user data, so erase need not remove it; each use removes it first.
 */
export const SPEC_SCRATCH_NAME = 'backup-spec-scratch.db';

/** `YYYY-MM-DD-HHmm` in the local time of `at`, as a file name holds it (PL7-3, PL7-13). */
export const fileStamp = (at: IsoTimestamp): string => `${at.slice(0, 10)}-${at.slice(11, 13)}${at.slice(14, 16)}`;

const backupName = (at: IsoTimestamp): string => `pf-backup-${fileStamp(at)}.json`;

/** The rule and code of anything a staging step threw. */
function stageFailure(e: unknown): StageRefused {
  if (e instanceof StageRefused) return e;
  if (e instanceof SnapshotRefused) return new StageRefused(constraintViolation(e.rule));
  if ((e as { message?: unknown } | null)?.message === 'snapshot_target_unseeded') {
    return new StageRefused(storageError('write_failed', 'snapshot_target_unseeded'));
  }
  // A CHECK, NOT NULL, UNIQUE or foreign-key failure is the file's data; anything else is the device.
  const cause = causeOf(e);
  if (/ constraint failed/.test(cause)) return new StageRefused(storageError('restore_check_failed', cause));
  return new StageRefused(storageError('write_failed', errorCode(e)));
}

const sameColumns = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((c) => b.includes(c));

/** `inspect`, `stage` and what `backup` and `restore` share with them. Nothing here opens the live database. */
function readerCore(deps: BackupReaderDeps) {
  const { files, filePort, hasher, clock } = deps;
  const registry = deps.registry ?? MIGRATIONS;
  const current = latestVersion(registry);
  const specCache = new Map<number, readonly TableSpec[]>();

  /**
   * The backup tables of `version`, from an empty schema built by `ddlFor` under `SPEC_SCRATCH_NAME`: never from the
   * live file, which may be damaged. Cached, so it runs once per version.
   */
  async function specsAt(version: number): Promise<readonly TableSpec[]> {
    const known = specCache.get(version);
    if (known !== undefined) return known;
    await files.remove(SPEC_SCRATCH_NAME);
    const scratch = await files.open(SPEC_SCRATCH_NAME);
    try {
      const specs = await scratch.transaction(async (tx) => {
        await ddlFor(version, registry)(tx);
        return tableSpecs(tx);
      });
      specCache.set(version, specs);
      return specs;
    } finally {
      await files.remove(SPEC_SCRATCH_NAME);
    }
  }

  /** The whole file against the schema of its own version (checksum, tables, columns, counts, system rows, loans). */
  async function decodeFull(text: string): Promise<Result<{ header: BackupHeader; snapshot: Snapshot }>> {
    const header = decodeHeader(text);
    if (!header.ok) return header;
    const version = header.value.schemaVersion;
    // A newer version has no schema here: `decodeBackup` refuses it as `backup_newer`.
    const specs = version <= current ? await specsAt(version) : null;
    return decodeBackup(text, current, (at) => (at === version ? specs : null), hasher);
  }

  /** Staging, or a refusal; the staging file is removed on every failure. */
  async function stageChecked(text: string): Promise<SqlDatabase> {
    const decoded = await decodeFull(text);
    if (!decoded.ok) throw new StageRefused(decoded.error);
    const { header, snapshot } = decoded.value;
    const staging = await openStaging(files, ddlFor(header.schemaVersion, registry), {
      schemaVersion: header.schemaVersion,
      at: clock.nowTimestamp(),
    });
    try {
      await loadSnapshot(staging, snapshot, await tableSpecs(staging));
      // Before the migration, which may add rows. The load skips the file's system rows, so a second copy of one is
      // seen only here (Task 10 handoff).
      const loaded = await readSnapshot(staging);
      if (!loaded.ok) throw new StageRefused(loaded.error);
      if (Object.entries(loaded.value).some(([name, table]) => header.counts[name] !== table.rows.length)) {
        throw new StageRefused(constraintViolation('backup_counts'));
      }
      const migrated = await migrate(staging, files, clock, { registry, safetyCopy: false });
      if (!migrated.ok) {
        const cause = migrated.error.type === 'StorageError' ? migrated.error.cause : migrated.error.rule;
        throw new StageRefused(storageError('restore_check_failed', cause));
      }
      const blocking = (await checkDatabase(staging, { integrity: true })).filter((f) => isBlocking(f.check));
      if (blocking.length > 0) {
        const findings = blocking.map((f) => ({ check: f.check, table: findingTable(f), recordId: f.recordIds[0] ?? null }));
        throw new StageRefused(storageError('restore_check_failed', blocking.map((f) => f.check).join(',')), findings);
      }
      const occurrences = await storedOccurrenceFailure(staging);
      if (occurrences !== null) {
        throw new StageRefused(storageError('restore_check_failed', occurrences.invariant), [
          { check: occurrences.invariant, table: 'commitment_occurrences', recordId: occurrences.recordIds[0] ?? null },
        ]);
      }
      return staging;
    } catch (e) {
      // `remove` closes the handle first. The staging error is the one to report.
      await files.remove(STAGING_NAME).catch(() => undefined);
      throw e;
    }
  }

  async function tryStage(text: string): Promise<{ ok: true; value: SqlDatabase } | { ok: false; refused: StageRefused }> {
    try {
      return { ok: true, value: await stageChecked(text) };
    } catch (e) {
      return { ok: false, refused: stageFailure(e) };
    }
  }

  async function inspect(file: FileRef): ReturnType<BackupService['inspect']> {
    const text = await filePort.readText(file, MAX_BACKUP_BYTES);
    if (!text.ok) return text;
    try {
      const decoded = await decodeFull(text.value);
      if (!decoded.ok) return decoded;
      const { header, snapshot } = decoded.value;
      return ok({
        createdAt: header.createdAt,
        transactions: snapshot.transactions?.rows.length ?? 0,
        schemaVersion: header.schemaVersion,
        checksum: header.checksum,
      });
    } catch (e) {
      // Building the schema to read the file against failed: a device fault while reading.
      return err(storageError('file_read_failed', errorCode(e)));
    }
  }

  async function stage(text: string): Promise<Result<SqlDatabase>> {
    const staged = await tryStage(text);
    return staged.ok ? ok(staged.value) : err(staged.refused.error);
  }

  return { specsAt, tryStage, inspect, stage };
}

/** `inspect` and `stage` alone, for recovery (Task 18b's `BackupReader`). */
export function createBackupReader(deps: BackupReaderDeps): Pick<BackupService, 'inspect' | 'stage'> {
  const { inspect, stage } = readerCore(deps);
  return { inspect, stage };
}

export function createBackupService(deps: BackupServiceDeps): BackupService {
  const { db, writer, undo, files, filePort, hasher, clock } = deps;
  const core = readerCore(deps);
  const { specsAt, tryStage } = core;

  /**
   * Best effort, after the refusal: codes, table names, and IDs only when they are a UUID or a system ID (PL7-24). An ID
   * in a hand-edited file could hold any text.
   */
  async function logFindings(findings: readonly Finding[]): Promise<void> {
    for (const f of findings) {
      try {
        await diagnosticsRepository(db).log({
          event: 'invariant_failure',
          rule: f.check,
          tableName: f.table,
          recordId: f.recordId === null ? null : readableIdOf(f.recordId),
          loggedAt: clock.nowTimestamp(),
          durationMs: null,
        });
      } catch {
        // A failed log row must not hide the refusal from the caller.
      }
    }
  }

  /**
   * One consistent read of the live backup tables, checked against the schema of its version: every `BACKUP_TABLES`
   * table (D-C11) and the same columns. A refusal writes no file.
   */
  async function readForBackup(): Promise<Result<{ version: number; snapshot: Snapshot; specs: readonly TableSpec[] }>> {
    try {
      const read = await db.transaction(async (tx) => ({ version: await storedSchemaVersion(tx), snapshot: await readSnapshot(tx) }));
      if (!read.snapshot.ok) return read.snapshot;
      if (read.version === undefined) return err(storageError('snapshot_invalid', 'app_meta_row_missing'));
      const snapshot = read.snapshot.value;
      // `readSnapshot` leaves out a table the file lacks; a backup must never be a silent partial copy.
      const missing = BACKUP_TABLES.find((table) => !Object.hasOwn(snapshot, table));
      if (missing !== undefined) return err(storageError('snapshot_invalid', `missing_table ${missing}`));
      const specs = await specsAt(read.version);
      const fits =
        specs.length === Object.keys(snapshot).length &&
        specs.every((spec) => Object.hasOwn(snapshot, spec.name) && sameColumns(snapshot[spec.name].columns, spec.columns));
      if (!fits) return err(storageError('snapshot_invalid', 'schema_mismatch'));
      return ok({ version: read.version, snapshot, specs });
    } catch (e) {
      return err(storageError('snapshot_invalid', errorCode(e)));
    }
  }

  return {
    async backup(folder) {
      const createdAt = clock.nowTimestamp();
      const read = await readForBackup();
      if (!read.ok) return read;
      const { version, snapshot, specs } = read.value;

      const text = await encodeBackup(
        { format: BACKUP_FORMAT, formatVersion: 1, schemaVersion: version, appVersion: APP_VERSION, createdAt },
        snapshot,
        hasher,
      );
      const header = decodeHeader(text);
      if (!header.ok) return header;
      const expected = header.value.checksum;
      const verify = async (readBack: string): Promise<boolean> => {
        const decoded = await decodeBackup(readBack, version, (at) => (at === version ? specs : null), hasher);
        return decoded.ok && decoded.value.header.checksum === expected;
      };
      const written = await filePort.writeTextVerified(folder, backupName(createdAt), 'application/octet-stream', text, verify);
      if (!written.ok) return written;
      // The file is whole and verified, so the backup stands. A failed time write leaves "Last one" older; it is
      // not reported as a failed backup, which would send the person to make another for nothing.
      await writer.recordBackupTime(createdAt);
      return ok({ file: written.value, createdAt });
    },

    inspect: core.inspect,

    async restore(file, confirmed) {
      const text = await filePort.readText(file, MAX_BACKUP_BYTES);
      if (!text.ok) return text;
      // `stage` verifies the payload against this checksum, so the whole file is the one inspected.
      const header = decodeHeader(text.value);
      if (!header.ok || header.value.checksum !== confirmed.checksum) return err(constraintViolation('restore_stale'));

      const staged = await tryStage(text.value);
      if (!staged.ok) {
        await logFindings(staged.refused.findings);
        return err(staged.refused.error);
      }
      try {
        // The Writer reads the device facts to keep inside its own transaction (PL7-4).
        const replaced = await writer.replaceAll(staged.value);
        if (!replaced.ok) return replaced;
        // The restored rows are not the ones a pending Undo names.
        undo.clear();
        return ok(undefined);
      } catch (e) {
        return err(storageError('write_failed', errorCode(e)));
      } finally {
        // A file left by a failed removal is removed before the next restore and at startup (PL7-28).
        await files.remove(STAGING_NAME).catch(() => undefined);
      }
    },

    stage: core.stage,
  };
}
