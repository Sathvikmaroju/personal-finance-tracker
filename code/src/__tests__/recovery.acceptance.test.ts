/**
 * Recovery acceptance (Phase 7 Task 28; T-121 as amended by EX-13, T-124 to T-127; doc 14 §9, PL7-16, D-C9).
 *
 * The damaged-database cases start the real app (`App.tsx`) over real files. The interrupted writes run in a child
 * process (`testfixtures/killMidWrite.js`) that is killed with SIGKILL at a named step: `failAt` cannot model that,
 * because a thrown fault unwinds through ROLLBACK and `finally`. The next start runs here, over what the child left.
 *
 * Oracles are file bytes, folder listings and the dumps of the source taken before the write; never the recovery code.
 */
/// <reference types="node" />
import { act, configure, render, resetToDefaults, screen, waitFor } from '@testing-library/react-native';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import App from '../../App';
import { startServices, type AppStartup } from '../application/createServices';
import { createDeviceServices } from '../application/deviceServices';
import type { FileRef } from '../application/files/filePort';
import { canonicalDump, portableDump } from '../data/dump';
import { readSnapshot, STAGING_NAME } from '../data/portability/snapshot';
import { SCHEMA_VERSION } from '../data/schema/v1';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase } from '../data/sqlite/sqlDatabase';
import { storageError } from '../domain/errors';
import { decodeHeader, encodeBackup } from '../domain/portability/backupFormat';
import { ANCHOR_TIMESTAMP, testClock } from '../testfixtures/clock';
import { buildD02Bills } from '../testfixtures/d02bills';
import { buildD06 } from '../testfixtures/d06';
import { DATASETS } from '../testfixtures/registry';
import { nodeHasher } from '../testfixtures/hash';
import { seededIdGenerator } from '../testfixtures/ids';
import { loadDataset } from '../testfixtures/load';
import { createNodeFilePort } from '../testfixtures/nodeFilePort';

jest.setTimeout(180000);

jest.mock('../application/deviceServices', () => ({ createDeviceServices: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockedCreate = jest.mocked(createDeviceServices);

/* The words of the recovery screen (Phase 7 brief §5.6). */
const TITLE = 'Your data needs a check before the app can open';
const DAMAGED_FILE = 'The data file is damaged and cannot be read properly.';
const DISAGREE = 'Some saved records do not agree with each other.';
const START = 'Erase and start again';

const LIVE = 'live.db';
const ASIDE = 'recovery-damaged.db';
const CHILD = join(__dirname, '..', 'testfixtures', 'killMidWrite.js');
/** A cache this small makes SQLite write uncommitted pages to the `-wal`, so a kill leaves them on disk. */
const SPILL = 'PRAGMA cache_size = 1';

let shared = '';
/** D-02B with real rows, in WAL mode, so an open alone changes no byte of it. */
let seeded: Buffer;
let seededPortable = '';
let seededCanonical = '';
/** A backup of D-06: a restore of it would change the data. */
let backupText = '';
/** The CSV export of D-06, which an import into the seeded database adds. */
let csvNames: string[] = [];

let folder = '';
let view: Awaited<ReturnType<typeof render>> | undefined;
let launches: { startup: AppStartup; files: DatabaseFiles }[] = [];
const children = new Set<ChildProcess>();

const dbDir = () => join(folder, 'db');
const dbPath = (name: string) => join(dbDir(), name);
const liveBytes = () => readFileSync(dbPath(LIVE));
/** `-shm` is SQLite's index of the `-wal` and holds no data. */
const dbListing = () => readdirSync(dbDir()).filter((n) => !n.endsWith('-shm')).sort();
const size = (name: string) => statSync(dbPath(name), { throwIfNoEntry: false })?.size ?? 0;

/** One app start over the folder of the test. `calls` records the file operations in order, for D-C9. */
async function startApp(calls?: string[]): Promise<{ startup: AppStartup; files: DatabaseFiles }> {
  const files = createNodeDatabaseFiles(dbDir(), LIVE);
  if (calls) {
    const { open, undoMoveAside } = files;
    files.open = (name) => {
      calls.push(`open ${name}`);
      return open(name);
    };
    files.undoMoveAside = (name, toName) => {
      calls.push(`undoMoveAside ${name}`);
      return undoMoveAside!(name, toName);
    };
  }
  const startup = await startServices({
    files,
    liveName: LIVE,
    filePort: createNodeFilePort({ root: folder }),
    hasher: nodeHasher,
    clock: testClock(ANCHOR_TIMESTAMP),
    newId: seededIdGenerator(`recovery-acceptance-${launches.length}`),
  });
  launches.push({ startup, files });
  return { startup, files };
}

/**
 * Runs one write in a child process and kills it with SIGKILL at the step it names. Resolves with that line, without
 * `ready `, once the process is gone.
 */
function killAt(job: Record<string, unknown>): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CHILD, JSON.stringify({ dir: folder, spillSql: SPILL, ...job })], {
      stdio: 'pipe',
    });
    children.add(child);
    let out = '';
    let errors = '';
    let step: string | undefined;
    const limit = setTimeout(() => child.kill('SIGKILL'), 90_000);
    child.stdout!.on('data', (chunk) => {
      out += chunk;
      const ready = /^ready (.*)\n/m.exec(out);
      if (ready && step === undefined) {
        step = ready[1];
        child.kill('SIGKILL');
      }
    });
    child.stderr!.on('data', (chunk) => (errors += chunk));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(limit);
      children.delete(child);
      if (step !== undefined && signal === 'SIGKILL') resolve(step);
      else reject(new Error(`the child was not killed at a step (exit ${code}, ${signal}): ${errors}`));
    });
  });
}

