import type { IsoTimestamp } from '../../domain/time';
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

export interface DiagnosticsRepository {
  log(e: DiagnosticEntry): Promise<void>;
}

export function diagnosticsRepository(ex: SqlExecutor): DiagnosticsRepository {
  return {
    async log(e) {
      await ex.run(
        'INSERT INTO diagnostics_log (logged_at, event, rule, table_name, record_id, duration_ms) VALUES (?, ?, ?, ?, ?, ?)',
        [e.loggedAt, e.event, e.rule, e.tableName, e.recordId, e.durationMs],
      );
    },
  };
}
