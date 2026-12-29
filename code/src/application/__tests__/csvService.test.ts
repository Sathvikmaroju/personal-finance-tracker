/** @jest-environment node */
/// <reference types="node" />
/**
 * CSV export, validate and import (Phase 7 Task 17; PL7-7 to PL7-13, BD-75, D-C5, D-C10; T-73, T-74). Oracles are
 * plain SQL reads of the database, the files on disk and the list service, never the service under test.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeDatabase } from '../../data/bootstrap';
import { canonicalDump } from '../../data/dump';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { checkDatabase, isBlocking } from '../../data/startupChecks';
import { createWriter } from '../../data/writer';
import { MAX_BALANCE_PAISE } from '../../domain/amountBounds';
import { SYSTEM_IDS, type CategoryId, type CommitmentId, type Transaction } from '../../domain/entities';
import { ERROR_MESSAGES } from '../../domain/errors';
import { paise } from '../../domain/money';
import { parseCsv, writeCsv } from '../../domain/portability/csv';
import {
  COMMITMENT_COLUMNS,
  commitmentRecord,
  TRANSACTION_COLUMNS,
  transactionRecord,
} from '../../domain/portability/csvRows';
import type { CsvFile, ImportPreview } from '../../domain/portability/types';
import type { Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import { buildD02Bills } from '../../testfixtures/d02bills';
import { buildD06 } from '../../testfixtures/d06';
import type { DatasetSpec } from '../../testfixtures/dataset';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { createNodeFilePort, type NodeFilePortOptions } from '../../testfixtures/nodeFilePort';
import { MAX_BACKUP_BYTES } from '../backupService';
import { createServices, type AppServices } from '../createServices';
import { createCsvService, type CsvPauseStep, type CsvService, type ExportScope } from '../csvService';
import type { FileRef, FolderRef } from '../files/filePort';
import { createRevisionTracker, observingWriter } from '../revisionTracker';
import type { TransactionFilter } from '../transactionQueryService';

jest.setTimeout(180000);

const SHEETS = ['transactions', 'accounts', 'categories', 'payees', 'commitments'] as const;
const NO_NAMES = { accounts: new Map(), categories: new Map(), payees: new Map() };
const AT = ANCHOR_TIMESTAMP;

let root = '';
const opened: SqlDatabase[] = [];
let folders = 0;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'pf-csv-service-'));
});

afterAll(async () => {
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(root, { recursive: true, force: true });
});

const keep = <T extends SqlDatabase>(db: T): T => {
  opened.push(db);
  return db;
};

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`failed with rule "${r.error.rule}"`);
  return r.value;
}

const rule = (r: Result<unknown>): string | null => (r.ok ? null : r.error.rule);

function newFolder(): FolderRef {
  const uri = join(root, `folder-${++folders}`);
  mkdirSync(uri);
  return { uri };
}

interface Rig {
  db: SqlDatabase;
  services: AppServices;
  csv: CsvService;
  clock: ReturnType<typeof testClock>;
}

function csvFor(
  db: SqlDatabase,
  services: AppServices,
  opts: {
    pause?: (step: CsvPauseStep) => Promise<void>;
    port?: Partial<NodeFilePortOptions>;
    writer?: ReturnType<typeof createWriter>;
    seed?: string;
  } = {},
): CsvService {
  const clock = testClock(AT);
  return createCsvService({
    db,
    writer: opts.writer ?? createWriter(db, { clock }),
    undo: services.undo,
    filePort: createNodeFilePort({ root, ...opts.port }),
    clock,
    newId: seededIdGenerator(opts.seed ?? 'csv-service'),
    pause: opts.pause,
  });
}

/** A new install; `seedDefaults: false` is the literal empty database of doc 16 (PL7-27). */
async function fresh(seedDefaults = false): Promise<Rig> {
  const db = keep(openNodeSqliteDatabase(':memory:'));
  const clock = testClock(AT);
  const newId = seededIdGenerator(`csv-fresh-${opened.length}`);
  const booted = await initializeDatabase(db, { clock, newId, seedDefaults });
  expect(booted.ok).toBe(true);
  const services = unwrap(await createServices({ db, clock, newId }));
  return { db, services, csv: csvFor(db, services), clock };
}

