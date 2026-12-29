/**
 * Every dataset of doc 23, for tests that must hold on all of them (PL7-26). A new generator is added here; `d15.test`
 * fails until it is. `DATASETS` load a database, `CORPORA` are folders of committed files, `NOT_BUILT` wait for their
 * phase.
 */
import { createServices } from '../application/createServices';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { ANCHOR_TIMESTAMP, DATASET_SEED, testClock } from './clock';
import { buildD01 } from './d01';
import { buildD02 } from './d02';
import { buildD02Bills } from './d02bills';
import { buildD05 } from './d05';
import { buildD06 } from './d06';
import { buildD08 } from './d08';
import { buildD09 } from './d09';
import { buildD10 } from './d10';
import { buildD12 } from './d12';
import { loadD14 } from './d14';
import { addD14Bills } from './d14bills';
import { buildD15 } from './d15/makeD15';
import { buildD16 } from './d16/makeD16';
import { buildManifest, type DatasetId, type DatasetSpec } from './dataset';
import { seededIdGenerator } from './ids';
import { loadDataset } from './load';

/** D-14 is loaded at its smallest volume (doc 23: 1k, 10k, 50k, 100k). */
const D14_ROWS = 1000;

export interface RegisteredDataset {
  id: DatasetId | 'D-14';
  /** The modules that generate it, relative to this folder. */
  generators: readonly string[];
  /** A fresh in-memory database holding the dataset. The caller closes it. */
  load(): Promise<{ db: SqlDatabase }>;
}

export interface RegisteredCorpus {
  id: 'D-15' | 'D-16';
  generators: readonly string[];
  /** The folder of the committed files, relative to this folder. */
  dir: string;
  /** The files as the generator makes them now, by name relative to `dir`. */
  build(): Promise<Record<string, string>>;
}

export interface UnbuiltDataset {
  id: 'D-03' | 'D-04' | 'D-07' | 'D-11' | 'D-13';
  phase: string;
}

const fromSpec = (id: DatasetId, generator: string, spec: () => DatasetSpec): RegisteredDataset => ({
  id,
  generators: [generator],
  load: () => loadDataset(spec()),
});

/** The base rows, then the 40 catch-up entries in the order they were typed. */
function fullD12(): DatasetSpec {
  const { base, backdated } = buildD12();
  const transactions = [...base.transactions, ...backdated];
  return { ...base, transactions, manifest: buildManifest('D-12', base.accounts, transactions) };
}

async function billedD14(): Promise<{ db: SqlDatabase }> {
  const data = await loadD14(D14_ROWS);
  const clock = testClock(ANCHOR_TIMESTAMP);
  const services = await createServices({ db: data.db, clock, newId: seededIdGenerator(`${DATASET_SEED}:D-14:bills`) });
  if (!services.ok) throw new Error(`D-14: createServices failed with rule "${services.error.rule}"`);
  await addD14Bills(data, services.value, clock);
  return { db: data.db };
}

export const DATASETS: readonly RegisteredDataset[] = [
  fromSpec('D-01', 'd01.ts', buildD01),
  fromSpec('D-02', 'd02.ts', buildD02),
  fromSpec('D-02B', 'd02bills.ts', buildD02Bills),
  fromSpec('D-05', 'd05.ts', buildD05),
  fromSpec('D-06', 'd06.ts', buildD06),
  fromSpec('D-08', 'd08.ts', buildD08),
  fromSpec('D-09', 'd09.ts', buildD09),
  fromSpec('D-10', 'd10.ts', buildD10),
  fromSpec('D-12', 'd12.ts', fullD12),
  { id: 'D-14', generators: ['d14.ts', 'd14bills.ts'], load: billedD14 },
];

export const CORPORA: readonly RegisteredCorpus[] = [
  { id: 'D-15', generators: ['d15/makeD15.ts'], dir: 'd15', build: buildD15 },
  { id: 'D-16', generators: ['d16/makeD16.ts'], dir: 'd16', build: buildD16 },
];

export const NOT_BUILT: readonly UnbuiltDataset[] = [
  { id: 'D-03', phase: 'Phase 6' },
  { id: 'D-04', phase: 'Phase 6' },
  { id: 'D-07', phase: 'deferred (D-03c, EX-07)' },
  { id: 'D-11', phase: 'Phase 6' },
  { id: 'D-13', phase: 'Phase 8 or 10' },
];
