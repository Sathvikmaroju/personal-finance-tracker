/** @jest-environment node */
/// <reference types="node" />
/**
 * Recovery services and the startup outcome (Phase 7 Task 18b; PL7-16, D-C8, D-C9, D-C11; T-124 to T-126 at
 * service level). Real files in a temporary folder through the Node adapters. Oracles are file bytes, plain SQL and
 * the source dataset's `portableDump`; never the recovery code.
 */
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initializeDatabase } from '../../data/bootstrap';
import { ddlFor, type Migration } from '../../data/migrations/registry';
import { DAMAGED_NAME, loadSnapshot, openStaging, portableDump, readSnapshot, STAGING_NAME, tableSpecs } from '../../data/portability/snapshot';
import { SCHEMA_VERSION } from '../../data/schema/v1';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { checkDatabase, runStartupChecks } from '../../data/startupChecks';
import { decodeBackup, encodeBackup } from '../../domain/portability/backupFormat';
import { parseCsv } from '../../domain/portability/csv';
import type { TableSpec } from '../../domain/portability/types';
import { storageError } from '../../domain/errors';
import { err, ok } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD02Bills } from '../../testfixtures/d02bills';
import { nodeHasher } from '../../testfixtures/hash';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { createNodeFilePort, type NodeFilePort } from '../../testfixtures/nodeFilePort';
import { createBackupReader } from '../backupService';
import type { FileRef } from '../files/filePort';
import {
  createRecoveryService,
  openForStartup,
  resolveSplitMove,
  type BackupReader,
  type RecoveryService,
} from '../recoveryService';

jest.setTimeout(180000);

/**
 * Names the mover reports as absent although they are there. Native `exists` of `expo-file-system` answers false
 * when its permission check fails, not only for a missing file (`FileSystemFile.kt`).
 */
const mockUnseen = new Set<string>();

jest.mock('../../data/sqlite/sqlDatabase', () => {
  const actual = jest.requireActual('../../data/sqlite/sqlDatabase');
  return {
    ...actual,
    createDatabaseFiles: (backend: import('../../data/sqlite/sqlDatabase').DatabaseFileBackend, liveName: string) => {
      const mover = backend.mover!;
      return actual.createDatabaseFiles(
        { ...backend, mover: { ...mover, size: async (n: string) => (mockUnseen.has(n) ? null : mover.size(n)) } },
        liveName,
      );
    },
  };
});

const LIVE = 'live.db';
/** This install's first launch: not the backup source's. */
const LATER = '2026-12-28T09:30:00+05:30';
const LIVE_BACKUP_AT = '2026-12-01T08:00:00+05:30';
const PLACEHOLDER_ID = '00000000-0000-0000-0000-000000000000';
const SHEET_TABLES = ['accounts', 'categories', 'payees', 'commitments', 'transactions'];

const clock = testClock(LATER);

/** One backup of D-02B, made once: its text and what a restore of it must equal. */
let backupText = '';
let backupDump = '';
let backupRows = 0;
let specs: TableSpec[] = [];
/** A file image of D-02B, for a live database with real rows. */
let seededImage: Buffer;

beforeAll(async () => {
  const source = await loadDataset(buildD02Bills());
  const read = await readSnapshot(source.db);
  if (!read.ok) throw new Error(read.error.rule);
  backupRows = read.value.transactions.rows.length;
  backupText = await encodeBackup(
    {
      format: 'personal-finance-tracker-backup',
      formatVersion: 1,
      schemaVersion: SCHEMA_VERSION,
      appVersion: '1.0.0',
      createdAt: ANCHOR_TIMESTAMP,
    },
    read.value,
    nodeHasher,
  );
  backupDump = await portableDump(source.db);
  specs = await tableSpecs(source.db);
  const folder = mkdtempSync(join(tmpdir(), 'pf-recovery-image-'));
  const image = join(folder, 'image.db');
  await source.db.exec(`VACUUM INTO '${image.replace(/\\/g, '/')}'`);
  // The app's database is in WAL mode, so an open changes no byte of this image.
  const wal = new DatabaseSync(image);
  wal.exec('PRAGMA journal_mode = WAL');
  wal.close();
  seededImage = readFileSync(image);
  rmSync(folder, { recursive: true, force: true });
  await source.db.close();
});

let dir = '';
let picked = '';
let files: DatabaseFiles;
let port: NodeFilePort;
const opened: SqlDatabase[] = [];

beforeEach(() => {
  mockUnseen.clear();
  dir = mkdtempSync(join(tmpdir(), 'pf-recovery-'));
  picked = join(dir, 'picked');
  mkdirSync(picked);
  files = createNodeDatabaseFiles(dir, LIVE);
  port = createNodeFilePort({ root: picked });
});

afterEach(async () => {
  jest.restoreAllMocks();
  for (const name of [LIVE, DAMAGED_NAME, STAGING_NAME]) {
    if (existsSync(join(dir, name))) await files.remove(name).catch(() => undefined);
  }
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(dir, { recursive: true, force: true });
});

/** A stand-in for `BackupService.inspect` and `.stage` (Task 16), from the same codec, staging and check pieces. */
function backupReader(): BackupReader {
  const decode = (text: string) => decodeBackup(text, SCHEMA_VERSION, () => specs, nodeHasher);
  return {
    async inspect(file) {
      const text = await port.readText(file, 32 * 1024 * 1024);
      if (!text.ok) return text;
      const decoded = await decode(text.value);
      if (!decoded.ok) return decoded;
      const { header, snapshot } = decoded.value;
      return ok({
        createdAt: header.createdAt,
        transactions: snapshot.transactions.rows.length,
        schemaVersion: header.schemaVersion,
        checksum: header.checksum,
      });
    },
    async stage(text) {
      const decoded = await decode(text);
      if (!decoded.ok) return decoded;
      const version = decoded.value.header.schemaVersion;
      const db = await openStaging(files, ddlFor(version), { schemaVersion: version, at: clock.nowTimestamp() });
      await loadSnapshot(db, decoded.value.snapshot, await tableSpecs(db));
      if ((await checkDatabase(db, { integrity: true })).length > 0) return err(storageError('restore_check_failed'));
      return ok(db);
    },
  };
}