async function dataset(build: () => DatasetSpec): Promise<LoadedDataset & { csv: CsvService }> {
  const loaded = await loadDataset(build());
  keep(loaded.db);
  return { ...loaded, csv: csvFor(loaded.db, loaded.services) };
}

async function exportAll(csv: CsvService, scope: ExportScope = { kind: 'all' }) {
  const out = unwrap(await csv.exportCsv(scope, newFolder()));
  const text = Object.fromEntries(
    SHEETS.map((sheet) => {
      const file = out.files.find((f) => f.name.endsWith(`-${sheet}.csv`))!;
      return [sheet, readFileSync(file.uri, 'utf8')];
    }),
  ) as Record<(typeof SHEETS)[number], string>;
  return { ...out, text };
}

const parsed = (text: string): CsvFile => unwrap(parseCsv(text));
const column = (file: CsvFile, name: string): string[] => file.records.map((r) => r[file.columns.indexOf(name)]!);
const withoutExportedAt = (text: string): string => text.replace(/exported_at=[^,\r]*/, 'exported_at=');

/** A file written under the test folder, as a picked file. */
function userFile(name: string, text: string): FileRef {
  const uri = join(newFolder().uri, name);
  writeFileSync(uri, text);
  return { uri, name };
}

const header = { schema_version: '1' };
const txFile = (...rows: Transaction[]): FileRef =>
  userFile('t.csv', writeCsv(header, TRANSACTION_COLUMNS, rows.map((t) => transactionRecord(t, NO_NAMES))));

let nextRow = 0;
const rowId = (): string => `c5700000-0000-4000-8000-${String(++nextRow).padStart(12, '0')}`;

