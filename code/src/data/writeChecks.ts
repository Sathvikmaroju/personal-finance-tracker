/**
 * Reads shared by the Writer's per-action path and its bulk path (Phase 7 Task 12). Each reads through the given
 * executor and writes nothing; the caller turns a failure into its own rollback.
 */
import type { CommitmentId } from '../domain/entities';
import type { InvariantViolation } from '../domain/errors';
import { assertOccurrenceRows } from '../domain/invariants';
import { commitmentRepository } from './repositories/commitmentRepository';
import { transactionRepository } from './repositories/transactionRepository';
import type { SqlExecutor } from './sqlite/sqlDatabase';

/**
 * Every row an INSERT, UPDATE or DELETE changed on this connection, in any table, rows changed by a foreign-key action
 * included (measured, phase-2 Task 7). Reads do not move it.
 */
export async function totalChanges(ex: SqlExecutor): Promise<number> {
  return (await ex.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
}

/**
 * INV-08 over the stored bill rows of `commitmentIds` (every bill when omitted), with the transactions those rows
 * hold. Returns the first failure (a code and record IDs), or null.
 */
export async function storedOccurrenceFailure(
  tx: SqlExecutor,
  commitmentIds?: readonly CommitmentId[],
): Promise<{ invariant: string; recordIds: string[] } | null> {
  const rows = await commitmentRepository(tx).stored(commitmentIds);
  const held = await transactionRepository(tx).byIds(rows.flatMap((r) => (r.transactionId === null ? [] : [r.transactionId])));
  try {
    assertOccurrenceRows(rows, new Map(held.map((t) => [t.id, t])));
    return null;
  } catch (e) {
    // The asserter throws the DomainError itself; anything else is a fault and surfaces.
    const failed = e as Partial<InvariantViolation>;
    if (failed.type !== 'InvariantViolation') throw e;
    return { invariant: failed.invariant!, recordIds: failed.recordIds! };
  }
}
