/** @jest-environment node */
/// <reference types="node" />
/**
 * Backup, inspect and restore (Phase 7 Task 16; PL7-3 to PL7-6, PL7-17, PL7-18, PL7-23, PL7-24, PL7-28, D-V1, D-C11;
 * T-75, T-118 to T-121). Oracles are plain SQL reads of the databases and folders, the source dataset, and the
 * portable dump of the source: never the service under test.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeDatabase } from '../../data/bootstrap';
import { canonicalDump, portableDump } from '../../data/dump';
import { ddlFor, type Migration } from '../../data/migrations/registry';
import { BULK_STEPS, type BulkStep } from '../../data/portability/bulkWrite';
import { loadSnapshot, openStaging, readSnapshot, STAGING_NAME, tableSpecs } from '../../data/portability/snapshot';
import { createNodeDatabaseFiles } from '../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase, SqlExecutor } from '../../data/sqlite/sqlDatabase';
import { createWriter, type Writer } from '../../data/writer';
import { SYSTEM_IDS } from '../../domain/entities';
import { storageError } from '../../domain/errors';
import { paise } from '../../domain/money';
import { encodeBackup } from '../../domain/portability/backupFormat';
import type { Snapshot } from '../../domain/portability/types';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD01 } from '../../testfixtures/d01';
import { buildD02 } from '../../testfixtures/d02';
import { buildD02Bills } from '../../testfixtures/d02bills';
import { buildD06 } from '../../testfixtures/d06';
import { buildD08 } from '../../testfixtures/d08';
import type { DatasetSpec } from '../../testfixtures/dataset';
import { nodeHasher, sha256Hex } from '../../testfixtures/hash';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { createNodeFilePort, type NodeFilePortOptions } from '../../testfixtures/nodeFilePort';
import { createAccountService } from '../accountService';
import { createBackupService, type BackupService } from '../backupService';
import type { FilePort, FileRef, FolderRef } from '../files/filePort';
import { createUndoService, type UndoService } from '../undoService';

/** A "v2 build" (T-119): the bulk path reads `SCHEMA_VERSION`, so the test raises it with the test chain. */
let mockSchemaVersion: number | null = null;
jest.mock('../../data/schema/v1', () => {
  const actual = jest.requireActual<typeof import('../../data/schema/v1')>('../../data/schema/v1');
  // defineProperty, not a getter in a literal: the transform's object spread would read the getter once.
  return Object.defineProperty({ ...actual }, 'SCHEMA_VERSION', {
    enumerable: true,
    get: () => mockSchemaVersion ?? actual.SCHEMA_VERSION,
  });
});

jest.setTimeout(180000);

/** The restoring install's first launch and clock: not the source's. */
const LATER = '2026-12-28T09:30:00+05:30';
const LIVE_BACKUP_AT = '2026-12-01T08:00:00+05:30';
/** The live install's last migration: a restore keeps it (PL7-4), and safety copies age by it (PL7-15). */
const LIVE_MIGRATED_AT = '2026-11-20T07:00:00+05:30';
const SOURCE_BACKUP_AT = '2026-08-16T12:00:00+05:30';
/** Written out, so a change to the constants is seen. */
const TABLES = [
  'accounts',
  'categories',
  'payees',
  'transactions',
  'commitments',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
  'preferences',
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let root = '';
let dbDir = '';
let userDir = '';
let files: DatabaseFiles;
const opened: SqlDatabase[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pf-backup-service-'));
  dbDir = join(root, 'db');
  userDir = join(root, 'user');
  mkdirSync(dbDir);
  mkdirSync(userDir);
  files = createNodeDatabaseFiles(dbDir, 'live.db');
  mockSchemaVersion = null;
});

afterEach(async () => {
  mockSchemaVersion = null;
  await files.remove(STAGING_NAME).catch(() => undefined);
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(root, { recursive: true, force: true });
});

const keep = <T extends SqlDatabase>(db: T): T => {
  opened.push(db);
  return db;
};

function folderAt(name: string): FolderRef {
  const uri = join(userDir, name);
  mkdirSync(uri, { recursive: true });
  return { uri };
}

const listing = (folder: FolderRef): string[] => readdirSync(folder.uri).sort();
const stagingOnDisk = (): boolean => existsSync(join(dbDir, STAGING_NAME));

interface Built {
  loaded: LoadedDataset;
  service: BackupService;
  writer: Writer;
}

function serviceFor(
  db: SqlDatabase,
  undo: UndoService,
  opts: {
    writer?: Writer;
    port?: FilePort;
    portOptions?: Partial<NodeFilePortOptions>;
    registry?: readonly Migration[];
    at?: string;
    files?: DatabaseFiles;
  } = {},
): { service: BackupService; writer: Writer } {
  const clock = testClock(opts.at ?? LATER);
  const writer = opts.writer ?? createWriter(db, { clock });
  const filePort = opts.port ?? createNodeFilePort({ root: userDir, ...opts.portOptions });
  const service = createBackupService({
    db,
    writer,
    undo,
    files: opts.files ?? files,
    filePort,
    hasher: nodeHasher,
    clock,
    ...(opts.registry === undefined ? {} : { registry: opts.registry }),
  });
  return { service, writer };
}