const out = (from: string, categoryId: string, over: Partial<Transaction> = {}): Transaction => ({
  id: rowId(),
  kind: 'out',
  amount: paise(25000),
  date: '2026-08-02',
  time: null,
  fromAccountId: from,
  toAccountId: null,
  categoryId,
  payeeId: null,
  note: null,
  essential: true,
  repeating: false,
  backOfId: null,
  commitmentId: null,
  groupId: null,
  outsideLabel: null,
  excludeFromTypical: false,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const version = async (db: SqlDatabase): Promise<number> =>
  (await db.get<{ v: number }>('SELECT canonical_version AS v FROM app_meta WHERE id = 1'))!.v;
const txCount = async (db: SqlDatabase): Promise<number> =>
  (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions'))!.n;
/** Everything a write could change: every canonical row, `canonical_version` included. */
const snapshot = (db: SqlDatabase): Promise<string> => canonicalDump(db);

const preview = async (csv: CsvService, ...files: FileRef[]): Promise<ImportPreview> => unwrap(await csv.validate(files));

/** A fresh install with one bank account and the ID of a spending category. */
async function home(): Promise<Rig & { bank: string; cash: string; food: CategoryId }> {
  const rig = await fresh(true);
  const bank = unwrap(await rig.services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(1000000) }));
  const cash = unwrap(await rig.services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
  const food = (await rig.services.categories.list()).find((c) => c.name === 'Food & Groceries')!.id;
  return { ...rig, bank, cash, food };
}

const spend = (rig: Rig & { bank: string; food: CategoryId }, date: string, amount: number, payeeName?: string) =>
  rig.services.transactions.record({
    chip: 'Spent',
    amount: paise(amount),
    date,
    accountId: rig.bank,
    categoryId: rig.food,
    ...(payeeName === undefined ? {} : { payeeName }),
  });

describe('round trips', () => {
  it.each([
    ['D-02', buildD02],
    ['D-02 with bills', buildD02Bills],
    ['D-06', buildD06],
  ] as const)('T-73: %s exports, imports into an empty database and exports the same bytes', async (_name, build) => {
    const source = await dataset(build);
    const first = await exportAll(source.csv);
    const target = await fresh();

    const shown = await preview(target.csv, ...first.files);
    const rows = SHEETS.reduce((n, sheet) => n + parsed(first.text[sheet]).records.length, 0);
    expect(shown).toMatchObject({ read: rows, added: rows, skipped: 0, invalid: [], warnings: [] });
    expect(unwrap(await target.csv.importCsv(shown.token))).toEqual({ read: rows, added: rows, skipped: 0 });

    const second = await exportAll(target.csv);
    expect(second.rows).toBe(first.rows);
    expect(first.rows).toBe(await txCount(source.db));
    // The imported data opens: no startup check would send it to recovery.
    expect((await checkDatabase(target.db, { integrity: true })).filter((f) => isBlocking(f.check))).toEqual([]);
    for (const sheet of SHEETS) expect(withoutExportedAt(second.text[sheet])).toBe(withoutExportedAt(first.text[sheet]));
  });
});

describe('export', () => {
  let d02: LoadedDataset & { csv: CsvService };
  beforeAll(async () => {
    d02 = await dataset(buildD02);
  });

  it('writes five files with one stamp, the header of the scope and every transaction, start rows too', async () => {
    const all = await exportAll(d02.csv);

    expect(all.files.map((f) => f.name)).toEqual(SHEETS.map((s) => `pf-export-2026-08-16-1200-${s}.csv`));
    expect(all.text.transactions.split('\r\n')[0]).toBe(
      `\uFEFF# personal-finance-tracker,schema_version=1,app_version=1.0.0,exported_at=${AT},scope=all,rows=${all.rows}`,
    );
    expect(all.rows).toBe(await txCount(d02.db));
    expect(column(parsed(all.text.transactions), 'kind')).toContain('start');
    // System rows are in every install, so no reference sheet holds them.
    expect(column(parsed(all.text.accounts), 'is_system')).not.toContain('true');
    expect(column(parsed(all.text.categories), 'is_system')).not.toContain('true');
    const payees = await d02.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM payees');
    expect(parsed(all.text.payees).records).toHaveLength(payees!.n);
  });

  it('writes a period with its dates in the header and only its transactions', async () => {
    const period = await exportAll(d02.csv, { kind: 'period', from: '2025-11-01', to: '2025-11-30' });
    const all = await exportAll(d02.csv);
    const file = parsed(period.text.transactions);
    const count = await d02.db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE date >= '2025-11-01' AND date <= '2025-11-30'`,
    );

    expect(file.header).toMatchObject({ scope: 'period', from: '2025-11-01', to: '2025-11-30', rows: String(count!.n) });
    expect(period.rows).toBe(count!.n);
    expect(column(file, 'date').every((d) => d.startsWith('2025-11'))).toBe(true);
    for (const sheet of ['accounts', 'categories', 'payees', 'commitments'] as const) {
      expect(parsed(period.text[sheet]).records).toEqual(parsed(all.text[sheet]).records);
    }
  });

  it('writes exactly the rows the list shows for a filter, over more than one page, in export order', async () => {
    const food = (await d02.services.categories.list()).find((c) => c.name === 'Food & Groceries')!;
    const filter: TransactionFilter = { period: 'all', categoryId: food.id, accountId: d02.accountIds.Bank };
    const listed: Transaction[] = [];
    let page = await d02.services.transactionQuery.list(filter);
    listed.push(...page.rows);
    let pages = 1;
    while (page.nextCursor !== null) {
      page = await d02.services.transactionQuery.list(filter, page.nextCursor);
      listed.push(...page.rows);
      pages += 1;
    }
    expect(pages).toBeGreaterThan(1);

    const filtered = await exportAll(d02.csv, { kind: 'filter', filter });
    const file = parsed(filtered.text.transactions);
    const all = await exportAll(d02.csv);
    const wanted = new Set(listed.map((t) => t.id));

    expect(file.header).toMatchObject({ scope: 'filter', rows: String(listed.length) });
    expect(column(file, 'id')).toEqual(column(parsed(all.text.transactions), 'id').filter((id) => wanted.has(id)));
    expect(filtered.rows).toBe(wanted.size);
    for (const sheet of ['accounts', 'categories', 'payees', 'commitments'] as const) {
      expect(parsed(filtered.text[sheet]).records).toEqual(parsed(all.text[sheet]).records);
    }
  });

  it.each([{}, { query: ' a ' }, { includeArchived: true }])('writes everything for the empty filter %j', async (filter) => {
    const filtered = await exportAll(d02.csv, { kind: 'filter', filter });
    const all = await exportAll(d02.csv);

    expect(filtered.text.transactions).toBe(all.text.transactions.replace('scope=all', 'scope=filter'));
  });

  it.each([
    ['2026-02-30', '2026-03-01', 'date_invalid'],
    ['2026-03-02', '2026-03-01', 'date_invalid'],
    ['2026-08-01', '2026-08-17', 'date_in_future'],
  ])('refuses the period %s to %s and writes no file', async (from, to, refusal) => {
    const folder = newFolder();

    expect(rule(await d02.csv.exportCsv({ kind: 'period', from, to }, folder))).toBe(refusal);
    expect(readdirSync(folder.uri)).toEqual([]);
  });

  /** A port whose read-back is `seen` of what is on disk. */
  const readingBack = (seen: (text: string) => string) => {
    const port = createNodeFilePort({ root });
    return createCsvService({
      db: d02.db,
      writer: createWriter(d02.db, { clock: testClock(AT) }),
      undo: d02.services.undo,
      filePort: {
        ...port,
        writeTextVerified: (folder, name, mime, text, verify) =>
          port.writeTextVerified(folder, name, mime, text, (readBack) => verify(seen(readBack))),
      },
      clock: testClock(AT),
      newId: seededIdGenerator('csv-read-back'),
    });
  };

  it('keeps no file that reads back short, and accepts one read back without its byte order mark', async () => {
    const folder = newFolder();
    const short = readingBack((text) => text.slice(0, text.indexOf('\r\n', text.length / 2) + 2));
    expect(rule(await short.exportCsv({ kind: 'all' }, folder))).toBe('file_write_failed');
    expect(readdirSync(folder.uri)).toEqual([]);

    expect((await readingBack((text) => text.slice(1)).exportCsv({ kind: 'all' }, newFolder())).ok).toBe(true);
  });

  it('returns the write error and leaves no broken file', async () => {
    const csv = csvFor(d02.db, d02.services, { port: { failAt: 'readBack' } });
    const folder = newFolder();

    expect(rule(await csv.exportCsv({ kind: 'all' }, folder))).toBe('file_write_failed');
    expect(readdirSync(folder.uri)).toEqual([]);
  });
});

describe('validate and import', () => {
  it('T-74: the same files again add nothing, skip every row, move no version and keep the Undo', async () => {
    const source = await dataset(buildD02);
    const first = await exportAll(source.csv);
    unwrap(
      await source.services.transactions.record({
        chip: 'Moved',
        amount: paise(100),
        date: '2026-08-16',
        accountId: source.accountIds.Bank!,
        destinationAccountId: source.accountIds.Cash!,
      }),
    );
    const before = await snapshot(source.db);

    const shown = await preview(source.csv, ...first.files);
    const rows = SHEETS.reduce((n, sheet) => n + parsed(first.text[sheet]).records.length, 0);
    expect(shown).toMatchObject({ read: rows, added: 0, skipped: rows, invalid: [] });
    expect(unwrap(await source.csv.importCsv(shown.token))).toEqual({ read: rows, added: 0, skipped: rows });

    expect(await snapshot(source.db)).toBe(before);
    expect(source.services.undo.current()).toEqual({ label: 'record' });
  });

  it('validate writes nothing', async () => {
    const rig = await home();
    const before = await snapshot(rig.db);

    const shown = await preview(rig.csv, txFile(out(rig.bank, rig.food)));

    expect(shown).toMatchObject({ read: 1, added: 1, skipped: 0, invalid: [] });
    expect(await snapshot(rig.db)).toBe(before);
  });

  it('writes only the valid rows, in one write', async () => {
    const rig = await home();
    const good = [out(rig.bank, rig.food), out(rig.bank, rig.food, { amount: paise(100) })];
    const bad = out(rowId(), rig.food);
    const before = await version(rig.db);

    const shown = await preview(rig.csv, txFile(good[0]!, bad, good[1]!));
    expect(shown.invalid).toEqual([{ file: 'transactions', row: 4, id: bad.id, reason: 'unknown_account' }]);
    expect(unwrap(await rig.csv.importCsv(shown.token))).toEqual({ read: 3, added: 2, skipped: 0 });

    expect(await version(rig.db)).toBe(before + 1);
    const stored = await rig.db.all<{ id: string }>('SELECT id FROM transactions WHERE id LIKE ?', ['c57%']);
    expect(stored.map((r) => r.id).sort()).toEqual(good.map((t) => t.id).sort());
  });

  it('judges a row against the stored starting balances and linked sets', async () => {
    const rig = await home();
    const group = rowId();
    const member = () => out(rig.bank, rig.food, { groupId: group });
    const pair = await preview(rig.csv, txFile(member(), member()));
    expect(unwrap(await rig.csv.importCsv(pair.token))).toMatchObject({ added: 2 });
    const start = out(SYSTEM_IDS.startingBalance, '', {
      kind: 'start',
      toAccountId: rig.bank,
      categoryId: null,
      essential: null,
      repeating: null,
    });

    const shown = await preview(rig.csv, txFile(member(), start));

    expect(shown.added).toBe(1);
    expect(shown.invalid).toEqual([{ file: 'transactions', row: 4, id: start.id, reason: 'invalid_shape' }]);
  });

  it('clears a pending Undo after an import', async () => {
    const rig = await home();
    unwrap(await spend(rig, '2026-08-02', 100));
    expect(rig.services.undo.current()).not.toBeNull();

    const shown = await preview(rig.csv, txFile(out(rig.bank, rig.food)));
    unwrap(await rig.csv.importCsv(shown.token));

    expect(rig.services.undo.current()).toBeNull();
  });

  it('writes what the preview read, not what the file holds later', async () => {
    const rig = await home();
    const row = out(rig.bank, rig.food);
    const file = txFile(row);
    const shown = await preview(rig.csv, file);
    writeFileSync(file.uri, writeCsv(header, TRANSACTION_COLUMNS, [transactionRecord(out(rig.bank, rig.food), NO_NAMES)]));

    unwrap(await rig.csv.importCsv(shown.token));

    const stored = await rig.db.all<{ id: string }>('SELECT id FROM transactions WHERE id LIKE ?', ['c57%']);
    expect(stored).toEqual([{ id: row.id }]);
  });

  it('refuses as stale when a new entry changed a refund total, and writes nothing', async () => {
    const rig = await home();
    const purchase = unwrap(await spend(rig, '2026-08-02', 10000));
    const refund = out(rig.bank, rig.food, {
      kind: 'back',
      fromAccountId: null,
      toAccountId: rig.bank,
      categoryId: null,
      essential: null,
      repeating: null,
      backOfId: purchase,
      amount: paise(8000),
      date: '2026-08-03',
    });
    const shown = await preview(rig.csv, txFile(refund));
    expect(shown).toMatchObject({ added: 1, invalid: [] });
    unwrap(await rig.services.transactions.recordMoneyBack(purchase, paise(5000), '2026-08-03', rig.bank));
    const before = await snapshot(rig.db);

    expect(rule(await rig.csv.importCsv(shown.token))).toBe('import_stale');

    expect(await snapshot(rig.db)).toBe(before);
    expect(rig.services.undo.current()).toEqual({ label: 'moneyBack' });
    // The held files are gone.
    expect(rule(await rig.csv.importCsv(shown.token))).toBe('import_stale');
  });

  it('writes nothing when a write fails half-way', async () => {
    const rig = await home();
    const steps: CsvPauseStep[] = [];
    const csv = csvFor(rig.db, rig.services, {
      pause: async (step) => {
        steps.push(step);
        if (step === 'written') throw new Error('stop here');
      },
    });
    const shown = await preview(csv, txFile(out(rig.bank, rig.food), out(rig.bank, rig.food)));
    const before = await snapshot(rig.db);

    expect(rule(await csv.importCsv(shown.token))).toBe('write_failed');

    expect(steps).toEqual(['planned', 'written']);
    expect(await snapshot(rig.db)).toBe(before);
  });

  it('keeps one pending import: a new one replaces it, discard drops it, and it is used once', async () => {
    const rig = await home();
    const first = await preview(rig.csv, txFile(out(rig.bank, rig.food)));
    const second = await preview(rig.csv, txFile(out(rig.bank, rig.food)));
    expect(rule(await rig.csv.importCsv(first.token))).toBe('import_stale');

    rig.csv.discard(first.token);
    rig.csv.discard(second.token);
    expect(rule(await rig.csv.importCsv(second.token))).toBe('import_stale');

    const third = await preview(rig.csv, txFile(out(rig.bank, rig.food)));
    const both = await Promise.all([rig.csv.importCsv(third.token), rig.csv.importCsv(third.token)]);
    expect(both.map(rule)).toEqual([null, 'import_stale']);
  });

  it('holds the files of the last choice, even when an earlier one finishes after it', async () => {
    const rig = await home();
    const port = createNodeFilePort({ root });
    let release = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const csv = createCsvService({
      db: rig.db,
      writer: createWriter(rig.db, { clock: rig.clock }),
      undo: rig.services.undo,
      filePort: {
        ...port,
        async readText(file, maxBytes) {
          if (++reads === 1) await slow;
          return port.readText(file, maxBytes);
        },
      },
      clock: rig.clock,
      newId: seededIdGenerator('csv-slow'),
    });
    const earlier = csv.validate([txFile(out(rig.bank, rig.food))]);
    const later = await preview(csv, txFile(out(rig.bank, rig.food)));
    release();
    unwrap(await earlier);

    expect(unwrap(await csv.importCsv(later.token))).toMatchObject({ added: 1 });
  });

  it('marks a closed period that gained a row as revised', async () => {
    const rig = await home();
    const tracker = createRevisionTracker({ db: rig.db, clock: rig.clock, monthStartDay: async () => 1 });
    const writer = observingWriter(createWriter(rig.db, { clock: rig.clock }), (plan) => tracker.observe(plan));
    const csv = csvFor(rig.db, rig.services, { writer });
    const shown = await preview(csv, txFile(out(rig.bank, rig.food, { date: '2026-06-10' })));
    const june = { start: '2026-06-01', end: '2026-06-30' };
    expect(tracker.isRevised(june)).toBe(false);

    unwrap(await csv.importCsv(shown.token));

    expect(tracker.isRevised(june)).toBe(true);
  });
});

describe('refused files', () => {
  it('refuses a file whose rows would overflow a balance with what is there, and writes nothing', async () => {
    const rig = await fresh(true);
    const bank = unwrap(await rig.services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: MAX_BALANCE_PAISE }));
    const cash = unwrap(await rig.services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }));
    // 90 rows alone stay a safe whole number; with the opening balance they do not.
    const rows = Array.from({ length: 90 }, () =>
      out(cash, '', {
        kind: 'move',
        toAccountId: bank,
        categoryId: null,
        essential: null,
        repeating: null,
        amount: MAX_BALANCE_PAISE,
      }),
    );
    const before = await snapshot(rig.db);

    expect(rule(await rig.csv.validate([txFile(...rows)]))).toBe('csv_total_too_large');
    expect(await snapshot(rig.db)).toBe(before);
  });

  it('refuses a file over the size limit of a backup', async () => {
    const rig = await home();

    expect(rule(await rig.csv.validate([userFile('big.csv', 'x'.repeat(MAX_BACKUP_BYTES + 1))]))).toBe('file_too_large');
  });

  it('refuses a sixth file, broken quoting with its row, a foreign file and a missing file', async () => {
    const rig = await home();
    const file = txFile(out(rig.bank, rig.food));

    expect(rule(await rig.csv.validate([file, file, file, file, file, file]))).toBe('csv_too_many_files');
    const broken = await rig.csv.validate([userFile('b.csv', 'a,b\r\n"open,1\r\n')]);
    expect(broken).toMatchObject({ ok: false, error: { rule: 'csv_unreadable', field: 'row:2' } });
    expect(rule(await rig.csv.validate([userFile('f.csv', 'name,phone\r\nx,1\r\n')]))).toBe('csv_unknown_sheet');
    expect(rule(await rig.csv.validate([{ uri: join(root, 'none.csv'), name: 'none.csv' }]))).toBe('file_read_failed');
  });

  it('gives a newer file its format number and the highest this build reads (brief NC7-57)', async () => {
    const rig = await home();
    const columns = TRANSACTION_COLUMNS.join(',');
    const newer = (name: string, version: string) =>
      userFile(name, `# personal-finance-tracker,schema_version=${version}\r\n${columns}\r\n`);

    const refused = await rig.csv.validate([newer('n.csv', '3'), userFile('p.csv', 'a,b\r\n1,2\r\n'), newer('o.csv', '2')]);

    expect(refused).toMatchObject({ ok: false, error: { rule: 'csv_newer', field: 'version:3/1' } });
  });

  it('asks the file picker for CSV files, more than one, and hands back its answer', async () => {
    const rig = await home();
    const picks: unknown[][] = [];
    const port = createNodeFilePort({ root });
    const csv = createCsvService({
      db: rig.db,
      writer: createWriter(rig.db, { clock: rig.clock }),
      undo: rig.services.undo,
      filePort: {
        ...port,
        pickFiles: (kind, multiple) => {
          picks.push([kind, multiple]);
          return port.pickFiles(kind, multiple);
        },
      },
      clock: rig.clock,
      newId: seededIdGenerator('pick'),
    });
    port.queuePick(['one.csv', 'two.csv']);

    const picked = unwrap(await csv.pickFiles());

    expect(picks).toEqual([['csv', true]]);
    expect(picked.map((f) => f.name)).toEqual(['one.csv', 'two.csv']);
  });

  it('drops the held files when a later choice is refused', async () => {
    const rig = await home();
    const shown = await preview(rig.csv, txFile(out(rig.bank, rig.food)));

    await rig.csv.validate([userFile('f.csv', 'name\r\nx\r\n')]);

    expect(rule(await rig.csv.importCsv(shown.token))).toBe('import_stale');
  });
});

describe('the problem list', () => {
  it('lists sheet, row, ID and the reason in words, and no cell of the file', async () => {
    const rig = await home();
    const unknown = out(rowId(), rig.food, { note: 'zz-secret-note' });
    const unreadable = out(rig.bank, rig.food, { note: 'zz\u0000secret' });
    const shown = await preview(rig.csv, txFile(unknown, unreadable));
    const folder = newFolder();

    const file = unwrap(await rig.csv.failuresCsv(shown.token, folder));
    const text = readFileSync(file.uri, 'utf8');

    expect(file.name).toBe('pf-import-problems-2026-08-16-1200.csv');
    const list = parsed(text);
    expect(list.columns).toEqual(['sheet', 'row', 'id', 'reason']);
    expect(list.records).toEqual([
      ['Transactions', '3', unknown.id, 'Uses an account that is not on this device or in these files'],
      [
        'Transactions',
        '4',
        unreadable.id,
        'The text has characters the app cannot read. Save the file as CSV UTF-8 and try again',
      ],
    ]);
    expect(text).not.toContain('secret');
    // The preview is still there to confirm.
    expect(unwrap(await rig.csv.importCsv(shown.token))).toMatchObject({ added: 0 });
    expect(rule(await rig.csv.failuresCsv(shown.token, folder))).toBe('import_stale');
  });

  it('throws for a reason that has no words, and writes no blank line', async () => {
    const rig = await home();
    const shown = await preview(rig.csv, txFile(out(rowId(), rig.food)));
    const words = ERROR_MESSAGES.unknown_account!;
    const folder = newFolder();
    delete ERROR_MESSAGES.unknown_account;
    try {
      await expect(rig.csv.failuresCsv(shown.token, folder)).rejects.toThrow('unknown_account');
    } finally {
      ERROR_MESSAGES.unknown_account = words;
    }
    expect(readdirSync(folder.uri)).toEqual([]);
  });

  it('keeps every cell value out of the log', async () => {
    const rig = await home();
    const csv = csvFor(rig.db, rig.services, {
      pause: async () => {
        throw new Error('stop here');
      },
    });
    const logged = [jest.spyOn(console, 'warn'), jest.spyOn(console, 'log'), jest.spyOn(console, 'error')];
    const shown = await preview(csv, txFile(out(rig.bank, rig.food, { note: 'zz-secret-note', amount: paise(987654321) })));

    expect(rule(await csv.importCsv(shown.token))).toBe('write_failed');

    const rows = await rig.db.all('SELECT * FROM diagnostics_log');
    const everything = JSON.stringify([rows, ...logged.map((spy) => spy.mock.calls)]);
    expect(everything).not.toContain('secret');
    expect(everything).not.toContain('987654321');
    for (const spy of logged) spy.mockRestore();
  });
});

describe('bill matches on import (BD-75, PL7-11i)', () => {
  const stored = (db: SqlDatabase, transactionId: string) =>
    db.all('SELECT commitment_id, status FROM commitment_occurrences WHERE matched_transaction_id = ?', [transactionId]);

  it('does not let an imported bill take the month an existing bill has paid', async () => {
    const rig = await home();
    const groceries = unwrap(
      await rig.services.commitments.create({
        name: 'Groceries',
        kind: 'out',
        categoryId: rig.food,
        expected: paise(150000),
        cadence: 'monthly',
        nextDue: '2026-08-05',
        accountId: null,
      }),
    );
    const paid = unwrap(await spend(rig, '2026-08-04', 150000, 'Fresh Mart'));
    expect((await rig.services.commitments.billFor(paid))?.commitmentId).toBe(groceries);
    const payee = (await rig.db.get<{ id: string }>('SELECT id FROM payees'))!.id;
    const martBill = commitmentRecord({
      id: rowId() as CommitmentId,
      name: 'Mart',
      kind: 'out',
      payeeId: payee,
      categoryId: rig.food,
      accountId: null,
      toAccountId: null,
      expected: paise(150000),
      cadence: 'monthly',
      anchor: '2026-08-06',
      isActive: true,
      createdAt: AT,
      updatedAt: AT,
    });

    const shown = await preview(rig.csv, userFile('c.csv', writeCsv(header, COMMITMENT_COLUMNS, [martBill])));
    expect(shown).toMatchObject({ added: 1, invalid: [] });
    unwrap(await rig.csv.importCsv(shown.token));

    expect(await stored(rig.db, paid)).toEqual([{ commitment_id: groceries, status: 'matched' }]);
    expect((await rig.services.commitments.billFor(paid))?.commitmentId).toBe(groceries);
    // The imported bill has its first amount, as a new bill does (PL7-11i).
    expect(
      await rig.db.all(
        `SELECT h.amount_paise AS amount, h.effective_from AS since FROM commitment_amount_history h
         JOIN commitments c ON c.id = h.commitment_id WHERE c.name = 'Mart'`,
      ),
    ).toEqual([{ amount: 150000, since: '2026-08-16' }]);
  });

  it('keeps the card month when a payment into the paying account is imported', async () => {
    const rig = await home();
    const card = unwrap(
      await rig.services.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(500000), dueDay: 10 }),
    );
    const bill = unwrap(
      await rig.services.commitments.create({
        name: 'Card payment',
        kind: 'move',
        toAccountId: card,
        expected: paise(1000000),
        cadence: 'monthly',
        nextDue: '2026-08-10',
        accountId: rig.bank,
      }),
    );
    const paid = unwrap(
      await rig.services.transactions.record({
        chip: 'Moved',
        amount: paise(500000),
        date: '2026-08-09',
        accountId: rig.bank,
        destinationAccountId: card,
      }),
    );
    expect((await rig.services.commitments.billFor(paid))?.commitmentId).toBe(bill);
    expect(await stored(rig.db, paid)).toEqual([]);

    const shown = await preview(rig.csv, txFile(out(rig.bank, rig.food, { date: '2026-08-04' })));
    unwrap(await rig.csv.importCsv(shown.token));

    expect(await stored(rig.db, paid)).toEqual([{ commitment_id: bill, status: 'matched' }]);
  });
});

describe('a database that cannot be read', () => {
  const unreadable = async () => {
    const rig = await home();
    const file = txFile(out(rig.bank, rig.food));
    await rig.db.run('ALTER TABLE payees RENAME TO payees_gone');
    return { ...rig, file };
  };

  it('refuses the export and writes no file', async () => {
    const rig = await unreadable();
    const folder = newFolder();

    expect(rule(await rig.csv.exportCsv({ kind: 'all' }, folder))).toBe('snapshot_invalid');
    expect(readdirSync(folder.uri)).toEqual([]);
  });

  it('refuses validate', async () => {
    const rig = await unreadable();

    expect(rule(await rig.csv.validate([rig.file]))).toBe('write_failed');
  });
});

test('the system accounts resolve without a reference sheet', async () => {
  const rig = await home();
  const moved = out(rig.bank, '', {
    kind: 'move',
    toAccountId: SYSTEM_IDS.outside,
    categoryId: null,
    essential: null,
    repeating: null,
    outsideLabel: 'Friend',
  });

  const shown = await preview(rig.csv, txFile(moved));
  expect(unwrap(await rig.csv.importCsv(shown.token))).toMatchObject({ added: 1 });
});
