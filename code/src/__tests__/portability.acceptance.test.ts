/** @jest-environment node */
/// <reference types="node" />
/**
 * Portability acceptance (Phase 7 Task 27; doc 22 T-73, T-74, T-75, T-114 to T-117, T-122, T-123, T-129; D-05d,
 * P1-37, OQ7-3), over every dataset of the registry, D-15 and D-16.
 *
 * Oracles are the manifests, the literal rules of the plan and plain SQL or file reads, never the service under
 * test. T-118 to T-121 and T-124 to T-127 are in the backup, runner and recovery suites.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccountService } from '../application/accountService';
import { createBackupService } from '../application/backupService';
import { createCsvService, type CsvService, type ExportScope } from '../application/csvService';
import { createServices } from '../application/createServices';
import type { FileRef, FolderRef } from '../application/files/filePort';
import { createPreferencesService } from '../application/preferencesService';
import { createTransactionQueryService, type TransactionFilter } from '../application/transactionQueryService';
import { createUndoService } from '../application/undoService';
import { initializeDatabase } from '../data/bootstrap';
import { canonicalDump, portableDump } from '../data/dump';
import type { Migration } from '../data/migrations/registry';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { checkDatabase, isBlocking } from '../data/startupChecks';
import { createWriter } from '../data/writer';
import { SYSTEM_IDS } from '../domain/entities';
import { paise } from '../domain/money';
import { encodeBackup } from '../domain/portability/backupFormat';
import { parseCsv } from '../domain/portability/csv';
import type { CsvFile, CsvSheet, ImportReason, ImportWarning, Snapshot } from '../domain/portability/types';
import type { Result } from '../domain/result';
import type { IsoTimestamp } from '../domain/time';
import { ANCHOR_TIMESTAMP, testClock } from '../testfixtures/clock';
import { nodeHasher } from '../testfixtures/hash';
import { seededIdGenerator } from '../testfixtures/ids';
import { createNodeFilePort } from '../testfixtures/nodeFilePort';
import { CORPORA, DATASETS, type RegisteredDataset } from '../testfixtures/registry';

jest.setTimeout(180000);

const SHEETS = ['transactions', 'accounts', 'categories', 'payees', 'commitments'] as const;
/** A device other than the source: imports and restores run later, so nothing may be re-stamped. */
const LATER: IsoTimestamp = '2026-12-28T09:30:00+05:30';

let root = '';
let folders = 0;
const opened: SqlDatabase[] = [];
const seeds = new Map<string, Promise<string>>();

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'pf-portability-'));
});

afterAll(async () => {
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(root, { recursive: true, force: true });
});

const keep = (db: SqlDatabase): SqlDatabase => {
  opened.push(db);
  return db;
};

function newFolder(): FolderRef {
  const uri = join(root, `folder-${++folders}`);
  mkdirSync(uri);
  return { uri };
}

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`failed with rule "${r.error.rule}"`);
  return r.value;
}

const dataset = (id: RegisteredDataset['id']): RegisteredDataset => DATASETS.find((d) => d.id === id)!;
const corpusDir = (id: 'D-15' | 'D-16'): string => join(__dirname, '..', 'testfixtures', CORPORA.find((c) => c.id === id)!.dir);

/** A private on-disk copy of a registry dataset. Each dataset is loaded once. */
async function copyOf(id: RegisteredDataset['id']): Promise<{ db: SqlDatabase; dir: string }> {
  let seed = seeds.get(id);
  if (seed === undefined) {
    seed = (async () => {
      const path = join(root, `seed-${id}.db`);
      const { db } = await dataset(id).load();
      await db.run('VACUUM INTO ?', [path]);
      await db.close();
      return path;
    })();
    seeds.set(id, seed);
  }
  const dir = newFolder().uri;
  copyFileSync(await seed, join(dir, 'live.db'));
  return { db: keep(openNodeSqliteDatabase(join(dir, 'live.db'))), dir };
}

