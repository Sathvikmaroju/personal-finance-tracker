/// <reference types="node" />
/**
 * Report read gate and wall-clock record (Phase 4 Task 24; doc 21 sections 2, 2a and 5; BD-27, BD-28).
 *
 * GATED (deterministic, no timing): statements, rows and cells read by `reports.home()`, `reports.overview('this')` and
 * `reports.whereItGoes('this')` on D-14-shaped data at 1k and 10k rows, counted with `countingExecutor`. A change to a
 * pinned number fails until it is re-pinned on purpose.
 *
 * RECORDED, never failing: wall-clock p50 and p95 of the same reads and of Home's reads after a save, on node:sqlite.
 * This is JavaScript and SQLite work only: no render, no paint, no phone CPU. The budgets beside them are the phone's.
 *
 * One more logged case adds an archived account whose history is older than every listed row: the walk of
 * `firstAndLastEntry(hide)` over hidden rows (Task 8 quality and Task 15 reviews) is inside SQLite, so only its time
 * shows it, not rows or cells.
 *
 * Run with `npm run perf`. `npm test` does not match this file.
 */
import { createServices, type AppServices } from '../src/application/createServices';
import { transactionRepository } from '../src/data/repositories/transactionRepository';
import type { SqlDatabase } from '../src/data/sqlite/sqlDatabase';
import { runStartupChecks } from '../src/data/startupChecks';
import type { AccountId, Transaction, TransactionId } from '../src/domain/entities';
import { paise } from '../src/domain/money';
import type { Result } from '../src/domain/result';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, testClock } from '../src/testfixtures/clock';
import { countingExecutor, type Counted } from '../src/testfixtures/countingExecutor';
import { loadD14, type LoadedD14 } from '../src/testfixtures/d14';
import { seededIdGenerator } from '../src/testfixtures/ids';

jest.setTimeout(120000);

const SIZES = [1000, 10000] as const;
type Size = (typeof SIZES)[number];
const SAMPLES = 20;

interface Cost {
  reads: number;
  rows: number;
  cells: number;
}
const costOf = (counted: Counted<SqlDatabase>): Cost => ({
  reads: counted.reads.length,
  rows: counted.reads.reduce((n, r) => n + r.rows, 0),
  cells: counted.reads.reduce((n, r) => n + r.columnsPerRow.reduce((a, c) => a + c, 0), 0),
});

const READS = ['home', 'overview', 'whereItGoes'] as const;
type ReadName = (typeof READS)[number];
const run: Record<ReadName, (s: AppServices) => Promise<unknown>> = {
  home: (s) => s.reports.home(),
  overview: (s) => s.reports.overview('this'),
  whereItGoes: (s) => s.reports.whereItGoes('this'),
};
/** Doc 21: Home metrics p95 (section 5), the Home refresh after a save, R-01 and R-02 (section 2), all at 10k. */
const BUDGET_P95_MS: Record<ReadName | 'refresh', number> = { home: 150, overview: 120, whereItGoes: 120, refresh: 120 };

/**
 * Pinned on the first green run (2026-12-27), dataset D-14 at the stated size (seed "pf-tracker-v1"), month start day 1,
 * today 2026-08-16. A change here changes the cost of every report open: re-pin it on purpose.
 */
const PINNED: Record<Size, Record<ReadName, Cost>> = {
  1000: {
    home: { reads: 6, rows: 499, cells: 3025 },
    overview: { reads: 7, rows: 515, cells: 6608 },
    whereItGoes: { reads: 7, rows: 77, cells: 914 },
  },
  10000: {
    home: { reads: 8, rows: 4837, cells: 29053 },
    overview: { reads: 16, rows: 4853, cells: 63002 },
    whereItGoes: { reads: 7, rows: 419, cells: 5360 },
  },
};

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}
const ms = (n: number): string => (Math.round(n * 10) / 10).toString();

