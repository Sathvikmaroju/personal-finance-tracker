/** @jest-environment node */
/// <reference types="node" />
/**
 * The doc 21 benchmark suite (Phase 8 Task 2; PL8-4; doc 21 sections 2, 4 and 8; doc 23 D-14).
 *
 * Every doc 21 operation that Node can reach, on D-14 with the seven bills, the second card and the three limits of
 * `testfixtures/d14bills.ts`, at 1k and 10k rows, and at 50k and 100k when BENCH_LARGE=1. The database is a file on
 * disk. Each list and detail operation is the set of service reads of its screen's load, without the render.
 *
 * GATED, at every size (doc 31 7.7): `checkDatabase(db, { integrity: true })` returns no finding, before and after the
 * timed writes, and the app's balances and monthly Spent and Received equal the D-14 manifest totals. The manifest is
 * `buildManifest` (plain integer sums, no domain code) over the stored rows.
 *
 * NOT GATED: every time. This is JavaScript, SQLite and desktop disk work only: no process start, no render, no phone
 * CPU or storage. The budgets beside the times are the phone's.
 *
 * Run with `npm run perf:bench`. `npm test`, `npm run perf` and `npm run check` do not run it.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServices, startServices, type AppServices, type AppStartup } from '../src/application/createServices';
import type { TransactionFilter } from '../src/application/transactionQueryService';
import { createNodeDatabaseFiles } from '../src/data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles, SqlDatabase } from '../src/data/sqlite/sqlDatabase';
import { checkDatabase } from '../src/data/startupChecks';
import type { AccountSubtype, TransactionId } from '../src/domain/entities';
import { paise } from '../src/domain/money';
import type { Result } from '../src/domain/result';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, testClock } from '../src/testfixtures/clock';
import { loadD14, type LoadedD14 } from '../src/testfixtures/d14';
import { addD14Bills } from '../src/testfixtures/d14bills';
import { buildManifest, type GeneratedAccount, type GeneratedTransaction, type Manifest } from '../src/testfixtures/dataset';
import { nodeHasher } from '../src/testfixtures/hash';
import { seededIdGenerator } from '../src/testfixtures/ids';
import { createNodeFilePort } from '../src/testfixtures/nodeFilePort';

jest.setTimeout(3600000);

type Size = 1000 | 10000 | 50000 | 100000;
const SIZES: readonly Size[] = process.env.BENCH_LARGE === '1' ? [1000, 10000, 50000, 100000] : [1000, 10000];
/** Fewer at the large sizes, where p95 is then the slowest sample. */
const samplesFor = (size: Size): number => (size > 10000 ? 5 : 20);

const OPS = [
  'cold start path (open + checkDatabase + Home reads)',
  'save',
  'Home refresh after save',
  'list first page',
  'filter apply',
  'text search',
  'R-01 overview',
  'R-02 whereItGoes',
  'category report (oldest month)',
  'plan.home',
  'limits.overview',
  'transaction detail',
  'startup checkDatabase',
] as const;
type Op = (typeof OPS)[number];

const bySize = (a: number, b: number, c: number, d: number): Record<Size, number> => ({ 1000: a, 10000: b, 50000: c, 100000: d });
const REPORT = bySize(80, 120, 250, 400);
/**
 * Doc 21 section 2, p95 in ms. Lines doc 21 does not have: the category report takes R-02's and `limits.overview` takes
 * R-01's (the assumption of the existing perf suites); `plan.home` takes section 4 "Home metrics" (150 ms, stated at 10k);
 * `startup checkDatabase` takes section 4 "open + integrity + FK" (100 ms) plus "balance derivation" (150 ms), at 10k.
 */
const BUDGET: Record<Op, Partial<Record<Size, number>>> = {
  'cold start path (open + checkDatabase + Home reads)': bySize(800, 900, 1200, 1600),
  save: bySize(60, 80, 120, 180),
  'Home refresh after save': bySize(80, 120, 200, 300),
  'list first page': bySize(100, 120, 180, 250),
  'filter apply': bySize(20, 40, 90, 150),
  'text search': bySize(30, 60, 150, 300),
  'R-01 overview': REPORT,
  'R-02 whereItGoes': REPORT,
  'category report (oldest month)': REPORT,
  'plan.home': { 10000: 150 },
  'limits.overview': REPORT,
  'transaction detail': {},
  'startup checkDatabase': { 10000: 250 },
};

/** D-14's first month, and the month of the anchor date: what the list pins "This month" to. */
const OLDEST_MONTH = '2025-07';
const THIS_MONTH = ANCHOR_DATE.slice(0, 7);

interface Row {
  op: Op;
  size: number;
  p50: number;
  p95: number;
  budget: number | null;
  samples: number;
}
const rows: Row[] = [];
const notes: string[] = [];

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