function service(
  over: { files?: DatabaseFiles; registry?: readonly Migration[]; backup?: BackupReader } = {},
): RecoveryService {
  return createRecoveryService({
    files: over.files ?? files,
    liveName: LIVE,
    filePort: port,
    backup: over.backup ?? backupReader(),
    clock,
    newId: seededIdGenerator('recovery-new'),
    ...(over.registry ? { registry: over.registry } : {}),
  });
}

const path = (name: string) => join(dir, name);
const bytes = (name: string) => readFileSync(path(name));
/** The database folder without the picked folder and the `-shm` index, which holds no data. */
const listing = () => readdirSync(dir).filter((n) => n !== 'picked' && !n.endsWith('-shm')).sort();
const garbage = (label: string) => Buffer.from(`not a database: ${label}|`.repeat(300));
const put = (name: string, content: Buffer = garbage(name)) => writeFileSync(path(name), content);

function writeBackup(text = backupText, name = 'backup.json'): FileRef {
  writeFileSync(join(picked, name), text);
  return { uri: join(picked, name), name };
}

async function checksumOf(file: FileRef): Promise<string> {
  const inspected = await service().inspect(file);
  if (!inspected.ok) throw new Error(inspected.error.rule);
  return inspected.value.checksum;
}

async function restore(file: FileRef = writeBackup(), over: Parameters<typeof service>[0] = {}) {
  return service(over).restoreFromBackup(file, { checksum: await checksumOf(file) });
}

/** Runs SQL with foreign keys off, as damage from outside the app would. */
function damage(name: string, ...statements: (string | [string, ...(string | number | bigint)[]])[]) {
  const db = new DatabaseSync(path(name));
  db.exec('PRAGMA foreign_keys = OFF');
  for (const s of statements) {
    if (typeof s === 'string') db.exec(s);
    else db.prepare(s[0]).run(...s.slice(1));
  }
  db.close();
}

function sql<R>(name: string, query: string): R[] {
  const db = new DatabaseSync(path(name));
  const rows = db.prepare(query).all().map((row) => ({ ...row }) as R);
  db.close();
  return rows;
}

/** A readable live database holding D-02B, with its own device facts. */
function seededLive(): void {
  put(LIVE, seededImage);
  damage(
    LIVE,
    `UPDATE app_meta SET install_id = '11111111-2222-4333-8444-555555555555', canonical_version = 7`,
    `UPDATE preferences SET last_backup_at = '${LIVE_BACKUP_AT}'`,
  );
}

/** Overwrites the root page of one table, so that only reads of that table fail. */
function damagePage(name: string, table: string): void {
  const [{ page_size }] = sql<{ page_size: number }>(name, 'PRAGMA page_size');
  const [{ rootpage }] = sql<{ rootpage: number }>(name, `SELECT rootpage FROM sqlite_master WHERE name = '${table}'`);
  const handle = openSync(path(name), 'r+');
  writeSync(handle, Buffer.alloc(page_size, 0xab), 0, page_size, (rootpage - 1) * page_size);
  closeSync(handle);
}

const refused = (rule: string) => ({ ok: false, error: expect.objectContaining({ rule }) });

describe('resolveSplitMove (D-C9)', () => {
  const spies = () => [jest.spyOn(files, 'open'), jest.spyOn(files, 'exists'), jest.spyOn(files, 'reopenLive')];
  const uncalled = (list: ReturnType<typeof spies>) => list.forEach((spy) => expect(spy).not.toHaveBeenCalled());

  it('moves a lone aside -wal back beside the live database, opening nothing', async () => {
    put(LIVE);
    put(`${DAMAGED_NAME}-wal`, garbage('wal'));
    const probes = spies();

    expect(await resolveSplitMove(files, LIVE)).toBe('rejoined');

    uncalled(probes);
    expect(listing()).toEqual([LIVE, `${LIVE}-wal`]);
    expect(bytes(`${LIVE}-wal`).equals(garbage('wal'))).toBe(true);
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
  });

  it('rejoins a move killed between the -wal and the -journal', async () => {
    put(LIVE);
    put(`${LIVE}-journal`, garbage('journal'));
    put(`${DAMAGED_NAME}-wal`, garbage('wal'));

    expect(await resolveSplitMove(files, LIVE)).toBe('rejoined');
    expect(listing()).toEqual([LIVE, `${LIVE}-journal`, `${LIVE}-wal`]);
  });

  it('moves nothing when the live database has its own -wal', async () => {
    put(LIVE);
    put(`${LIVE}-wal`, garbage('newer'));
    put(`${DAMAGED_NAME}-wal`, garbage('older'));

    expect(await resolveSplitMove(files, LIVE)).toBe('unknown');
    expect(bytes(`${LIVE}-wal`).equals(garbage('newer'))).toBe(true);
    expect(bytes(`${DAMAGED_NAME}-wal`).equals(garbage('older'))).toBe(true);
  });

  it('says the aside is complete when the live database is missing, and creates nothing', async () => {
    put(DAMAGED_NAME);
    put(`${DAMAGED_NAME}-wal`);
    const probes = spies();

    expect(await resolveSplitMove(files, LIVE)).toBe('aside_complete');

    uncalled(probes);
    expect(listing()).toEqual([DAMAGED_NAME, `${DAMAGED_NAME}-wal`]);
  });

  it('is unknown for a lone aside sidecar with no live database', async () => {
    put(`${DAMAGED_NAME}-wal`);
    expect(await resolveSplitMove(files, LIVE)).toBe('unknown');
    expect(listing()).toEqual([`${DAMAGED_NAME}-wal`]);
  });

  it('is clean with nothing aside, opening nothing', async () => {
    put(LIVE);
    const probes = spies();
    expect(await resolveSplitMove(files, LIVE)).toBe('clean');
    uncalled(probes);
  });

  it('is clean after a restore: the app database live, the damaged one aside', async () => {
    seededLive();
    put(DAMAGED_NAME);
    expect(await resolveSplitMove(files, LIVE)).toBe('clean');
    expect(bytes(DAMAGED_NAME).equals(garbage(DAMAGED_NAME))).toBe(true);
  });

  it('does not take the empty file of a killed restore for a fresh install', async () => {
    const empty = await files.open(LIVE);
    await empty.close();
    put(DAMAGED_NAME);

    expect(await resolveSplitMove(files, LIVE)).toBe('aside_complete');
  });
});

