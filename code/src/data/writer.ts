/**
 * The Writer (engineering doc 14 §2, doc 05 intro, doc 15 §4, doc 26 "Writes always bump").
 *
 * Every user action is one transaction on one queue slot. Inside it:
 *   0. run the caller's `prepare(tx)`: it reads every precondition through `tx` and returns the plan and the
 *      statements (P1-SR finding 1). An `err` from it rolls back and is returned unchanged, with no log row,
 *   1. check every amount the write stores (INV-15), check the plan's shape, and check that every declared `before`
 *      and deleted row is the stored row; refuse a delete of a transaction that a stored bill row holds unless the
 *      plan declares that row (INV-08); then read the balance of every account the plan names (before),
 *   2. read `total_changes()`, run the caller's writes, read `total_changes()` again,
 *   3. read the balances again (after) and assert INV-01: after = before + the plan's delta, exactly,
 *   4. reject any undeclared change (the change count must equal the declared rows; phase-2 Task 7, P1-SR finding 3),
 *      read every stored row back, every deleted ID as absent and every declared other row as its `after`, then
 *      assert the row invariants of the STORED rows over their `back` ledger, and INV-08 over the stored bill rows
 *      of every bill whose rows the write changes,
 *   5. bump `canonical_version`.
 * A failed assertion throws, so the transaction rolls back and nothing is left behind. The
 * `diagnostics_log` row is written AFTER that rollback, outside the transaction, so it survives.
 * It holds a rule code and record IDs only (doc 20 §3).
 *
 * INV-08 costs nothing on a write that neither changes a bill row nor deletes a transaction; a delete issues one
 * lookup of the rows that hold the deleted transactions (Phase 5 Task 9, M3). Undo writes pass through the same check.
 *
 * Balances come from the lean read (phase-2 Task 4, P1-SR finding 2, BD-33): the amount and the two account columns
 * of each touched row, summed in domain/. The INV-01 assertion itself is never skipped or weakened (doc 30, doc 21 §3).
 *
 * The bulk path (Phase 7 Task 12, `portability/bulkWrite.ts`): `replaceAll`, `eraseUserData` and `recordBackupTime`
 * take the same queue slot and run in one transaction each. Replace and erase re-check the whole database before
 * COMMIT (`checkDatabase`, INV-08, the change count); any failure rolls back and returns a code only. An erase then
 * runs VACUUM and a TRUNCATE checkpoint before it gives up its slot (ND7-12).
 */
import type { ChangeSet, RowChange, RowSnapshot } from '../domain/changeSet';
import type { AccountId, CommitmentId, Transaction, TransactionId } from '../domain/entities';
import { invariantViolation, storageError, type DomainError } from '../domain/errors';
import { assertBalanceIdentity, checkRows } from '../domain/invariants';
import { ZERO_MONEY, type Money } from '../domain/money';
import { balancesFromInputs, planDeltas } from '../domain/balance';
import { err, ok, type Result } from '../domain/result';
import { isValidTimestamp, type Clock, type IsoTimestamp } from '../domain/time';
import {
  BulkCheckFailed,
  BulkRefused,
  eraseUserDataIn,
  recordBackupTimeIn,
  removeErasedPages,
  replaceAllIn,
  type BulkSeams,
} from './portability/bulkWrite';
import { SnapshotRefused } from './portability/snapshot';
import { commitmentRepository } from './repositories/commitmentRepository';
import { diagnosticsRepository } from './repositories/diagnosticsRepository';
import { metaRepository } from './repositories/metaRepository';
import { rowSnapshotRepository } from './repositories/rowSnapshotRepository';
import { transactionRepository, type TransactionRepository } from './repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from './sqlite/sqlDatabase';
import { storedOccurrenceFailure, totalChanges } from './writeChecks';
import { createWriteQueue, type WriteQueue } from './writeQueue';

/** What the caller says the write will do. The Writer checks that the stored result matches it. */
export interface WritePlan {
  /** Accounts whose balance the write may change. Every account any declared row names is asserted as well. */
  touchedAccountIds: readonly AccountId[];
  /** The new rows. With the updates and deletes they make the declared delta that INV-01 is checked against. */
  insertedTransactions: readonly Transaction[];
  /** Edited rows: `before` is the stored row as `prepare` read it; `after` is what the write stores. */
  updatedTransactions?: readonly { before: Transaction; after: Transaction }[];
  /** Deleted rows, as `prepare` read them. */
  deletedTransactions?: readonly Transaction[];
  /** Rows the write changes in other tables, with their snapshots (Task 6). Each is one change in the count. */
  otherRows?: readonly RowChange[];
}

