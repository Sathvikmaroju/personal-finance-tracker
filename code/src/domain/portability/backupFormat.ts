/**
 * The backup file (PL7-3): a JSON header line and a JSON payload line. The header holds the SHA-256 of the payload line,
 * so a changed or half-written file is refused (PL7-6). The file is untrusted: it is read with `JSON.parse` only, and its
 * table and column names are only compared with the spec the caller passes.
 */
import { SYSTEM_IDS } from '../entities';
import { BACKUP_MESSAGES, type DomainError } from '../errors';
import { err, ok, type Result } from '../result';
import { isValidTimestamp } from '../time';
import type { BackupHeader, Hasher, Snapshot, TableRows, TableSpec } from './types';

export type BackupRefusal =
  | 'backup_not_ours'
  | 'backup_newer'
  | 'backup_corrupt'
  | 'backup_unknown_table'
  | 'backup_counts'
  | 'backup_has_loans';

/** The `format` value of every backup header (PL7-3). */
export const BACKUP_FORMAT: BackupHeader['format'] = 'personal-finance-tracker-backup';
const APP_VERSION_RE = /^[0-9A-Za-z.+-]{1,32}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
/** PL7-4: a backup without all four system rows is refused. Their fixed fields are checked when the rows are loaded. */
const SYSTEM_ROWS = [
  ['accounts', SYSTEM_IDS.startingBalance],
  ['accounts', SYSTEM_IDS.outside],
  ['categories', SYSTEM_IDS.interest],
  ['categories', SYSTEM_IDS.notRecorded],
] as const;

interface RawTable {
  columns: readonly string[];
  rows: readonly (readonly unknown[])[];
}

function refuse(rule: BackupRefusal): { ok: false; error: DomainError } {
  return err<DomainError>({ type: 'ConstraintViolation', rule, message: BACKUP_MESSAGES[rule] });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
/** What a backup cell may hold: text, a safe integer or NULL. */
export const isCell = (v: unknown): v is string | number | null =>
  v === null || typeof v === 'string' || Number.isSafeInteger(v);
const isCounts = (v: unknown): v is Record<string, number> => isRecord(v) && Object.values(v).every(isCount);

export async function encodeBackup(
  meta: Omit<BackupHeader, 'checksum' | 'counts'>,
  snapshot: Snapshot,
  hasher: Hasher,
): Promise<string> {
  const payload = JSON.stringify({ tables: snapshot });
  const header = JSON.stringify({
    format: meta.format,
    format_version: meta.formatVersion,
    schema_version: meta.schemaVersion,
    app_version: meta.appVersion,
    created_at: meta.createdAt,
    counts: Object.fromEntries(Object.entries(snapshot).map(([name, table]) => [name, table.rows.length])),
    checksum: await hasher.sha256Hex(payload),
  });
  return `${header}\n${payload}`;
}

/** Reads line 1 only, so it says nothing about whether the payload is whole. */
export function decodeHeader(text: string): Result<BackupHeader> {
  const end = text.indexOf('\n');
  const line = parseJson(end < 0 ? text : text.slice(0, end));
  if (!isRecord(line) || line.format !== BACKUP_FORMAT) return refuse('backup_not_ours');
  const { format_version, schema_version, app_version, created_at, counts, checksum } = line;
  if (isCount(format_version) && format_version > 1) return refuse('backup_newer');
  if (
    format_version !== 1 ||
    !isCount(schema_version) ||
    schema_version < 1 ||
    typeof app_version !== 'string' ||
    !APP_VERSION_RE.test(app_version) ||
    typeof created_at !== 'string' ||
    !isValidTimestamp(created_at) ||
    !isCounts(counts) ||
    typeof checksum !== 'string' ||
    !SHA256_RE.test(checksum)
  ) {
    return refuse('backup_corrupt');
  }
  return ok({
    format: BACKUP_FORMAT,
    formatVersion: 1,
    schemaVersion: schema_version,
    appVersion: app_version,
    createdAt: created_at,
    counts,
    checksum,
  });
}

/** The payload's tables as name and content pairs, or null when the payload does not have the expected shape. */
function readTables(payload: unknown): [string, RawTable][] | null {
  if (!isRecord(payload) || !isRecord(payload.tables)) return null;
  const tables: [string, RawTable][] = [];
  for (const [name, table] of Object.entries(payload.tables)) {
    if (!isRecord(table)) return null;
    const { columns, rows } = table;
    if (!Array.isArray(columns) || !columns.every((c) => typeof c === 'string')) return null;
    if (!Array.isArray(rows) || !rows.every((r) => Array.isArray(r))) return null;
    tables.push([name, { columns, rows }]);
  }
  return tables;
}

/** The values of one column, or nothing when the table or the column is absent. */
function columnValues(snapshot: Snapshot, table: string, column: string): (string | number | null)[] {
  const found = snapshot[table];
  const at = found ? found.columns.indexOf(column) : -1;
  return found && at >= 0 ? found.rows.map((row) => row[at] ?? null) : [];
}

export async function decodeBackup(
  text: string,
  current: number,
  specFor: (version: number) => readonly TableSpec[] | null,
  hasher: Hasher,
): Promise<Result<{ header: BackupHeader; snapshot: Snapshot }>> {
  const header = decodeHeader(text);
  if (!header.ok) return header;
  const { schemaVersion, checksum, counts } = header.value;
  if (schemaVersion > current) return refuse('backup_newer');

  const end = text.indexOf('\n');
  if (end < 0) return refuse('backup_corrupt');
  const payload = text.slice(end + 1);
  if ((await hasher.sha256Hex(payload)) !== checksum) return refuse('backup_corrupt');

  const tables = readTables(parseJson(payload));
  const spec = specFor(schemaVersion);
  if (tables === null || spec === null) return refuse('backup_corrupt');
  for (const [name, table] of tables) {
    const known = spec.find((s) => s.name === name);
    if (!known || !table.columns.every((c) => known.columns.includes(c))) return refuse('backup_unknown_table');
  }
  // A whole file holds every table and column of its version once. A missing one would restore as empty or as a default.
  if (tables.length !== spec.length) return refuse('backup_corrupt');
  for (const [name, table] of tables) {
    const width = spec.find((s) => s.name === name)!.columns.length;
    const whole = table.columns.length === width && new Set(table.columns).size === width;
    if (!whole || !table.rows.every((r) => r.length === width && r.every(isCell))) return refuse('backup_corrupt');
  }

  if (Object.keys(counts).length !== tables.length || tables.some(([name, t]) => counts[name] !== t.rows.length)) {
    return refuse('backup_counts');
  }
  // Every value passed `isCell` above.
  const snapshot: Snapshot = Object.fromEntries(tables as [string, TableRows][]);
  if (!SYSTEM_ROWS.every(([table, id]) => columnValues(snapshot, table, 'id').includes(id))) return refuse('backup_corrupt');
  if (columnValues(snapshot, 'accounts', 'subtype').includes('loan')) return refuse('backup_has_loans');

  return ok({ header: header.value, snapshot });
}