describe('the startup outcome (T-124 to T-126)', () => {
  const start = (over: DatabaseFiles = files) =>
    openForStartup({ files: over, liveName: LIVE, clock, newId: seededIdGenerator('startup') });

  it('gives ok and the open database for a fresh install', async () => {
    const started = await start();
    expect(started.outcome).toEqual({ kind: 'ok' });
    expect(await started.db!.get('SELECT canonical_version AS v FROM app_meta')).toEqual({ v: 0 });
  });

  it('gives recovery for a file of random bytes, and changes no byte', async () => {
    put(LIVE);
    const started = await start();
    expect(started).toEqual({ outcome: { kind: 'recovery', checks: ['open_failed'] }, db: null });
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
  });

  it('gives recovery when the bootstrap cannot read the file', async () => {
    const failing: DatabaseFiles = {
      ...files,
      open: async (name) => {
        const db = await files.open(name);
        opened.push(db);
        return { ...db, get: () => Promise.reject(Object.assign(new Error('x'), { code: 'ERR_SQLITE_ERROR' })) };
      },
    };
    expect(await start(failing)).toEqual({ outcome: { kind: 'recovery', checks: ['ERR_SQLITE_ERROR'] }, db: null });
  });

  it('gives recovery with the check code for a foreign-key violation (T-125)', async () => {
    seededLive();
    damage(LIVE, `DELETE FROM categories WHERE id = (SELECT category_id FROM transactions WHERE kind = 'out' LIMIT 1)`);

    const started = await start();
    expect(started.db).toBeNull();
    expect(started.outcome).toEqual({ kind: 'recovery', checks: expect.arrayContaining(['foreign_key_check']) });
  });

  it('gives recovery with the check code for an over-refund written outside the app (T-126, INV-06)', async () => {
    seededLive();
    damage(LIVE, `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`);

    const started = await start();
    expect(started.outcome).toEqual({ kind: 'recovery', checks: expect.arrayContaining(['INV-06']) });
  });

  it('writes no log row into a database that fails its checks', async () => {
    seededLive();
    damage(LIVE, `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`);
    const before = bytes(LIVE);

    expect((await start()).outcome.kind).toBe('recovery');

    expect(sql(LIVE, 'SELECT rule FROM diagnostics_log')).toEqual([]);
    expect(bytes(LIVE).equals(before)).toBe(true);
  });

  it('opens a database with a flag-only finding, and logs it', async () => {
    seededLive();
    damage(
      LIVE,
      `INSERT INTO balance_checks (id, account_id, checked_at, user_reported_paise, app_balance_paise, difference_paise, ` +
        `outcome) SELECT 'bc-unlinked', id, '2026-08-01T10:00:00+05:30', 100, 0, 100, 'corrected' ` +
        `FROM accounts WHERE is_system = 0 LIMIT 1`,
    );

    const started = await start();

    expect(started.outcome).toEqual({ kind: 'ok' });
    expect(await started.db!.all('SELECT rule FROM diagnostics_log')).toEqual([{ rule: 'balance_check_link' }]);
    await started.db!.close();
  });

  it('gives recovery for a split move, without creating a live database', async () => {
    put(DAMAGED_NAME);
    expect(await start()).toEqual({ outcome: { kind: 'recovery', checks: ['aside_complete'] }, db: null });
    expect(listing()).toEqual([DAMAGED_NAME]);
  });

  it('gives newer for a newer schema, and no recovery action writes', async () => {
    seededLive();
    damage(LIVE, `UPDATE app_meta SET schema_version = ${SCHEMA_VERSION + 1}`);
    const before = bytes(LIVE);
    const file = writeBackup();

    expect(await start()).toEqual({ outcome: { kind: 'newer' }, db: null });
    expect(await restore(file)).toEqual(refused('newer_schema'));
    expect(await service().reset('start again')).toEqual(refused('newer_schema'));
    port.queuePick(['out']);
    const folder = await service().pickFolder();
    if (!folder.ok || folder.value === null) throw new Error('no folder');
    expect(await service().salvageCsv(folder.value)).toEqual(refused('newer_schema'));

    expect(bytes(LIVE).equals(before)).toBe(true);
    expect(listing()).toEqual([LIVE]);
    expect(readdirSync(join(picked, 'out'))).toEqual([]);
  });
});

describe('pickers and inspect', () => {
  it('returns null when the person cancels', async () => {
    port.queuePick(null, null);
    expect(await service().pickFolder()).toEqual(ok(null));
    expect(await service().pickBackup()).toEqual(ok(null));
  });

  it('returns the chosen backup', async () => {
    const file = writeBackup();
    port.queuePick(['backup.json']);
    expect(await service().pickBackup()).toEqual(ok(file));
  });

  it('gives the date, count, version and checksum beside a damaged live database', async () => {
    put(LIVE);
    const header = JSON.parse(backupText.slice(0, backupText.indexOf('\n'))) as { checksum: string };

    expect(await service().inspect(writeBackup())).toEqual(
      ok({ createdAt: ANCHOR_TIMESTAMP, transactions: backupRows, schemaVersion: SCHEMA_VERSION, checksum: header.checksum }),
    );
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
  });

  it('refuses a cut file', async () => {
    const cut = writeBackup(backupText.slice(0, Math.floor(backupText.length / 2)));
    expect(await service().inspect(cut)).toEqual(refused('backup_corrupt'));
  });
});