export interface WriteOutcome<T> {
  value: T;
  assertedAccountIds: AccountId[];
  canonicalVersion: number;
  /** The plan as a change set, for the undo a service registers after commit. */
  changeSet: ChangeSet;
}

/** What `prepare` hands back: the plan the Writer asserts, and the statements that carry it out. */
export interface PreparedWrite<T> {
  plan: WritePlan;
  run: (tx: SqlExecutor) => Promise<T>;
}

export interface Writer {
  /** Every service write. `prepare` runs first, inside the queued transaction, and reads through `tx`. */
  run<T>(prepare: (tx: SqlExecutor) => Promise<Result<PreparedWrite<T>>>): Promise<Result<WriteOutcome<T>>>;
  /** Phase 1 form, kept for fixtures and Writer tests: `run(async () => ok({ plan, run: fn }))`. */
  write<T>(plan: WritePlan, fn: (tx: SqlExecutor) => Promise<T>): Promise<Result<WriteOutcome<T>>>;
  /**
   * Restore (PL7-4, PL7-5): every user row from `staging`, which has passed `checkDatabase(staging, { integrity: true })`;
   * the live device facts (install ID, last migration, last backup time) are read and kept inside the same
   * transaction. A failed check: `restore_check_failed` with the check code as its cause.
   * `staging` must not be this database.
   */
  replaceAll(staging: SqlExecutor): Promise<Result<void>>;
  /**
   * Erase everything (PL7-14). The categories, the preferences and, unless `removePayees`, the payees stay. After the
   * commit, on the same queue slot, the erased rows are removed from the file too (ND7-12).
   */
  eraseUserData(opts: { removePayees: boolean }): Promise<Result<{ removed: Readonly<Record<string, number>> }>>;
  /** The last backup time, with no `canonical_version` bump (PL7-23). */
  recordBackupTime(at: IsoTimestamp): Promise<Result<void>>;
}

/** What a failed assertion reports: a rule code and record IDs, never a value (doc 20 §3). */
interface AbortFailure {
  invariant: string;
  recordIds: string[];
  /** The table to log against; by default it follows from the invariant. */
  table?: string | null;
}

/** The stored rows are not the rows the plan declared (a row is missing, differs, or was not declared). */
const PLAN_MISMATCH = 'plan_mismatch';

/** Thrown inside the transaction when `prepare` refuses, to roll back; its error is returned unchanged and never logged. */
class PrepareRefused extends Error {
  constructor(readonly error: DomainError) {
    super(error.rule);
    this.name = 'PrepareRefused';
  }
}

/** Thrown inside the transaction to roll it back; caught outside it to log and return an error. */
class InvariantAbort extends Error {
  constructor(readonly failure: AbortFailure) {
    super(failure.invariant);
    this.name = 'InvariantAbort';
  }
}

/** "UNIQUE constraint failed: index 'uq_x'", "NOT NULL constraint failed: t.a", "UNIQUE constraint failed: t.a, t.b". */
const CONSTRAINT_TEXT = /\b[A-Z]+(?: [A-Z]+)* constraint failed(?:: (?:index '[A-Za-z0-9_]+'|[A-Za-z0-9_.]+(?:, [A-Za-z0-9_.]+)*))?/;

/**
 * A code for the returned error, never a value: keep only the SQLite "<KIND> constraint failed[: <names>]" part.
 * node:sqlite puts it at the start of the message; expo-sqlite puts it after a wrapper and "Error code 19: ".
 * The names are columns, an index or a CHECK name; SQLite never puts a row value in this text.
 * The error is read by shape, not `instanceof Error`: a native module's error can come from another realm (node:sqlite
 * under Jest does), and `instanceof` then fails. Otherwise the error's name, only if it is one word, so no value can
 * ride on it. Exported as a test seam for the expo message shape.
 */
export function causeOf(e: unknown): string {
  const field = (key: 'message' | 'name'): string | null => {
    const v = typeof e === 'object' && e !== null ? (e as Record<string, unknown>)[key] : undefined;
    return typeof v === 'string' ? v : null;
  };
  const constraint = CONSTRAINT_TEXT.exec(field('message') ?? '');
  if (constraint) return constraint[0];
  const name = field('name');
  return name !== null && /^\w+$/.test(name) ? name : 'unknown';
}

function sameRow(a: Transaction, b: Transaction): boolean {
  return (Object.keys(a) as (keyof Transaction)[]).every((k) => a[k] === b[k]);
}

