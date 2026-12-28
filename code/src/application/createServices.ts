/** Composition root for the application layer (phase-1 Tasks 10 and 12). */
import { initializeDatabase } from '../data/bootstrap';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../data/startupChecks';
import { createWriter, type Writer } from '../data/writer';
import { storageError } from '../domain/errors';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator } from '../domain/time';
import { createAccountService, type AccountService } from './accountService';
import { createBalanceCheckService, type BalanceCheckService } from './balanceCheckService';
import { createCategoryService, type CategoryService } from './categoryService';
import { createLimitService, type LimitService } from './limitService';
import { createPayeeService, type PayeeService } from './payeeService';
import { createCommitmentService, type CommitmentService } from './commitmentService';
import { createPlanService, type PlanService } from './planService';
import { createPreferencesService, type PreferencesService } from './preferencesService';
import { createReportService, type ReportService } from './reportService';
import { createRevisionTracker, observingWriter } from './revisionTracker';
import { createTransactionQueryService, type TransactionQueryService } from './transactionQueryService';
import { createTransactionService, type TransactionService } from './transactionService';
import { createUndoService, type UndoService } from './undoService';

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
}

/**
 * Opens the database (first-open bootstrap, or a refusal of a newer schema), runs the startup checks
 * (doc 14 §8) and builds the services. A failed check returns `startup_check_failed`; the recovery
 * screen is Phase 8.
 * `writer` defaults to one built on `db`, so every service shares one write queue.
 */
export async function createServices(deps: {
  db: SqlDatabase;
  clock: Clock;
  newId: IdGenerator;
  writer?: Writer;
}): Promise<Result<AppServices>> {
  const { db, clock, newId } = deps;
  const booted = await initializeDatabase(db, { clock, newId });
  if (!booted.ok) return err(booted.error);
  try {
    const report = await runStartupChecks(db, { clock });
    if (!report.ok) return err(storageError('startup_check_failed', report.failures.map((f) => f.check).join(',')));
  } catch (e) {
    // The cause is a code only: an error message could echo user data (doc 20 §3).
    return err(storageError('startup_check_failed', e instanceof Error ? e.name : 'unknown'));
  }
  // The session's revised periods (PL4-11). The observer wraps any injected writer (the T-86 wrapper keeps working) and
  // is built before the undo service, so every service write and both undo paths reach it.
  const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => (await preferencesRepository(db).get()).monthStartDay });
  const writer = observingWriter(deps.writer ?? createWriter(db, { clock }), (plan) => tracker.observe(plan));
  const undo = createUndoService({ writer });
  const balanceChecks = createBalanceCheckService({ db, writer, clock, newId, undo });
  const accounts = createAccountService({ db, clock, newId, writer });
  return ok({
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
  });
}
