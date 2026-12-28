/**
 * The closed periods revised in this app session (doc 04 §4, doc 15 §5 step 5, PL4-11). Memory only (INV-14,
 * doc 25 §12 rule 6): a new tracker starts empty.
 *
 * The Writer's committing entry points are `run` (every service write and both undo paths) and `write` (fixtures);
 * `observingWriter` covers both.
 */
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import { causeOf, type WriteOutcome, type WritePlan, type Writer } from '../data/writer';
import { closedPeriodStarts, revisingDates, revisingRows } from '../domain/metrics/revision';
import type { PeriodRange } from '../domain/periods';
import type { Result } from '../domain/result';
import type { Clock, IsoDate } from '../domain/time';

export interface RevisionTracker {
  /** Call after a commit. */
  observe(plan: WritePlan): Promise<void>;
  isRevised(range: PeriodRange): boolean;
}

export function createRevisionTracker(deps: {
  db: SqlExecutor;
  clock: Clock;
  monthStartDay: () => Promise<number>;
}): RevisionTracker {
  // Dates that were in a closed period when written, so a period that closes later in the session is not marked.
  const revised = new Set<IsoDate>();

  return {
    async observe(plan) {
      const changes = {
        inserted: plan.insertedTransactions,
        updated: plan.updatedTransactions ?? [],
        deleted: plan.deletedTransactions ?? [],
      };
      const dates = revisingDates(changes);
      // Money back also revises its purchase's period (doc 04 §4). A purchase deleted by the same write is not
      // found here; its date is already among the deleted rows.
      for (const row of revisingRows(changes)) {
        if (row.backOfId === null) continue;
        const purchase = await transactionRepository(deps.db).getById(row.backOfId);
        if (purchase !== null) dates.push(purchase.date);
      }
      const today = deps.clock.today();
      // The current period holds today and starts on or before it, so a date from today on is never in a closed
      // period, whatever the start day: an ordinary save reads nothing more (the add-flow read pin).
      if (dates.every((date) => date >= today)) return;
      const startDay = await deps.monthStartDay();
      for (const date of dates) if (closedPeriodStarts([date], today, startDay).length > 0) revised.add(date);
    },

    isRevised: (range) => [...revised].some((date) => date >= range.start && date <= range.end),
  };
}

/**
 * Wraps every committing entry point; `onCommit` runs only after a commit, before the caller gets the result.
 * `report` receives the error class of a failed `onCommit` (no user values), so the failure is never silent.
 */
export function observingWriter(
  writer: Writer,
  onCommit: (plan: WritePlan) => Promise<void>,
  report: (cause: string) => void = (cause) => console.warn('revision_observe_failed', cause),
): Writer {
  async function observed<T>(written: Promise<Result<WriteOutcome<T>>>): Promise<Result<WriteOutcome<T>>> {
    const result = await written;
    if (!result.ok) return result;
    const { assertedAccountIds, changeSet } = result.value;
    try {
      await onCommit({
        touchedAccountIds: assertedAccountIds,
        insertedTransactions: changeSet.inserted,
        updatedTransactions: changeSet.updated,
        deletedTransactions: changeSet.deleted,
        otherRows: changeSet.otherRows,
      });
    } catch (e) {
      // The write is committed: reporting it as failed would invite a second, duplicate write and skip the undo
      // registration. Only the session's "Revised" marker is lost, and the cause is reported.
      report(causeOf(e));
    }
    return result;
  }

  return {
    run: (prepare) => observed(writer.run(prepare)),
    write: (plan, fn) => observed(writer.write(plan, fn)),
    // Not observed: restore and erase reload the whole service tree (Task 19), and a backup time changes no row.
    replaceAll: (staging, keep) => writer.replaceAll(staging, keep),
    eraseUserData: (opts) => writer.eraseUserData(opts),
    recordBackupTime: (at) => writer.recordBackupTime(at),
  };
}