describe('restoreFromBackup', () => {
  it('refuses a file that changed after it was inspected, and changes nothing', async () => {
    put(LIVE);
    const result = await service().restoreFromBackup(writeBackup(), { checksum: 'f'.repeat(64) });
    expect(result).toEqual(refused('restore_stale'));
    expect(listing()).toEqual([LIVE]);
  });

  it('changes nothing and removes no file for a bad backup', async () => {
    seededLive();
    const before = bytes(LIVE);
    const good = await checksumOf(writeBackup());
    const bad = writeBackup(`${backupText.slice(0, -10)}0000000000`);

    expect(await service().restoreFromBackup(bad, { checksum: good })).toEqual(refused('backup_corrupt'));

    expect(listing()).toEqual([LIVE]);
    expect(bytes(LIVE).equals(before)).toBe(true);
  });

  /** An open that fails without touching the files, as a driver that refuses before it reads them. */
  function refuseFirstOpens() {
    const open = files.open;
    let moved = false;
    const move = files.moveAside!;
    jest.spyOn(files, 'moveAside').mockImplementation((from, to) => {
      moved = true;
      return move(from, to);
    });
    jest.spyOn(files, 'open').mockImplementation((name) =>
      name === LIVE && !moved ? Promise.reject(new Error('cannot open')) : open(name),
    );
  }

  // Not what real SQLite does: its startup open already folds or deletes an unreadable main's sidecars (accepted
  // limitation, D-C12, EX-14). `refuseFirstOpens` stands in for an open that fails before it touches the files.
  it('with a stand-in open that touches no file, moves a random-bytes file and its -wal aside unchanged', async () => {
    put(LIVE);
    put(`${LIVE}-wal`);
    refuseFirstOpens();
    const moveAside = jest.spyOn(files, 'moveAside');

    expect(await restore()).toEqual(ok(undefined));

    expect(await moveAside.mock.results[0]!.value).toEqual(ok({ moved: [`${LIVE}-wal`, LIVE] }));
    expect(bytes(DAMAGED_NAME).equals(garbage(LIVE))).toBe(true);
    expect(bytes(`${DAMAGED_NAME}-wal`).equals(garbage(`${LIVE}-wal`))).toBe(true);
    const db = await files.open(LIVE);
    expect(await portableDump(db)).toBe(backupDump);
    // Nothing could be read from the damaged file.
    expect(await db.get('SELECT install_id, canonical_version FROM app_meta')).toEqual({
      install_id: PLACEHOLDER_ID,
      canonical_version: 1,
    });
    expect(existsSync(path(STAGING_NAME))).toBe(false);
  });

  it('keeps every byte of a random-bytes database; SQLite discards its unusable -wal at the open', async () => {
    put(LIVE);
    put(`${LIVE}-wal`);

    expect(await restore()).toEqual(ok(undefined));

    expect(bytes(DAMAGED_NAME).equals(garbage(LIVE))).toBe(true);
    expect(existsSync(path(`${DAMAGED_NAME}-wal`))).toBe(false);
    expect(await portableDump(await files.open(LIVE))).toBe(backupDump);
  });

  it('keeps the rows a -wal had committed beside a database with a destroyed header', async () => {
    seededLive();
    const writer = new DatabaseSync(path(LIVE));
    writer.exec('PRAGMA wal_autocheckpoint = 0');
    writer.exec(`UPDATE transactions SET note = 'only-in-the-wal' WHERE id = (SELECT MIN(id) FROM transactions)`);
    const main = bytes(LIVE);
    const wal = bytes(`${LIVE}-wal`);
    writer.close();
    main.fill(0xab, 0, 100);
    put(LIVE, main);
    put(`${LIVE}-wal`, wal);
    expect(main.includes('only-in-the-wal')).toBe(false);

    expect(await restore()).toEqual(ok(undefined));

    const saved = [DAMAGED_NAME, `${DAMAGED_NAME}-wal`].filter((name) => existsSync(path(name)));
    expect(saved.some((name) => bytes(name).includes('only-in-the-wal'))).toBe(true);
  });

  it('keeps a readable damaged database, and this device’s facts, over a backup of another install', async () => {
    seededLive();
    damage(
      LIVE,
      `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`,
      `UPDATE app_meta SET last_migration_at = '2026-03-04T05:06:07+05:30'`,
    );
    const damagedRows = sql(LIVE, 'SELECT * FROM transactions ORDER BY id');

    expect(await restore()).toEqual(ok(undefined));

    expect(sql(DAMAGED_NAME, 'SELECT * FROM transactions ORDER BY id')).toEqual(damagedRows);
    const db = await files.open(LIVE);
    expect(await portableDump(db)).toBe(backupDump);
    expect(await db.all('SELECT id FROM accounts WHERE is_system = 1 ORDER BY id')).toEqual([
      { id: 'outside' },
      { id: 'starting_balance' },
    ]);
    expect(await db.all('SELECT id FROM categories WHERE is_system = 1 ORDER BY id')).toEqual([
      { id: 'interest' },
      { id: 'not_recorded' },
    ]);
    expect(await db.get('SELECT install_id, canonical_version, last_migration_at FROM app_meta')).toEqual({
      install_id: '11111111-2222-4333-8444-555555555555',
      canonical_version: 8,
      last_migration_at: '2026-03-04T05:06:07+05:30',
    });
    expect(await db.get('SELECT last_backup_at AS at FROM preferences')).toEqual({ at: LIVE_BACKUP_AT });
    expect((await runStartupChecks(db, { clock })).ok).toBe(true);
    expect(await resolveSplitMove(createNodeDatabaseFiles(dir, LIVE), LIVE)).toBe('clean');
  });

  it('restores through the real BackupService reader, whose inspect and stage never open the live database', async () => {
    seededLive();
    damage(LIVE, `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`);
    const reader = createBackupReader({ files, filePort: port, hasher: nodeHasher, clock });
    const open = jest.spyOn(files, 'open');
    const file = writeBackup();

    const inspected = await reader.inspect(file);
    if (!inspected.ok) throw new Error(inspected.error.rule);
    expect(inspected.value).toEqual({ createdAt: ANCHOR_TIMESTAMP, transactions: backupRows, schemaVersion: SCHEMA_VERSION, checksum: inspected.value.checksum });
    const staged = await reader.stage(backupText);
    if (!staged.ok) throw new Error(staged.error.rule);
    expect(await portableDump(staged.value)).toBe(backupDump);
    await files.remove(STAGING_NAME);
    expect(open.mock.calls.map(([name]) => name)).not.toContain(LIVE);
    open.mockClear();

    expect(await service({ backup: reader }).restoreFromBackup(file, { checksum: inspected.value.checksum })).toEqual(ok(undefined));

    const db = await files.open(LIVE);
    expect(await portableDump(db)).toBe(backupDump);
    expect(await db.get('SELECT install_id FROM app_meta')).toEqual({ install_id: '11111111-2222-4333-8444-555555555555' });
    expect((await runStartupChecks(db, { clock })).ok).toBe(true);
    expect(existsSync(path(STAGING_NAME))).toBe(false);
  });

  it('refuses with move_target_exists and moves nothing when a saved copy is already there', async () => {
    seededLive();
    put(DAMAGED_NAME, garbage('earlier'));
    const before = sql(LIVE, 'SELECT * FROM transactions ORDER BY id');
    const copyToName = jest.spyOn(files, 'copyToName');
    const moveAside = jest.spyOn(files, 'moveAside');

    expect(await restore()).toEqual(refused('move_target_exists'));

    expect(copyToName).not.toHaveBeenCalled();
    expect(moveAside).not.toHaveBeenCalled();
    expect(bytes(DAMAGED_NAME).equals(garbage('earlier'))).toBe(true);
    expect(sql(LIVE, 'SELECT * FROM transactions ORDER BY id')).toEqual(before);
    expect(sql(LIVE, 'SELECT rule FROM diagnostics_log')).toEqual([]);
    expect(existsSync(path(STAGING_NAME))).toBe(false);
  });

  it.each(['-wal', '-journal'])('keeps a lone saved %s, which only start again removes', async (suffix) => {
    put(LIVE);
    put(DAMAGED_NAME + suffix, garbage('moved earlier'));
    const copyToName = jest.spyOn(files, 'copyToName');

    expect(await restore()).toEqual(refused('move_target_exists'));

    expect(copyToName).not.toHaveBeenCalled();
    expect(listing()).toEqual([LIVE, DAMAGED_NAME + suffix].sort());
    expect(bytes(DAMAGED_NAME + suffix).equals(garbage('moved earlier'))).toBe(true);
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);

    const removeSidecars = jest.spyOn(files, 'removeSidecars');
    expect(await service().reset('start again')).toEqual(ok(undefined));
    expect(removeSidecars).toHaveBeenCalledWith(DAMAGED_NAME);
    expect(existsSync(path(DAMAGED_NAME + suffix))).toBe(false);
  });

  it('passes a move_partial refusal through, and installs nothing', async () => {
    put(LIVE);
    jest.spyOn(files, 'moveAside').mockResolvedValue(err({ ...storageError('recovery_copy_failed', 'move_partial:-wal'), rule: 'move_partial' }));
    const copy = jest.spyOn(files, 'copy');

    expect(await restore()).toEqual(refused('move_partial'));

    expect(copy).not.toHaveBeenCalled();
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
  });

  it('moves the bytes of a database with a damaged page, after removing the half copy', async () => {
    seededLive();
    damagePage(LIVE, 'transactions');
    const before = bytes(LIVE);
    const remove = jest.spyOn(files, 'remove');
    const moveAside = jest.spyOn(files, 'moveAside');

    expect(await restore()).toEqual(ok(undefined));

    const removed = remove.mock.calls.findIndex(([name]) => name === DAMAGED_NAME);
    expect(removed).toBeGreaterThanOrEqual(0);
    expect(remove.mock.invocationCallOrder[removed]).toBeLessThan(moveAside.mock.invocationCallOrder[0]!);
    expect(bytes(DAMAGED_NAME).equals(before)).toBe(true);
    const db = await files.open(LIVE);
    expect(await portableDump(db)).toBe(backupDump);
    // The device facts were still readable.
    expect(await db.get('SELECT canonical_version AS v FROM app_meta')).toEqual({ v: 8 });
  });

  it('stops, and leaves no copy, when the copy of a readable database fails', async () => {
    seededLive();
    const before = sql(LIVE, 'SELECT * FROM transactions ORDER BY id');
    const real = files.copyToName;
    jest.spyOn(files, 'copyToName').mockImplementation(async (from, to) => {
      await real(from, to);
      throw new Error('database_copy_unverified');
    });
    const moveAside = jest.spyOn(files, 'moveAside');

    expect(await restore()).toEqual(refused('recovery_copy_failed'));

    expect(moveAside).not.toHaveBeenCalled();
    expect(existsSync(path(DAMAGED_NAME))).toBe(false);
    expect(sql(LIVE, 'SELECT * FROM transactions ORDER BY id')).toEqual(before);
  });

  it('never opens or probes the saved name before the move', async () => {
    put(LIVE);
    const calls: string[] = [];
    for (const method of ['open', 'exists'] as const) {
      const real = files[method] as (name: string) => Promise<never>;
      jest.spyOn(files, method).mockImplementation((name) => {
        calls.push(`${method} ${name}`);
        return real(name);
      });
    }
    const copyToName = jest.spyOn(files, 'copyToName');
    const realMove = files.moveAside!;
    jest.spyOn(files, 'moveAside').mockImplementation((from, to) => {
      calls.push('moveAside');
      return realMove(from, to);
    });

    expect(await restore()).toEqual(ok(undefined));

    expect(calls).toContain('moveAside');
    expect(calls.slice(0, calls.indexOf('moveAside')).filter((c) => c.includes(DAMAGED_NAME))).toEqual([]);
    expect(copyToName).not.toHaveBeenCalled();
  });

  describe('a mover that cannot see a file that is there', () => {
    const FOLDER = [LIVE, `${LIVE}-wal`, `${LIVE}-journal`, DAMAGED_NAME];
    const unseen = {
      ok: false,
      error: expect.objectContaining({ rule: 'recovery_restore_unavailable', cause: 'mover_unseen' }),
    };

    /** Every file of the database folder with its bytes. */
    const snapshot = () => listing().map((name) => [name, bytes(name).toString('base64')]);

    async function refusesAndTouchesNothing(): Promise<void> {
      const file = writeBackup();
      const before = snapshot();
      const writes = (['copy', 'copyToName', 'moveAside'] as const).map((method) => jest.spyOn(files, method));
      const remove = jest.spyOn(files, 'remove');

      expect(await restore(file)).toEqual(unseen);

      for (const write of writes) expect(write).not.toHaveBeenCalled();
      expect(remove.mock.calls.map(([name]) => name).filter((name) => name !== STAGING_NAME)).toEqual([]);
      expect(snapshot()).toEqual(before);
    }

    it('refuses over a damaged live database, the person’s only copy', async () => {
      put(LIVE);
      mockUnseen.add(LIVE);
      await refusesAndTouchesNothing();
      expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
    });

    it('does not copy over a live database that looks absent beside a saved copy', async () => {
      seededLive();
      put(DAMAGED_NAME, garbage('earlier'));
      mockUnseen.add(LIVE);
      await refusesAndTouchesNothing();
    });

    it('refuses when the whole folder looks empty', async () => {
      seededLive();
      put(DAMAGED_NAME, garbage('earlier'));
      FOLDER.forEach((name) => mockUnseen.add(name));
      await refusesAndTouchesNothing();
    });

    // Opening a missing database beside a lone sidecar deletes the sidecar, so this one is not probed.
    it.each(['-wal', '-journal'])('refuses a lone live %s without probing the database', async (suffix) => {
      put(LIVE + suffix);
      const exists = jest.spyOn(files, 'exists');
      const open = jest.spyOn(files, 'open');

      await refusesAndTouchesNothing();

      expect(exists.mock.calls.map(([name]) => name)).not.toContain(LIVE);
      expect(open.mock.calls.map(([name]) => name)).not.toContain(LIVE);
    });
  });

  it('refuses without moveAside, and changes nothing', async () => {
    put(LIVE);
    const file = writeBackup();
    const without: DatabaseFiles = { ...files, moveAside: undefined, asideState: undefined, undoMoveAside: undefined };

    expect(await restore(file, { files: without })).toEqual(refused('recovery_restore_unavailable'));
    expect(listing()).toEqual([LIVE]);
  });

  it('leaves the moved bytes aside, and no live file, when the copy onto live fails', async () => {
    put(LIVE);
    jest.spyOn(files, 'copy').mockRejectedValue(new Error('database_copy_unverified'));

    expect(await restore()).toEqual(refused('recovery_copy_failed'));

    expect(listing()).toEqual([DAMAGED_NAME]);
    expect(bytes(DAMAGED_NAME).equals(garbage(LIVE))).toBe(true);
    // The next start must open recovery, not a fresh install.
    expect(await resolveSplitMove(files, LIVE)).toBe('aside_complete');
  });

  it('installs the backup where there is no live database, and saves nothing', async () => {
    expect(await restore()).toEqual(ok(undefined));
    expect(existsSync(path(DAMAGED_NAME))).toBe(false);
    expect(await portableDump(await files.open(LIVE))).toBe(backupDump);
  });

  // The live file is already replaced, so no refusal is true here: the next start's checks decide the outcome.
  it('a restored database that fails the startup checks asks for a new start, not another file', async () => {
    put(LIVE);
    const reader = backupReader();
    const unchecked: BackupReader = {
      inspect: reader.inspect,
      async stage(text) {
        const staged = await reader.stage(text);
        if (staged.ok) await staged.value.run(`UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`);
        return staged;
      },
    };

    expect(await restore(writeBackup(), { backup: unchecked })).toEqual(ok('unchecked'));
    expect(bytes(DAMAGED_NAME).equals(garbage(LIVE))).toBe(true);
    // The restored file is in place: nothing is left that a second restore could use.
    expect(await service().canRestore()).toBe(false);
  });

  it('asks for a new start when the restored database cannot even be opened again', async () => {
    put(LIVE);
    jest.spyOn(files, 'reopenLive').mockRejectedValue(new Error('EIO'));

    expect(await restore()).toEqual(ok('unchecked'));

    expect(bytes(DAMAGED_NAME).equals(garbage(LIVE))).toBe(true);
    expect(await portableDump(await files.open(LIVE))).toBe(backupDump);
  });

  it('runs one restore at a time', async () => {
    seededLive();
    const file = writeBackup();
    const checksum = await checksumOf(file);
    const recoveryService = service();

    const results = await Promise.all([
      recoveryService.restoreFromBackup(file, { checksum }),
      recoveryService.restoreFromBackup(file, { checksum }),
    ]);

    expect(results).toEqual([ok(undefined), refused('move_target_exists')]);
    expect(await portableDump(await files.open(LIVE))).toBe(backupDump);
  });

  /** A live file as an interrupted attempt leaves it: opened once, with nothing in it. */
  async function emptyLive(): Promise<void> {
    await files.remove(LIVE);
    await (await files.open(LIVE)).close();
  }

  it('can be tried again after a failed restore, without start again', async () => {
    put(LIVE);
    jest.spyOn(files, 'copy').mockRejectedValueOnce(new Error('database_copy_unverified'));
    expect(await restore()).toEqual(refused('recovery_copy_failed'));
    expect(listing()).toEqual([DAMAGED_NAME]);
    expect(await service().canRestore()).toBe(true);
    const remove = jest.spyOn(files, 'remove');

    expect(await restore()).toEqual(ok(undefined));

    expect(remove.mock.calls.map(([name]) => name).filter((name) => name !== STAGING_NAME)).toEqual([]);
    expect(bytes(DAMAGED_NAME).equals(garbage(LIVE))).toBe(true);
    expect(await portableDump(await files.open(LIVE))).toBe(backupDump);
  });

  it('restores again over an empty live file left after an earlier restore', async () => {
    seededLive();
    expect(await restore()).toEqual(ok(undefined));
    const saved = bytes(DAMAGED_NAME);
    await emptyLive();
    expect(await service().canRestore()).toBe(true);
    const copyToName = jest.spyOn(files, 'copyToName');
    const moveAside = jest.spyOn(files, 'moveAside');

    expect(await restore()).toEqual(ok(undefined));

    expect(copyToName).not.toHaveBeenCalled();
    expect(moveAside).not.toHaveBeenCalled();
    expect(bytes(DAMAGED_NAME).equals(saved)).toBe(true);
    expect(await portableDump(await files.open(LIVE))).toBe(backupDump);
  });

  it('removes only the new live file when the copy onto an empty one fails', async () => {
    put(DAMAGED_NAME);
    await (await files.open(LIVE)).close();
    jest.spyOn(files, 'copy').mockRejectedValue(new Error('database_copy_unverified'));

    expect(await restore()).toEqual(refused('recovery_copy_failed'));

    expect(listing()).toEqual([DAMAGED_NAME]);
    expect(bytes(DAMAGED_NAME).equals(garbage(DAMAGED_NAME))).toBe(true);
  });

  it('refuses when the live schema reads empty over pages that may hold data', async () => {
    seededLive();
    const db = new DatabaseSync(path(LIVE));
    db.exec('PRAGMA writable_schema = ON');
    db.exec('DELETE FROM sqlite_master');
    db.close();
    expect(sql(LIVE, 'SELECT name FROM sqlite_master')).toEqual([]);
    put(DAMAGED_NAME, garbage('earlier'));
    const before = bytes(LIVE);

    expect(await service().canRestore()).toBe(false);
    expect(await restore()).toEqual(refused('move_target_exists'));
    expect(bytes(LIVE).equals(before)).toBe(true);
  });

  it('refuses an empty live file with no saved copy, and does not write over it', async () => {
    await (await files.open(LIVE)).close();
    const before = bytes(LIVE);

    expect(await service().canRestore()).toBe(false);
    expect(await restore()).toEqual(refused('recovery_copy_failed'));

    expect(listing()).toEqual([LIVE]);
    expect(bytes(LIVE).equals(before)).toBe(true);
  });

  it('refuses a lone saved sidecar with no live database', async () => {
    put(`${DAMAGED_NAME}-wal`);

    expect(await service().canRestore()).toBe(false);
    expect(await restore()).toEqual(refused('move_target_exists'));
    expect(listing()).toEqual([`${DAMAGED_NAME}-wal`]);
  });

  describe('canRestore', () => {
    it('is true while the saved-copy slot is free', async () => {
      put(LIVE);
      expect(await service().canRestore()).toBe(true);
      expect(listing()).toEqual([LIVE]);
    });

    it('is false for a damaged live database beside a saved copy', async () => {
      seededLive();
      put(DAMAGED_NAME);
      expect(await service().canRestore()).toBe(false);
    });

    it('is false without the move primitives, and for a newer schema', async () => {
      const without: DatabaseFiles = { ...files, moveAside: undefined, asideState: undefined, undoMoveAside: undefined };
      expect(await service({ files: without }).canRestore()).toBe(false);
      seededLive();
      damage(LIVE, `UPDATE app_meta SET schema_version = ${SCHEMA_VERSION + 1}`);
      expect(await service().canRestore()).toBe(false);
    });
  });

  it('carries the device facts in the copy itself, so a later failure cannot lose them', async () => {
    seededLive();
    jest.spyOn(files, 'reopenLive').mockRejectedValue(new Error('cannot reopen'));

    expect(await restore()).toEqual(ok('unchecked'));

    expect(sql(LIVE, 'SELECT install_id, canonical_version FROM app_meta')).toEqual([
      { install_id: '11111111-2222-4333-8444-555555555555', canonical_version: 8 },
    ]);
    expect(sql(LIVE, 'SELECT last_backup_at FROM preferences')).toEqual([{ last_backup_at: LIVE_BACKUP_AT }]);
  });

  it('leaves no half state when the facts cannot be written into staging', async () => {
    seededLive();
    const before = sql(LIVE, 'SELECT * FROM transactions ORDER BY id');
    const reader = backupReader();
    const failing: BackupReader = {
      inspect: reader.inspect,
      async stage(text) {
        const staged = await reader.stage(text);
        if (staged.ok) jest.spyOn(staged.value, 'transaction').mockRejectedValue(new Error('disk full'));
        return staged;
      },
    };
    const copy = jest.spyOn(files, 'copy');

    // The live database is already copied aside, so this is not a refusal that another file could get past.
    expect(await restore(writeBackup(), { backup: failing })).toEqual(ok('unchecked'));

    expect(copy).not.toHaveBeenCalled();
    expect(sql(LIVE, 'SELECT * FROM transactions ORDER BY id')).toEqual(before);
    expect(existsSync(path(STAGING_NAME))).toBe(false);
  });

  // The saved-copy slot is now full, so another file would only meet `move_target_exists`. The next start decides.
  it.each<[string, () => Promise<void>, readonly string[], boolean]>([
    ['left as it was', async () => {}, ['INV-06'], false],
    [
      'left empty',
      async () => {
        await files.remove(LIVE);
        await (await files.open(LIVE)).close();
      },
      ['aside_complete'],
      true,
    ],
  ])(
    'asks for a new start when the copy onto a live database %s fails after it was copied aside',
    async (_name, leave, checks, canRestoreThen) => {
      seededLive();
      damage(LIVE, `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`);
      let saved: Buffer | undefined;
      let spies: jest.SpyInstance[] = [];
      jest.spyOn(files, 'copy').mockImplementation(async () => {
        saved = bytes(DAMAGED_NAME);
        await leave();
        // From here on, nothing may open, write or remove the saved copy.
        spies = (['open', 'remove', 'copyToName', 'moveAside', 'undoMoveAside', 'removeSidecars'] as const).map((method) =>
          jest.spyOn(files, method),
        );
        throw new Error('database_copy_unverified');
      });
      const savedFiles = () => listing().filter((name) => name.startsWith(DAMAGED_NAME));

      expect(await restore()).toEqual(ok('unchecked'));

      expect(spies.flatMap((spy) => spy.mock.calls).flat()).not.toContain(DAMAGED_NAME);
      expect(savedFiles()).toEqual([DAMAGED_NAME]);
      expect(bytes(DAMAGED_NAME).equals(saved!)).toBe(true);

      // The app closes, then starts again over the same folder.
      await (await files.open(LIVE)).close();
      const next = createNodeDatabaseFiles(dir, LIVE);
      const open = jest.spyOn(next, 'open');
      const started = await openForStartup({ files: next, liveName: LIVE, clock, newId: seededIdGenerator('startup') });
      expect(started).toEqual({ outcome: { kind: 'recovery', checks: expect.any(Array) }, db: null });
      expect([...new Set(started.outcome.kind === 'recovery' ? started.outcome.checks : [])]).toEqual(checks);
      expect(await service({ files: next }).canRestore()).toBe(canRestoreThen);
      expect(open.mock.calls.flat()).not.toContain(DAMAGED_NAME);
      expect(savedFiles()).toEqual([DAMAGED_NAME]);
      expect(bytes(DAMAGED_NAME).equals(saved!)).toBe(true);
    },
  );

  it('keeps the live database when the copy onto it fails without a move', async () => {
    seededLive();
    const before = sql(LIVE, 'SELECT * FROM transactions ORDER BY id');
    jest.spyOn(files, 'copy').mockRejectedValue(new Error('database_copy_unverified'));

    expect(await restore()).toEqual(ok('unchecked'));

    expect(sql(LIVE, 'SELECT * FROM transactions ORDER BY id')).toEqual(before);
    expect(sql(DAMAGED_NAME, 'SELECT * FROM transactions ORDER BY id')).toEqual(before);
  });
});