/** A writer that counts `replaceAll` calls: a staging refusal must never reach the live database. */
function countingWriter(db: SqlDatabase): { writer: Writer; replaceCalls: () => number } {
  const inner = createWriter(db, { clock: testClock(LATER) });
  let calls = 0;
  return {
    writer: {
      ...inner,
      replaceAll(...args) {
        calls += 1;
        return inner.replaceAll(...args);
      },
    },
    replaceCalls: () => calls,
  };
}

/** D-01 on an install whose first launch was LATER (the move-phone target), with its own last backup time. */
async function liveD01(opts: Parameters<typeof serviceFor>[2] = {}): Promise<Built> {
  const loaded = await loadDataset(buildD01());
  keep(loaded.db);
  for (const table of ['accounts', 'categories']) {
    await loaded.db.run(`UPDATE ${table} SET created_at = ?, updated_at = ? WHERE is_system = 1`, [LATER, LATER]);
  }
  await loaded.db.run('UPDATE preferences SET last_backup_at = ? WHERE id = 1', [LIVE_BACKUP_AT]);
  await loaded.db.run('UPDATE app_meta SET last_migration_at = ? WHERE id = 1', [LIVE_MIGRATED_AT]);
  return { loaded, ...serviceFor(loaded.db, loaded.services.undo, opts) };
}

/** A source install with rows that need the system rows (an outside move, a correction), and its backup file. */
async function sourceBackup(build: () => DatasetSpec, folder = folderAt('backups')): Promise<{ source: LoadedDataset; file: FileRef; text: string }> {
  const source = await loadDataset(build());
  keep(source.db);
  const account = Object.values(source.accountIds)[0];
  const moved = await source.services.transactions.record({
    chip: 'Moved',
    amount: paise(100),
    date: '2026-08-16',
    accountId: account,
    destinationAccountId: SYSTEM_IDS.outside,
  });
  expect(moved.ok).toBe(true);
  const prompt = await source.services.balanceChecks.prepare(account);
  if (!prompt.ok) throw new Error(prompt.error.rule);
  expect((await source.services.balanceChecks.submit(account, paise(prompt.value.appBalance + 100), prompt.value.appBalance)).ok).toBe(true);
  await source.db.run(`UPDATE preferences SET palette = 'berry', month_start_day = 5`);
  const { service } = serviceFor(source.db, source.services.undo, { at: SOURCE_BACKUP_AT });
  const made = await service.backup(folder);
  if (!made.ok) throw new Error(`backup failed: ${made.error.rule}`);
  return { source, file: made.value.file, text: readFileSync(made.value.file.uri, 'utf8') };
}

interface DeviceFacts {
  install_id: string;
  last_migration_at: string | null;
  canonical_version: number;
  schema_version: number;
  last_backup_at: string | null;
}

async function facts(db: SqlExecutor): Promise<DeviceFacts> {
  const meta = (await db.get<Omit<DeviceFacts, 'last_backup_at'>>(
    'SELECT install_id, last_migration_at, canonical_version, schema_version FROM app_meta WHERE id = 1',
  ))!;
  const prefs = (await db.get<{ last_backup_at: string | null }>('SELECT last_backup_at FROM preferences WHERE id = 1'))!;
  return { ...meta, last_backup_at: prefs.last_backup_at };
}

async function rowidOrder(db: SqlExecutor): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const table of TABLES) out[table] = (await db.all<{ id: unknown }>(`SELECT id FROM ${table} ORDER BY rowid`)).map((r) => r.id);
  return out;
}

