/** @jest-environment node */
/// <reference types="node" />
/**
 * "Erase everything" (Phase 7 Task 18a; BD-05, FX-10, PL7-14, D-C4, D-C9, OQ7-5).
 * Oracles are plain SQL reads and the folder listing, never the erase path.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeDatabase } from '../../data/bootstrap';
import { canonicalDump } from '../../data/dump';
import { safetyCopyName } from '../../data/migrations/runner';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase, SqlValue } from '../../data/sqlite/sqlDatabase';
import { DAMAGED_NAME, STAGING_NAME } from '../../data/portability/snapshot';
import { createWriter } from '../../data/writer';
import { storageError } from '../../domain/errors';
import { paise } from '../../domain/money';
import { err, ok } from '../../domain/result';
import { ANCHOR_TIMESTAMP, DATASET_SEED, testClock } from '../../testfixtures/clock';
import { buildD02Bills } from '../../testfixtures/d02bills';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { createServices, type AppServices } from '../createServices';
import { createEraseService, ERASE_CONFIRM_WORD, ERASE_REMOVES_PAYEES, type EraseFiles } from '../eraseService';

jest.setTimeout(180000);

const LAST_BACKUP_AT = '2026-08-10T09:00:00+05:30';
const EMPTIED = [
  'transactions',
  'commitments',
  'commitment_amount_history',
  'commitment_occurrences',
  'spending_limits',
  'balance_checks',
];
const WORD = 'erase everything';

let folder = '';
let files: DatabaseFiles;
const opened: SqlDatabase[] = [];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'pf-erase-'));
  files = createNodeDatabaseFiles(folder, 'live.db');
});

afterEach(async () => {
  for (const db of opened.splice(0)) await db.close().catch(() => undefined);
  rmSync(folder, { recursive: true, force: true });
});

interface Install {
  db: SqlDatabase;
  services: AppServices;
}

/** A fresh install on `db`, with the seeded categories and no user data. */
async function install(db: SqlDatabase): Promise<Install> {
  opened.push(db);
  const deps = { clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator(DATASET_SEED) };
  const booted = await initializeDatabase(db, deps);
  if (!booted.ok) throw new Error(booted.error.rule);
  const services = await createServices({ db, ...deps });
  if (!services.ok) throw new Error(services.error.rule);
  return { db, services: services.value };
}

/** One account and one spending with a payee, so the database holds user data and a pending Undo. */
async function addSpending({ services }: Install): Promise<void> {
  const account = await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(100000) });
  if (!account.ok) throw new Error(account.error.rule);
  const category = (await services.categories.list()).find((c) => c.kind === 'out')!;
  const recorded = await services.transactions.record({
    chip: 'Spent',
    amount: paise(1234),
    date: '2026-08-16',
    accountId: account.value,
    categoryId: category.id,
    payeeName: 'Corner shop',
  });
  if (!recorded.ok) throw new Error(recorded.error.rule);
}

function eraseOn(
  { db, services }: Install,
  overrides: Partial<Parameters<typeof createEraseService>[0]> = {},
) {
  return createEraseService({
    writer: createWriter(db, { clock: testClock(ANCHOR_TIMESTAMP) }),
    undo: services.undo,
    files,
    ...overrides,
  });
}

