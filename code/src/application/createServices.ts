/** Composition root for the application layer (phase-1 Tasks 10 and 12; Phase 7 Task 19). */
import { initializeDatabase } from '../data/bootstrap';
import { errorCode } from '../data/errorCode';
import type { Migration } from '../data/migrations/registry';
import { pruneSafetyCopies } from '../data/migrations/runner';
import { STAGING_NAME } from '../data/portability/snapshot';
import { diagnosticsRepository } from '../data/repositories/diagnosticsRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import { createSerialisedLock } from '../data/sqlite/serialisedLock';
import type { DatabaseFiles, SqlDatabase } from '../data/sqlite/sqlDatabase';
import { checkAtStartup } from '../data/startupChecks';
import { createWriter, type Writer } from '../data/writer';
import { storageError } from '../domain/errors';
import type { Hasher } from '../domain/portability/types';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator } from '../domain/time';
import { createAccountService, type AccountService } from './accountService';
import { createBackupReader, createBackupService, type BackupService } from './backupService';
import { createBalanceCheckService, type BalanceCheckService } from './balanceCheckService';
import { createCategoryService, type CategoryService } from './categoryService';
import { createCsvService, type CsvService } from './csvService';
import { createEraseService, type EraseService } from './eraseService';
import type { FilePort } from './files/filePort';
import { createLimitService, type LimitService } from './limitService';
import { createPayeeService, type PayeeService } from './payeeService';
import { createCommitmentService, type CommitmentService } from './commitmentService';
import { createPlanService, type PlanService } from './planService';
import { createPreferencesService, type PreferencesService } from './preferencesService';
import { createRecoveryService, openForStartup, type RecoveryService, type StartupOutcome } from './recoveryService';
import { createReportService, type ReportService } from './reportService';
import { createRevisionTracker, observingWriter } from './revisionTracker';
import { createTransactionQueryService, type TransactionQueryService } from './transactionQueryService';
import { createTransactionService, type TransactionService } from './transactionService';
import { createUndoService, type UndoService } from './undoService';

/** Backup and restore, CSV, and erase. One action runs at a time (D-C13). */
export interface PortabilityServices {
  backup: BackupService;
  csv: CsvService;
  erase: EraseService;
}

/**
 * What a running session may ask of recovery. A restore or a reset closes or replaces the live file outside the Writer
 * (PL7-16 (b)), so only a start with no services has those two.
 */
export type SessionRecovery = Omit<RecoveryService, 'restoreFromBackup' | 'reset'>;

export interface AppServices {
  /** The clock the services use, so a caller dates its commands by the same "today". */
  clock: Clock;
  transactions: TransactionService;
  /** Read side of the Transactions list and the add sheet's pre-warm reads (phase-2 Task 24). */
  transactionQuery: TransactionQueryService;
  accounts: AccountService;
  categories: CategoryService;
  preferences: PreferencesService;
  payees: PayeeService;
  /** The one undo slot of this app session (D-02). */
  undo: UndoService;
  /** Balance checks and both of their undo paths (Phase 3 T07, BD-58). */
  balanceChecks: BalanceCheckService;
  /** Every report figure with its drill or explanation (Phase 4 T08). */
  reports: ReportService;
  /** Spending limits and their writes (Phase 5 T13). */
  limits: LimitService;
  /** Promised, Left to spend and the Plan tab's figures (Phase 5 T14). */
  plan: PlanService;
  /** Bills: create, edit, turn on and off, link and skip (Phase 5 T11). */
  commitments: CommitmentService;
  /** On a session from `startServices` (the app). A build over an open database (`createServices`) has none. */
  portability?: PortabilityServices;
  /** As `portability`. */
  recovery?: SessionRecovery;
}

export type SessionServices = AppServices & Required<Pick<AppServices, 'portability' | 'recovery'>>;

/** What one app start gives: the services when the outcome is `ok`, else the full recovery actions. */
export type AppStartup = {
  outcome: StartupOutcome;
  /** Waits for the portability and recovery actions that run, then releases the live database. It never rejects. */
  close(): Promise<void>;
} & (
  | { services: SessionServices; recovery: null }
  /** Needs no services tree: the recovery and newer-version screens get only these. */
  | { services: null; recovery: RecoveryService; clock: Clock }
);

interface BuildDeps {
  db: SqlDatabase;
  clock: Clock;
  newId: IdGenerator;
  writer?: Writer;
}

/**
 * The services over a checked database. `writer` defaults to one built on `db`; the returned one is what every
 * service writes through, so they share one write queue.
 */
function buildServices(deps: BuildDeps): { services: AppServices; writer: Writer } {
  const { db, clock, newId } = deps;
  // The session's revised periods (PL4-11). The observer wraps any injected writer (the T-86 wrapper keeps working) and
  // is built before the undo service, so every service write and both undo paths reach it.
  const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => (await preferencesRepository(db).get()).monthStartDay });
  const writer = observingWriter(deps.writer ?? createWriter(db, { clock }), (plan) => tracker.observe(plan));
  const undo = createUndoService({ writer });
  const balanceChecks = createBalanceCheckService({ db, writer, clock, newId, undo });
  const accounts = createAccountService({ db, clock, newId, writer });
  const services: AppServices = {
    clock,
    transactions: createTransactionService({ db, clock, newId, writer, undo }),
    transactionQuery: createTransactionQueryService({ db, clock }),
    accounts,
    categories: createCategoryService({ db, writer, clock, newId, undo }),
    preferences: createPreferencesService({ db, writer }),
    payees: createPayeeService(db),
    undo,
    balanceChecks,
    reports: createReportService({ db, clock, tracker, balanceChecks }),
    limits: createLimitService({ db, writer, clock, newId }),
    plan: createPlanService({ db, clock, accounts }),
    commitments: createCommitmentService({ db, clock, newId, writer, undo }),
  };
  return { services, writer };
}

