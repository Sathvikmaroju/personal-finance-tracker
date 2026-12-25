/**
 * The Writer (engineering doc 14 §2, doc 05 intro, doc 15 §4, doc 26 "Writes always bump").
 *
 * Every user action is one transaction on one queue slot. Inside it:
 *   0. run the caller's `prepare(tx)`: it reads every precondition through `tx` and returns the plan and the
 *      statements (P1-SR finding 1). An `err` from it rolls back and is returned unchanged, with no log row,
 *   1. check the declared amounts (INV-15), then read the balance of every account the plan names (before),
 *   2. run the caller's writes,
 *   3. read the balances again (after) and assert INV-01: after = before + the plan's delta, exactly,
 *   4. reject any undeclared or altered row, then assert the row invariants of the STORED rows over the
 *      declared rows and their `back` ledger,
 *   5. bump `canonical_version`.
 * A failed assertion throws, so the transaction rolls back and nothing is left behind. The
 * `diagnostics_log` row is written AFTER that rollback, outside the transaction, so it survives.
 * It holds a rule code and record IDs only (doc 20 §3).
 *
 * Balances come from the lean read (phase-2 Task 4, P1-SR finding 2, BD-33): the amount and the two account columns
 * of each touched row, summed in domain/. The INV-01 assertion itself is never skipped or weakened (doc 30, doc 21 §3).
 */
import type { AccountId, Transaction, TransactionId } from '../domain/entities';
import { invariantViolation, storageError, type DomainError } from '../domain/errors';
import { assertBalanceIdentity, checkRows } from '../domain/invariants';
import { ZERO_MONEY, type Money } from '../domain/money';
import { balanceDeltas, balancesFromInputs } from '../domain/balance';
import { err, ok, type Result } from '../domain/result';
import type { Clock } from '../domain/time';
import { diagnosticsRepository } from './repositories/diagnosticsRepository';
import { metaRepository } from './repositories/metaRepository';
import { transactionRepository } from './repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from './sqlite/sqlDatabase';
import { createWriteQueue, type WriteQueue } from './writeQueue';

/** What the caller says the write will do. The Writer checks that the stored result matches it. */
export interface WritePlan {
  /** Accounts whose balance the write may change. Every account in the inserted rows is asserted as well. */
  touchedAccountIds: readonly AccountId[];
  /** The new rows (inserts only; edits are out of Phase 1 scope). Their amounts are the declared delta that INV-01 is checked against. */
  insertedTransactions: readonly Transaction[];
}

export interface WriteOutcome<T> {
  value: T;
  assertedAccountIds: AccountId[];
  canonicalVersion: number;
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
}

/** What a failed assertion reports: a rule code and record IDs, never a value (doc 20 §3). */
interface AbortFailure {
  invariant: string;
  recordIds: string[];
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

/** A code for the returned error, never a value: keep only the SQLite "<kind> constraint failed: <name>" part. */
function causeOf(e: unknown): string {
  const message = e instanceof Error ? e.message : '';
  const constraint = /^[A-Z ]+ constraint failed(?:: [A-Za-z0-9_.]+)?/.exec(message);
  if (constraint) return constraint[0];
  return e instanceof Error ? e.name : 'unknown';
}

function sameRow(a: Transaction, b: Transaction): boolean {
  return (Object.keys(a) as (keyof Transaction)[]).every((k) => a[k] === b[k]);
}

/** One queue per database, so two writers on one connection still never overlap their transactions. */
const queues = new WeakMap<SqlDatabase, WriteQueue>();

export function createWriter(db: SqlDatabase, deps: { clock: Clock }): Writer {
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
    const planned = plan.insertedTransactions;

    // INV-15 first: a bad amount must be reported as a failure, before any Money operation can throw on it.
    const badAmount = checkRows(planned, planned).find((f) => f.invariant === 'INV-15');
    if (badAmount) throw new InvariantAbort(badAmount);

    // Assert every account the declared rows name, not only the caller's list.
    const deltas = balanceDeltas(planned);
    const accounts = [...new Set<AccountId>([...plan.touchedAccountIds, ...deltas.keys()])];

    const before = await balances(tx, accounts);
    const mark = (await tx.get<{ m: number }>('SELECT COALESCE(MAX(rowid), 0) AS m FROM transactions'))!.m;
    const value = await fn(tx);
    const after = await balances(tx, accounts);

    // INV-01: each balance moved by exactly the declared amounts.
    for (const id of accounts) {
      const failed = assertBalanceIdentity(id, before.get(id)!, deltas.get(id) ?? ZERO_MONEY, after.get(id)!);
      if (failed) throw new InvariantAbort(failed);
    }

    // The write added exactly the declared rows: no transaction row the plan did not name.
    const plannedIds = new Set(planned.map((t) => t.id));
    const added = await tx.all<{ id: string }>('SELECT id FROM transactions WHERE rowid > ? ORDER BY rowid', [mark]);
    const undeclared = added.map((r) => r.id).filter((id) => !plannedIds.has(id));
    if (undeclared.length > 0) throw new InvariantAbort({ invariant: PLAN_MISMATCH, recordIds: undeclared });

    // Read every declared row back: it must exist and equal its declared version.
    const stored: Transaction[] = [];
    for (const row of planned) {
      const found = await txRepo.getById(row.id);
      if (found === null || !sameRow(row, found)) throw new InvariantAbort({ invariant: PLAN_MISMATCH, recordIds: [row.id] });
      stored.push(found);
    }

    // Row invariants over what is stored. The ledger view is each inserted back's parent and sibling backs, read
    // by ID wherever they sit (deduplicated by ID); checkRows lays the stored rows over it. That is every row an
    // inserted row's INV-06 and INV-11 depend on, so no other row is decoded.
    const ledger = new Map<TransactionId, Transaction>();
    for (const row of stored) {
      if (row.backOfId === null) continue;
      const parent = await txRepo.getById(row.backOfId);
      if (parent !== null) ledger.set(parent.id, parent);
      for (const back of await txRepo.listBacksOf(row.backOfId)) ledger.set(back.id, back);
    }
    const rowFailures = checkRows(stored, [...ledger.values()]);
    if (rowFailures.length > 0) throw new InvariantAbort(rowFailures[0]);

    const canonicalVersion = await metaRepository(tx).bumpCanonicalVersion();
    return { value, assertedAccountIds: accounts, canonicalVersion };
  }

  async function logFailure(f: AbortFailure): Promise<void> {
    try {
      await diagnosticsRepository(db).log({
        event: 'invariant_failure',
        rule: f.invariant,
        tableName: f.invariant === 'INV-01' ? 'accounts' : 'transactions',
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

  return {
    run,
    write: (plan, fn) => run(async () => ok({ plan, run: fn })),
  };
}