beforeAll(async () => {
  // A real start over real files takes longer than the default 1 s wait on a loaded machine.
  configure({ asyncUtilTimeout: 15000 });
  shared = mkdtempSync(join(tmpdir(), 'pf-recovery-acceptance-'));

  const image = join(shared, 'image.db');
  const source = await loadDataset(buildD02Bills());
  await source.db.run('UPDATE preferences SET onboarding_done = 1');
  seededPortable = await portableDump(source.db);
  seededCanonical = await canonicalDump(source.db);
  await source.db.exec(`VACUUM INTO '${image.replace(/\\/g, '/')}'`);
  await source.db.close();
  const wal = new DatabaseSync(image);
  wal.exec('PRAGMA journal_mode = WAL');
  wal.close();
  seeded = readFileSync(image);

  const other = await loadDataset(buildD06());
  const read = await readSnapshot(other.db);
  if (!read.ok) throw new Error(read.error.rule);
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
  const otherImage = join(shared, 'other.db');
  await other.db.exec(`VACUUM INTO '${otherImage.replace(/\\/g, '/')}'`);
  await other.db.close();

  // The export goes through the app's own composition, over a copy of D-06.
  folder = join(shared, 'exporter');
  mkdirSync(join(folder, 'db'), { recursive: true });
  mkdirSync(join(shared, 'export'));
  copyFileSync(otherImage, dbPath(LIVE));
  const { startup } = await startApp();
  const exported = await startup.services!.portability.csv.exportCsv({ kind: 'all' }, { uri: join(shared, 'export') });
  await startup.close();
  if (!exported.ok) throw new Error(exported.error.rule);
  csvNames = exported.value.files.map((f) => f.name);
});

afterAll(() => {
  resetToDefaults();
  rmSync(shared, { recursive: true, force: true });
});

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  folder = mkdtempSync(join(tmpdir(), 'pf-recovery-killed-'));
  mkdirSync(dbDir());
  mkdirSync(join(folder, 'user'));
  launches = [];
  mockedCreate.mockReset();
  mockedCreate.mockImplementation(async () => (await startApp()).startup);
});

afterEach(async () => {
  for (const child of children) child.kill('SIGKILL');
  await view?.unmount();
  view = undefined;
  for (const { startup } of launches) await startup.close();
  await waitFor(() => expect(launches.every((l) => !l.files.isOpen(LIVE))).toBe(true));
  rmSync(folder, { recursive: true, force: true });
  jest.restoreAllMocks();
});

