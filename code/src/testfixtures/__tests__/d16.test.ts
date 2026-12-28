/** @jest-environment node */
/// <reference types="node" />
/**
 * D-16 corpus self-check. `manifest.json` is written by hand; this test holds the files to it. To rewrite the CSV
 * files after a D-02 or format change, run with the environment variable D16_WRITE=1, then read the diff.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseCsv } from '../../domain/portability/csv';
import {
  parseAccountRecord,
  parseCategoryRecord,
  parseCommitmentRecord,
  parsePayeeRecord,
  parseTransactionRecord,
  sheetOf,
} from '../../domain/portability/csvRows';
import type { CsvFile, CsvSheet, ImportReason, ImportWarning } from '../../domain/portability/types';
import { SCHEMA_VERSION } from '../../data/schema/v1';
import { buildD02 } from '../d02';
import { buildD16 } from '../d16/makeD16';

jest.setTimeout(120000);

const DIR = path.join(__dirname, '..', 'd16');

interface Counts {
  read: number;
  added: number;
  skipped: number;
}
interface Change {
  op: 'insert' | 'modify' | 'move' | 'removeHeader' | 'pad';
  row?: number;
  from?: number;
}
interface Defect {
  file: string;
  changes: Change[];
  refused: string | null;
  intoEmpty: Counts | null;
  intoD02: Counts | null;
  issues: { file: CsvSheet; row: number; id: string | null; reason: ImportReason }[];
  warnings: { file: CsvSheet; row: number | null; warning: ImportWarning }[];
}
interface Manifest {
  cleanRows: number;
  references: Record<Exclude<CsvSheet, 'transactions'>, number>;
  defects: Defect[];
}

const manifest = (): Manifest => JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as Manifest;
const read = (name: string): string => fs.readFileSync(path.join(DIR, name), 'utf8');
/** No D-02 cell holds a line break, so one line is one spreadsheet row. */
const lines = (text: string): string[] => text.split('\r\n').slice(0, -1);

const parsed = (name: string): CsvFile => {
  const result = parseCsv(read(name));
  if (!result.ok) throw new Error(`${name} does not parse`);
  return result.value;
};

/** The reasons one row shows by itself; every other reason needs the other rows or the database. */
const ROW_REASONS: readonly ImportReason[] = ['invalid_kind', 'invalid_amount', 'invalid_shape', 'invalid_text'];

const SHEET_PARSERS = {
  accounts: parseAccountRecord,
  categories: parseCategoryRecord,
  payees: parsePayeeRecord,
  commitments: parseCommitmentRecord,
} as const;

let built: Record<string, string>;
beforeAll(async () => {
  built = await buildD16();
  if (process.env.D16_WRITE === '1') {
    for (const [name, text] of Object.entries(built)) {
      fs.mkdirSync(path.dirname(path.join(DIR, name)), { recursive: true });
      fs.writeFileSync(path.join(DIR, name), text, 'utf8');
    }
  }
});

test('regenerating gives the same bytes as the committed files', () => {
  for (const [name, text] of Object.entries(built)) {
    expect([name, fs.readFileSync(path.join(DIR, name)).equals(Buffer.from(text, 'utf8'))]).toEqual([name, true]);
  }
});

test('the manifest, the generator and the folder name the same files', () => {
  const defects = manifest().defects.map((d) => d.file);
  const clean = ['transactions', 'accounts', 'categories', 'payees', 'commitments'].map((s) => `clean/${s}.csv`);
  expect(Object.keys(built).sort()).toEqual([...clean, ...defects].sort());
  expect(fs.readdirSync(DIR).filter((n) => n.endsWith('.csv')).sort()).toEqual([...defects].sort());
  expect(defects).toHaveLength(20);
});

test('git keeps the bytes of the CSV files', () => {
  expect(read('.gitattributes')).toContain('*.csv -text');
});

test('the clean export is November 2025 of D-02 with whole reference sheets, and every row parses', () => {
  const m = manifest();
  const spec = buildD02();
  expect(m.cleanRows).toBe(spec.transactions.filter((t) => t.date.startsWith('2025-11')).length);
  expect(m.references.accounts).toBe(spec.accounts.length);
  expect(m.references.payees).toBe(new Set(spec.transactions.flatMap((t) => t.payee ?? [])).size);

  const tx = parsed('clean/transactions.csv');
  expect(sheetOf(tx.columns)).toBe('transactions');
  expect(tx.records).toHaveLength(m.cleanRows);
  expect(tx.records.map((rec, i) => parseTransactionRecord(rec, tx.columns, i + 3)).filter((p) => 'issue' in p)).toEqual([]);
  for (const sheet of ['accounts', 'categories', 'payees', 'commitments'] as const) {
    const file = parsed(`clean/${sheet}.csv`);
    expect(sheetOf(file.columns)).toBe(sheet);
    expect(file.records).toHaveLength(m.references[sheet]);
    expect(file.records.map((rec, i) => SHEET_PARSERS[sheet](rec, file.columns, i + 3)).filter((p) => 'issue' in p)).toEqual([]);
  }
});