async function count(db: SqlExecutor, from: string): Promise<number> {
  return (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${from}`))!.n;
}

/** The file's two lines, with the payload as an object to edit. */
function parts(text: string): { header: Record<string, unknown>; tables: Record<string, { columns: string[]; rows: unknown[][] }> } {
  const [header, payload] = text.split('\n');
  return { header: JSON.parse(header), tables: JSON.parse(payload).tables };
}

/** A hand-edited backup, re-encoded so its checksum and counts fit the edit. */
async function reencoded(text: string, edit: (tables: ReturnType<typeof parts>['tables']) => void, schemaVersion?: number): Promise<string> {
  const { header, tables } = parts(text);
  edit(tables);
  return encodeBackup(
    {
      format: 'personal-finance-tracker-backup',
      formatVersion: 1,
      schemaVersion: schemaVersion ?? (header.schema_version as number),
      appVersion: header.app_version as string,
      createdAt: header.created_at as string,
    },
    tables as unknown as Snapshot,
    nodeHasher,
  );
}

function writeFile(name: string, text: string): FileRef {
  const uri = join(folderAt('edited').uri, name);
  writeFileSync(uri, text, 'utf8');
  return { uri, name };
}

async function inspectedChecksum(service: BackupService, file: FileRef): Promise<string> {
  const inspected = await service.inspect(file);
  if (!inspected.ok) throw new Error(`inspect failed: ${inspected.error.rule}`);
  return inspected.value.checksum;
}

describe('backup', () => {
  test('writes the verified file under its timestamp name, records the time, and the file holds every backup table', async () => {
    const { loaded, service } = await liveD01();
    const folder = folderAt('out');
    const made = await service.backup(folder);
    if (!made.ok) throw new Error(made.error.rule);

    expect(made.value.createdAt).toBe(LATER);
    expect(made.value.file.name).toBe('pf-backup-2026-12-28-0930.json');
    expect(listing(folder)).toEqual(['pf-backup-2026-12-28-0930.json']);
    expect((await facts(loaded.db)).last_backup_at).toBe(LATER);
    expect((await loaded.services.preferences.get()).lastBackupAt).toBe(LATER);

    const text = readFileSync(made.value.file.uri, 'utf8');
    const { header, tables } = parts(text);
    expect(header).toMatchObject({
      format: 'personal-finance-tracker-backup',
      format_version: 1,
      schema_version: 1,
      app_version: '1.0.0',
      created_at: LATER,
    });
    expect(header.checksum).toBe(sha256Hex(text.slice(text.indexOf('\n') + 1)));
    expect(Object.keys(tables).sort()).toEqual([...TABLES].sort());
    expect(tables.transactions.rows).toHaveLength(await count(loaded.db, 'transactions'));
  });

  test('a backup during a pending Undo keeps the Undo, and the Undo still applies (PL7-23)', async () => {
    const { loaded, service } = await liveD01();
    const food = (await loaded.db.get<{ id: string }>(`SELECT id FROM categories WHERE name = 'Food & Groceries'`))!.id;
    const recorded = await loaded.services.transactions.record({
      chip: 'Spent',
      amount: paise(1000),
      date: '2026-08-16',
      accountId: Object.values(loaded.accountIds)[0],
      categoryId: food,
    });
    if (!recorded.ok) throw new Error(recorded.error.rule);
    const before = await count(loaded.db, 'transactions');

    expect((await service.backup(folderAt('out'))).ok).toBe(true);

    expect(loaded.services.undo.current()).toEqual({ label: 'record' });
    expect(await loaded.services.undo.apply()).toEqual({ ok: true, value: undefined });
    expect(await count(loaded.db, 'transactions')).toBe(before - 1);
  });

  test.each(['write', 'readBack', 'verify'] as const)('T-121: a file port fault at %s leaves no file and no backup time', async (failAt) => {
    const { loaded, service } = await liveD01({ portOptions: { failAt } });
    const folder = folderAt('out');
    const made = await service.backup(folder);
    expect(made.ok).toBe(false);
    expect(listing(folder)).toEqual([]);
    expect((await facts(loaded.db)).last_backup_at).toBe(LIVE_BACKUP_AT);
  });

  /** A port whose read-back, as `verify` sees it, is `spoil(text)`; the file on disk is the true text. */
  function spoilingPort(spoil: (readBack: string) => Promise<string>): FilePort {
    const inner = createNodeFilePort({ root: userDir });
    return {
      ...inner,
      writeTextVerified: (folder, name, mime, text, verify) =>
        inner.writeTextVerified(folder, name, mime, text, async (readBack) => verify(await spoil(readBack))),
    };
  }

  test('T-121: the verify decodes the read-back in full: a header with a wrong table count and the same checksum deletes the file', async () => {
    const { loaded, service } = await liveD01({ port: spoilingPort(async (t) => t.replace('"counts":{', '"counts":{"zz":0,')) });
    const folder = folderAt('out');
    expect(await service.backup(folder)).toMatchObject({ ok: false, error: { rule: 'backup_verify_failed' } });
    expect(listing(folder)).toEqual([]);
    expect((await facts(loaded.db)).last_backup_at).toBe(LIVE_BACKUP_AT);
  });

  test('T-121: the verify compares the checksum: another whole, valid backup read back deletes the file', async () => {
    const other = (t: string) =>
      reencoded(t, (tables) => {
        const prefs = tables.preferences;
        prefs.rows[0][prefs.columns.indexOf('palette')] = 'ink';
      });
    const { loaded, service } = await liveD01({ port: spoilingPort(other) });
    const folder = folderAt('out');
    expect(await service.backup(folder)).toMatchObject({ ok: false, error: { rule: 'backup_verify_failed' } });
    expect(listing(folder)).toEqual([]);
    expect((await facts(loaded.db)).last_backup_at).toBe(LIVE_BACKUP_AT);
  });

  test('D-C11: a live database missing a backup table refuses with snapshot_invalid and writes no file', async () => {
    const { loaded, service } = await liveD01();
    await loaded.db.exec('DROP TABLE spending_limits');
    const folder = folderAt('out');
    const made = await service.backup(folder);
    expect(made).toMatchObject({ ok: false, error: { rule: 'snapshot_invalid', cause: 'missing_table spending_limits' } });
    expect(listing(folder)).toEqual([]);
    expect((await facts(loaded.db)).last_backup_at).toBe(LIVE_BACKUP_AT);
  });

  test('a live table with a column this version does not have refuses with snapshot_invalid and writes no file', async () => {
    const { loaded, service } = await liveD01();
    await loaded.db.exec('ALTER TABLE payees ADD COLUMN colour TEXT');
    const folder = folderAt('out');
    expect(await service.backup(folder)).toMatchObject({ ok: false, error: { rule: 'snapshot_invalid', cause: 'schema_mismatch' } });
    expect(listing(folder)).toEqual([]);
  });

  test('a cell that is not text, a safe integer or NULL refuses with snapshot_invalid and writes no file', async () => {
    const { loaded, service } = await liveD01();
    await loaded.db.exec('PRAGMA ignore_check_constraints = ON');
    await loaded.db.run(`UPDATE accounts SET sort_order = 2.5 WHERE id = ?`, [Object.values(loaded.accountIds)[0]]);
    const folder = folderAt('out');
    expect(await service.backup(folder)).toMatchObject({ ok: false, error: { rule: 'snapshot_invalid' } });
    expect(listing(folder)).toEqual([]);
  });
});

describe('inspect', () => {
  test('returns the date, the transaction count, the schema version and the checksum', async () => {
    const { source, file, text } = await sourceBackup(buildD02);
    const { service } = await liveD01();
    const inspected = await service.inspect(file);
    expect(inspected).toEqual({
      ok: true,
      value: {
        createdAt: SOURCE_BACKUP_AT,
        transactions: await count(source.db, 'transactions'),
        schemaVersion: 1,
        checksum: parts(text).header.checksum,
      },
    });
  });

  test('T-121 (EX-13): a file cut in half is refused as backup_corrupt', async () => {
    const { text } = await sourceBackup(buildD01);
    const { service } = await liveD01();
    const half = writeFile('half.json', text.slice(0, Math.floor(text.length / 2)));
    expect(await service.inspect(half)).toMatchObject({ ok: false, error: { rule: 'backup_corrupt' } });
  });

  test('T-118: a file of schema version 2 is refused as backup_newer', async () => {
    const { text } = await sourceBackup(buildD01);
    const { service } = await liveD01();
    const newer = writeFile('newer.json', await reencoded(text, () => undefined, 2));
    expect(await service.inspect(newer)).toMatchObject({ ok: false, error: { rule: 'backup_newer' } });
  });

  test('a file over 32 MiB is refused before it is read', async () => {
    const { service } = await liveD01();
    const big = writeFile('big.json', 'x'.repeat(32 * 1024 * 1024 + 1));
    expect(await service.inspect(big)).toMatchObject({ ok: false, error: { rule: 'file_too_large' } });
  });
});

describe('T-75: backup then restore into a D-01 install with another first-launch time', () => {
  test.each([
    ['D-02', buildD02],
    ['D-02B', buildD02Bills],
    ['D-06', buildD06],
    ['D-08', buildD08],
  ])('%s: the portable dump equals the source, rowid order kept, device facts kept', async (_name, build) => {
    const { source, file } = await sourceBackup(build);
    const target = await liveD01();
    const before = await facts(target.loaded.db);
    const checksum = await inspectedChecksum(target.service, file);

    expect(await target.service.restore(file, { checksum })).toEqual({ ok: true, value: undefined });

    expect(await portableDump(target.loaded.db)).toBe(await portableDump(source.db));
    expect(await rowidOrder(target.loaded.db)).toEqual(await rowidOrder(source.db));
    const after = await facts(target.loaded.db);
    expect(after).toEqual({
      install_id: before.install_id,
      last_migration_at: before.last_migration_at,
      canonical_version: before.canonical_version + 1,
      schema_version: 1,
      last_backup_at: LIVE_BACKUP_AT,
    });
    expect(after.install_id).not.toBe((await facts(source.db)).install_id);
    // The device keeps its own system rows' first-launch time.
    const systemTimes = await target.loaded.db.all<{ created_at: string }>(`SELECT created_at FROM accounts WHERE is_system = 1`);
    expect(systemTimes.map((r) => r.created_at)).toEqual([LATER, LATER]);
    expect(stagingOnDisk()).toBe(false);
  });

  test('a restore clears a pending Undo', async () => {
    const { file } = await sourceBackup(buildD01);
    const target = await liveD01();
    const food = (await target.loaded.db.get<{ id: string }>(`SELECT id FROM categories WHERE name = 'Food & Groceries'`))!.id;
    const recorded = await target.loaded.services.transactions.record({
      chip: 'Spent',
      amount: paise(1000),
      date: '2026-08-16',
      accountId: Object.values(target.loaded.accountIds)[0],
      categoryId: food,
    });
    expect(recorded.ok).toBe(true);
    expect(target.loaded.services.undo.current()).toEqual({ label: 'record' });

    const checksum = await inspectedChecksum(target.service, file);
    expect((await target.service.restore(file, { checksum })).ok).toBe(true);
    expect(target.loaded.services.undo.current()).toBeNull();
  });

  test('stage alone returns a checked staging database at this version; the caller removes it', async () => {
    const { source, text } = await sourceBackup(buildD02);
    const { service } = await liveD01();
    const staged = await service.stage(text);
    if (!staged.ok) throw new Error(staged.error.rule);
    expect(await portableDump(staged.value)).toBe(await portableDump(source.db));
    expect((await facts(staged.value)).schema_version).toBe(1);
    expect(stagingOnDisk()).toBe(true);
  });
});

describe('restore refusals leave the live data as it was (T-118, T-120)', () => {
  async function expectUntouched(target: Built, run: () => Promise<unknown>): Promise<void> {
    const dump = await canonicalDump(target.loaded.db);
    await run();
    expect(await canonicalDump(target.loaded.db)).toBe(dump);
    expect(stagingOnDisk()).toBe(false);
  }

  test('T-118: a file of schema version 2 is refused as backup_newer', async () => {
    const { text } = await sourceBackup(buildD01);
    const target = await liveD01();
    const newerText = await reencoded(text, () => undefined, 2);
    const newer = writeFile('newer.json', newerText);
    await expectUntouched(target, async () => {
      const result = await target.service.restore(newer, { checksum: parts(newerText).header.checksum as string });
      expect(result).toMatchObject({ ok: false, error: { rule: 'backup_newer' } });
    });
  });

  test('T-120: a staging check failure (an over-refund, checksum recomputed) is refused and logged by code only', async () => {
    const { source, text } = await sourceBackup(buildD06);
    const target = await liveD01();
    const spy = countingWriter(target.loaded.db);
    target.service = serviceFor(target.loaded.db, target.loaded.services.undo, { writer: spy.writer }).service;
    let backId = '';
    let spoiledAmount = 0;
    const edited = await reencoded(text, (tables) => {
      const t = tables.transactions;
      const [idAt, kindAt, amountAt, parentAt] = ['id', 'kind', 'amount_paise', 'back_of_id'].map((c) => t.columns.indexOf(c));
      const back = t.rows.find((row) => row[kindAt] === 'back')!;
      const parent = t.rows.find((row) => row[idAt] === back[parentAt])!;
      backId = back[idAt] as string;
      spoiledAmount = (parent[amountAt] as number) + 1;
      back[amountAt] = spoiledAmount;
    });
    const file = writeFile('over-refund.json', edited);
    await expectUntouched(target, async () => {
      const result = await target.service.restore(file, { checksum: parts(edited).header.checksum as string });
      expect(result).toMatchObject({ ok: false, error: { type: 'StorageError', rule: 'restore_check_failed' } });
      if (result.ok) return;
      expect((result.error as { cause: string }).cause).toMatch(/INV-06/);
    });
    expect(spy.replaceCalls()).toBe(0);

    const logged = await target.loaded.db.all<Record<string, unknown>>('SELECT event, rule, table_name, record_id FROM diagnostics_log');
    expect(logged).toContainEqual({ event: 'invariant_failure', rule: 'INV-06', table_name: 'transactions', record_id: expect.stringMatching(UUID) });
    // PL7-24: codes, table names and IDs only: no file name, account name, note or amount.
    const names = (await source.db.all<{ name: string }>('SELECT name FROM accounts WHERE is_system = 0')).map((r) => r.name);
    const flat = JSON.stringify(logged);
    for (const secret of ['over-refund', 'pf-backup', '.json', String(spoiledAmount), ...names]) expect(flat).not.toContain(secret);
    for (const row of logged) expect(row.record_id === null || UUID.test(row.record_id as string)).toBe(true);
    expect(backId).toMatch(UUID);
  });

  test('T-120: a stored bill row marked matched with no transaction is refused by INV-08 in staging', async () => {
    const { text } = await sourceBackup(buildD02Bills);
    const target = await liveD01();
    const spy = countingWriter(target.loaded.db);
    target.service = serviceFor(target.loaded.db, target.loaded.services.undo, { writer: spy.writer }).service;
    const edited = await reencoded(text, (tables) => {
      const bills = tables.commitments;
      const occ = tables.commitment_occurrences;
      const row: Record<string, unknown> = {
        id: '00000000-0000-4000-8000-0000000000aa',
        commitment_id: bills.rows[0][bills.columns.indexOf('id')],
        due_date: '2026-08-01',
        expected_amount_paise: 100000,
        status: 'matched',
        matched_transaction_id: null,
        matched_at: null,
      };
      occ.rows.push(occ.columns.map((c) => row[c] as unknown));
    });
    const file = writeFile('bill.json', edited);
    await expectUntouched(target, async () => {
      const result = await target.service.restore(file, { checksum: parts(edited).header.checksum as string });
      expect(result).toMatchObject({ ok: false, error: { rule: 'restore_check_failed', cause: 'INV-08' } });
    });
    expect(spy.replaceCalls()).toBe(0);
  });

  test('a second copy of a system row (skipped by the load) is refused by the count check', async () => {
    const { text } = await sourceBackup(buildD01);
    const target = await liveD01();
    const edited = await reencoded(text, (tables) => {
      const a = tables.accounts;
      const idAt = a.columns.indexOf('id');
      a.rows.push([...a.rows.find((row) => row[idAt] === SYSTEM_IDS.outside)!]);
    });
    const file = writeFile('twice.json', edited);
    await expectUntouched(target, async () => {
      const result = await target.service.restore(file, { checksum: parts(edited).header.checksum as string });
      expect(result).toMatchObject({ ok: false, error: { rule: 'backup_counts' } });
    });
  });

  test.each(BULK_STEPS.map((step) => [step]))('T-120: a replaceAll fault at %s is refused', async (step: BulkStep) => {
    const { file } = await sourceBackup(buildD02);
    const loaded = await loadDataset(buildD01());
    keep(loaded.db);
    const writer = createWriter(loaded.db, { clock: testClock(LATER), bulkSeams: { failAt: step } });
    const target: Built = { loaded, ...serviceFor(loaded.db, loaded.services.undo, { writer }) };
    const checksum = await inspectedChecksum(target.service, file);
    await expectUntouched(target, async () => {
      expect(await target.service.restore(file, { checksum })).toMatchObject({
        ok: false,
        error: { rule: 'write_failed', cause: 'InjectedFault' },
      });
    });
  });

  test('T-120: a corrupt checksum is refused as backup_corrupt', async () => {
    const { text } = await sourceBackup(buildD02);
    const target = await liveD01();
    // One payload character changed; the header (and its checksum) kept.
    const spoiled = text.replace('"berry"', '"bxrry"');
    expect(spoiled).not.toBe(text);
    const file = writeFile('spoiled.json', spoiled);
    await expectUntouched(target, async () => {
      expect(await target.service.inspect(file)).toMatchObject({ ok: false, error: { rule: 'backup_corrupt' } });
      const result = await target.service.restore(file, { checksum: parts(text).header.checksum as string });
      expect(result).toMatchObject({ ok: false, error: { rule: 'backup_corrupt' } });
    });
  });

  test('restore_stale: the file changed after inspect', async () => {
    const { file } = await sourceBackup(buildD01, folderAt('one'));
    const { text: other } = await sourceBackup(buildD02, folderAt('two'));
    const target = await liveD01();
    const checksum = await inspectedChecksum(target.service, file);
    writeFileSync(file.uri, other, 'utf8');
    await expectUntouched(target, async () => {
      expect(await target.service.restore(file, { checksum })).toMatchObject({
        ok: false,
        error: { type: 'ConstraintViolation', rule: 'restore_stale' },
      });
    });
  });

  test('PL7-28: a leftover staging file with stale rows does not leak into the next restore', async () => {
    const { source: stale } = await sourceBackup(buildD08, folderAt('stale'));
    const { source, file } = await sourceBackup(buildD02);
    const target = await liveD01();
    const checksum = await inspectedChecksum(target.service, file);
    // What a killed restore leaves: a staging file holding another install's rows, its handle still open.
    const read = await stale.db.transaction((tx) => readSnapshot(tx));
    if (!read.ok) throw new Error(read.error.rule);
    const leftover = await openStaging(files, ddlFor(1), { schemaVersion: 1, at: LATER });
    await loadSnapshot(leftover, read.value, await tableSpecs(leftover));
    expect(await count(leftover, 'transactions')).toBe(await count(stale.db, 'transactions'));

    expect(await target.service.restore(file, { checksum })).toEqual({ ok: true, value: undefined });
    expect(await portableDump(target.loaded.db)).toBe(await portableDump(source.db));
    expect(stagingOnDisk()).toBe(false);
  });
});

describe('T-119: a v1 backup restored into a "v2 build" (test-only chain)', () => {
  const ADD_COLUMN: Migration = {
    from: 1,
    to: 2,
    async up(ex) {
      await ex.exec('ALTER TABLE payees ADD COLUMN colour TEXT');
    },
  };

  test('is migrated in staging and restored; balances equal the source', async () => {
    const { source, file } = await sourceBackup(buildD02);
    mockSchemaVersion = 2;
    const live = keep(await files.open('live.db'));
    const clock = testClock(LATER);
    const made = await initializeDatabase(live, { clock, newId: seededIdGenerator('v2-build'), files, registry: [ADD_COLUMN] });
    expect(made).toEqual({ ok: true, value: { created: true } });
    await live.run('UPDATE app_meta SET last_migration_at = ? WHERE id = 1', [LIVE_MIGRATED_AT]);
    const writer = createWriter(live, { clock });
    const { service } = serviceFor(live, createUndoService({ writer }), { writer, registry: [ADD_COLUMN] });

    const inspected = await service.inspect(file);
    expect(inspected).toMatchObject({ ok: true, value: { schemaVersion: 1 } });
    if (!inspected.ok) return;
    expect(await service.restore(file, { checksum: inspected.value.checksum })).toEqual({ ok: true, value: undefined });

    expect((await facts(live)).schema_version).toBe(2);
    // Staging's own migration stamped LATER; the live install keeps its own time.
    expect((await facts(live)).last_migration_at).toBe(LIVE_MIGRATED_AT);
    expect(await count(live, 'payees WHERE colour IS NOT NULL')).toBe(0);
    expect(await count(live, 'payees')).toBe(await count(source.db, 'payees'));
    const balances = async (db: SqlDatabase) =>
      (await createAccountService({ db, clock, newId: seededIdGenerator('read'), writer: createWriter(db, { clock }) }).listWithBalances(true)).map(
        (a) => [a.account.id, a.account.name, a.balance],
      );
    expect(await balances(live)).toEqual(await balances(source.db));
    expect(stagingOnDisk()).toBe(false);
  });
});

describe('review round 1', () => {
  test('restore keeps a non-null live last_migration_at (PL7-4)', async () => {
    const { file } = await sourceBackup(buildD02);
    const target = await liveD01();
    expect((await facts(target.loaded.db)).last_migration_at).toBe(LIVE_MIGRATED_AT);
    const checksum = await inspectedChecksum(target.service, file);
    expect((await target.service.restore(file, { checksum })).ok).toBe(true);
    expect((await facts(target.loaded.db)).last_migration_at).toBe(LIVE_MIGRATED_AT);
  });

  test('a first inspect while a staging database is open leaves that staging intact', async () => {
    const { source, file, text } = await sourceBackup(buildD02);
    const holder = await liveD01();
    const staged = await holder.service.stage(text);
    if (!staged.ok) throw new Error(staged.error.rule);
    // A second service has no cached schema, so its inspect builds one.
    const other = serviceFor(holder.loaded.db, holder.loaded.services.undo).service;
    expect((await other.inspect(file)).ok).toBe(true);
    expect(stagingOnDisk()).toBe(true);
    expect(await count(staged.value, 'transactions')).toBe(await count(source.db, 'transactions'));
  });

  test('a backup time written between the restore\'s start and its replace is kept (facts read inside the transaction)', async () => {
    const { file } = await sourceBackup(buildD02);
    const loaded = await loadDataset(buildD01());
    keep(loaded.db);
    await loaded.db.run('UPDATE preferences SET last_backup_at = ? WHERE id = 1', [LIVE_BACKUP_AT]);
    const inner = createWriter(loaded.db, { clock: testClock(LATER) });
    const RACE_AT = '2026-12-28T09:31:00+05:30';
    const racing: Writer = {
      ...inner,
      async replaceAll(...args) {
        // A backup that finishes after the service read the device facts.
        expect(await inner.recordBackupTime(RACE_AT)).toEqual({ ok: true, value: undefined });
        return inner.replaceAll(...args);
      },
    };
    const { service } = serviceFor(loaded.db, loaded.services.undo, { writer: racing });
    const checksum = await inspectedChecksum(service, file);
    expect((await service.restore(file, { checksum })).ok).toBe(true);
    expect((await facts(loaded.db)).last_backup_at).toBe(RACE_AT);
  });

  test('PL7-24: a staging finding whose ID is not a UUID or a system ID is logged without the ID', async () => {
    const { text } = await sourceBackup(buildD06);
    const target = await liveD01();
    const SECRET = 'Secret note text';
    const edited = await reencoded(text, (tables) => {
      const t = tables.transactions;
      const [idAt, kindAt, amountAt, parentAt] = ['id', 'kind', 'amount_paise', 'back_of_id'].map((c) => t.columns.indexOf(c));
      const back = t.rows.find((row) => row[kindAt] === 'back')!;
      const parent = t.rows.find((row) => row[idAt] === back[parentAt])!;
      for (const row of t.rows) if (row[parentAt] === parent[idAt]) row[parentAt] = SECRET;
      parent[idAt] = SECRET;
      back[amountAt] = (parent[amountAt] as number) + 1;
    });
    const file = writeFile('secret-id.json', edited);
    const result = await target.service.restore(file, { checksum: parts(edited).header.checksum as string });
    expect(result).toMatchObject({ ok: false, error: { rule: 'restore_check_failed' } });
    const logged = await target.loaded.db.all<Record<string, unknown>>('SELECT event, rule, table_name, record_id FROM diagnostics_log');
    expect(logged).toContainEqual({ event: 'invariant_failure', rule: 'INV-06', table_name: 'transactions', record_id: null });
    expect(JSON.stringify(logged)).not.toContain(SECRET);
  });

  test('a failed backup-time write does not fail the verified backup', async () => {
    const loaded = await loadDataset(buildD01());
    keep(loaded.db);
    const inner = createWriter(loaded.db, { clock: testClock(LATER) });
    const failing: Writer = { ...inner, recordBackupTime: async () => ({ ok: false, error: storageError('write_failed', 'InjectedFault') }) };
    const { service } = serviceFor(loaded.db, loaded.services.undo, { writer: failing });
    const folder = folderAt('out');
    const made = await service.backup(folder);
    expect(made).toMatchObject({ ok: true, value: { createdAt: LATER } });
    expect(listing(folder)).toEqual(['pf-backup-2026-12-28-0930.json']);
    expect((await facts(loaded.db)).last_backup_at).toBeNull();
  });

  test('a file whose user account is marked as a system row is refused by the load as backup_corrupt', async () => {
    const { text } = await sourceBackup(buildD01);
    const target = await liveD01();
    const edited = await reencoded(text, (tables) => {
      const a = tables.accounts;
      const [idAt, markAt] = ['id', 'is_system'].map((c) => a.columns.indexOf(c));
      a.rows.find((row) => !Object.values(SYSTEM_IDS).includes(row[idAt] as never))![markAt] = 1;
    });
    const file = writeFile('marked.json', edited);
    const dump = await canonicalDump(target.loaded.db);
    expect(await target.service.restore(file, { checksum: parts(edited).header.checksum as string })).toMatchObject({
      ok: false,
      error: { type: 'ConstraintViolation', rule: 'backup_corrupt' },
    });
    expect(await canonicalDump(target.loaded.db)).toBe(dump);
    expect(stagingOnDisk()).toBe(false);
  });

  test('a row that breaks a schema CHECK is refused as restore_check_failed, the constraint as cause', async () => {
    const { text } = await sourceBackup(buildD01);
    const target = await liveD01();
    const edited = await reencoded(text, (tables) => {
      const a = tables.accounts;
      const [idAt, nameAt] = ['id', 'name'].map((c) => a.columns.indexOf(c));
      const row = a.rows.find((r) => !Object.values(SYSTEM_IDS).includes(r[idAt] as never))!;
      row[nameAt] = ` ${row[nameAt] as string}`;
    });
    const file = writeFile('padded.json', edited);
    const dump = await canonicalDump(target.loaded.db);
    const result = await target.service.restore(file, { checksum: parts(edited).header.checksum as string });
    expect(result).toMatchObject({ ok: false, error: { type: 'StorageError', rule: 'restore_check_failed' } });
    if (!result.ok) expect((result.error as { cause: string }).cause).toMatch(/^CHECK constraint failed/);
    expect(await canonicalDump(target.loaded.db)).toBe(dump);
    expect(stagingOnDisk()).toBe(false);
  });

  test('a staging migration that fails is refused as restore_check_failed, the live data untouched', async () => {
    const { file } = await sourceBackup(buildD02);
    const loaded = await loadDataset(buildD01());
    keep(loaded.db);
    const broken: Migration = { from: 1, to: 2, up: (ex) => ex.exec('SELECT nothing FROM nowhere') };
    const { service } = serviceFor(loaded.db, loaded.services.undo, { registry: [broken] });
    const checksum = await inspectedChecksum(service, file);
    const dump = await canonicalDump(loaded.db);
    const result = await service.restore(file, { checksum });
    expect(result).toMatchObject({ ok: false, error: { type: 'StorageError', rule: 'restore_check_failed' } });
    if (!result.ok) expect((result.error as { cause: string }).cause).toMatch(/^migration_failed_v2/);
    expect(await canonicalDump(loaded.db)).toBe(dump);
    expect(stagingOnDisk()).toBe(false);
  });

  test('a device fault while inspect builds the schema is a read refusal, not a save refusal', async () => {
    const { file } = await sourceBackup(buildD01);
    const loaded = await loadDataset(buildD01());
    keep(loaded.db);
    const faulty: DatabaseFiles = { ...files, open: async () => Promise.reject(Object.assign(new Error('disk'), { code: 'EIO' })) };
    const { service } = serviceFor(loaded.db, loaded.services.undo, { files: faulty });
    expect(await service.inspect(file)).toMatchObject({ ok: false, error: { rule: 'file_read_failed', cause: 'EIO' } });
  });
});
