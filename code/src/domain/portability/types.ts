/**
 * Contracts for data portability (Phase 7 Task 1): CSV files, the import preview, the backup header and table snapshots.
 * Types only.
 */
import type { IsoTimestamp } from '../time';

export type CsvRecord = readonly string[];

export interface CsvFile {
  header: Readonly<Record<string, string>> | null;
  columns: readonly string[];
  records: readonly CsvRecord[];
  /** The row number a spreadsheet shows for the first record (PL7-10). */
  firstDataRow: number;
}

export type ImportReason =
  | 'unknown_account'
  | 'unknown_category'
  | 'unknown_parent'
  | 'parent_invalid'
  | 'loan_row'
  | 'card_without_due_day'
  | 'name_clash'
  | 'partial_group'
  | 'over_refund'
  | 'invalid_kind'
  | 'invalid_amount'
  | 'amount_too_large'
  | 'future_date'
  | 'invalid_date'
  | 'invalid_time'
  | 'invalid_id'
  | 'invalid_shape'
  | 'archived_not_zero'
  | 'invalid_text'
  | 'duplicate_in_file';

export type ImportWarning =
  | 'no_header'
  | 'unknown_column'
  | 'payee_cleared'
  | 'bill_cleared'
  | 'payee_name_clash'
  | 'formula_text';

export type CsvSheet = 'transactions' | 'accounts' | 'categories' | 'payees' | 'commitments';

export interface ImportIssue {
  file: CsvSheet;
  row: number;
  id: string | null;
  reason: ImportReason;
}

export interface ImportNote {
  file: CsvSheet;
  row: number;
  warning: ImportWarning;
}

export interface ImportPreview {
  token: string;
  read: number;
  added: number;
  skipped: number;
  invalid: readonly ImportIssue[];
  warnings: readonly ImportNote[];
  digest: string;
}

export interface BackupHeader {
  format: 'personal-finance-tracker-backup';
  formatVersion: 1;
  schemaVersion: number;
  appVersion: string;
  createdAt: IsoTimestamp;
  counts: Readonly<Record<string, number>>;
  checksum: string;
}

/** One table's rows, in rowid order (PL7-17). */
export interface TableRows {
  columns: readonly string[];
  rows: readonly (readonly (string | number | null)[])[];
}

export type Snapshot = Readonly<Record<string, TableRows>>;

export interface TableSpec {
  name: string;
  columns: readonly string[];
}

/** Here and not in application/, because domain codecs take it (PL7-2). */
export interface Hasher {
  sha256Hex(text: string): Promise<string>;
}