describe('salvageCsv', () => {
  async function salvage() {
    port.queuePick(['out']);
    const folder = await service().pickFolder();
    if (!folder.ok || folder.value === null) throw new Error('no folder');
    const result = await service().salvageCsv(folder.value);
    if (!result.ok) throw new Error(result.error.rule);
    const sheets = new Map(
      result.value.files.map((file) => {
        const parsed = parseCsv(readFileSync(file.uri, 'utf8'));
        if (!parsed.ok) throw new Error(parsed.error.rule);
        return [file.name.replace('pf-export-2026-12-28-0930-', '').replace('.csv', ''), parsed.value] as const;
      }),
    );
    return { ...result.value, sheets };
  }
  const count = (table: string) => sql<{ n: number }>(LIVE, `SELECT COUNT(*) AS n FROM ${table}`)[0]!.n;

  it('writes the five sheets, rows that no rule accepts included', async () => {
    seededLive();
    damage(LIVE, `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`);

    const { sheets, unreadTables, skippedRows } = await salvage();

    expect([unreadTables, skippedRows]).toEqual([[], 0]);
    expect([...sheets.keys()].sort()).toEqual([...SHEET_TABLES].sort());
    for (const table of SHEET_TABLES) expect(sheets.get(table)!.records).toHaveLength(count(table));
    const transactions = sheets.get('transactions')!;
    const cell = (row: readonly string[], column: string) => row[transactions.columns.indexOf(column)];
    const back = transactions.records.find((r) => cell(r, 'kind') === 'back')!;
    expect(cell(back, 'amount_paise')).toBe('100000000000');
    const out = transactions.records.find((r) => cell(r, 'kind') === 'out')!;
    expect(cell(out, 'from_account_name')).not.toBe('');
    expect(cell(out, 'category_name')).not.toBe('');
    expect(['true', 'false']).toContain(cell(out, 'essential'));
    expect(transactions.header).toEqual(expect.objectContaining({ scope: 'all', schema_version: '1' }));
  });

  it('writes the others and names a table it cannot read', async () => {
    seededLive();
    const transactions = count('transactions');
    damagePage(LIVE, 'payees');

    const { sheets, unreadTables, skippedRows } = await salvage();

    expect([unreadTables, skippedRows]).toEqual([['payees'], 0]);
    expect([...sheets.keys()].sort()).toEqual(['accounts', 'categories', 'commitments', 'transactions']);
    expect(sheets.get('transactions')!.records).toHaveLength(transactions);
  });

  it('skips and counts a row it cannot read', async () => {
    seededLive();
    const transactions = count('transactions');
    damage(LIVE, [
      `UPDATE transactions SET amount_paise = ? WHERE id = (SELECT MIN(id) FROM transactions WHERE kind = 'out')`,
      9223372036854775807n,
    ]);

    const { sheets, unreadTables, skippedRows } = await salvage();

    expect([unreadTables, skippedRows]).toEqual([[], 1]);
    expect(sheets.get('transactions')!.records).toHaveLength(transactions - 1);
  });

  it('names every table, and writes nothing, when the database cannot be opened', async () => {
    put(LIVE);
    const { sheets, unreadTables } = await salvage();
    expect(sheets.size).toBe(0);
    expect([...unreadTables].sort()).toEqual([...SHEET_TABLES].sort());
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
  });

  it('creates no live database when there is none', async () => {
    put(DAMAGED_NAME);
    expect((await salvage()).unreadTables).toHaveLength(5);
    expect(listing()).toEqual([DAMAGED_NAME]);
  });

  it('returns the port’s refusal when a sheet cannot be written', async () => {
    seededLive();
    const folder = { uri: join(dir, 'no-such-folder') };
    expect(await service().salvageCsv(folder)).toEqual(refused('folder_refused'));
  });
});