/**
 * S-32, the category screen (Phase 4 M2, Phase 5 Task 30): the oldest month of D-14 and its busiest category. That month
 * lies before the six columns, so it is the case with the most reads. Before the category filter it read 12 statements,
 * 1,045 rows and 13,669 cells at 1k, and 31, 10,234 and 134,827 at 10k.
 */
const OLDEST_MONTH = '2025-07';
const categoryScreen = (s: AppServices, d: LoadedD14) => s.reports.category({ month: OLDEST_MONTH }, d.categoryIds['Food & Groceries']!);
/** Doc 21 has no S-32 line: the report budget of section 2 is assumed. */
const CATEGORY_BUDGET_P95_MS = 120;
const PINNED_CATEGORY: Record<Size, Cost> = {
  1000: { reads: 11, rows: 160, cells: 2164 },
  10000: { reads: 14, rows: 1615, cells: 22780 },
};

const table: string[] = [];
const extra: string[] = [];
/** One untimed warm-up, then `SAMPLES` timed runs. `budget` is compared at 10k only, and never fails. */
async function time(size: Size, what: string, read: () => Promise<unknown>, budget?: number, before?: () => Promise<unknown>) {
  const samples: number[] = [];
  for (let i = -1; i < SAMPLES; i += 1) {
    await before?.();
    const t0 = performance.now();
    await read();
    if (i >= 0) samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const p95 = percentile(samples, 0.95);
  const against = budget === undefined || size !== 10000 ? '' : `   p95 budget ${budget} ms: ${p95 > budget ? 'OVER' : 'within'}`;
  table.push(
    `${String(size).padEnd(5)} ${what.padEnd(40)} ${ms(percentile(samples, 0.5)).padStart(6)}   ${ms(p95).padStart(6)}   ${samples.length}${against}`,
  );
}

afterAll(() => {
  process.stdout.write(
    [
      '',
      'desktop proxy (node:sqlite, test renderer); not the reference phone',
      'rows  measure                                  p50 ms   p95 ms   samples',
      ...table,
      ...extra,
      '',
    ].join('\n'),
  );
});

describe.each(SIZES)('report reads on D-14 at %i rows', (size) => {
  let data: LoadedD14;
  let counted: Counted<SqlDatabase>;
  let services: AppServices;
  let plain: AppServices;
  const clock = testClock(ANCHOR_TIMESTAMP);

  beforeAll(async () => {
    data = await loadD14(size);
    counted = countingExecutor(data.db);
    services = unwrap(await createServices({ db: counted.executor, clock, newId: seededIdGenerator(`d14-report-count-${size}`) }));
    plain = unwrap(await createServices({ db: data.db, clock, newId: seededIdGenerator(`d14-report-time-${size}`) }));
  });
  afterAll(async () => {
    await data.db.close();
  });

  async function costs(): Promise<Record<ReadName, Cost>> {
    const found = {} as Record<ReadName, Cost>;
    for (const name of READS) {
      counted.reset();
      await run[name](services);
      found[name] = costOf(counted);
    }
    return found;
  }

  test('each report reads exactly the pinned statements, rows and cells', async () => {
    expect(data.transactionCount).toBe(size);
    const found = await costs();
    extra.push(`${size} rows: report reads ${JSON.stringify(found)}`);
    expect(found).toEqual(PINNED[size]);
  });

  // Before the wall-clock test, which records rows.
  test('category() for the oldest month reads exactly the pinned statements, rows and cells', async () => {
    counted.reset();
    expect((await categoryScreen(services, data))!.count).toBeGreaterThan(0);
    const found = costOf(counted);
    extra.push(`${size} rows: category(${OLDEST_MONTH}) reads ${JSON.stringify(found)}`);
    expect(found).toEqual(PINNED_CATEGORY[size]);
  });

  test('records the wall-clock of each report, and of the Home reads after a save', async () => {
    for (const name of READS) await time(size, `reports.${name}()`, () => run[name](plain), BUDGET_P95_MS[name]);
    await time(size, `reports.category(${OLDEST_MONTH})`, () => categoryScreen(plain, data), CATEGORY_BUDGET_P95_MS);
    // What the Home screen reads again after a write (service reads only; `addFlow.perf.tsx` times the rendered load).
    await time(
      size,
      'Home reads after a save',
      async () => {
        await plain.reports.home();
        await plain.accounts.summary();
        await plain.accounts.listUser(false);
        await plain.transactionQuery.hasAny();
        await plain.transactionQuery.dataVersion();
      },
      BUDGET_P95_MS.refresh,
      async () =>
        unwrap(
          await plain.transactions.record({
            chip: 'Spent',
            amount: paise(34000),
            date: ANCHOR_DATE,
            accountId: data.accountIds.Card,
            categoryId: data.categoryIds['Food & Groceries']!,
          }),
        ),
    );
  });

  /** An account closed before the dataset starts: `count` rows in in/out pairs that net to zero, then archived. */
  async function addArchivedHistory(count: number): Promise<AccountId> {
    clock.set('2024-07-01T12:00:00+05:30');
    const old = unwrap(await plain.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    clock.set(ANCHOR_TIMESTAMP);
    const salary = (await plain.categories.list({ kind: 'in' })).find((c) => c.name === 'Salary')!.id;
    const newId = seededIdGenerator(`d14-report-archived-${size}`);
    await data.db.transaction(async (tx) => {
      const repo = transactionRepository(tx);
      for (let i = 0; i < count; i += 1) {
        const pair = Math.floor(i / 2);
        // Twelve months before the dataset's first row (2025-07-01), oldest first.
        const month = Math.floor((pair * 12) / (count / 2));
        const date = `${month < 6 ? 2024 : 2025}-${String(((6 + month) % 12) + 1).padStart(2, '0')}-${String((pair % 28) + 1).padStart(2, '0')}`;
        const at = `${date}T12:00:00+05:30`;
        const isIn = i % 2 === 0;
        const row: Transaction = {
          id: newId() as TransactionId,
          kind: isIn ? 'in' : 'out',
          amount: paise(10000),
          date,
          time: null,
          fromAccountId: isIn ? null : old,
          toAccountId: isIn ? old : null,
          categoryId: isIn ? salary : data.categoryIds['Food & Groceries']!,
          payeeId: null,
          note: null,
          essential: isIn ? null : false,
          repeating: isIn ? null : false,
          backOfId: null,
          commitmentId: null,
          groupId: null,
          outsideLabel: null,
          excludeFromTypical: false,
          createdAt: at,
          updatedAt: at,
        };
        await repo.insert(row);
      }
    });
    expect(unwrap(await plain.accounts.archive(old))).toEqual({ kind: 'archived' });
    expect((await runStartupChecks(data.db, { clock })).failures).toEqual([]);
    return old;
  }

  // Last: it changes the data.
  test('logs the report reads with an archived account whose history precedes every listed row (not gated)', async () => {
    const hidden = size / 5;
    const old = await addArchivedHistory(hidden);
    const repo = transactionRepository(data.db);
    const listed = await repo.firstAndLastEntry([old]);
    // The walk really passes hidden rows: without the hide clause the first entry is older.
    expect((await repo.firstAndLastEntry([])).first! < '2025-07-01').toBe(true);
    expect(listed.first! >= '2025-07-01').toBe(true);
    extra.push(`${size} rows + ${hidden} archived-only rows: report reads ${JSON.stringify(await costs())}`);
    const tag = `+${hidden} archived`;
    for (const name of READS) await time(size, `reports.${name}() ${tag}`, () => run[name](plain), BUDGET_P95_MS[name]);
    await time(size, `firstAndLastEntry(hide) ${tag}`, () => repo.firstAndLastEntry([old]));
    await time(size, `firstAndLastEntry(no hide) ${tag}`, () => repo.firstAndLastEntry([]));
  });
});
