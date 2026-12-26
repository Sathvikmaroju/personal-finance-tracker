/** Linked records (D-22, prototype `linkedSet`): a row, its group members and its `back` rows, transitively. One direction only: parent to backs. A `back` as root returns only itself (plus its group). */
import type { Transaction, TransactionId } from './entities';
import { compareMoney, subtractMoney, sumMoney, type Money } from './money';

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

/**
 * The rows a delete of `rootId` takes (D-22), root first, in the order of `reached`. `reached` holds the root and every row
 * the application read while walking out from it (`reachLinked`); `linkedSet` then keeps only the rows that really link.
 */
export function linkedRows(rootId: TransactionId, reached: readonly Transaction[]): Transaction[] {
  const linked = linkedSet(rootId, reached);
  return reached.filter((t) => linked.has(t.id));
}

export interface RefundSummary {
  /** What the `back` rows add up to. */
  cameBack: Money;
  /** What of the parent still counts as spending. */
  stillCounted: Money;
  /** True when the backs cover the parent. */
  inFull: boolean;
  count: number;
}

/** The detail screen's money-back figures for a parent of `parentAmount` and its `back` rows (S-08). */
export function refundSummary(parentAmount: Money, backs: readonly Pick<Transaction, 'amount'>[]): RefundSummary {
  const cameBack = sumMoney(backs.map((b) => b.amount));
  return {
    cameBack,
    stillCounted: subtractMoney(parentAmount, cameBack),
    inFull: compareMoney(cameBack, parentAmount) >= 0,
    count: backs.length,
  };
}