describe('reset (start again)', () => {
  const registry: Migration[] = [2, 3].map((to) => ({ from: to - 1, to, up: async () => undefined }));
  const everything = () => {
    put(LIVE);
    for (const name of [DAMAGED_NAME, `${DAMAGED_NAME}-wal`, STAGING_NAME, 'pre-migration-v2.db', 'pre-migration-v3.db']) put(name);
  };

  it('does nothing without the typed words', async () => {
    everything();
    const before = listing();

    expect(await service({ registry }).reset('start')).toEqual(refused('confirm_mismatch'));

    expect(listing()).toEqual(before);
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
  });

  it('removes every copy of the data and makes a new install', async () => {
    everything();

    expect(await service({ registry }).reset('  Start Again ')).toEqual(ok(undefined));

    expect(listing().filter((n) => n !== `${LIVE}-wal`)).toEqual([LIVE]);
    const db = await files.open(LIVE);
    expect(await db.get('SELECT schema_version AS v, canonical_version AS c FROM app_meta')).toEqual({ v: 3, c: 0 });
    expect(await db.get('SELECT COUNT(*) AS n FROM transactions')).toEqual({ n: 0 });
  });

  it('reports a removal that fails, and does not start over', async () => {
    everything();
    jest.spyOn(files, 'remove').mockRejectedValue(new Error('busy'));

    expect(await service().reset('start again')).toEqual(refused('reset_failed'));
    expect(bytes(LIVE).equals(garbage(LIVE))).toBe(true);
  });

  it('reports saved sidecars that cannot be removed, and does not start over', async () => {
    everything();
    jest.spyOn(files, 'removeSidecars').mockResolvedValue(err(storageError('recovery_copy_failed', 'move_failed:EIO')));

    expect(await service().reset('start again')).toEqual(refused('reset_failed'));
    expect(existsSync(path(LIVE))).toBe(false);
  });

  it('works on a fresh build, with no copies to remove', async () => {
    seededLive();
    expect(await service().reset('start again')).toEqual(ok(undefined));
    const db = await files.open(LIVE);
    const fresh = openNodeSqliteDatabase(':memory:');
    opened.push(fresh);
    await initializeDatabase(fresh, { clock, newId: seededIdGenerator('recovery-new') });
    expect(await portableDump(db)).toBe(await portableDump(fresh));
  });
});