/** A new install; without `seedDefaults` it is the literal empty database of doc 16 (PL7-27). */
async function install(seedDefaults = false): Promise<SqlDatabase> {
  const db = keep(openNodeSqliteDatabase(':memory:'));
  const newId = seededIdGenerator(`portability-install-${opened.length}`);
  const made = await initializeDatabase(db, { clock: testClock(LATER), newId, seedDefaults });
  expect(made.ok).toBe(true);
  return db;
}

function csvFor(db: SqlDatabase, at: IsoTimestamp = ANCHOR_TIMESTAMP): CsvService {
  const clock = testClock(at);
  const writer = createWriter(db, { clock });
  return createCsvService({
    db,
    writer,
    undo: createUndoService({ writer }),
    filePort: createNodeFilePort({ root }),
    clock,
    newId: seededIdGenerator('portability-plan'),
  });
}

/** `dir` holds the staging and scratch databases; the live database is `db`, wherever it is. */
function backupFor(db: SqlDatabase, dir: string, at: IsoTimestamp = ANCHOR_TIMESTAMP) {
  const clock = testClock(at);
  const writer = createWriter(db, { clock });
  return createBackupService({
    db,
    writer,
    undo: createUndoService({ writer }),
    files: createNodeDatabaseFiles(dir, 'live.db'),
    filePort: createNodeFilePort({ root }),
    hasher: nodeHasher,
    clock,
  });
}

async function restore(db: SqlDatabase, dir: string, file: FileRef): Promise<Result<void>> {
  const backups = backupFor(db, dir, LATER);
  const { checksum } = unwrap(await backups.inspect(file));
  return backups.restore(file, { checksum });
}

interface Exported {
  files: readonly FileRef[];
  rows: number;
  text: Record<CsvSheet, string>;
}

async function exported(csv: CsvService, scope: ExportScope = { kind: 'all' }): Promise<Exported> {
  const out = unwrap(await csv.exportCsv(scope, newFolder()));
  const text = Object.fromEntries(
    SHEETS.map((sheet) => [sheet, readFileSync(out.files.find((f) => f.name.endsWith(`-${sheet}.csv`))!.uri, 'utf8')]),
  ) as Record<CsvSheet, string>;
  return { ...out, text };
}

const parsed = (text: string): CsvFile => unwrap(parseCsv(text));
const column = (text: string, name: string): string[] => {
  const file = parsed(text);
  return file.records.map((r) => r[file.columns.indexOf(name)]!);
};
const rowsIn = (out: Exported): number => SHEETS.reduce((n, sheet) => n + parsed(out.text[sheet]).records.length, 0);
/** The header line names when the file was made, which differs between two devices. */
const comparable = (out: Exported): string[] =>
  SHEETS.map((sheet) => out.text[sheet].replace(/exported_at=[^,\r]*/, 'exported_at='));

const ids = async (db: SqlDatabase, where = '1 = 1', params: string[] = []): Promise<string[]> =>
  (await db.all<{ id: string }>(`SELECT t.id AS id FROM transactions t WHERE ${where} ORDER BY t.id`, params)).map((r) => r.id);

async function listed(db: SqlDatabase, filter: TransactionFilter): Promise<string[]> {
  const list = createTransactionQueryService({ db, clock: testClock(ANCHOR_TIMESTAMP) });
  let page = await list.list(filter);
  const found = page.rows.map((r) => r.id);
  while (page.nextCursor !== null) {
    page = await list.list(filter, page.nextCursor);
    found.push(...page.rows.map((r) => r.id));
  }
  return found.sort();
}

const blocking = async (db: SqlDatabase) => (await checkDatabase(db, { integrity: true })).filter((f) => isBlocking(f.check));

/** The category that the most rows of `db` have: a filter that is sure to narrow the list. */
const busiest = async (db: SqlDatabase, field: 'category_id' | 'from_account_id' | 'payee_id'): Promise<string> =>
  (await db.get<{ id: string }>(
    `SELECT ${field} AS id FROM transactions WHERE kind = 'out' AND ${field} IS NOT NULL ` +
      `GROUP BY ${field} ORDER BY COUNT(*) DESC, ${field} LIMIT 1`,
  ))!.id;

/** What T-129 keeps out of the log: the data's own words and amounts. */
interface Sensitive {
  words: string[];
  amounts: Set<string>;
}