/** Same columns, same values. */
function sameSnapshot(a: RowSnapshot, b: RowSnapshot): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && a[k] === b[k]);
}

/**
 * The rows a stored row's INV-06 and INV-11 depend on, read by ID wherever they sit (deduplicated by ID); checkRows
 * lays the stored rows over them. The ledger holds:
 *   - the parent of every stored back, and that parent's backs (a new or edited back: INV-06, INV-11),
 *   - the backs of every edited row (an edited parent: INV-06),
 *   - the old parent of an edited back, and its backs.
 * A new row has no stored backs (a back's parent must exist when the back is written), so its backs are not read.
 */
async function loadLedger(
  txRepo: TransactionRepository,
  stored: readonly Transaction[],
  updated: readonly { before: Transaction; after: Transaction }[],
): Promise<Transaction[]> {
  const ledger = new Map<TransactionId, Transaction>();
  const storedIds = new Set<TransactionId>(stored.map((t) => t.id));
  const backsLoaded = new Set<TransactionId>();
  const loadBacks = async (parentId: TransactionId) => {
    if (backsLoaded.has(parentId)) return;
    backsLoaded.add(parentId);
    for (const back of await txRepo.listBacksOf(parentId)) ledger.set(back.id, back);
  };
  const loadParent = async (parentId: TransactionId) => {
    if (!storedIds.has(parentId) && !ledger.has(parentId)) {
      const parent = await txRepo.getById(parentId);
      if (parent !== null) ledger.set(parent.id, parent);
    }
    await loadBacks(parentId);
  };
  for (const row of stored) if (row.backOfId !== null) await loadParent(row.backOfId);
  for (const u of updated) {
    await loadBacks(u.after.id);
    if (u.before.backOfId !== null) await loadParent(u.before.backOfId);
  }
  return [...ledger.values()];
}

/**
 * A stored row that holds a deleted transaction must be declared, as deleted or as no longer holding it. Otherwise
 * `ON DELETE SET NULL` would leave a `matched` row with no transaction (M3).
 */
async function assertHeldRowsDeclared(tx: SqlExecutor, deleted: readonly Transaction[], billRows: readonly RowChange[]): Promise<void> {
  if (deleted.length === 0) return;
  const removed = new Set<TransactionId>(deleted.map((t) => t.id));
  for (const row of await commitmentRepository(tx).storedByTransactions([...removed])) {
    const change = billRows.find((c) => c.id === row.id);
    const released =
      change !== undefined &&
      (change.after === null || !removed.has(change.after.matched_transaction_id as TransactionId));
    if (!released) throw new InvariantAbort({ invariant: 'INV-08', recordIds: [row.id] });
  }
}

/** INV-08 over what is stored for every bill whose rows the write changed, with the transactions those rows hold. */
async function assertStoredBillRows(tx: SqlExecutor, billRows: readonly RowChange[]): Promise<void> {
  if (billRows.length === 0) return;
  const bills = new Set<CommitmentId>(
    billRows.flatMap((c) => [c.before, c.after].flatMap((row) => (row === null ? [] : [row.commitment_id as CommitmentId]))),
  );
  // Rolled back and logged like any other invariant.
  const failed = await storedOccurrenceFailure(tx, [...bills]);
  if (failed !== null) throw new InvariantAbort(failed);
}

/** One queue per database, so two writers on one connection still never overlap their transactions. */
const queues = new WeakMap<SqlDatabase, WriteQueue>();

