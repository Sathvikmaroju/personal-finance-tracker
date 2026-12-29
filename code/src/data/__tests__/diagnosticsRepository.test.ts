/** @jest-environment node */
// Phase 8 Task 3: the diagnostics guard (PL8-8) and retention (PL8-9, keeping the PL7-15 marker).
import { seededIdGenerator } from '../../testfixtures/ids';
import { initializeDatabase } from '../bootstrap';
import {
  DIAG_KEEP_ROWS,
  diagnosticsRepository,
  isSafeRule,
  type DiagnosticEntry,
} from '../repositories/diagnosticsRepository';
import { openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../sqlite/sqlDatabase';

const AT = '2026-08-16T12:00:00+05:30';
const UUID = '3f2b8c1a-9d4e-4f6a-8b2c-1a2b3c4d5e6f';
const clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };

let db: SqlDatabase;
beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  const booted = await initializeDatabase(db, { clock, newId: seededIdGenerator('diagnostics') });
  if (!booted.ok) throw new Error(booted.error.rule);
});
afterEach(() => db.close());

const entry = (over: Partial<DiagnosticEntry> = {}): DiagnosticEntry => ({
  loggedAt: AT,
  event: 'invariant_failure',
  rule: 'INV-01',
  tableName: 'accounts',
  recordId: UUID,
  durationMs: null,
  ...over,
});

const log = (over: Partial<DiagnosticEntry> = {}) => diagnosticsRepository(db).log(entry(over));

const stored = () =>
  db.all<{ rule: string; table_name: string | null; record_id: string | null; duration_ms: number | null }>(
    'SELECT rule, table_name, record_id, duration_ms FROM diagnostics_log ORDER BY id',
  );

// Every `rule` the five writers can produce today (task log P8-T03), cut at 40 characters where the writer cuts it.
const WRITER_RULES = [
  // startupChecks.ts, backupService.ts and writer.ts (bulk): the check codes
  'integrity_check',
  'foreign_key_check',
  'balance_check_link',
  'INV-01',
  'INV-06',
  'INV-08',
  'INV-10',
  'INV-11',
  'INV-12',
  'INV-15',
  // writer.ts and portability/bulkWrite.ts
  'plan_mismatch',
  'app_meta_missing',
  'staging_schema_version',
  'preferences_missing',
  'portable_dump_mismatch',
  // migrations/runner.ts
  'migration_failed_v2',
  'migration_failed_v1234',
  // Three digits are still a code; four are not (the rejected 'x_1234' below)
  'x_123',
  // writer.ts, the erase scrub row
  'erase_scrub_failed:busy',
  'erase_scrub_failed:Error',
  'erase_scrub_failed:ERR_INTERNAL_SQLITE_ERROR'.slice(0, 40),
  // createServices.ts
  'staging_remove_failed:Error',
  'staging_remove_failed:ERR_UNABLE_TO_DELETE'.slice(0, 40),
  'safety_prune_failed:unknown',
  'safety_prune_failed:ERR_INTERNAL_SQLITE_ERROR'.slice(0, 40),
];

const SCHEMA_TABLES = [
  'accounts',
  'categories',
  'payees',
  'commitments',
  'transactions',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
  'preferences',
  'app_meta',
  'monthly_rollups',
  'diagnostics_log',
];