/**
 * The services over a database that is already open: the first-open bootstrap, then the startup checks. For tests and
 * fixtures; the app starts with `startServices`.
 */
export async function createServices(deps: BuildDeps): Promise<Result<AppServices>> {
  const { db, clock, newId } = deps;
  const booted = await initializeDatabase(db, { clock, newId });
  if (!booted.ok) return err(booted.error);
  try {
    const blocking = await checkAtStartup(db, { clock });
    if (blocking.length > 0) return err(storageError('startup_check_failed', blocking.join(',')));
  } catch (e) {
    // The cause is a code only: an error message could echo user data (doc 20 §3).
    return err(storageError('startup_check_failed', e instanceof Error ? e.name : 'unknown'));
  }
  return ok(buildServices(deps).services);
}

/** A fault that does not stop the start: a code in the diagnostics log. The log is best effort. */
async function logStartupFault(db: SqlDatabase, clock: Clock, rule: string): Promise<void> {
  try {
    await diagnosticsRepository(db).log({
      event: 'startup_check_failure',
      rule: rule.slice(0, 40), // ck_diag_rule
      tableName: null,
      recordId: null,
      loggedAt: clock.nowTimestamp(),
      durationMs: null,
    });
  } catch {
    // A failed log row must not keep the person out of a database that passed its checks.
  }
}

/**
 * Puts the portability actions of one session in one queue (D-C13): backup, inspect and restore share the staging and
 * scratch files, and a restore, an import and an erase change what the others read. The pickers wait for the person,
 * so they are not queued.
 */
function oneAtATime(
  portability: PortabilityServices,
  recovery: RecoveryService,
  exclusive: ReturnType<typeof createSerialisedLock>,
): { portability: PortabilityServices; recovery: SessionRecovery } {
  const queued =
    <A extends unknown[], R>(action: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> =>
      exclusive(() => action(...args));
  const { backup, csv, erase } = portability;
  return {
    portability: {
      backup: {
        backup: queued(backup.backup),
        inspect: queued(backup.inspect),
        restore: queued(backup.restore),
        stage: queued(backup.stage),
      },
      csv: {
        // A picker waits for the person, so it is not queued.
        pickFiles: csv.pickFiles,
        exportCsv: queued(csv.exportCsv),
        validate: queued(csv.validate),
        importCsv: queued(csv.importCsv),
        discard: csv.discard,
        failuresCsv: queued(csv.failuresCsv),
      },
      erase: { erase: queued(erase.erase) },
    },
    recovery: {
      pickFolder: recovery.pickFolder,
      pickBackup: recovery.pickBackup,
      inspect: queued(recovery.inspect),
      salvageCsv: queued(recovery.salvageCsv),
      canRestore: queued(recovery.canRestore),
    },
  };
}

/**
 * The app start. In order: a split move is finished before the live name is opened or written (D-C9); the database is
 * opened, migrated and checked (`openForStartup`); a staging file left by a killed restore is removed (PL7-28); and
 * only then, on a database that passed, old safety copies are pruned (D-C11). Nothing is logged into a database that
 * failed (D-C13). It does not reject.
 */
export async function startServices(deps: {
  files: DatabaseFiles;
  /** The name of the live database in `files`. */
  liveName: string;
  filePort: FilePort;
  hasher: Hasher;
  clock: Clock;
  newId: IdGenerator;
  /** For tests; the app uses the shipped chain. */
  registry?: readonly Migration[];
}): Promise<AppStartup> {
  const { files, liveName, filePort, hasher, clock, newId, registry } = deps;
  const reader = createBackupReader({ files, filePort, hasher, clock, registry });
  const recoveryQueue = createSerialisedLock();
  const sessionQueue = createSerialisedLock();
  const recovery = createRecoveryService({ files, liveName, filePort, backup: reader, clock, newId, registry, lock: recoveryQueue });
  const close = async () => {
    // Every queued action ends first. One that still ran would keep, or open, a connection while the next start moves
    // files. The session's queue comes first: its recovery reads go through the recovery queue too.
    await sessionQueue(async () => {});
    await recoveryQueue(async () => {});
    // The session's handle, or one that a recovery action left open.
    if (!files.isOpen(liveName)) return;
    await files
      .open(liveName)
      .then((db) => db.close())
      .catch(() => undefined);
  };

  const { outcome, db } = await openForStartup({ files, liveName, clock, newId, registry });
  const stagingFault = await files.remove(STAGING_NAME).then(() => null, errorCode);
  if (db === null) return { outcome, services: null, recovery, clock, close };

  if (stagingFault !== null) await logStartupFault(db, clock, `staging_remove_failed:${stagingFault}`);
  try {
    await pruneSafetyCopies(db, files, clock);
  } catch (e) {
    await logStartupFault(db, clock, `safety_prune_failed:${errorCode(e)}`);
  }

  const { services, writer } = buildServices({ db, clock, newId });
  const { undo } = services;
  const session = oneAtATime(
    {
      backup: createBackupService({ db, writer, undo, files, filePort, hasher, clock, registry }),
      csv: createCsvService({ db, writer, undo, filePort, clock, newId }),
      erase: createEraseService({ writer, undo, files }),
    },
    recovery,
    sessionQueue,
  );
  return { outcome, services: { ...services, ...session }, recovery: null, close };
}
