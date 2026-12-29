/** @jest-environment node */
/// <reference types="node" />
/**
 * D-15 corpus and dataset registry self-check. D-15 is the stored v1 backup of D-02; its figures are read here with
 * `JSON.parse` and held to D-02's own manifest, never to what the backup code says. To rewrite the files after a D-02
 * or format change, run with the environment variable D15_WRITE=1, then read the diff. Once `SCHEMA_VERSION` passes 1
 * the v1 file is frozen: it is the old release's file (T-122), not something to regenerate.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { STAGING_NAME } from '../../data/portability/snapshot';
import { createNodeDatabaseFiles } from '../../data/sqlite/nodeSqliteDatabase';
import { createBackupReader } from '../../application/backupService';
import { testClock, ANCHOR_TIMESTAMP } from '../clock';
import { buildD02 } from '../d02';
import { buildD15 } from '../d15/makeD15';
import { nodeHasher, sha256Hex } from '../hash';
import { createNodeFilePort } from '../nodeFilePort';
import { CORPORA, DATASETS, NOT_BUILT } from '../registry';

jest.setTimeout(180000);

const FIXTURES = path.join(__dirname, '..');
const DIR = path.join(FIXTURES, 'd15');
const BACKUP = 'd02-v1.backup.json';

type Cell = string | number | null;
interface Table {
  columns: string[];
  rows: Cell[][];
}

const read = (name: string): string => fs.readFileSync(path.join(DIR, name), 'utf8');
const header = () => JSON.parse(read(BACKUP).split('\n')[0]!) as Record<string, unknown> & { counts: Record<string, number> };
const payload = (): string => read(BACKUP).slice(read(BACKUP).indexOf('\n') + 1);
const rowsOf = (table: string): Record<string, Cell>[] => {
  const { columns, rows } = (JSON.parse(payload()) as { tables: Record<string, Table> }).tables[table]!;
  return rows.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]!])));
};
const manifest = () => JSON.parse(read('manifest.json')) as Record<string, unknown>;

let built: Record<string, string>;
beforeAll(async () => {
  built = await buildD15();
  if (process.env.D15_WRITE === '1') {
    for (const [name, text] of Object.entries(built)) fs.writeFileSync(path.join(DIR, name), text, 'utf8');
  }
});

test('regenerating gives the same bytes as the committed files', () => {
  expect(Object.keys(built).sort()).toEqual([BACKUP, 'manifest.json']);
  for (const [name, text] of Object.entries(built)) {
    expect([name, fs.readFileSync(path.join(DIR, name)).equals(Buffer.from(text, 'utf8'))]).toEqual([name, true]);
  }
});

test('git keeps the bytes of the files', () => {
  expect(read('.gitattributes')).toContain('*.json -text');
});

test("the manifest holds D-02's counts, balances and monthly totals", () => {
  const d02 = buildD02().manifest;
  expect(manifest()).toEqual({
    datasetId: 'D-02',
    file: BACKUP,
    schemaVersion: 1,
    transactionCount: d02.transactionCount,
    kindCounts: d02.kindCounts,
    balancesByAccount: d02.balancesByAccount,
    spentByMonth: d02.spentByMonth,
    receivedByMonth: d02.receivedByMonth,
    keptByMonth: d02.keptByMonth,
  });
});

test('the backup is a v1 file whose checksum matches its payload', () => {
  expect(header().schema_version).toBe(1);
  expect(header().checksum).toBe(sha256Hex(payload()));
});

test("the rows of the backup give D-02's counts, balances and monthly totals", () => {
  const d02 = buildD02().manifest;
  const rows = rowsOf('transactions');
  const userAccounts = rowsOf('accounts').filter((a) => a.is_system === 0);

  expect(header().counts.transactions).toBe(rows.length);
  expect(rows).toHaveLength(d02.transactionCount + d02.kindCounts.start);
  for (const [kind, count] of Object.entries(d02.kindCounts)) {
    expect([kind, rows.filter((t) => t.kind === kind).length]).toEqual([kind, count]);
  }

  const sum = (of: Record<string, Cell>[]): number => of.reduce((total, t) => total + (t.amount_paise as number), 0);
  const balances = Object.fromEntries(
    userAccounts.map((a) => [a.name, sum(rows.filter((t) => t.to_account_id === a.id)) - sum(rows.filter((t) => t.from_account_id === a.id))]),
  );
  expect(balances).toEqual(d02.balancesByAccount);

  // D-02 has no correction, so Spent is `out` less `back` and Received is `in`.
  expect(d02.kindCounts.correction).toBe(0);
  for (const month of Object.keys(d02.spentByMonth)) {
    const of = (kind: string) => sum(rows.filter((t) => t.kind === kind && (t.date as string).startsWith(month)));
    expect([month, of('out') - of('back'), of('in')]).toEqual([month, d02.spentByMonth[month], d02.receivedByMonth[month]]);
  }
});

test('this build reads the committed backup: it passes the restore checks', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-d15-'));
  const files = createNodeDatabaseFiles(root, 'live.db');
  try {
    const reader = createBackupReader({
      files,
      filePort: createNodeFilePort({ root }),
      hasher: nodeHasher,
      clock: testClock(ANCHOR_TIMESTAMP),
    });
    const staged = await reader.stage(read(BACKUP));
    expect(staged.ok).toBe(true);
  } finally {
    await files.remove(STAGING_NAME);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe('the dataset registry', () => {
  /** A generator module is `dNN….ts` or `makeDNN.ts`; the other files there are primitives and helpers. */
  const generatorFiles = (): string[] =>
    fs
      .readdirSync(FIXTURES, { recursive: true })
      .map((f) => String(f).split(path.sep).join('/'))
      .filter((f) => !f.startsWith('__tests__/') && /(^|\/)(d\d+\w*|makeD\d+)\.ts$/.test(f))
      .sort();

  test('names every generator in testfixtures, and no file that is not there', () => {
    const named = [...DATASETS, ...CORPORA].flatMap((d) => d.generators);
    expect([...new Set(named)].sort()).toEqual(generatorFiles());
  });

  test('accounts for every dataset of doc 23 once', () => {
    const ids = [...DATASETS, ...CORPORA, ...NOT_BUILT].map((d) => d.id);
    const doc23 = Array.from({ length: 16 }, (_, i) => `D-${String(i + 1).padStart(2, '0')}`);
    expect([...ids].sort()).toEqual([...doc23, 'D-02B'].sort());
  });

  test('D-03, D-04, D-11 and D-13 are not built, each with the phase that builds it', () => {
    expect(Object.fromEntries(NOT_BUILT.map((d) => [d.id, d.phase]))).toEqual({
      'D-03': 'Phase 6',
      'D-04': 'Phase 6',
      'D-07': 'deferred (D-03c, EX-07)',
      'D-11': 'Phase 6',
      'D-13': 'Phase 8 or 10',
    });
  });

  /** Counts that show an entry loads more than its base rows. Base D-12 has 1144 besides `start` (t93), plus 40. */
  const EXTRA: Readonly<Record<string, readonly [sql: string, n: number]>> = {
    'D-12': ["SELECT COUNT(*) AS n FROM transactions WHERE kind <> 'start'", 1184],
    'D-14': ['SELECT COUNT(*) AS n FROM commitments', 7],
  };

  test.each(DATASETS.map((d) => [d.id, d] as const))('%s loads a database with its rows', async (id, dataset) => {
    const { db } = await dataset.load();
    try {
      const count = async (sql: string): Promise<number> => (await db.all<{ n: number }>(sql))[0]!.n;
      expect(await count("SELECT COUNT(*) AS n FROM transactions WHERE kind <> 'start'")).toBeGreaterThan(0);
      const extra = EXTRA[id];
      if (extra !== undefined) expect(await count(extra[0])).toBe(extra[1]);
    } finally {
      await db.close();
    }
  });

  test('each corpus builds the files its folder holds', async () => {
    for (const corpus of CORPORA) {
      const names = Object.keys(await corpus.build()).sort();
      for (const name of names) expect([corpus.id, name, fs.existsSync(path.join(FIXTURES, corpus.dir, name))]).toEqual([corpus.id, name, true]);
    }
  });
});