async function count(db: SqlDatabase, table: string): Promise<number> {
  return (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
}

/** Records the calls, and fails where told. */
function fakeFiles(opts: { sidecars?: 'ok' | 'err' | 'throw'; failRemove?: string } = {}) {
  const calls: string[] = [];
  const fake: EraseFiles = {
    async remove(name) {
      calls.push(`remove ${name}`);
      if (name === opts.failRemove) throw new Error('EBUSY');
    },
  };
  if (opts.sidecars !== undefined) {
    fake.removeSidecars = async (name) => {
      calls.push(`removeSidecars ${name}`);
      if (opts.sidecars === 'throw') throw new Error('EBUSY');
      return opts.sidecars === 'err' ? err(storageError('write_failed')) : ok(undefined);
    };
  }
  return { calls, fake };
}

// NC7-143, owner approved 2026-12-29.
const INCOMPLETE = {
  ok: false,
  error: {
    type: 'StorageError',
    rule: 'erase_copy_remains',
    message: 'Your records were erased, but an older copy is still on this phone. Erase again to remove it.',
  },
};

test('the confirm word and the payee switch are the decided values (BD-05, OQ7-5)', () => {
  expect(ERASE_CONFIRM_WORD).toBe('erase everything');
  expect(ERASE_REMOVES_PAYEES).toBe(false);
});

test('the data file names are shared constants (PL7-28, D-C4)', () => {
  expect(DAMAGED_NAME).toBe('recovery-damaged.db');
  expect(STAGING_NAME).toBe('restore-staging.db');
  expect(safetyCopyName(2)).toBe('pre-migration-v2.db');
});

test.each([[''], ['erase'], ['erase  everything'], ['erase everything!'], ['eraseeverything']])(
  'the wrong word %p writes nothing, keeps Undo and removes no copy',
  async (typed) => {
    const app = await install(await files.open('live.db'));
    await addSpending(app);
    await files.copyToName(app.db, 'recovery-damaged.db');
    await files.copyToName(app.db, 'restore-staging.db');
    const before = await canonicalDump(app.db);
    const { calls, fake } = fakeFiles({ sidecars: 'ok' });

    const result = await eraseOn(app, { files: fake }).erase(typed);

    expect(result).toMatchObject({ ok: false, error: { type: 'ConstraintViolation', rule: 'confirm_mismatch' } });
    expect(await canonicalDump(app.db)).toBe(before);
    expect(app.services.undo.current()).not.toBeNull();
    expect(calls).toEqual([]);
    expect(await files.exists('recovery-damaged.db')).toBe(true);
  },
);

test('"Erase Everything " erases with the FX-10 counts; categories, payees, preferences and last_backup_at survive', async () => {
  // ND7-13: a payee row stays, but nothing it counted does.
  const loaded = await loadDataset(buildD02Bills());
  opened.push(loaded.db);
  const { db } = loaded;
  await db.run(`UPDATE preferences SET palette = 'berry', last_backup_at = ?`, [LAST_BACKUP_AT]);
  for (const table of ['transactions', 'commitments', 'spending_limits', 'payees']) {
    expect(await count(db, table)).toBeGreaterThan(0);
  }
  expect(await count(db, 'accounts')).toBeGreaterThan(2);
  const categories = await db.all('SELECT * FROM categories ORDER BY rowid');
  const payees = await db.all<{ first_seen: string }>('SELECT * FROM payees ORDER BY rowid');
  const preferences = await db.all('SELECT * FROM preferences');

  const result = await eraseOn(loaded).erase('Erase Everything ');

  expect(result).toEqual({ ok: true, value: undefined });
  for (const table of EMPTIED) expect(await count(db, table)).toBe(0);
  expect(await db.all('SELECT id FROM accounts ORDER BY id')).toEqual([{ id: 'outside' }, { id: 'starting_balance' }]);
  expect(await db.all('SELECT * FROM categories ORDER BY rowid')).toEqual(categories);
  expect(await db.all('SELECT * FROM payees ORDER BY rowid')).toEqual(
    payees.map((p) => ({ ...p, times_used: 0, last_seen: p.first_seen })),
  );
  expect(await db.all('SELECT * FROM preferences')).toEqual(preferences);
  expect(preferences).toMatchObject([{ palette: 'berry', last_backup_at: LAST_BACKUP_AT }]);
});

test('after erase the add sheet has no recent-payee chips, and the payee rows stay (ND7-13)', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  await addSpending(app);
  // What the chips are read from (ServicesContext, PayeeField).
  const chips = async () => (await app.services.payees.recent(6)).filter((p) => p.timesUsed > 0).map((p) => p.name);
  expect(await chips()).toEqual(['Corner shop']);

  expect((await eraseOn(app).erase(WORD)).ok).toBe(true);

  expect(await chips()).toEqual([]);
  // Typing the name offers no chip either, and the row is still found by it.
  expect((await app.services.payees.suggest('Corner', 6)).filter((p) => p.timesUsed > 0)).toEqual([]);
  expect(await app.services.payees.findByName('Corner shop')).toMatchObject({ name: 'Corner shop', timesUsed: 0 });
});

test('with the payee switch flipped, payees go and categories stay (OQ7-5)', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  await addSpending(app);
  const categories = await count(app.db, 'categories');
  expect(await count(app.db, 'payees')).toBe(1);

  expect((await eraseOn(app, { removePayees: true }).erase(WORD)).ok).toBe(true);

  expect(await count(app.db, 'payees')).toBe(0);
  expect(await count(app.db, 'categories')).toBe(categories);
});