function record(size: Size, op: Op, samples: number[]): void {
  samples.sort((a, b) => a - b);
  const budget = BUDGET[op][size] ?? null;
  rows.push({ op, size, p50: percentile(samples, 0.5), p95: percentile(samples, 0.95), budget, samples: samples.length });
}

async function elapsed(run: () => Promise<unknown>): Promise<number> {
  const t0 = performance.now();
  await run();
  return performance.now() - t0;
}

/** One untimed warm-up, then the timed runs. `before` is not timed. */
async function time(size: Size, op: Op, run: () => Promise<unknown>, before?: () => Promise<unknown>): Promise<void> {
  const samples: number[] = [];
  for (let i = -1; i < samplesFor(size); i += 1) {
    await before?.();
    const ms = await elapsed(run);
    if (i >= 0) samples.push(ms);
  }
  record(size, op, samples);
}

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

/** What Home reads on a load (`useReloadOnFocus`, then `HomeScreen`). */
async function homeReads(s: AppServices): Promise<void> {
  await s.transactionQuery.dataVersion();
  await Promise.all([s.accounts.listUser(false), s.plan.home(), s.transactionQuery.hasAny(), s.reports.home()]);
}

/**
 * The Transactions screen's load, timed until the rows can be shown: the totals scan starts first, as on the screen,
 * and shares the connection with the page and the lookups. The totals line itself is waited for, not timed.
 */
async function timeList(size: Size, op: 'list first page' | 'filter apply' | 'text search', s: AppServices, filter: TransactionFilter) {
  const samples: number[] = [];
  for (let i = -1; i < samplesFor(size); i += 1) {
    let totals: Promise<unknown> | undefined;
    const spent = await elapsed(async () => {
      await s.transactionQuery.dataVersion();
      await s.preferences.get();
      totals = s.transactionQuery.summary(filter);
      await Promise.all([s.transactionQuery.list(filter), s.accounts.listUser(true), s.categories.list({ includeSystem: true })]);
    });
    await totals;
    if (i >= 0) samples.push(spent);
  }
  record(size, op, samples);
}

/** The manifest of what is stored: plain SQL rows, summed by `buildManifest`, which uses no domain or service code. */
async function manifestOf(db: SqlDatabase): Promise<Manifest> {
  const accounts = await db.all<{ name: string; subtype: AccountSubtype; opening: number }>(
    `SELECT a.name, a.subtype, COALESCE((SELECT SUM(t.amount_paise) FROM transactions t
       WHERE t.kind = 'start' AND t.to_account_id = a.id), 0) AS opening
     FROM accounts a WHERE a.is_system = 0`,
  );
  const stored = await db.all<{
    id: string;
    kind: GeneratedTransaction['kind'];
    amount: number;
    date: string;
    from: string | null;
    to: string | null;
    category: string | null;
  }>(
    `SELECT t.id, t.kind, t.amount_paise AS amount, t.date, f.name AS "from", d.name AS "to", c.name AS category
     FROM transactions t
     LEFT JOIN accounts f ON f.id = t.from_account_id
     LEFT JOIN accounts d ON d.id = t.to_account_id
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.kind <> 'start'`,
  );
  // D-14 and its bills write no money back and no correction, which would need more columns here.
  expect(stored.filter((t) => !['out', 'in', 'move'].includes(t.kind))).toEqual([]);
  return buildManifest(
    // D-14 has no `DatasetId` of its own; the id is only copied into the manifest.
    'D-02',
    accounts.map((a): GeneratedAccount => ({ name: a.name, subtype: a.subtype, opening: paise(a.opening), dueDay: null, openedOn: ANCHOR_DATE })),
    stored.map((t): GeneratedTransaction => ({ ...t, ref: t.id, amount: paise(t.amount), backOfRef: null })),
  );
}

const ms = (n: number): string => (Math.round(n * 10) / 10).toString();

afterAll(() => {
  const lines = [...rows]
    .sort((a, b) => a.size - b.size || OPS.indexOf(a.op) - OPS.indexOf(b.op))
    .map((r) => {
      const against = r.budget === null ? '-' : `${r.budget} ${r.p95 > r.budget ? 'OVER' : 'within'}`;
      return `${String(r.size).padEnd(6)} ${r.op.padEnd(52)} ${ms(r.p50).padStart(8)} ${ms(r.p95).padStart(8)}   ${String(r.samples).padStart(3)}   ${against}`;
    });
  process.stdout.write(
    [
      '',
      'doc 21 benchmark, desktop proxy (node:sqlite, no render); not the reference phone',
      `rows   ${'operation'.padEnd(52)}   p50 ms   p95 ms     n   budget p95 ms`,
      ...lines,
      ...notes,
      '',
    ].join('\n'),
  );
});