describe('the guard (PL8-8)', () => {
  test.each(WRITER_RULES)('keeps the writer rule %s', async (rule) => {
    expect(isSafeRule(rule)).toBe(true);
    await log({ rule });
    expect((await stored()).map((r) => r.rule)).toEqual([rule]);
  });

  test.each([
    'note:Rent 45000',
    'payee Swiggy',
    'a'.repeat(41),
    'amount_1234567',
    'amountv1234567',
    // The version exception is for the migration marker alone.
    'amount_v1234567',
    'x_migration_failed_v1234',
    'x_1234',
    'migration_failed_v2_45000',
    '45000',
    '',
    'INV-01\n',
  ])('replaces the rule %j by diag_rejected and keeps the other fields', async (rule) => {
    expect(isSafeRule(rule)).toBe(false);
    await log({ rule });
    expect(await stored()).toEqual([{ rule: 'diag_rejected', table_name: 'accounts', record_id: UUID, duration_ms: null }]);
  });

  test.each([null, UUID, UUID.toUpperCase(), 'starting_balance', 'outside', 'interest', 'not_recorded', '1'])(
    'keeps the record ID %j',
    async (recordId) => {
      await log({ recordId });
      expect((await stored()).map((r) => r.record_id)).toEqual([recordId]);
    },
  );

  test.each(['Swiggy', '17', 'null', '45000', `${UUID} rent`, ''])(
    'nulls the record ID %j and keeps the other fields',
    async (recordId) => {
      await log({ recordId });
      expect(await stored()).toEqual([{ rule: 'INV-01', table_name: 'accounts', record_id: null, duration_ms: null }]);
    },
  );

  test.each([null, ...SCHEMA_TABLES])('keeps the table name %j', async (tableName) => {
    await log({ tableName });
    expect((await stored()).map((r) => r.table_name)).toEqual([tableName]);
  });

  test.each(['notes about rent', 'notes', 'a'.repeat(41), ''])(
    'nulls the table name %j and keeps the other fields',
    async (tableName) => {
      await log({ tableName });
      expect(await stored()).toEqual([{ rule: 'INV-01', table_name: null, record_id: UUID, duration_ms: null }]);
    },
  );

  test.each([-1, 1.5, Number.NaN])('nulls the duration %p, so a bad one never throws', async (durationMs) => {
    await log({ event: 'timing', durationMs });
    expect(await stored()).toEqual([{ rule: 'INV-01', table_name: 'accounts', record_id: UUID, duration_ms: null }]);
  });

  test('a row with every field bad is still written', async () => {
    await log({ rule: 'payee Swiggy', tableName: 'notes about rent', recordId: 'Swiggy', durationMs: -5 });
    expect(await stored()).toEqual([{ rule: 'diag_rejected', table_name: null, record_id: null, duration_ms: null }]);
  });
});

describe('retention and reads (PL8-9)', () => {
  const rules = async () => (await stored()).map((r) => r.rule);

  test('keeps the newest rows and every migration marker, however old', async () => {
    const repo = diagnosticsRepository(db);
    await log({ rule: 'migration_failed_v2' });
    await log({ rule: 'migration_failed_v2' });
    for (let i = 0; i < 10; i += 1) await log({ rule: `r${i}` });

    expect(await repo.prune(3)).toBe(7);

    expect(await rules()).toEqual(['migration_failed_v2', 'migration_failed_v2', 'r7', 'r8', 'r9']);
    expect(await repo.count()).toBe(5);
    expect(await repo.prune(3)).toBe(0);
  });

  test('even keep 0 keeps a marker, and only a true marker', async () => {
    await log({ rule: 'migration_failed_v3' });
    // `_` is a wildcard in LIKE and LIKE ignores case: neither lookalike is a marker.
    await log({ rule: 'migrationXfailedXv3' });
    await log({ rule: 'MIGRATION_FAILED_V3' });

    expect(await diagnosticsRepository(db).prune(0)).toBe(2);
    expect(await rules()).toEqual(['migration_failed_v3']);
  });

  test(`keeps the newest ${DIAG_KEEP_ROWS} rows by default`, async () => {
    expect(DIAG_KEEP_ROWS).toBe(500);
    for (let i = 0; i < 502; i += 1) await log({ rule: `r${i % 100}` });

    expect(await diagnosticsRepository(db).prune()).toBe(2);
    expect(await diagnosticsRepository(db).count()).toBe(500);
    expect((await rules())[0]).toBe('r2');
  });

  test('list returns the newest rows first, by the order they were written', async () => {
    const repo = diagnosticsRepository(db);
    await log({ rule: 'first' });
    // A clock set back does not reorder the log.
    await log({ rule: 'second', loggedAt: '2026-08-15T12:00:00+05:30' });
    await log({ rule: 'third', event: 'timing', tableName: null, recordId: null, durationMs: 42, loggedAt: '2026-08-14T12:00:00+05:30' });

    expect(await repo.list(2)).toEqual([
      { id: 3, loggedAt: '2026-08-14T12:00:00+05:30', event: 'timing', rule: 'third', tableName: null, recordId: null, durationMs: 42 },
      { id: 2, loggedAt: '2026-08-15T12:00:00+05:30', event: 'invariant_failure', rule: 'second', tableName: 'accounts', recordId: UUID, durationMs: null },
    ]);
    expect(await repo.count()).toBe(3);
  });
});