async function sensitiveIn(db: SqlDatabase): Promise<Sensitive> {
  const words = await db.all<{ w: string }>(
    `SELECT name AS w FROM payees
     UNION SELECT name FROM accounts WHERE is_system = 0
     UNION SELECT name FROM categories
     UNION SELECT name FROM commitments
     UNION SELECT note FROM transactions WHERE note IS NOT NULL
     UNION SELECT outside_label FROM transactions WHERE outside_label IS NOT NULL`,
  );
  const amounts = await db.all<{ a: number }>('SELECT DISTINCT amount_paise AS a FROM transactions');
  return {
    words: words.map((r) => r.w),
    // As stored, and as rupees where the paise are whole.
    amounts: new Set(amounts.flatMap(({ a }) => [String(a), ...(a % 100 === 0 ? [String(a / 100)] : [])])),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * T-129: no log row of `db` holds an amount, a payee, a note, a file name or a CSV cell. A record ID is the one value
 * of the data a row may hold. Returns the number of rows read.
 */
async function expectCleanLog(db: SqlDatabase, sensitive: Sensitive): Promise<number> {
  const rows = await db.all<Record<string, unknown>>('SELECT * FROM diagnostics_log');
  for (const row of rows) {
    const recordId = row.record_id as string | null;
    expect(recordId === null || UUID.test(recordId) || Object.values<string>(SYSTEM_IDS).includes(recordId)).toBe(true);
    for (const name of ['event', 'rule', 'table_name'] as const) {
      const text = String(row[name] ?? '');
      expect(sensitive.words.filter((w) => w.length > 2 && text.includes(w))).toEqual([]);
      expect((text.match(/\d{3,}/g) ?? []).filter((n) => sensitive.amounts.has(n))).toEqual([]);
      expect(text).not.toMatch(/pf-(backup|export|import)|\.(csv|json|db)\b/);
    }
  }
  return rows.length;
}

test('the registry still holds the datasets and corpora this suite was written for', () => {
  expect(DATASETS.map((d) => d.id)).toEqual(
    ['D-01', 'D-02', 'D-02B', 'D-05', 'D-06', 'D-08', 'D-09', 'D-10', 'D-12', 'D-14'],
  );
  expect(CORPORA.map((c) => c.id)).toEqual(['D-15', 'D-16']);
});

describe.each(DATASETS.map((d) => [d.id] as const))('%s', (id) => {
  let source: SqlDatabase;
  let dir = '';
  let plain: Exported;
  let sensitive: Sensitive;
  let imported: ReturnType<typeof importCopy> | undefined;

  async function importCopy() {
    const db = await install();
    const csv = csvFor(db, LATER);
    const shown = unwrap(await csv.validate(plain.files));
    return { db, shown, counts: unwrap(await csv.importCsv(shown.token)) };
  }
  /** The export imported into an empty database. T-73 and T-74 share it, and either makes it when run alone. */
  const copy = () => (imported ??= importCopy());

  beforeAll(async () => {
    ({ db: source, dir } = await copyOf(id));
    sensitive = await sensitiveIn(source);
    plain = await exported(csvFor(source));
  });

  test('T-73: export, import into an empty database, export: the same bytes', async () => {
    const rows = rowsIn(plain);
    expect(plain.rows).toBe((await ids(source)).length);

    const { db: target, shown, counts } = await copy();
    expect(shown).toMatchObject({ read: rows, added: rows, skipped: 0, invalid: [], warnings: [] });
    expect(counts).toEqual({ read: rows, added: rows, skipped: 0 });

    expect(comparable(await exported(csvFor(target, LATER)))).toEqual(comparable(plain));
    expect(await ids(target)).toEqual(await ids(source));
    expect(await blocking(target)).toEqual([]);
    await expectCleanLog(target, sensitive);
  });

  test('T-73 with a filter active on the Transactions query (P1-37): the full export is the same file', async () => {
    const filter: TransactionFilter = { period: 'all', categoryId: await busiest(source, 'category_id') };
    const shown = await listed(source, filter);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(plain.rows);

    const csv = csvFor(source);
    expect((await exported(csv, { kind: 'filter', filter })).rows).toBe(shown.length);
    // The same service must not remember the filter. Byte for byte the file that T-73 takes round, so it round-trips.
    expect((await exported(csv)).text).toEqual(plain.text);
    await expectCleanLog(source, sensitive);
  });

  test('T-74: re-importing the export adds nothing, into the source and into the imported copy', async () => {
    const rows = rowsIn(plain);
    for (const db of [source, (await copy()).db]) {
      const csv = csvFor(db);
      const before = await canonicalDump(db);
      const shown = unwrap(await csv.validate(plain.files));
      expect(shown).toMatchObject({ read: rows, added: 0, skipped: rows, invalid: [] });
      expect(unwrap(await csv.importCsv(shown.token))).toEqual({ read: rows, added: 0, skipped: rows });
      expect(await canonicalDump(db)).toBe(before);
      await expectCleanLog(db, sensitive);
    }
  });

  test('T-75: a backup restored over another dataset gives identical data', async () => {
    const made = unwrap(await backupFor(source, dir).backup(newFolder()));
    const other = await copyOf(id === 'D-02B' ? 'D-10' : 'D-02B');
    const expected = await portableDump(source);
    expect(await portableDump(other.db)).not.toBe(expected);

    expect(await restore(other.db, other.dir, made.file)).toEqual({ ok: true, value: undefined });

    expect(await portableDump(other.db)).toBe(expected);
    expect(await blocking(other.db)).toEqual([]);
    await expectCleanLog(other.db, sensitive);
    await expectCleanLog(source, sensitive);
  });
});

describe('export scopes on D-02', () => {
  test('P1-37: a current-filter export holds exactly the rows the list shows', async () => {
    const { db } = await copyOf('D-02');
    const csv = csvFor(db);
    const category = await busiest(db, 'category_id');
    const account = await busiest(db, 'from_account_id');
    const payee = await busiest(db, 'payee_id');
    const filters: TransactionFilter[] = [
      { period: 'all', categoryId: category },
      { period: 'all', accountId: account },
      { period: 'all', payeeId: payee },
      { period: 'all', kind: 'back' },
      { period: { month: '2025-11' } },
      { period: 'all', query: 'ma' },
      { period: 'last', categoryId: category, accountId: account },
    ];
    for (const filter of filters) {
      const shown = await listed(db, filter);
      expect(shown.length).toBeGreaterThan(0);
      const out = await exported(csv, { kind: 'filter', filter });
      expect(column(out.text.transactions, 'id').sort()).toEqual(shown);
      expect(out.rows).toBe(shown.length);
      expect(parsed(out.text.transactions).header).toMatchObject({ scope: 'filter' });
      // The reference sheets are always whole.
      for (const sheet of SHEETS.slice(1)) {
        expect(parsed(out.text[sheet]).records).toEqual(parsed((await exported(csv)).text[sheet]).records);
      }
    }
    // Plain SQL for the first filter, so the list is not its own oracle. Money back counts under its purchase.
    const byCategory = await ids(
      db,
      `t.kind <> 'start' AND (t.category_id = ? OR (SELECT p.category_id FROM transactions p WHERE p.id = t.back_of_id) = ?)`,
      [category, category],
    );
    expect(column((await exported(csv, { kind: 'filter', filter: filters[0]! })).text.transactions, 'id').sort()).toEqual(
      byCategory,
    );
    await expectCleanLog(db, await sensitiveIn(db));
  });

  test('PL7-13, NC7-139: "All time" with no other filter includes archived-account rows and opening balances', async () => {
    const { db } = await copyOf('D-02');
    const clock = testClock(ANCHOR_TIMESTAMP);
    const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator('portability-archived') }));
    const accounts = createAccountService({ db, clock, newId: seededIdGenerator('portability-old'), writer: createWriter(db, { clock }) });
    const first = unwrap(await accounts.create({ name: 'Old wallet', subtype: 'cash', openingBalance: paise(50000) }));
    const second = unwrap(await accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(20000) }));
    const category = await busiest(db, 'category_id');
    unwrap(
      await services.transactions.record({
        chip: 'Moved',
        amount: paise(50000),
        date: '2026-08-10',
        accountId: first,
        destinationAccountId: second,
      }),
    );
    unwrap(await services.transactions.record({ chip: 'Spent', amount: paise(70000), date: '2026-08-11', accountId: second, categoryId: category }));
    for (const account of [first, second]) expect(unwrap(await accounts.archive(account))).toEqual({ kind: 'archived' });

    const onArchived = await ids(db, '(t.from_account_id IN (?, ?) OR t.to_account_id IN (?, ?))', [first, second, first, second]);
    const starts = await ids(db, `t.kind = 'start'`);
    // Two opening balances, the move and the spend.
    expect(onArchived).toHaveLength(4);
    expect(starts.length).toBeGreaterThan(2);
    const shown = new Set(await listed(db, { period: 'all' }));
    expect([...onArchived, ...starts].filter((t) => shown.has(t))).toEqual([]);

    const out = await exported(csvFor(db), { kind: 'filter', filter: {} });
    const written = column(out.text.transactions, 'id').sort();
    expect(written).toEqual(await ids(db));
    expect(written).toEqual(expect.arrayContaining([...onArchived, ...starts]));
    expect(column(out.text.accounts, 'id')).toEqual(expect.arrayContaining([first, second]));
    // T-73 holds with archived accounts too.
    const empty = await install();
    const csv = csvFor(empty, LATER);
    const preview = unwrap(await csv.validate(out.files));
    expect(preview.invalid).toEqual([]);
    unwrap(await csv.importCsv(preview.token));
    expect(comparable(await exported(csvFor(empty)))).toEqual(comparable(await exported(csvFor(db))));
    expect(await blocking(empty)).toEqual([]);
    const sensitive = await sensitiveIn(db);
    await expectCleanLog(db, sensitive);
    await expectCleanLog(empty, sensitive);
  });

  test('D-05d: with "Hide all" on, the CSV files and the backup hold what they hold with it off', async () => {
    const { db, dir } = await copyOf('D-02');
    const backups = backupFor(db, dir);
    const csv = csvFor(db);
    const filter: TransactionFilter = { period: 'all', categoryId: await busiest(db, 'category_id') };
    const files = async () => ({
      all: (await exported(csv)).text,
      everything: (await exported(csv, { kind: 'filter', filter: {} })).text,
      filtered: (await exported(csv, { kind: 'filter', filter })).text,
      backup: readFileSync(unwrap(await backups.backup(newFolder())).file.uri, 'utf8'),
    });
    // The first backup writes "Last one", so the two compared below hold the same value of it.
    unwrap(await backups.backup(newFolder()));
    const off = await files();

    const writer = createWriter(db, { clock: testClock(ANCHOR_TIMESTAMP) });
    unwrap(await createPreferencesService({ db, writer }).setHideAll(true));
    const on = await files();

    expect(on.all).toEqual(off.all);
    expect(on.everything).toEqual(off.everything);
    expect(on.filtered).toEqual(off.filtered);
    // The backup also holds the switch itself. With that one cell set back, the payload is the same text.
    const [, offPayload] = off.backup.split('\n');
    const [, onPayload] = on.backup.split('\n');
    const tables = JSON.parse(onPayload!) as { tables: Snapshot };
    const preferences = tables.tables.preferences!;
    const row = preferences.rows[0] as (string | number | null)[];
    const at = preferences.columns.indexOf('hide_all');
    expect(row[at]).toBe(1);
    row[at] = 0;
    expect(JSON.stringify(tables)).toBe(offPayload);
    await expectCleanLog(db, await sensitiveIn(db));
  });

  test('OQ7-3: an import into a normal fresh install skips the 14 default categories and adds every transaction', async () => {
    const { db } = await copyOf('D-02');
    const out = await exported(csvFor(db));
    const fresh = await install(true);
    const csv = csvFor(fresh, LATER);
    const rows = rowsIn(out);

    const shown = unwrap(await csv.validate(out.files));
    expect(parsed(out.text.categories).records).toHaveLength(14);
    expect(shown).toMatchObject({ read: rows, added: rows - 14, skipped: 14, invalid: [], warnings: [] });
    expect(unwrap(await csv.importCsv(shown.token))).toEqual({ read: rows, added: rows - 14, skipped: 14 });

    expect(await ids(fresh)).toEqual(await ids(db));
    expect(await blocking(fresh)).toEqual([]);
    await expectCleanLog(fresh, await sensitiveIn(db));
  });
});