describe.each(SIZES)('benchmark on D-14 at %i rows', (size) => {
  const clock = testClock(ANCHOR_TIMESTAMP);
  const newId = seededIdGenerator(`d14-bench-${size}`);
  let root: string;
  let files: DatabaseFiles;
  let data: LoadedD14;
  let billed: TransactionId;
  let started: AppStartup | undefined;
  let db: SqlDatabase;
  let services: AppServices;

  const start = () => {
    files = createNodeDatabaseFiles(root, 'live.db');
    return startServices({ files, liveName: 'live.db', filePort: createNodeFilePort({ root }), hasher: nodeHasher, clock, newId });
  };

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'pf-bench-'));
    const t0 = performance.now();
    data = await loadD14(size);
    const loadedAt = performance.now();
    const loader = unwrap(await createServices({ db: data.db, clock, newId: seededIdGenerator(`d14-bench-bills-${size}`) }));
    billed = (await addD14Bills(data, loader, clock)).billedTransaction;
    const billedAt = performance.now();
    await data.db.run('VACUUM INTO ?', [join(root, 'live.db')]);
    await data.db.close();
    notes.push(`${size} rows: loadD14 ${ms((loadedAt - t0) / 1000)} s, bills and limits ${ms((billedAt - loadedAt) / 1000)} s`);
  });

  afterAll(async () => {
    await started?.close();
    rmSync(root, { recursive: true, force: true });
  });

  // First: no other connection is open. The operating system's file cache is warm and no process starts.
  test('records the cold start path', async () => {
    const samples: number[] = [];
    for (let i = -1; i < samplesFor(size); i += 1) {
      let app: AppStartup | undefined;
      const spent = await elapsed(async () => {
        app = await start();
        expect(app.outcome).toEqual({ kind: 'ok' });
        await homeReads(app.services!);
      });
      await app!.close();
      if (i >= 0) samples.push(spent);
    }
    record(size, 'cold start path (open + checkDatabase + Home reads)', samples);
  });

  test('has no ledger finding and holds the manifest totals', async () => {
    started = await start();
    services = started.services!;
    db = await files.open('live.db');

    expect(await checkDatabase(db, { integrity: true })).toEqual([]);

    const manifest = await manifestOf(db);
    // The asked-for rows, and the one spend on the second card that `addD14Bills` records.
    expect(manifest.transactionCount).toBe(size + 1);
    const balances = (await services.accounts.listWithBalances(true)).map((a) => [a.account.name, a.balance] as const);
    const used = balances.filter(([name]) => name in manifest.balancesByAccount);
    expect(Object.fromEntries(used)).toEqual(manifest.balancesByAccount);
    const months = Object.keys(manifest.spentByMonth);
    expect(months).toHaveLength(14);
    const spent: Record<string, number> = {};
    const received: Record<string, number> = {};
    for (const month of months) {
      const report = await services.reports.overview({ month });
      spent[month] = report.spent.value ?? 0;
      received[month] = report.received.value ?? 0;
    }
    expect(spent).toEqual(manifest.spentByMonth);
    expect(received).toEqual(manifest.receivedByMonth);
  });

  test('records the reads', async () => {
    const food = data.categoryIds['Food & Groceries']!;
    await timeList(size, 'list first page', services, { period: { month: THIS_MONTH } });
    await timeList(size, 'filter apply', services, { period: 'all', categoryId: food });
    // No row matches, so every row of every period is searched.
    await timeList(size, 'text search', services, { period: 'all', query: 'no such payee' });
    await time(size, 'R-01 overview', () => services.reports.overview('this'));
    await time(size, 'R-02 whereItGoes', () => services.reports.whereItGoes('this'));
    await time(size, 'category report (oldest month)', () => services.reports.category({ month: OLDEST_MONTH }, food));
    await time(size, 'plan.home', () => services.plan.home());
    await time(size, 'limits.overview', () => services.limits.overview());
    // The detail screen's load, on a row that pays a bill.
    await time(size, 'transaction detail', async () => {
      await services.transactionQuery.dataVersion();
      const [detail, , , , bill] = await Promise.all([
        services.transactionQuery.getDetail(billed),
        services.accounts.listUser(true),
        services.categories.list({ includeSystem: true }),
        services.preferences.get(),
        services.commitments.billFor(billed),
      ]);
      expect(detail).not.toBeNull();
      expect(bill).not.toBeNull();
    });
    await time(size, 'startup checkDatabase', () => checkDatabase(db, { integrity: true }));
  });

  // Last: it writes.
  test('records save and the Home refresh, and leaves no ledger finding', async () => {
    const save = async () =>
      unwrap(
        await services.transactions.record({
          chip: 'Spent',
          amount: paise(34000),
          date: ANCHOR_DATE,
          accountId: data.accountIds.Card,
          categoryId: data.categoryIds['Food & Groceries']!,
        }),
      );
    await time(size, 'save', save);
    await time(size, 'Home refresh after save', () => homeReads(services), save);
    expect(await checkDatabase(db, { integrity: true })).toEqual([]);
  });
});
