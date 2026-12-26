/**
 * Startup checks (engineering doc 14 §8 steps 1-3, §9; doc 05 "run at startup").
 *
 * Runs on every open, in this order:
 *   1. `PRAGMA integrity_check` (the file's structure),
 *   2. `PRAGMA foreign_key_check` (a row that names a missing parent),
 *   3. a type scan for INV-15 (a REAL, text or non-positive amount is reported, never thrown),
 *   4. only if the scan is clean: `checkLedger` over every account and transaction
 *      (INV-01, 06, 10, 11, 12, derived balances), then `checkBalanceCheckLinks` over every balance check:
 *      each agrees with its correction (EX-05).
 * The `group_id` singleton check waits for loans (D-03c). The recovery screen is Phase 8 (doc 14 §9).
 *
 * A failure holds a check name and record IDs only, never an amount, payee or note (doc 20 §3).
 * Each failure is also written to `diagnostics_log` as `startup_check_failure`, one row per record ID.
 */
import { checkBalanceCheckLinks } from '../domain/balanceCheck';
import { checkLedger, type InvariantId } from '../domain/invariants';
import { MoneyIntegrityError } from '../domain/money';
import type { Clock } from '../domain/time';
import { accountRepository } from './repositories/accountRepository';
import { balanceCheckRepository } from './repositories/balanceCheckRepository';
import { diagnosticsRepository } from './repositories/diagnosticsRepository';
import { RowDecodeError } from './repositories/rowDecodeError';
import { transactionRepository } from './repositories/transactionRepository';
import type { SqlDatabase } from './sqlite/sqlDatabase';

export type StartupCheckId = 'integrity_check' | 'foreign_key_check' | 'balance_check_link' | InvariantId;

export interface StartupFailure {
  check: StartupCheckId;
  recordIds: string[];
}

export interface StartupReport {
  /** False only for a blocking failure. A non-blocking one (FLAG_ONLY) is still listed in `failures` and logged. */
  ok: boolean;
  failures: StartupFailure[];
}

/**
 * Checks that flag but do not stop the app opening. `balance_check_link` (EX-05: "a validation task flags
 * divergence"): the correction is what the balances use, so the data is still exact; only the check's record of it
 * disagrees. Blocking would lock the owner out of real data, with no recovery screen until Phase 8 (Group B review).
 */
const FLAG_ONLY: ReadonlySet<StartupCheckId> = new Set<StartupCheckId>(['balance_check_link']);

/** The most record IDs one failure writes to the log, so a badly damaged file cannot flood it. */
const MAX_LOGGED_IDS = 50;

/** Table names in `foreign_key_check` output come from our own schema; this guards the one place they join a query. */
const TABLE_NAME = /^[a-z_]+$/;
/** Rowids per lookup query: far below SQLite's bound-parameter limit. */
const ROWID_CHUNK = 500;

interface ForeignKeyFinding {
  failure: StartupFailure;
  /** The table each violating row lives in, by record ID, so the log names the right table. */
  tableById: Map<string, string>;
}

/**
 * One `foreign_key_check`, then one lookup query per table (not per violation) to turn rowids into IDs.
 * Every table that has a foreign key also has an `id` column (doc 03). A rowid with no ID row
 * (a table without rowids) falls back to the rowid itself, which is still no user data.
 */
async function foreignKeyFinding(db: SqlDatabase): Promise<ForeignKeyFinding | null> {
  const rows = await db.all<{ table: string; rowid: number | null }>('PRAGMA foreign_key_check');
  if (rows.length === 0) return null;
  const rowidsByTable = new Map<string, number[]>();
  const ids: string[] = [];
  const tableById = new Map<string, string>();
  for (const r of rows) {
    if (r.rowid === null || !TABLE_NAME.test(r.table)) {
      ids.push(String(r.rowid));
      continue;
    }
    rowidsByTable.set(r.table, [...(rowidsByTable.get(r.table) ?? []), r.rowid]);
  }
  for (const [table, rowids] of rowidsByTable) {
    for (let i = 0; i < rowids.length; i += ROWID_CHUNK) {
      const chunk = rowids.slice(i, i + ROWID_CHUNK);
      const found = await db.all<{ id: string }>(
        `SELECT id FROM ${table} WHERE rowid IN (${chunk.map(() => '?').join(', ')}) ORDER BY id`,
        chunk,
      );
      for (const f of found) {
        ids.push(f.id);
        tableById.set(f.id, table);
      }
    }
  }
  return { failure: { check: 'foreign_key_check', recordIds: [...new Set(ids)] }, tableById };
}

