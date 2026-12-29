/** @jest-environment node */
/// <reference types="node" />
/**
 * The D-16 corpus through the whole import, preview then commit (Phase 7 Task 17; doc 22 T-114 to T-117): each defect
 * file with the four clean reference sheets, into an empty database and into D-02. `d16/manifest.json` is written by
 * hand from each defect and is the oracle.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeDatabase } from '../../data/bootstrap';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { checkDatabase, isBlocking } from '../../data/startupChecks';
import { createWriter } from '../../data/writer';
import type { CsvSheet, ImportReason, ImportWarning } from '../../domain/portability/types';
import { testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { createNodeFilePort } from '../../testfixtures/nodeFilePort';
import { createCsvService } from '../csvService';
import type { FileRef } from '../files/filePort';
import { createUndoService } from '../undoService';

jest.setTimeout(180000);

const DIR = join(__dirname, '..', '..', 'testfixtures', 'd16');
const AT = '2026-08-16T12:00:00+05:30';

interface Counts {
  read: number;
  added: number;
  skipped: number;
}
interface Defect {
  file: string;
  refused: string | null;
  intoEmpty: Counts | null;
  intoD02: Counts | null;
  issues: { file: CsvSheet; row: number; id: string | null; reason: ImportReason }[];
  warnings: { file: CsvSheet; row: number | null; warning: ImportWarning }[];
}
const MANIFEST = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as {
  references: Record<string, number>;
  defects: Defect[];
};
const REFERENCE_ROWS = Object.values(MANIFEST.references).reduce((a, b) => a + b, 0);

const picked = (name: string): FileRef => ({ uri: join(DIR, name), name });
const REFERENCES = ['accounts', 'categories', 'payees', 'commitments'].map((s) => picked(`clean/${s}.csv`));

let root = '';
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'pf-csv-d16-'));
  const { db } = await loadDataset(buildD02());
  await db.run('VACUUM INTO ?', [join(root, 'd02.db')]);
  await db.close();
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function target(kind: 'intoEmpty' | 'intoD02', n: number): Promise<SqlDatabase> {
  if (kind === 'intoD02') {
    const path = join(root, `case-${n}.db`);
    copyFileSync(join(root, 'd02.db'), path);
    return openNodeSqliteDatabase(path);
  }
  const db = openNodeSqliteDatabase(':memory:');
  const made = await initializeDatabase(db, { clock: testClock(AT), newId: seededIdGenerator('d16:empty'), seedDefaults: false });
  if (!made.ok) throw new Error('no empty database');
  return db;
}

const state = async (db: SqlDatabase) =>
  (await db.get<{ n: number; v: number }>(
    'SELECT (SELECT COUNT(*) FROM transactions) AS n, canonical_version AS v FROM app_meta WHERE id = 1',
  ))!;

const cases = MANIFEST.defects
  .flatMap((d) => (['intoEmpty', 'intoD02'] as const).map((kind) => [d.file, kind, d] as const))
  .map(([file, kind, d], n) => [file, kind, d, n] as const);

test.each(cases)('%s %s', async (name, kind, defect, n) => {
  const db = await target(kind, n);
  const clock = testClock(AT);
  const writer = createWriter(db, { clock });
  const csv = createCsvService({
    db,
    writer,
    undo: createUndoService({ writer }),
    filePort: createNodeFilePort({ root }),
    clock,
    newId: seededIdGenerator('d16:plan'),
  });
  const before = await state(db);

  const result = await csv.validate([picked(name), ...REFERENCES]);
  expect(await state(db)).toEqual(before);
  if (defect.refused !== null) {
    expect(result.ok ? null : result.error.rule).toBe(defect.refused);
    await db.close();
    return;
  }
  if (!result.ok) throw new Error(`refused: ${result.error.rule}`);
  const preview = result.value;

  const counts = defect[kind]!;
  const newReferences = kind === 'intoEmpty' ? REFERENCE_ROWS : 0;
  const totals = {
    read: counts.read + REFERENCE_ROWS,
    added: counts.added + newReferences,
    skipped: counts.skipped + REFERENCE_ROWS - newReferences,
  };
  expect({ read: preview.read, added: preview.added, skipped: preview.skipped }).toEqual(totals);
  expect(preview.invalid).toEqual(defect.issues);
  // A warning with no row in the manifest does not pin one.
  expect(preview.warnings.map((w) => ({ ...w, row: defect.warnings.some((d) => d.row === null) ? null : w.row }))).toEqual(
    defect.warnings,
  );

  const committed = await csv.importCsv(preview.token);
  expect(committed).toEqual({ ok: true, value: totals });
  expect((await checkDatabase(db, { integrity: true })).filter((f) => isBlocking(f.check))).toEqual([]);
  const after = await state(db);
  expect(after).toEqual({ n: before.n + counts.added, v: before.v + (totals.added > 0 ? 1 : 0) });
  for (const issue of defect.issues) {
    if (issue.id !== null) expect(await db.get('SELECT id FROM transactions WHERE id = ?', [issue.id])).toBeUndefined();
  }
  await db.close();
});

test('the corpus ran whole', () => {
  expect(cases).toHaveLength(40);
});
