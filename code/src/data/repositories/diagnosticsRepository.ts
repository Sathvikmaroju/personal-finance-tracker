import { readableIdOf } from '../../domain/portability/csvRows';
import type { IsoTimestamp } from '../../domain/time';
import { SCHEMA_V1_STATEMENTS } from '../schema/v1';
import type { SqlExecutor } from '../sqlite/sqlDatabase';

/** One local diagnostics entry. Codes and record IDs only: never an amount, payee or note (doc 20 §3). */
export interface DiagnosticEntry {
  loggedAt: IsoTimestamp;
  event: 'invariant_failure' | 'startup_check_failure' | 'timing';
  rule: string;
  tableName: string | null;
  recordId: string | null;
  durationMs: number | null;
}

export interface StoredDiagnostic extends DiagnosticEntry {
  id: number;
}

/** The log keeps this many of its newest rows, and every migration marker (PL8-9). */
export const DIAG_KEEP_ROWS = 500;

export interface DiagnosticsRepository {
  /** A bad field is nulled and a bad rule becomes `diag_rejected`; neither throws. A database failure does. */
  log(e: DiagnosticEntry): Promise<void>;
  /** Deletes all but the newest `keep` rows and the `migration_failed_` rows. Returns the rows deleted. */
  prune(keep?: number): Promise<number>;
  /** Newest first. */
  list(limit: number): Promise<readonly StoredDiagnostic[]>;
  count(): Promise<number>;
}

const RULE_SHAPE = /^[A-Za-z][A-Za-z0-9_.:-]{0,39}$/;
/** The runner's marker: the one rule whose long number is a version, not a possible amount. */
const MIGRATION_MARKER = /^migration_failed_v\d+$/;
const DIGIT_RUN = /\d{4}/;

/** Whether `rule` is shaped like a code: it cannot hold a sentence or a long number (PL8-8). */
export function isSafeRule(rule: string): boolean {
  return RULE_SHAPE.test(rule) && (MIGRATION_MARKER.test(rule) || !DIGIT_RUN.test(rule));
}

const TABLE_NAMES: ReadonlySet<string> = new Set(
  SCHEMA_V1_STATEMENTS.flatMap((statement) => /^CREATE TABLE (\w+)/.exec(statement)?.[1] ?? []),
);

/** A UUID, a system ID, or `'1'`: the single rows of `preferences` and `app_meta`. */
const isSafeRecordId = (id: string): boolean => id === '1' || readableIdOf(id) !== null;

export function diagnosticsRepository(ex: SqlExecutor): DiagnosticsRepository {
  return {
    async log(e) {
      const { durationMs, recordId, tableName } = e;
      await ex.run(
        'INSERT INTO diagnostics_log (logged_at, event, rule, table_name, record_id, duration_ms) VALUES (?, ?, ?, ?, ?, ?)',
        [
          e.loggedAt,
          e.event,
          isSafeRule(e.rule) ? e.rule : 'diag_rejected',
          tableName !== null && TABLE_NAMES.has(tableName) ? tableName : null,
          recordId !== null && isSafeRecordId(recordId) ? recordId : null,
          durationMs !== null && Number.isSafeInteger(durationMs) && durationMs >= 0 ? durationMs : null,
        ],
      );
    },

    async prune(keep = DIAG_KEEP_ROWS) {
      // Newest by `id`, not `logged_at`: the phone's clock can be set back. GLOB, not LIKE: `_` must stay literal.
      // Losing a marker would let a failed migration run again (PL7-15).
      const { changes } = await ex.run(
        'DELETE FROM diagnostics_log WHERE id NOT IN (SELECT id FROM diagnostics_log ORDER BY id DESC LIMIT ?) ' +
          `AND rule NOT GLOB 'migration_failed_*'`,
        [keep],
      );
      return changes;
    },

    async list(limit) {
      return ex.all<StoredDiagnostic>(
        'SELECT id, logged_at AS loggedAt, event, rule, table_name AS tableName, record_id AS recordId, ' +
          'duration_ms AS durationMs FROM diagnostics_log ORDER BY id DESC LIMIT ?',
        [limit],
      );
    },

    async count() {
      return (await ex.get<{ n: number }>('SELECT COUNT(*) AS n FROM diagnostics_log'))!.n;
    },
  };
}