/** `bulkSeams` is a test seam (plan "Test seams"); production code passes none. */
export function createWriter(db: SqlDatabase, deps: { clock: Clock; bulkSeams?: BulkSeams }): Writer {
  let queue = queues.get(db);
  if (queue === undefined) {
    queue = createWriteQueue();
    queues.set(db, queue);
  }
  const writeQueue = queue;

  /** The balance of every account in `ids`, from the lean read: no full transaction row is decoded. */
  async function balances(ex: SqlExecutor, ids: readonly AccountId[]): Promise<ReadonlyMap<AccountId, Money>> {
    return balancesFromInputs(ids, await transactionRepository(ex).balanceInputs(ids));
  }

  async function runInTransaction<T>(
    tx: SqlExecutor,
    plan: WritePlan,
    fn: (tx: SqlExecutor) => Promise<T>,
  ): Promise<WriteOutcome<T>> {
    const txRepo = transactionRepository(tx);
    const inserted = plan.insertedTransactions;
    const updated = plan.updatedTransactions ?? [];
    const deleted = plan.deletedTransactions ?? [];
    const otherRows = plan.otherRows ?? [];
    const mismatch = (recordIds: string[]) => new InvariantAbort({ invariant: PLAN_MISMATCH, recordIds });

    // INV-15 first, on every amount the write stores: a bad amount must be reported as a failure, before any
    // Money operation can throw on it.
    const stores = [...inserted, ...updated.map((u) => u.after)];
    const badAmount = checkRows(stores, stores).find((f) => f.invariant === 'INV-15');
    if (badAmount) throw new InvariantAbort(badAmount);

    // The plan names each transaction once.
    const declaredIds = new Set<TransactionId>();
    for (const id of [...inserted.map((t) => t.id), ...updated.map((u) => u.before.id), ...deleted.map((t) => t.id)]) {
      if (declaredIds.has(id)) throw mismatch([id]);
      declaredIds.add(id);
    }
    // An update keeps its ID and changes the row: a no-op update would add one change that cancels an undeclared one.
    for (const u of updated) if (u.after.id !== u.before.id || sameRow(u.after, u.before)) throw mismatch([u.before.id]);

    // Defensive: `prepare` read every `before` and deleted row through tx, so each equals the stored row and only a
    // bug reaches this. It runs before planDeltas, so every amount planDeltas takes from them is a stored, checked one.
    for (const row of [...updated.map((u) => u.before), ...deleted]) {
      const found = await txRepo.getById(row.id);
      if (found === null || !sameRow(row, found)) throw mismatch([row.id]);
    }

    const billRows = otherRows.filter((c) => c.table === 'commitment_occurrences');
    await assertHeldRowsDeclared(tx, deleted, billRows);

    // Assert every account the declared rows name, not only the caller's list.
    const deltas = planDeltas(inserted, updated, deleted);
    const accounts = [...new Set<AccountId>([...plan.touchedAccountIds, ...deltas.keys()])];

    const before = await balances(tx, accounts);
    // total_changes() counts every row that an INSERT, UPDATE or DELETE changed on this connection, in any table,
    // rows changed by a foreign-key action included (measured, Task 7). Reads do not move it, so the two reads
    // bracket exactly `fn`.
    const changesBefore = await totalChanges(tx);
    const value = await fn(tx);
    const changesAfter = await totalChanges(tx);
    const after = await balances(tx, accounts);

    // INV-01: each balance moved by exactly the declared amounts.
    for (const id of accounts) {
      const failed = assertBalanceIdentity(id, before.get(id)!, deltas.get(id) ?? ZERO_MONEY, after.get(id)!);
      if (failed) throw new InvariantAbort(failed);
    }

    // The write changed exactly as many rows as it declared, so an undeclared insert, update or delete, in any
    // table, is caught. The count cannot name the extra row, so this failure carries no record ID.
    if (changesAfter - changesBefore !== stores.length + deleted.length + otherRows.length) throw mismatch([]);

    // Read every stored row back: it must exist and equal its declared version. Every deleted ID is gone.
    const stored: Transaction[] = [];
    for (const row of stores) {
      const found = await txRepo.getById(row.id);
      if (found === null || !sameRow(row, found)) throw mismatch([row.id]);
      stored.push(found);
    }
    for (const row of deleted) if ((await txRepo.getById(row.id)) !== null) throw mismatch([row.id]);

    // Read every declared other row back: it equals its `after`, or is gone when `after` is null. With the count,
    // this means a declared row that fn never wrote cannot be cancelled by one undeclared change.
    const snapshots = rowSnapshotRepository(tx);
    for (const change of otherRows) {
      const found = await snapshots.get(change.table, change.id);
      const matches = change.after === null ? found === null : found !== null && sameSnapshot(change.after, found);
      if (!matches) throw mismatch([change.id]);
    }

    // Row invariants over what is stored, laid over the ledger the stored rows depend on.
    const rowFailures = checkRows(stored, await loadLedger(txRepo, stored, updated));
    if (rowFailures.length > 0) throw new InvariantAbort(rowFailures[0]);

    // INV-11 for a deleted parent: no stored back may still point at it. The RESTRICT foreign key refuses this
    // first; this check holds even on a connection that runs without foreign keys.
    for (const row of deleted) {
      const orphans = await txRepo.listBacksOf(row.id);
      if (orphans.length > 0) throw new InvariantAbort({ invariant: 'INV-11', recordIds: orphans.map((b) => b.id) });
    }

    await assertStoredBillRows(tx, billRows);

    const canonicalVersion = await metaRepository(tx).bumpCanonicalVersion();
    return {
      value,
      assertedAccountIds: accounts,
      canonicalVersion,
      changeSet: { inserted: [...inserted], updated: [...updated], deleted: [...deleted], otherRows: [...otherRows] },
    };
  }

  async function logFailure(f: AbortFailure): Promise<void> {
    try {
      await diagnosticsRepository(db).log({
        event: 'invariant_failure',
        rule: f.invariant,
        tableName:
          f.table !== undefined
            ? f.table
            : f.invariant === 'INV-01'
              ? 'accounts'
              : f.invariant === 'INV-08'
                ? 'commitment_occurrences'
                : 'transactions',
        recordId: f.recordIds[0] ?? null,
        loggedAt: deps.clock.nowTimestamp(),
        durationMs: null,
      });
    } catch {
      // The log is best effort: failing to record the failure must not hide the failure from the caller.
    }
  }

  function run<T>(prepare: (tx: SqlExecutor) => Promise<Result<PreparedWrite<T>>>): Promise<Result<WriteOutcome<T>>> {
    return writeQueue.enqueue(async (): Promise<Result<WriteOutcome<T>, DomainError>> => {
      try {
        return ok(
          await db.transaction(async (tx) => {
            const prepared = await prepare(tx);
            if (!prepared.ok) throw new PrepareRefused(prepared.error);
            return runInTransaction(tx, prepared.value.plan, prepared.value.run);
          }),
        );
      } catch (e) {
        // A refused precondition is an expected outcome, not a fault: no diagnostics row.
        if (e instanceof PrepareRefused) return err(e.error);
        if (e instanceof InvariantAbort) {
          // db.transaction has already rolled back; the log row goes in a fresh, committed statement.
          await logFailure(e.failure);
          return err(invariantViolation(e.failure.invariant, e.failure.recordIds));
        }
        return err(storageError('write_failed', causeOf(e)));
      }
    });
  }

  type CheckRule = 'restore_check_failed' | 'write_failed';

  /**
   * One bulk transaction, on a queue slot the caller holds. A failed check is logged after the rollback (a code, a
   * table and one record ID) and returned as `checkRule`; anything else is `write_failed` with a code.
   */
  async function bulkNow<T>(checkRule: CheckRule, work: (tx: SqlExecutor) => Promise<T>): Promise<Result<T>> {
    try {
      return ok(await db.transaction(work));
    } catch (e) {
      if (e instanceof BulkRefused) return err(e.error);
      if (e instanceof SnapshotRefused) return err(storageError(e.rule));
      if (e instanceof BulkCheckFailed) {
        await logFailure({ invariant: e.code, recordIds: e.recordId === null ? [] : [e.recordId], table: e.table });
        return err(storageError(checkRule, e.code));
      }
      return err(storageError('write_failed', causeOf(e)));
    }
  }

  function bulk<T>(checkRule: CheckRule, work: (tx: SqlExecutor) => Promise<T>): Promise<Result<T>> {
    return writeQueue.enqueue(() => bulkNow(checkRule, work));
  }

  return {
    run,
    write: (plan, fn) => run(async () => ok({ plan, run: fn })),
    async replaceAll(staging) {
      // Reading the staging rows through the live handle would wait for the lock this write holds.
      if ((staging as unknown) === db) return err(storageError('write_failed', 'staging_is_live'));
      return bulk('restore_check_failed', (tx) => replaceAllIn(tx, staging, deps.bulkSeams));
    },
    eraseUserData(opts) {
      // One slot for the erase and for what follows it, so that no write can run beside the VACUUM.
      return writeQueue.enqueue(async (): Promise<Result<{ removed: Readonly<Record<string, number>> }>> => {
        const removed = await bulkNow('write_failed', (tx) => eraseUserDataIn(tx, opts, deps.bulkSeams));
        if (!removed.ok) return removed;
        const fault = await removeErasedPages(db);
        // This database passed its checks inside the erase, so the log may be written into it.
        if (fault !== null) {
          await logFailure({ invariant: `erase_scrub_failed:${fault}`.slice(0, 40), recordIds: [], table: null });
        }
        return ok({ removed: removed.value });
      });
    },
    async recordBackupTime(at) {
      if (!isValidTimestamp(at)) return err(storageError('write_failed', 'invalid_timestamp'));
      return bulk('write_failed', (tx) => recordBackupTimeIn(tx, at));
    },
  };
}