test('every file differs from the clean export in exactly the rows the manifest names', () => {
  const clean = lines(read('clean/transactions.csv'));
  for (const d of manifest().defects) {
    const file = lines(read(d.file));
    let restored = [...file];
    if (d.changes[0]!.op === 'pad') {
      // 25 cells on every line: the header line has 8 of its own, the others 23.
      expect([d.file, file]).toEqual([d.file, clean.map((l, i) => l + ','.repeat(i === 0 ? 17 : 2))]);
      continue;
    }
    if (d.changes[0]!.op === 'removeHeader') {
      // The byte order mark stays at the start of the file, now in front of the column row.
      restored = [clean[0]!, restored[0]!.replace('\uFEFF', ''), ...restored.slice(1)];
    }
    // Highest row first, so that the lower row numbers still hold.
    for (const change of [...d.changes].sort((a, b) => b.row! - a.row!)) {
      const at = change.row! - 1;
      if (change.op === 'insert') restored.splice(at, 1);
      if (change.op === 'move') restored.splice(change.from! - 1, 0, ...restored.splice(at, 1));
      if (change.op === 'modify') {
        expect([d.file, change.row, restored[at] === clean[at]]).toEqual([d.file, change.row, false]);
        restored[at] = clean[at]!;
      }
    }
    expect([d.file, restored]).toEqual([d.file, clean]);
    expect([d.file, read(d.file) === read('clean/transactions.csv')]).toEqual([d.file, false]);
  }
});

test('the partial group file holds one row with a group_id and no partner', () => {
  const file = parsed('03-partial-group.csv');
  const groups = file.records.flatMap((rec) => rec[file.columns.indexOf('group_id')] || []);
  expect(groups).toHaveLength(1);
});

test('the upper-case boolean file holds both TRUE and FALSE', () => {
  const file = parsed('17-uppercase-booleans.csv');
  const flags = ['essential', 'repeating', 'exclude_from_typical'].map((c) => file.columns.indexOf(c));
  const cells = new Set(file.records.flatMap((rec) => flags.map((at) => rec[at])));
  expect(cells).toContain('TRUE');
  expect(cells).toContain('FALSE');
});

test('each expected issue is on the row that holds its ID, and only those rows are refused on their own', () => {
  for (const d of manifest().defects) {
    const file = parsed(d.file);
    const outcomes = file.records.map((rec, i) => parseTransactionRecord(rec, file.columns, file.firstDataRow + i));
    for (const issue of d.issues) {
      const rec = file.records[issue.row - file.firstDataRow]!;
      expect([d.file, issue.row, rec[0] || null]).toEqual([d.file, issue.row, issue.id]);
    }
    expect([d.file, outcomes.flatMap((p) => ('issue' in p ? [[p.row, p.issue]] : []))]).toEqual([
      d.file,
      d.issues.filter((i) => ROW_REASONS.includes(i.reason)).map((i) => [i.row, i.reason]),
    ]);
    const formula = outcomes.flatMap((p) => ('value' in p && p.formulaText ? [p.row] : []));
    expect([d.file, formula]).toEqual([d.file, d.warnings.filter((w) => w.warning === 'formula_text').map((w) => w.row)]);
  }
});

test('the hand-written counts add up to the rows of each file', () => {
  for (const d of manifest().defects) {
    if (d.refused !== null) {
      expect([d.file, d.intoEmpty, d.intoD02, d.issues, d.warnings]).toEqual([d.file, null, null, [], []]);
      continue;
    }
    const rows = parsed(d.file).records.length;
    for (const counts of [d.intoEmpty!, d.intoD02!]) {
      expect([d.file, counts.read, counts.added + counts.skipped + d.issues.length]).toEqual([d.file, rows, rows]);
    }
    expect([d.file, d.intoEmpty!.skipped]).toEqual([d.file, 0]);
  }
});

test('the newer file names one schema version above this build, and the headerless file has no header', () => {
  expect(parsed('10-newer-schema.csv').header?.schema_version).toBe(String(SCHEMA_VERSION + 1));
  expect(parsed('clean/transactions.csv').header?.schema_version).toBe(String(SCHEMA_VERSION));
  expect(parsed('09-missing-header.csv').header).toBeNull();
});
