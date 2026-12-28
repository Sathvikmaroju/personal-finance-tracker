/**
 * UndoService (phase-2 Task 18; design doc 32 D-02, VB-6; shared doc 12 C-21; design doc 33 FX-03).
 *
 * One undo slot per app session, held in memory only: D-02 and C-21 make Undo valid until the next action, and
 * nothing in them asks for it to outlive the session. A service registers its undo AFTER its write commits, from
 * the Writer's `WriteOutcome` (the change set and the `canonical_version` that write left). A failed write never
 * reaches `register`. A new registration replaces the old one (C-21 "Replacement"). The UI calls `clear()` on the
 * next action and whenever a sheet or dialog opens (FX-03).
 *
 * `apply()` takes the slot first, so a second tap finds it empty, then runs one Writer write:
 *   - `prepare` reads `canonical_version` through `tx`. Any write since the registered one (including one queued
 *     between that write's commit and its registration) moved it, so the undo is refused as `stale_write`: nothing
 *     changes and no diagnostics row is written (the Writer never logs a `prepare` refusal).
 *   - Otherwise the plan is the inverse change set, declared in full (inserted, updated, deleted and other rows), so
 *     the Writer re-asserts INV-01 and the row invariants and reads every row back. The statements run in
 *     `applyOrder`: a deleted parent is inserted before its backs; a payee is deleted after the row that named it.
 * The change set is complete: the Writer's change count refuses any write that changed an undeclared row, such as a
 * SET NULL or CASCADE side effect (P2-T06 note), so the inverse restores every row the write changed.
 * An undo registers nothing, so undo of an undo is not offered (C-21 lists the Undo-bearing actions; undo is not one).
 *
 * Action entries (Phase 3 T01, BD-58): some undos are not the inverse change set. Undoing a balance-check fix deletes
 * the correction but keeps the check row as `ignored` with `undone_at` (T-66), the same write as "Undo this fix".
 * `registerAction` stores that write; `apply()` empties the slot and runs it with the registered version, and the
 * action checks that version inside its own `prepare` (stale_write).
 */
import { rowSnapshotRepository } from '../data/repositories/rowSnapshotRepository';
import { metaRepository } from '../data/repositories/metaRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { applyOrder, invertChangeSet, type ApplyStep, type ChangeSet } from '../domain/changeSet';
import { constraintViolation } from '../domain/errors';
import { err, ok, type Result } from '../domain/result';
import { sidesOf } from './transactionService';

/** What the undone action was, as a code; the UI picks its copy. */
export type UndoLabel = 'record' | 'edit' | 'delete' | 'duplicate' | 'merge' | 'moneyBack' | 'balanceCheck' | 'link' | 'skip';

/**
 * An undo that is its own write, called with the `canonical_version` registered with it. It MUST read
 * `canonical_version` inside its own `prepare` and refuse with `stale_write` when it differs: the slot does not.
 */
export type UndoAction = (expectedVersion: number) => Promise<Result<void>>;

export interface UndoService {
  /** Called by a service after its write returned `ok`, with that `WriteOutcome`'s change set and version. */
  register(label: UndoLabel, changeSet: ChangeSet, canonicalVersion: number): void;
  /** As `register`, for an undo that is its own write (BD-58). The same "a later registration wins" guard applies. */
  registerAction(label: UndoLabel, canonicalVersion: number, apply: UndoAction): void;
  current(): { label: UndoLabel } | null;
  /**
   * Empty slot: `undo_empty`. A write since the registered one: `stale_write`, nothing changed. The slot is emptied
   * before the write runs, so a failed apply loses the undo (valid until the next action; a double tap gets
   * `undo_empty`).
   */
  apply(): Promise<Result<void>>;
  clear(): void;
}

type Slot =
  | { kind: 'changeSet'; label: UndoLabel; changeSet: ChangeSet; canonicalVersion: number }
  | { kind: 'action'; label: UndoLabel; apply: UndoAction; canonicalVersion: number };

async function runStep(ex: SqlExecutor, step: ApplyStep): Promise<void> {
  const txRepo = transactionRepository(ex);
  switch (step.op) {
    case 'insertRow':
    case 'updateRow':
    case 'deleteRow':
      return rowSnapshotRepository(ex).restore(step.change);
    case 'insertTransaction':
      return txRepo.insert(step.transaction);
    case 'updateTransaction':
      return txRepo.update(step.after);
    case 'deleteTransaction':
      return txRepo.deleteById(step.transaction.id);
  }
}

export function createUndoService(deps: { writer: Writer }): UndoService {
  let slot: Slot | null = null;

  // A registration that arrives after a later write's registration is already stale; keep the later one.
  // Versions only rise while the app runs. A restore or import that lowers `canonical_version` must call clear(),
  // or this guard would ignore every registration until the version climbs past the old slot's.
  const offer = (next: Slot) => {
    if (slot !== null && next.canonicalVersion < slot.canonicalVersion) return;
    slot = next;
  };

  return {
    register(label, changeSet, canonicalVersion) {
      offer({ kind: 'changeSet', label, changeSet, canonicalVersion });
    },

    registerAction(label, canonicalVersion, apply) {
      offer({ kind: 'action', label, apply, canonicalVersion });
    },

    current: () => (slot === null ? null : { label: slot.label }),

    async apply() {
      // Take the slot before the write: a second tap finds it empty, and a failed apply is not retried.
      const taken = slot;
      slot = null;
      if (taken === null) return err(constraintViolation('undo_empty'));
      if (taken.kind === 'action') return taken.apply(taken.canonicalVersion);

      const inverse = invertChangeSet(taken.changeSet);
      const written = await deps.writer.run(async (tx) => {
        if ((await metaRepository(tx).canonicalVersion()) !== taken.canonicalVersion) {
          return err(constraintViolation('stale_write'));
        }
        const steps = applyOrder(inverse);
        return ok({
          plan: {
            touchedAccountIds: sidesOf(...inverse.inserted, ...inverse.deleted, ...inverse.updated.flatMap((u) => [u.before, u.after])),
            insertedTransactions: inverse.inserted,
            updatedTransactions: inverse.updated,
            deletedTransactions: inverse.deleted,
            otherRows: inverse.otherRows,
          },
          run: async (ex: SqlExecutor) => {
            for (const step of steps) await runStep(ex, step);
          },
        });
      });
      return written.ok ? ok(undefined) : written;
    },

    clear() {
      slot = null;
    },
  };
}