/** A stored value that cannot become a domain value: a bad amount, or a flag that is not 0 or 1 (`boolFromInt`). */
function isDecodeError(e: unknown): boolean {
  return e instanceof MoneyIntegrityError || e instanceof RowDecodeError;
}

function tableFor(check: StartupCheckId): string | null {
  if (check === 'integrity_check') return null;
  if (check === 'foreign_key_check') return 'transactions'; // only when an ID has no known table
  if (check === 'balance_check_link') return 'balance_checks';
  return check === 'INV-01' ? 'accounts' : 'transactions';
}

async function logFailures(
  db: SqlDatabase,
  clock: Clock,
  failures: readonly StartupFailure[],
  tableById: ReadonlyMap<string, string>,
): Promise<void> {
  const log = diagnosticsRepository(db);
  for (const f of failures) {
    const ids: (string | null)[] = f.recordIds.length === 0 ? [null] : f.recordIds.slice(0, MAX_LOGGED_IDS);
    for (const recordId of ids) {
      try {
        await log.log({
          event: 'startup_check_failure',
          rule: f.check,
          tableName: (recordId === null ? undefined : tableById.get(recordId)) ?? tableFor(f.check),
          recordId,
          loggedAt: clock.nowTimestamp(),
          durationMs: null,
        });
      } catch {
        // The log is best effort: a file too damaged to log into must still report the failure.
      }
    }
  }
}

export async function runStartupChecks(db: SqlDatabase, deps: { clock: Clock }): Promise<StartupReport> {
  const failures: StartupFailure[] = [];
  let tableById: ReadonlyMap<string, string> = new Map();

  // 1. File structure. The result text can name a page or row, so only the fact of a failure is kept.
  const integrity = await db.all<{ integrity_check: string }>('PRAGMA integrity_check');
  if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
    failures.push({ check: 'integrity_check', recordIds: [] });
  }

  // 2. Foreign keys.
  const fk = await foreignKeyFinding(db);
  if (fk !== null) {
    failures.push(fk.failure);
    tableById = fk.tableById;
  }

  // 3. INV-15 at the type level, before any row is read through Money.
  const badAmounts = await db.all<{ id: string }>(
    `SELECT id FROM transactions WHERE typeof(amount_paise) <> 'integer' OR amount_paise <= 0 ORDER BY id`,
  );
  if (badAmounts.length > 0) failures.push({ check: 'INV-15', recordIds: badAmounts.map((r) => r.id) });

  // 4. Row and ledger invariants, only over a clean scan: a bad amount would make a Money operation throw.
  if (badAmounts.length === 0) {
    try {
      const accounts = await accountRepository(db).listAll();
      const transactions = await transactionRepository(db).listAll();
      for (const f of checkLedger(accounts, transactions)) failures.push({ check: f.invariant, recordIds: f.recordIds });
      const unlinked = checkBalanceCheckLinks(
        await balanceCheckRepository(db).listAll(),
        new Map(transactions.map((t) => [t.id, t])),
      );
      if (unlinked.length > 0) failures.push({ check: 'balance_check_link', recordIds: unlinked });
    } catch (e) {
      // Only a known decode error is corruption. Anything else is a bug or an I/O fault: let it surface.
      if (!isDecodeError(e)) throw e;
      failures.push({ check: 'integrity_check', recordIds: [] });
    }
  }

  if (failures.length > 0) await logFailures(db, deps.clock, failures, tableById);
  return { ok: failures.every((f) => FLAG_ONLY.has(f.check)), failures };
}
