/** Change sets: what one write changed, its inverse (undo), and the foreign-key-safe apply order (phase-2 Task 6). Pure domain. */
import type { Transaction, TransactionId } from './entities';

export type SnapshotTable =
  | 'accounts'
  | 'categories'
  | 'payees'
  | 'commitments'
  | 'commitment_amount_history'
  | 'commitment_occurrences'
  | 'spending_limits'
  | 'preferences'
  | 'balance_checks';
export type RowSnapshot = Readonly<Record<string, string | number | null>>;
export interface RowChange {
  table: SnapshotTable;
  id: string;
  before: RowSnapshot | null;
  after: RowSnapshot | null;
}

export interface ChangeSet {
  inserted: readonly Transaction[];
  updated: readonly { before: Transaction; after: Transaction }[];
  deleted: readonly Transaction[];
  otherRows: readonly RowChange[];
}

export type ApplyStep =
  | { op: 'insertRow'; change: RowChange }
  | { op: 'insertTransaction'; transaction: Transaction }
  | { op: 'updateTransaction'; before: Transaction; after: Transaction }
  | { op: 'updateRow'; change: RowChange }
  | { op: 'deleteTransaction'; transaction: Transaction }
  | { op: 'deleteRow'; change: RowChange };

/**
 * Inserted and deleted swap; every before and after swaps; each list is reversed, so the undo
 * replays the forward steps last-first. Without the reversal, two same-rank updates that hand a
 * unique key from one row to another (limit A off, limit B on) would hold the key twice on undo.
 * Inverting twice still gives the original.
 */
export function invertChangeSet(cs: ChangeSet): ChangeSet {
  return {
    inserted: [...cs.deleted].reverse(),
    updated: cs.updated.map((u) => ({ before: u.after, after: u.before })).reverse(),
    deleted: [...cs.inserted].reverse(),
    otherRows: cs.otherRows.map((r) => ({ table: r.table, id: r.id, before: r.after, after: r.before })).reverse(),
  };
}

/**
 * Parents first. Dependents (`commitments` and `spending_limits` reference accounts, categories and payees) last;
 * `commitment_amount_history` and `commitment_occurrences` reference `commitments`, so they follow it (and are deleted
 * before it, so its CASCADE never fires as an undeclared change).
 * `commitment_occurrences` and `balance_checks` also reference `transactions`, so `applyOrder` places them around the
 * transaction steps instead (TX_DEPENDENT); their rank only orders them against each other.
 */
const INSERT_RANK: Readonly<Record<SnapshotTable, number>> = {
  preferences: 0,
  accounts: 1,
  categories: 2,
  payees: 3,
  commitments: 4,
  commitment_amount_history: 5,
  commitment_occurrences: 6,
  spending_limits: 7,
  balance_checks: 8,
};

/** Tables whose rows reference `transactions` (Phase 3 T01): inserted after transaction inserts, deleted before transaction deletes. */
const TX_DEPENDENT: ReadonlySet<SnapshotTable> = new Set<SnapshotTable>(['balance_checks', 'commitment_occurrences']);

/** Stable: rows of equal rank keep their input order. */
function byRank(rows: readonly RowChange[], sign: 1 | -1): RowChange[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => sign * (INSERT_RANK[a.r.table] - INSERT_RANK[b.r.table]) || a.i - b.i)
    .map((x) => x.r);
}

/** Parents before their `back` rows. A back's parent is never itself a back, so one level is enough, but depth keeps it general. */
function parentsFirst(rows: readonly Transaction[]): Transaction[] {
  const byId = new Map<TransactionId, Transaction>(rows.map((t) => [t.id, t]));
  const depth = (t: Transaction): number => {
    let d = 0;
    let cur: Transaction | undefined = t;
    while (cur !== undefined && cur.backOfId !== null && byId.has(cur.backOfId) && d <= rows.length) {
      cur = byId.get(cur.backOfId);
      d += 1;
    }
    return d;
  };
  return rows
    .map((t, i) => ({ t, i, d: depth(t) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map((x) => x.t);
}

/**
 * Foreign-key-safe order: parent rows, transactions, transaction-dependent rows (check rows name a correction,
 * occurrence rows a payment), then updates, then deletes in reverse. Such a row is inserted after the transaction it
 * names and deleted, or updated to stop naming it, before that transaction is deleted, so `ON DELETE SET NULL` never fires as an undeclared change.
 */
export function applyOrder(cs: ChangeSet): ApplyStep[] {
  const rowInserts = cs.otherRows.filter((r) => r.before === null && r.after !== null);
  const rowUpdates = cs.otherRows.filter((r) => r.before !== null && r.after !== null);
  const rowDeletes = cs.otherRows.filter((r) => r.before !== null && r.after === null);
  const dependent = (r: RowChange) => TX_DEPENDENT.has(r.table);
  const independent = (r: RowChange) => !TX_DEPENDENT.has(r.table);
  return [
    ...byRank(rowInserts.filter(independent), 1).map((change): ApplyStep => ({ op: 'insertRow', change })),
    ...parentsFirst(cs.inserted).map((transaction): ApplyStep => ({ op: 'insertTransaction', transaction })),
    ...byRank(rowInserts.filter(dependent), 1).map((change): ApplyStep => ({ op: 'insertRow', change })),
    ...cs.updated.map((u): ApplyStep => ({ op: 'updateTransaction', before: u.before, after: u.after })),
    ...byRank(rowUpdates, 1).map((change): ApplyStep => ({ op: 'updateRow', change })),
    ...byRank(rowDeletes.filter(dependent), -1).map((change): ApplyStep => ({ op: 'deleteRow', change })),
    ...parentsFirst(cs.deleted)
      .reverse()
      .map((transaction): ApplyStep => ({ op: 'deleteTransaction', transaction })),
    ...byRank(rowDeletes.filter(independent), -1).map((change): ApplyStep => ({ op: 'deleteRow', change })),
  ];
}
