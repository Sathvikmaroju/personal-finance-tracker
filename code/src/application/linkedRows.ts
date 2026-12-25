/**
 * The one rule for "what a delete takes with a row" (D-22), read by `TransactionService.delete` (through its write
 * transaction) and `TransactionQueryService.getDetail` (through the database), so the sheet that names the rows and the
 * delete that removes them can never differ. The pure part, which rows really link, is `linkedRows` in the domain.
 */
import type { TransactionRepository } from '../data/repositories/transactionRepository';
import type { Transaction, TransactionId } from '../domain/entities';
import { linkedRows } from '../domain/linked';

export interface ReachedRows {
  /** Every row read on the walk, the root first. Each row's backs and group members were read once. */
  reached: Transaction[];
  /** The rows a delete of the root removes, root first (`reached` filtered by `linkedRows`). */
  linked: Transaction[];
}

/** Walks out from `root`: for each row, its backs and its group members, transitively. One read per row and kind. */
export async function reachLinked(repo: TransactionRepository, root: Transaction): Promise<ReachedRows> {
  const reached = new Map<TransactionId, Transaction>([[root.id, root]]);
  const queue: Transaction[] = [root];
  for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
    const near = [...(await repo.listBacksOf(current.id)), ...(current.groupId === null ? [] : await repo.listByGroup(current.groupId))];
    for (const row of near) {
      if (reached.has(row.id)) continue;
      reached.set(row.id, row);
      queue.push(row);
    }
  }
  const all = [...reached.values()];
  return { reached: all, linked: linkedRows(root.id, all) };
}
