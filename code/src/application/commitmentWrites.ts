/** The declared writes of stored bill occurrences, shared by the bill writes and the category merge (BD-75, BD-79). */
import { commitmentRepository, occurrenceSnapshot } from '../data/repositories/commitmentRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { RowChange } from '../domain/changeSet';
import type { FreezePlan } from '../domain/commitments/matching';
import type { StoredOccurrence } from '../domain/planning';

/** One declared row change and the statement that makes it. */
export interface RowWrite {
  change: RowChange;
  write: (ex: SqlExecutor) => Promise<void>;
}

/** A stored occurrence: `before` null inserts, `after` null deletes, else the row is changed in place. */
export function occurrenceWrite(before: StoredOccurrence | null, after: StoredOccurrence | null): RowWrite {
  const id = (after ?? before)!.id;
  return {
    change: {
      table: 'commitment_occurrences',
      id,
      before: before && occurrenceSnapshot(before),
      after: after && occurrenceSnapshot(after),
    },
    write: (ex) => {
      const repo = commitmentRepository(ex);
      if (after === null) return repo.deleteStored(id);
      return before === null ? repo.insertStored(after) : repo.updateStored(after);
    },
  };
}

export function freezeWrites(plan: FreezePlan, stored: readonly StoredOccurrence[]): RowWrite[] {
  const old = new Map(stored.map((s) => [s.id, s]));
  return [
    ...plan.remove.map((r) => occurrenceWrite(r, null)),
    ...plan.update.map((r) => occurrenceWrite(old.get(r.id)!, r)),
    ...plan.insert.map((r) => occurrenceWrite(null, r)),
  ];
}
