/** Linked records (D-22, prototype `linkedSet`): a row, its group members and its `back` rows, transitively. One direction only: parent to backs. A `back` as root returns only itself (plus its group). */
import type { Transaction, TransactionId } from './entities';

export function linkedSet(rootId: TransactionId, rows: readonly Transaction[]): ReadonlySet<TransactionId> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const set = new Set<TransactionId>([rootId]);
  const queue: TransactionId[] = [rootId];
  while (queue.length > 0) {
    const current = byId.get(queue.shift() as TransactionId);
    if (!current) continue;
    for (const x of rows) {
      if (set.has(x.id)) continue;
      if ((current.groupId !== null && x.groupId === current.groupId) || x.backOfId === current.id) {
        set.add(x.id);
        queue.push(x.id);
      }
    }
  }
  return set;
}
