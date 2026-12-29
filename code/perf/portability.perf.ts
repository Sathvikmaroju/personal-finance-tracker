/** @jest-environment node */
/// <reference types="node" />
/**
 * Portability timings (Phase 7 Task 29): backup, restore, CSV export and CSV import on D-14 at 1k and 10k rows, on the
 * Node adapter and the Node file port, beside doc 21 section 2.
 *
 * NOT GATED on the targets (doc 30 section 17: do not optimise portability). A median over three times its target fails,
 * as a signal. Inspect has no doc 21 line, so it is recorded only.
 *
 * The live database is a file on disk. Each import goes into a fresh install, so every row is written. This is
 * JavaScript, SQLite and desktop disk work only: no render and no phone CPU or storage.
 *
 * Run with `npm run perf:portability`, alone, at the phase close. `npm test`, `npm run perf` and `npm run check` do not
 * run it.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBackupService, type BackupService } from '../src/application/backupService';
import { createCsvService, type CsvService } from '../src/application/csvService';
import type { FileRef, FolderRef } from '../src/application/files/filePort';
import { createUndoService } from '../src/application/undoService';
import { initializeDatabase } from '../src/data/bootstrap';
import { createNodeDatabaseFiles } from '../src/data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase } from '../src/data/sqlite/sqlDatabase';
import { createWriter } from '../src/data/writer';
import type { Result } from '../src/domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../src/testfixtures/clock';
import { loadD14 } from '../src/testfixtures/d14';
import { nodeHasher } from '../src/testfixtures/hash';
import { seededIdGenerator } from '../src/testfixtures/ids';
import { createNodeFilePort } from '../src/testfixtures/nodeFilePort';

jest.setTimeout(300000);

const SIZES = [1000, 10000] as const;
type Size = (typeof SIZES)[number];
const SAMPLES = 3;
const OVERRUN = 3;

/** Doc 21 section 2, "Backup write" to "CSV import + validate". */
const BUDGET_MS: Record<'backup' | 'restore' | 'export' | 'import', Record<Size, number>> = {
  backup: { 1000: 300, 10000: 1000 },
  restore: { 1000: 500, 10000: 2000 },
  export: { 1000: 200, 10000: 800 },
  import: { 1000: 400, 10000: 1500 },
};

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

const table: string[] = [];

/** The median of `SAMPLES` timed runs, in ms. `prepare` is not timed. */
async function median<P>(prepare: (i: number) => Promise<P>, run: (prepared: P) => Promise<unknown>): Promise<number> {
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const prepared = await prepare(i);
    const t0 = performance.now();
    await run(prepared);
    samples.push(performance.now() - t0);
  }
  return samples.sort((a, b) => a - b)[Math.floor(SAMPLES / 2)]!;
}

function record(size: Size, what: string, ms: number, budget?: number): void {
  const against = budget === undefined ? '' : `   target ${budget} ms: ${ms > budget ? 'OVER' : 'within'}`;
  table.push(`${String(size).padEnd(5)} ${what.padEnd(24)} ${ms.toFixed(0).padStart(6)}${against}`);
}

afterAll(() => {
  process.stdout.write(
    ['', 'portability, desktop proxy (node:sqlite, Node file port); not the reference phone', 'rows  measure                  median ms', ...table, ''].join(
      '\n',
    ),
  );
});

describe.each(SIZES)('portability on D-14 at %i rows', (size) => {
  const clock = testClock(ANCHOR_TIMESTAMP);
  const newId = seededIdGenerator(`d14-portability-${size}`);
  const hasher = nodeHasher;
  let root: string;
  let files: DatabaseFiles;
  let db: SqlDatabase;
  let backups: BackupService;
  let csv: CsvService;
  let filePort: ReturnType<typeof createNodeFilePort>;
  let folder: FolderRef;
  const fresh: SqlDatabase[] = [];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'pf-perf-portability-'));
    const dbDir = join(root, 'db');
    folder = { uri: join(root, 'user') };
    mkdirSync(dbDir);
    mkdirSync(folder.uri);
    const data = await loadD14(size);
    await data.db.run('VACUUM INTO ?', [join(dbDir, 'live.db')]);
    await data.db.close();
    files = createNodeDatabaseFiles(dbDir, 'live.db');
    db = await files.open('live.db');
    filePort = createNodeFilePort({ root });
    const writer = createWriter(db, { clock });
    const undo = createUndoService({ writer });
    backups = createBackupService({ db, writer, undo, files, filePort, hasher, clock });
    csv = createCsvService({ db, writer, undo, filePort, clock, newId });
  });

  afterAll(async () => {
    for (const other of fresh.splice(0)) await other.close();
    await db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function gate(what: keyof typeof BUDGET_MS, ms: number): void {
    record(size, what, ms, BUDGET_MS[what][size]);
    expect(ms).toBeLessThanOrEqual(OVERRUN * BUDGET_MS[what][size]);
  }

  test('backup and restore', async () => {
    let file!: FileRef;
    const backupMs = await median(
      async () => undefined,
      async () => {
        file = unwrap(await backups.backup(folder)).file;
      },
    );
    let checksum = '';
    const inspectMs = await median(
      async () => undefined,
      async () => {
        const seen = unwrap(await backups.inspect(file));
        // The start rows of the accounts are in the file too.
        expect(seen.transactions).toBeGreaterThanOrEqual(size);
        checksum = seen.checksum;
      },
    );
    const restoreMs = await median(
      async () => undefined,
      async () => unwrap(await backups.restore(file, { checksum })),
    );
    record(size, 'inspect (no target)', inspectMs);
    gate('backup', backupMs);
    gate('restore', restoreMs);
  });

  test('CSV export, then validate and import into a fresh install', async () => {
    let exported: readonly FileRef[] = [];
    const exportMs = await median(
      async () => undefined,
      async () => {
        const done = unwrap(await csv.exportCsv({ kind: 'all' }, folder));
        expect(done.rows).toBeGreaterThanOrEqual(size);
        exported = done.files;
      },
    );
    const importMs = await median(
      async (i) => {
        const other = await files.open(`fresh-${i}.db`);
        fresh.push(other);
        unwrap(await initializeDatabase(other, { clock, newId }));
        const writer = createWriter(other, { clock });
        return createCsvService({ db: other, writer, undo: createUndoService({ writer }), filePort, clock, newId });
      },
      async (target) => {
        const preview = unwrap(await target.validate(exported));
        expect(preview.invalid).toEqual([]);
        expect(preview.added).toBeGreaterThan(size);
        unwrap(await target.importCsv(preview.token));
      },
    );
    gate('export', exportMs);
    gate('import', importMs);
  });
});