interface Manifest15 {
  file: string;
  schemaVersion: number;
  transactionCount: number;
  kindCounts: Record<string, number>;
  balancesByAccount: Record<string, number>;
  spentByMonth: Record<string, number>;
  receivedByMonth: Record<string, number>;
  keptByMonth: Record<string, number>;
}

describe('D-15', () => {
  const manifest = () => JSON.parse(readFileSync(join(corpusDir('D-15'), 'manifest.json'), 'utf8')) as Manifest15;
  const backupFile = (): FileRef => {
    const name = manifest().file;
    return { uri: join(corpusDir('D-15'), name), name };
  };

  /** The manifest's figures, by plain SQL. D-02 has no correction, so spending is `out` less `back`. */
  async function expectManifest(db: SqlDatabase): Promise<void> {
    const want = manifest();
    const kinds = await db.all<{ kind: string; n: number }>('SELECT kind, COUNT(*) AS n FROM transactions GROUP BY kind');
    const counts = Object.fromEntries(Object.keys(want.kindCounts).map((k) => [k, kinds.find((r) => r.kind === k)?.n ?? 0]));
    expect(counts).toEqual(want.kindCounts);
    expect(kinds.reduce((n, r) => n + (r.kind === 'start' ? 0 : r.n), 0)).toBe(want.transactionCount);

    const balances = await db.all<{ name: string; balance: number }>(
      `SELECT a.name AS name,
         (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions WHERE to_account_id = a.id) -
         (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions WHERE from_account_id = a.id) AS balance
       FROM accounts a WHERE a.is_system = 0`,
    );
    expect(Object.fromEntries(balances.map((r) => [r.name, r.balance]))).toEqual(want.balancesByAccount);

    const months = await db.all<{ month: string; spent: number; received: number }>(
      `SELECT substr(date, 1, 7) AS month,
         SUM(CASE kind WHEN 'out' THEN amount_paise WHEN 'back' THEN -amount_paise ELSE 0 END) AS spent,
         SUM(CASE kind WHEN 'in' THEN amount_paise ELSE 0 END) AS received
       FROM transactions WHERE kind IN ('out', 'back', 'in') GROUP BY month`,
    );
    expect(Object.fromEntries(months.map((r) => [r.month, r.spent]))).toEqual(want.spentByMonth);
    expect(Object.fromEntries(months.map((r) => [r.month, r.received]))).toEqual(want.receivedByMonth);
    expect(Object.fromEntries(months.map((r) => [r.month, r.received - r.spent]))).toEqual(want.keptByMonth);
  }

  test('the restore matches the manifest, over another dataset', async () => {
    const other = await copyOf('D-02B');

    expect(await restore(other.db, other.dir, backupFile())).toEqual({ ok: true, value: undefined });

    await expectManifest(other.db);
    expect(await blocking(other.db)).toEqual([]);
    const d02 = await copyOf('D-02');
    expect(await portableDump(other.db)).toBe(await portableDump(d02.db));
    await expectCleanLog(other.db, await sensitiveIn(d02.db));
  });

  const step = (from: number, sql: string): Migration => ({ from, to: from + 1, up: (ex) => ex.exec(sql) });
  /** Test only: the shipped chain is empty while the schema is version 1. */
  const CHAIN = [
    step(1, 'ALTER TABLE transactions ADD COLUMN test_tag TEXT'),
    step(2, 'CREATE INDEX idx_test_payee_seen ON payees (last_seen)'),
  ];

  test('T-122: the restored v1 data migrates through a test-only chain and still matches the manifest', async () => {
    const dir = newFolder().uri;
    const files = createNodeDatabaseFiles(dir, 'live.db');
    const live = keep(await files.open('live.db'));
    const clock = testClock(LATER);
    const newId = seededIdGenerator('portability-v1');
    expect((await initializeDatabase(live, { clock, newId })).ok).toBe(true);
    expect(manifest().schemaVersion).toBe(1);
    expect(await restore(live, dir, backupFile())).toEqual({ ok: true, value: undefined });

    expect(await initializeDatabase(live, { clock, newId, files, registry: CHAIN })).toEqual({
      ok: true,
      value: { created: false },
    });

    expect(await live.get('SELECT schema_version AS v FROM app_meta WHERE id = 1')).toEqual({ v: 3 });
    await expectManifest(live);
    expect(await blocking(live)).toEqual([]);
    await expectCleanLog(live, await sensitiveIn(live));
  });

  test('T-129: a refused restore logs what failed, and nothing of the data', async () => {
    const [, payload] = readFileSync(backupFile().uri, 'utf8').split('\n');
    const { tables } = JSON.parse(payload!) as { tables: Snapshot };
    const transactions = tables.transactions!;
    const cell = (name: string) => transactions.columns.indexOf(name);
    // Money back far above its purchase: the file is whole, and only the staging checks can refuse it.
    const back = transactions.rows.find((r) => r[cell('kind')] === 'back') as (string | number | null)[];
    back[cell('amount_paise')] = 987654321;
    const text = await encodeBackup(
      { format: 'personal-finance-tracker-backup', formatVersion: 1, schemaVersion: 1, appVersion: '1.0.0', createdAt: LATER },
      tables,
      nodeHasher,
    );
    const live = await copyOf('D-02');
    const sensitive = await sensitiveIn(live.db);
    sensitive.amounts.add('987654321');
    const port = createNodeFilePort({ root });
    const file = unwrap(await port.writeTextVerified(newFolder(), 'pf-backup-bad.json', 'application/octet-stream', text, async () => true));
    const before = await portableDump(live.db);

    const refused = await restore(live.db, live.dir, file);

    expect(refused.ok ? null : refused.error.rule).toBe('restore_check_failed');
    expect(await portableDump(live.db)).toBe(before);
    expect(await expectCleanLog(live.db, sensitive)).toBeGreaterThan(0);
  });
});