test('Undo is cleared', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  await addSpending(app);
  expect(app.services.undo.current()).not.toBeNull();

  expect((await eraseOn(app).erase(WORD)).ok).toBe(true);

  expect(app.services.undo.current()).toBeNull();
  expect(await app.services.undo.apply()).toMatchObject({ ok: false, error: { rule: 'undo_empty' } });
});

test('D-C4: after erase no data file but the live database is left', async () => {
  const app = await install(await files.open('live.db'));
  await addSpending(app);
  const copies = ['recovery-damaged.db', 'restore-staging.db', 'pre-migration-v2.db', 'pre-migration-v3.db'];
  for (const name of copies) await files.copyToName(app.db, name);
  // A staging handle still open is closed by `remove`.
  await files.open('restore-staging.db');
  for (const name of copies) expect(await files.exists(name)).toBe(true);

  expect(await eraseOn(app, { schemaVersion: 3 }).erase(WORD)).toEqual({ ok: true, value: undefined });

  for (const name of copies) expect(await files.exists(name)).toBe(false);
  expect(readdirSync(folder).filter((f) => !/^live\.db(-wal|-shm)?$/.test(f))).toEqual([]);
  expect(await count(app.db, 'transactions')).toBe(0);
});

test('with the real adapter, removeSidecars runs once, on the aside name only (D-C9)', async () => {
  const app = await install(await files.open('live.db'));
  await addSpending(app);
  const removeSidecars = jest.fn(files.removeSidecars!);

  expect(await eraseOn(app, { files: { ...files, removeSidecars } }).erase(WORD)).toEqual({ ok: true, value: undefined });

  expect(removeSidecars.mock.calls).toEqual([['recovery-damaged.db']]);
  expect(await count(app.db, 'transactions')).toBe(0);
});

test('a missing copy is not an error, and lone aside sidecars go with the adapter remove', async () => {
  const app = await install(await files.open('live.db'));
  writeFileSync(join(folder, 'recovery-damaged.db-wal'), 'old rows');

  expect(await eraseOn(app).erase(WORD)).toEqual({ ok: true, value: undefined });

  expect(readdirSync(folder).filter((f) => f.startsWith('recovery-damaged'))).toEqual([]);
});

test('erase on an empty install succeeds', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  const categories = await count(app.db, 'categories');

  expect(await eraseOn(app).erase(WORD)).toEqual({ ok: true, value: undefined });

  for (const table of [...EMPTIED, 'payees']) expect(await count(app.db, table)).toBe(0);
  expect(await count(app.db, 'categories')).toBe(categories);
});

const NOTE = 'zq-erased-note-7f3a';

/** The bytes of the live database and its `-wal`: `-shm` holds only the WAL's index. */
const diskBytes = () =>
  Buffer.concat(['live.db', 'live.db-wal'].filter((f) => existsSync(join(folder, f))).map((f) => readFileSync(join(folder, f))));

/** `db.exec`, with `VACUUM` handed to `replaced`. */
function onVacuum(db: SqlDatabase, replaced: (run: () => Promise<void>) => Promise<void>): void {
  const exec = db.exec;
  db.exec = (sql) => (sql === 'VACUUM' ? replaced(() => exec(sql)) : exec(sql));
}

test('erased rows are not left in free pages of the file or its -wal (ND7-12)', async () => {
  const app = await install(await files.open('live.db'));
  await addSpending(app);
  // Within the 200-character limit of a note.
  await app.db.run('UPDATE transactions SET note = ?', [NOTE.repeat(9)]);
  await app.db.get('PRAGMA wal_checkpoint(TRUNCATE)');
  expect(diskBytes().includes(NOTE)).toBe(true);

  expect(await eraseOn(app).erase(WORD)).toEqual({ ok: true, value: undefined });

  expect(diskBytes().includes(NOTE)).toBe(false);
  expect(existsSync(join(folder, 'live.db-wal')) ? statSync(join(folder, 'live.db-wal')).size : 0).toBe(0);
});