/** Renders the app and waits for the recovery screen, with the buttons its service answers for. */
async function showsRecovery() {
  view = await render(createElement(App));
  expect(await screen.findByRole('header', { name: TITLE })).toBeOnTheScreen();
  expect(await screen.findByRole('button', { name: START })).toBeOnTheScreen();
  // Neither the tabs of a ready app nor the first-run screen.
  expect(screen.queryByLabelText('Sections')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Skip this' })).toBeNull();
}

/** The checks the start reported: the codes the screen picks its reason by. */
const checksOfStart = () => {
  const { outcome } = launches[0]!.startup;
  if (outcome.kind !== 'recovery') throw new Error(`the start gave "${outcome.kind}"`);
  return outcome.checks;
};

/** The seeded database after statements run with no foreign keys, as damage from outside the app. */
function damage(...statements: string[]) {
  writeFileSync(dbPath(LIVE), seeded);
  const db = new DatabaseSync(dbPath(LIVE));
  db.exec('PRAGMA foreign_keys = OFF');
  for (const s of statements) db.exec(s);
  db.close();
}

/** Overwrites the root page of one table. */
function damagePage(table: string) {
  damage();
  const db = new DatabaseSync(dbPath(LIVE));
  const { page_size } = db.prepare('PRAGMA page_size').get() as { page_size: number };
  const { rootpage } = db.prepare('SELECT rootpage FROM sqlite_master WHERE name = ?').get(table) as { rootpage: number };
  db.close();
  const handle = openSync(dbPath(LIVE), 'r+');
  writeSync(handle, Buffer.alloc(page_size, 0xab), 0, page_size, (rootpage - 1) * page_size);
  closeSync(handle);
}

/** The schema page reads as an empty leaf over pages that still hold the data (Task 19). */
function damageFirstPage() {
  const bytes = Buffer.from(seeded);
  bytes[100] = 0x0d;
  bytes.writeUInt16BE(0, 103);
  writeFileSync(dbPath(LIVE), bytes);
}

const DELETED_CATEGORY = `DELETE FROM categories WHERE id = (SELECT category_id FROM transactions WHERE kind = 'out' LIMIT 1)`;
const OVER_REFUND = `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`;

describe('a damaged database opens the recovery screen', () => {
  it.each<[string, () => void, string, readonly string[]]>([
    [
      'a file of random bytes (T-124)',
      () => writeFileSync(dbPath(LIVE), Buffer.from('not a database|'.repeat(600))),
      DAMAGED_FILE,
      ['open_failed'],
    ],
    ['a truncated database (T-124)', () => writeFileSync(dbPath(LIVE), seeded.subarray(0, 6000)), DAMAGED_FILE, ['open_failed']],
    ['a damaged page (T-124)', () => damagePage('transactions'), DAMAGED_FILE, []],
    ['a damaged first page', damageFirstPage, DAMAGED_FILE, ['schema_unreadable']],
    ['a foreign-key violation (T-125)', () => damage(DELETED_CATEGORY), DISAGREE, ['foreign_key_check']],
    ['a balance broken from outside (T-126)', () => damage(OVER_REFUND), DISAGREE, ['INV-06']],
  ])('%s, and nothing is written', async (_name, make, reason, codes) => {
    make();
    const before = liveBytes();
    await showsRecovery();
    expect(screen.getByText(reason)).toBeOnTheScreen();
    expect(checksOfStart().length).toBeGreaterThan(0);
    // One entry for each failed record. An empty list: the code of this damage is SQLite's own.
    if (codes.length > 0) expect([...new Set(checksOfStart())]).toEqual(codes);

    await view!.unmount();
    view = undefined;
    await waitFor(() => expect(launches[0]!.files.isOpen(LIVE)).toBe(false));
    expect(liveBytes().equals(before)).toBe(true);
    expect(dbListing()).toEqual([LIVE]);
  });
});

describe('a process killed in the middle of a write (T-127)', () => {
  /** The next start after the kill. */
  async function nextStart(calls?: string[]) {
    const { startup, files } = await startApp(calls);
    expect(startup.outcome).toEqual({ kind: 'ok' });
    return { startup, db: await files.open(LIVE) };
  }

  async function expectUnchanged() {
    const { db } = await nextStart();
    expect(await portableDump(db)).toBe(seededPortable);
    expect(await canonicalDump(db)).toBe(seededCanonical);
    expect(await db.all('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  }

  it('an import killed after half of its inserts leaves the data as it was', async () => {
    writeFileSync(dbPath(LIVE), seeded);
    cpSync(join(shared, 'export'), join(folder, 'export'), { recursive: true });
    const step = await killAt({ scenario: 'import', csv: csvNames, insertPrefix: 'INSERT INTO transactions ' });

    const [, half, added] = /^half_inserted (\d+)\/(\d+)$/.exec(step)!.map(Number);
    expect(added).toBeGreaterThan(10);
    expect(half).toBe(Math.ceil(added! / 2));
    // The kill left uncommitted rows on disk, for the next open to discard.
    expect(size(`${LIVE}-wal`)).toBeGreaterThan(0);
    await expectUnchanged();
  });

  it('a restore killed after its deletes leaves the data as it was, and its staging file is removed', async () => {
    writeFileSync(dbPath(LIVE), seeded);
    writeFileSync(join(folder, 'backup.json'), backupText);
    expect(await killAt({ scenario: 'restore' })).toBe('after_deletes');

    expect(size(`${LIVE}-wal`)).toBeGreaterThan(0);
    expect(existsSync(dbPath(STAGING_NAME))).toBe(true);
    await expectUnchanged();
    expect(existsSync(dbPath(STAGING_NAME))).toBe(false);
  });
});

describe('a process killed while it wrote a backup (T-121 as amended by EX-13)', () => {
  it('can leave a file with the final name, which inspect and restore refuse', async () => {
    writeFileSync(dbPath(LIVE), seeded);
    expect(await killAt({ scenario: 'backup' })).toBe('half_written');

    const names = readdirSync(join(folder, 'user'));
    expect(names).toEqual([expect.stringMatching(/^pf-backup-\d{4}-\d\d-\d\d-\d{4}\.json$/)]);
    const file = { uri: join(folder, 'user', names[0]!), name: names[0]! };
    const partial = readFileSync(file.uri, 'utf8');
    // The header line is whole, so the file looks like a backup; the checksum is what refuses it.
    const header = decodeHeader(partial);
    if (!header.ok) throw new Error(header.error.rule);
    expect(partial.length).toBeGreaterThan(partial.indexOf('\n') + 1);

    const { startup, files } = await startApp();
    const { backup } = startup.services!.portability;
    const refused = { ok: false, error: expect.objectContaining({ rule: 'backup_corrupt' }) };
    expect(await backup.inspect(file)).toEqual(refused);
    expect(await backup.restore(file, { checksum: header.value.checksum })).toEqual(refused);
    expect(storageError('backup_corrupt').message).toBe('This backup file is damaged or incomplete. Choose a different file');
    expect(await portableDump(await files.open(LIVE))).toBe(seededPortable);
    expect(existsSync(dbPath(STAGING_NAME))).toBe(false);
  });
});

describe('a process killed while it moved the damaged database aside (D-C9)', () => {
  /**
   * What a killed app leaves: a main file, and a `-wal` that holds committed rows the main file does not. Returns the
   * dump of the two together.
   */
  async function liveWithWal(): Promise<{ dump: string; main: Buffer; wal: Buffer }> {
    const source = join(shared, 'wal-source.db');
    writeFileSync(source, seeded);
    const db = openNodeSqliteDatabase(source);
    await db.exec('PRAGMA wal_autocheckpoint = 0');
    await db.run(`UPDATE transactions SET note = 'only in the wal'`);
    const dump = await canonicalDump(db);
    // Copied while the database is open: a close would fold the `-wal` into the main file.
    copyFileSync(source, dbPath(LIVE));
    copyFileSync(`${source}-wal`, dbPath(`${LIVE}-wal`));
    await db.close();
    expect(dump).not.toBe(seededCanonical);
    expect(liveBytes().equals(seeded)).toBe(true);
    return { dump, main: liveBytes(), wal: readFileSync(dbPath(`${LIVE}-wal`)) };
  }

  it('between the sidecar and the main file: the next start rejoins them before it opens anything', async () => {
    const before = await liveWithWal();
    expect(await killAt({ scenario: 'move', stopAfter: `${LIVE}-wal` })).toBe(`moved ${LIVE}-wal`);
    expect(dbListing()).toEqual([LIVE, `${ASIDE}-wal`]);

    const calls: string[] = [];
    const { startup, files } = await startApp(calls);
    expect(startup.outcome).toEqual({ kind: 'ok' });
    expect(calls.slice(0, 2)).toEqual([`undoMoveAside ${LIVE}`, `open ${LIVE}`]);
    expect(await canonicalDump(await files.open(LIVE))).toBe(before.dump);
    expect(dbListing().filter((n) => n.startsWith(ASIDE))).toEqual([]);
  });

  it('after the main file: the recovery screen, never an empty first-run Home', async () => {
    const before = await liveWithWal();
    expect(await killAt({ scenario: 'move', stopAfter: LIVE })).toBe(`moved ${LIVE}`);
    expect(dbListing()).toEqual([ASIDE, `${ASIDE}-wal`]);

    await showsRecovery();
    expect(screen.getByText(DAMAGED_FILE)).toBeOnTheScreen();
    expect(checksOfStart()).toEqual(['aside_complete']);
    // The screen asks whether a restore can run; wait for the answer, then look at the files.
    await act(async () => expect(await launches[0]!.startup.recovery!.canRestore()).toBe(true));
    // No database was created under the live name, and the moved bytes are as they were.
    expect(dbListing()).toEqual([ASIDE, `${ASIDE}-wal`]);
    expect(readFileSync(dbPath(ASIDE)).equals(before.main)).toBe(true);
    expect(readFileSync(dbPath(`${ASIDE}-wal`)).equals(before.wal)).toBe(true);
  });
});

/**
 * The path the recovery screen advises: save what can be read, start again, then import what was saved. The salvaged
 * files hold the raw rows, the system rows among them, so they are not the files of a normal export.
 */
describe('save what can be read, start again, then import it', () => {
  /** Every transaction, with its category by name: each install makes its own default categories. */
  const rows = (db: SqlDatabase) =>
    db.all<Record<string, unknown>>(
      `SELECT t.*, c.name AS category_name FROM transactions t LEFT JOIN categories c ON c.id = t.category_id ORDER BY t.id`,
    ).then((found) => found.map(({ category_id: _own, ...rest }) => rest));

  /** Validates and imports `saved` into the session's database. */
  async function imported(startup: AppStartup, saved: readonly FileRef[]) {
    const { csv } = startup.services!.portability;
    const shown = await csv.validate(saved);
    if (!shown.ok) throw new Error(shown.error.rule);
    const counts = await csv.importCsv(shown.value.token);
    if (!counts.ok) throw new Error(counts.error.rule);
    return { shown: shown.value, counts: counts.value };
  }

  /** A new install in its own folder, holding the import of `saved`. */
  async function installWith(dir: string, saved: readonly FileRef[]) {
    folder = dir;
    mkdirSync(dbDir(), { recursive: true });
    const { startup, files } = await startApp();
    const result = await imported(startup, saved);
    return { ...result, startup, db: await files.open(LIVE) };
  }

  it.each(['D-02B', 'D-06', 'D-12'])('%s: the same transactions as from a normal export, with no problems', async (id) => {
    const home = folder;
    const source = await DATASETS.find((d) => d.id === id)!.load();
    // The datasets hold no note or time. One typed row has both, with text that the CSV writer must escape.
    await source.db.run(
      `UPDATE transactions SET note = '=1+1, "two"', time = '09:15', updated_at = '2026-08-16T12:00:00+05:30'
       WHERE id = (SELECT id FROM transactions WHERE kind = 'out' ORDER BY id LIMIT 1)`,
    );
    const image = join(home, 'source.db');
    await source.db.exec(`VACUUM INTO '${image.replace(/\\/g, '/')}'`);
    const count = async (from: string) =>
      (await source.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${from}`))!.n;
    const transactions = await count('transactions');
    const system = (await count('accounts WHERE is_system = 1')) + (await count('categories WHERE is_system = 1'));
    await source.db.close();

    // The normal export, imported into a new install: what the salvaged files must give as well.
    folder = join(home, 'exporter');
    mkdirSync(dbDir(), { recursive: true });
    mkdirSync(join(home, 'export'));
    copyFileSync(image, dbPath(LIVE));
    const exporter = await startApp();
    const exported = await exporter.startup.services!.portability.csv.exportCsv({ kind: 'all' }, { uri: join(home, 'export') });
    if (!exported.ok) throw new Error(exported.error.rule);
    await exporter.startup.close();
    const normal = await installWith(join(home, 'normal'), exported.value.files);

    // The same data, too damaged to open: its records all read.
    folder = join(home, 'damaged');
    mkdirSync(dbDir(), { recursive: true });
    mkdirSync(join(folder, 'user'));
    copyFileSync(image, dbPath(LIVE));
    const broken = new DatabaseSync(dbPath(LIVE));
    broken.exec('DELETE FROM app_meta');
    broken.close();
    const { startup } = await startApp();
    expect(startup.outcome.kind).toBe('recovery');
    const salvaged = await startup.recovery!.salvageCsv({ uri: join(folder, 'user') });
    if (!salvaged.ok) throw new Error(salvaged.error.rule);
    expect(salvaged.value).toMatchObject({ unreadTables: [], skippedRows: 0 });
    expect(await startup.recovery!.reset('start again')).toEqual({ ok: true, value: undefined });
    await startup.close();
    const again = await startApp();
    expect(again.startup.outcome).toEqual({ kind: 'ok' });
    const result = await imported(again.startup, salvaged.value.files);
    const db = await again.files.open(LIVE);

    expect(result.shown.invalid).toEqual([]);
    // The 14 default categories of a new install (OQ7-3), and the system rows of the source.
    expect(normal.counts.skipped).toBe(14);
    expect(system).toBeGreaterThan(0);
    expect(result.shown.warnings).toEqual(normal.shown.warnings);
    // A salvage adds only the system rows to what a normal export holds, and they are skipped with the defaults.
    expect(result.counts).toEqual({
      read: normal.counts.read + system,
      added: normal.counts.added,
      skipped: normal.counts.skipped + system,
    });
    const expected = await rows(normal.db);
    expect(expected).toHaveLength(transactions);
    expect(await rows(db)).toEqual(expected);
    folder = home;
  });
});