interface Defect {
  file: string;
  refused: string | null;
  intoEmpty: { read: number; added: number; skipped: number } | null;
  intoD02: { read: number; added: number; skipped: number } | null;
  issues: { file: CsvSheet; row: number; id: string | null; reason: ImportReason }[];
  warnings: { file: CsvSheet; row: number | null; warning: ImportWarning }[];
}

describe('D-16', () => {
  const dir = corpusDir('D-16');
  const { references, defects } = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    references: Record<string, number>;
    defects: Defect[];
  };
  const referenceRows = Object.values(references).reduce((a, b) => a + b, 0);
  const picked = (name: string): FileRef => ({ uri: join(dir, name), name });
  const sheets = ['accounts', 'categories', 'payees', 'commitments'].map((s) => picked(`clean/${s}.csv`));

  /** Spreadsheet rows whose stored values matter: what the defect file says there, and what must be stored. */
  const STORED: Record<string, { row: number; says: Record<string, string>; flags: Record<string, number> }[]> = {
    '02-renamed-account.csv': [{ row: 7, says: { from_account_name: 'Salary account' }, flags: {} }],
    '17-uppercase-booleans.csv': [
      { row: 8, says: { essential: 'FALSE' }, flags: { essential: 0, repeating: 0, exclude_from_typical: 0 } },
      { row: 42, says: { essential: 'TRUE' }, flags: { essential: 1 } },
    ],
  };
  const cells = (name: string, row: number): Record<string, string> => {
    const file = parsed(readFileSync(picked(name).uri, 'utf8'));
    return Object.fromEntries(file.columns.map((c, i) => [c, file.records[row - file.firstDataRow]![i]!]));
  };

  test('the manifest lists the whole corpus, the two cases doc 28 names included', () => {
    expect(defects).toHaveLength(20);
    expect(defects.find((d) => d.file === '09-missing-header.csv')!.warnings).toEqual([
      { file: 'transactions', row: null, warning: 'no_header' },
    ]);
    expect(defects.find((d) => d.file === '10-newer-schema.csv')!.refused).toBe('csv_newer');
  });

  test.each(defects.flatMap((d) => (['intoEmpty', 'intoD02'] as const).map((into) => [d.file, into, d] as const)))(
    '%s %s: its manifest row and reason, and only its valid rows are written',
    async (name, into, defect) => {
      const db = into === 'intoEmpty' ? await install() : (await copyOf('D-02')).db;
      const csv = csvFor(db);
      const before = await canonicalDump(db);
      const rowsBefore = (await ids(db)).length;

      const result = await csv.validate([picked(name), ...sheets]);
      expect(await canonicalDump(db)).toBe(before);
      if (defect.refused !== null) {
        expect(result.ok ? null : result.error.rule).toBe(defect.refused);
      } else {
        const preview = unwrap(result);
        const counts = defect[into]!;
        const newReferences = into === 'intoEmpty' ? referenceRows : 0;
        const totals = {
          read: counts.read + referenceRows,
          added: counts.added + newReferences,
          skipped: counts.skipped + referenceRows - newReferences,
        };
        expect(preview).toMatchObject(totals);
        expect(preview.invalid).toEqual(defect.issues);
        // A warning with no row in the manifest does not pin one.
        const unpinned = defect.warnings.some((w) => w.row === null);
        expect(preview.warnings.map((w) => (unpinned ? { ...w, row: null } : w))).toEqual(defect.warnings);

        expect(unwrap(await csv.importCsv(preview.token))).toEqual(totals);
        expect((await ids(db)).length).toBe(rowsBefore + counts.added);
        if (totals.added === 0) expect(await canonicalDump(db)).toBe(before);
        for (const issue of defect.issues) {
          if (issue.id !== null) expect(await ids(db, 't.id = ?', [issue.id])).toEqual([]);
        }
        expect(await blocking(db)).toEqual([]);
        for (const { row, says, flags } of STORED[name] ?? []) {
          expect(cells(name, row)).toMatchObject(says);
          // The ID and the account come from the clean file: the ID decides, whatever the name says.
          const clean = cells('clean/transactions.csv', row);
          expect(
            await db.get(
              'SELECT from_account_id, essential, repeating, exclude_from_typical FROM transactions WHERE id = ?',
              [clean.id!],
            ),
          ).toMatchObject({ from_account_id: clean.from_account_id, ...flags });
        }
      }
      // The cells of the file: its notes and names, and its amounts.
      const sensitive = await sensitiveIn(db);
      const text = parsed(readFileSync(picked(name).uri, 'utf8'));
      for (const record of text.records) {
        for (const field of ['note', 'from_account_name', 'to_account_name', 'category_name', 'payee_name']) {
          const value = record[text.columns.indexOf(field)];
          if (value) sensitive.words.push(value);
        }
        const amount = record[text.columns.indexOf('amount_paise')];
        if (amount) sensitive.amounts.add(amount);
      }
      await expectCleanLog(db, sensitive);
    },
  );

  test('T-123: the formula of file 11 stays plain text in the app and is escaped on the way out', async () => {
    const formula = '=SUM(A1:A9)';
    const notes = async (db: SqlDatabase) => db.all('SELECT note FROM transactions WHERE note IS NOT NULL');
    const db = await install();
    const csv = csvFor(db);
    const preview = unwrap(await csv.validate([picked('11-formula-text.csv'), ...sheets]));
    unwrap(await csv.importCsv(preview.token));
    expect(await notes(db)).toEqual([{ note: formula }]);

    const out = await exported(csv);
    expect(column(out.text.transactions, 'note').filter((n) => n !== '')).toEqual([`'${formula}`]);
    for (const sheet of SHEETS) {
      expect(parsed(out.text[sheet]).records.flat().filter((c) => /^[=+@\t\r]/.test(c))).toEqual([]);
    }

    const again = await install();
    const second = csvFor(again);
    const shown = unwrap(await second.validate(out.files));
    expect(shown.warnings).toEqual([]);
    unwrap(await second.importCsv(shown.token));
    expect(await notes(again)).toEqual([{ note: formula }]);
    const sensitive = await sensitiveIn(again);
    await expectCleanLog(db, sensitive);
    await expectCleanLog(again, sensitive);
  });
});