test.each<[string, (db: SqlDatabase) => void, string]>([
  [
    'a VACUUM that fails',
    (db) => onVacuum(db, () => Promise.reject(new Error('database or disk is full'))),
    'erase_scrub_failed:Error',
  ],
  [
    'a checkpoint that a reader blocks',
    (db) => {
      const get = db.get;
      db.get = <R>(sql: string, params?: readonly SqlValue[]) =>
        sql.includes('wal_checkpoint') ? Promise.resolve({ busy: 1 } as R) : get<R>(sql, params);
    },
    'erase_scrub_failed:busy',
  ],
])('%s does not report the erase as failed, and logs a code (ND7-12)', async (_name, sabotage, rule) => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  await addSpending(app);
  sabotage(app.db);
  const { calls, fake } = fakeFiles({ sidecars: 'ok' });

  expect(await eraseOn(app, { files: fake }).erase(WORD)).toEqual({ ok: true, value: undefined });

  expect(await count(app.db, 'transactions')).toBe(0);
  expect(app.services.undo.current()).toBeNull();
  expect(calls).toHaveLength(3);
  expect(await app.db.all('SELECT event, rule, table_name, record_id FROM diagnostics_log')).toEqual([
    { event: 'invariant_failure', rule, table_name: null, record_id: null },
  ]);
});

test('no other write runs while the erased pages are being removed (ND7-12)', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  await addSpending(app);
  const order: string[] = [];
  onVacuum(app.db, async (run) => {
    order.push('vacuum start');
    await new Promise((resolve) => setTimeout(resolve, 50));
    await run();
    order.push('vacuum end');
  });
  const writer = createWriter(app.db, { clock: testClock(ANCHOR_TIMESTAMP) });

  const erase = eraseOn(app, { writer }).erase(WORD);
  // Queued behind the erase. It refuses, so it writes nothing.
  const next = writer.run(async () => {
    order.push('next write');
    return err(storageError('write_failed'));
  });
  await Promise.all([erase, next]);

  expect(order).toEqual(['vacuum start', 'vacuum end', 'next write']);
});

test('a failed erase keeps the data, Undo and every copy', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  await addSpending(app);
  const before = await canonicalDump(app.db);
  const { calls, fake } = fakeFiles({ sidecars: 'ok' });
  const writer = createWriter(app.db, {
    clock: testClock(ANCHOR_TIMESTAMP),
    bulkSeams: { failAt: 'after_deletes' },
  });

  const result = await eraseOn(app, { writer, files: fake }).erase(WORD);

  expect(result).toMatchObject({ ok: false, error: { rule: 'write_failed' } });
  expect(await canonicalDump(app.db)).toBe(before);
  expect(app.services.undo.current()).not.toBeNull();
  expect(calls).toEqual([]);
});

test('removes the copies of this schema version only, then the aside sidecars (D-C9)', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  const current = fakeFiles({ sidecars: 'ok' });
  expect((await eraseOn(app, { files: current.fake }).erase(WORD)).ok).toBe(true);
  // Schema version 1 has had no migration, so there is no safety copy to name.
  expect(current.calls).toEqual([
    'remove recovery-damaged.db',
    'remove restore-staging.db',
    'removeSidecars recovery-damaged.db',
  ]);

  const later = fakeFiles({ sidecars: 'ok' });
  expect((await eraseOn(app, { files: later.fake, schemaVersion: 3 }).erase(WORD)).ok).toBe(true);
  expect(later.calls).toEqual([
    'remove recovery-damaged.db',
    'remove restore-staging.db',
    'remove pre-migration-v2.db',
    'remove pre-migration-v3.db',
    'removeSidecars recovery-damaged.db',
  ]);
});

test('without removeSidecars (no gate P7) the erase succeeds', async () => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  const { calls, fake } = fakeFiles();

  expect(await eraseOn(app, { files: fake }).erase(WORD)).toEqual({ ok: true, value: undefined });

  expect(calls).toEqual(['remove recovery-damaged.db', 'remove restore-staging.db']);
});

test.each([
  ['a remove that throws', { failRemove: 'recovery-damaged.db', sidecars: 'ok' as const }],
  ['a refused removeSidecars', { sidecars: 'err' as const }],
  ['a removeSidecars that throws', { sidecars: 'throw' as const }],
])('%s is reported after every other copy was tried; the data stays erased', async (_name, opts) => {
  const app = await install(openNodeSqliteDatabase(':memory:'));
  await addSpending(app);
  const { calls, fake } = fakeFiles(opts);

  const result = await eraseOn(app, { files: fake }).erase(WORD);

  expect(result).toMatchObject(INCOMPLETE);
  expect(calls).toEqual([
    'remove recovery-damaged.db',
    'remove restore-staging.db',
    'removeSidecars recovery-damaged.db',
  ]);
  expect(await count(app.db, 'transactions')).toBe(0);
  expect(app.services.undo.current()).toBeNull();
});
