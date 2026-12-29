/**
 * D-15 Migration corpus (doc 23): the stored backup of D-02 for schema version 1, made by `backupService` with the
 * test clock, and its manifest. The manifest's figures are copied from D-02's own manifest and never from the backup.
 * Run by hand after a D-02 or format change: set D15_WRITE=1 and run `npx jest d15`.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createBackupService } from '../../application/backupService';
import { createNodeDatabaseFiles } from '../../data/sqlite/nodeSqliteDatabase';
import { createWriter } from '../../data/writer';
import { ANCHOR_TIMESTAMP, testClock } from '../clock';
import { buildD02 } from '../d02';
import { nodeHasher } from '../hash';
import { loadDataset } from '../load';
import { createNodeFilePort } from '../nodeFilePort';

export const D15_BACKUP = 'd02-v1.backup.json';

async function backupOfD02(): Promise<string> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-d15-'));
  const { db, services } = await loadDataset(buildD02());
  try {
    const clock = testClock(ANCHOR_TIMESTAMP);
    const backups = createBackupService({
      db,
      writer: createWriter(db, { clock }),
      undo: services.undo,
      // Only the scratch database for the table specs; the source database is in memory.
      files: createNodeDatabaseFiles(root, 'live.db'),
      filePort: createNodeFilePort({ root }),
      hasher: nodeHasher,
      clock,
    });
    const made = await backups.backup({ uri: root });
    if (!made.ok) throw new Error(`D-15: backup failed with rule "${made.error.rule}"`);
    return fs.readFileSync(made.value.file.uri, 'utf8');
  } finally {
    await db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

/** By file name, relative to this folder. */
export async function buildD15(): Promise<Record<string, string>> {
  const d02 = buildD02().manifest;
  const manifest = {
    datasetId: d02.datasetId,
    file: D15_BACKUP,
    schemaVersion: 1,
    transactionCount: d02.transactionCount,
    kindCounts: d02.kindCounts,
    balancesByAccount: d02.balancesByAccount,
    spentByMonth: d02.spentByMonth,
    receivedByMonth: d02.receivedByMonth,
    keptByMonth: d02.keptByMonth,
  };
  return { [D15_BACKUP]: await backupOfD02(), 'manifest.json': `${JSON.stringify(manifest, null, 2)}\n` };
}
