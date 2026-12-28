/// <reference types="node" />
/**
 * Plan read gate and wall-clock record (Phase 5 Task 28; doc 21 sections 2, 2a and 5).
 *
 * GATED (deterministic, no timing): statements, rows and cells read by `plan.home()`, `plan.plan()`,
 * `commitments.list()`, `limits.overview()`, `commitments.billFor(tx)` and `reports.category()` of a limited category,
 * on D-14-shaped data at 1k and 10k rows with seven bills, a second card and three limits, counted with
 * `countingExecutor`. A change to a pinned number fails until it is re-pinned on purpose. `plan.home()` reads no
 * spending limit (M8).
 *
 * The bills are created with the clock at the dataset's first month and anchored there, so every derived date since then
 * is resolved (M8).
 *
 * RECORDED, never failing: wall-clock p50 and p95 of the same reads and of each screen's service reads, on node:sqlite.
 * This is JavaScript and SQLite work only: no render, no paint, no phone CPU. The budgets beside them are the phone's.
 *
 * Run with `npm run perf`. `npm test` does not match this file.
 */
import { createServices, type AppServices } from '../src/application/createServices';
import { commitmentRepository } from '../src/data/repositories/commitmentRepository';
import { transactionRepository } from '../src/data/repositories/transactionRepository';
import type { SqlDatabase } from '../src/data/sqlite/sqlDatabase';
import { runStartupChecks } from '../src/data/startupChecks';
import type { TransactionId } from '../src/domain/entities';
import { paise } from '../src/domain/money';
import type { Result } from '../src/domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../src/testfixtures/clock';
import { countingExecutor, type Counted } from '../src/testfixtures/countingExecutor';
import { loadD14, type LoadedD14 } from '../src/testfixtures/d14';
import { seededIdGenerator } from '../src/testfixtures/ids';

jest.setTimeout(120000);

const SIZES = [1000, 10000] as const;
type Size = (typeof SIZES)[number];
const SAMPLES = 20;
/** The first day of D-14's first month. */
const DATASET_START = '2025-07-01T12:00:00+05:30';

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

const READS = ['home', 'plan', 'bills', 'limits', 'billFor', 'category'] as const;
type ReadName = (typeof READS)[number];
interface Subject {
  billedTransaction: TransactionId;
  limitedCategory: LoadedD14['categoryIds'][string];
}
const LABEL: Record<ReadName, string> = {
  home: 'plan.home()',
  plan: 'plan.plan()',
  bills: 'commitments.list()',
  limits: 'limits.overview()',
  billFor: 'commitments.billFor(tx)',
  category: 'reports.category(limited)',
};
const run: Record<ReadName, (s: AppServices, on: Subject) => Promise<unknown>> = {
  home: (s) => s.plan.home(),
  plan: (s) => s.plan.plan(),
  bills: (s) => s.commitments.list(),
  limits: (s) => s.limits.overview(),
  billFor: (s, on) => s.commitments.billFor(on.billedTransaction),
  category: (s, on) => s.reports.category('this', on.limitedCategory),
};
/**
 * Home: doc 21 section 5. Plan and the lists: doc 21 has no Plan line, so R-01's 120 ms. The category report's 120 ms is
 * the assumption the plan names (owner question). `billFor` has no budget of its own.
 */
const BUDGET_P95_MS: Partial<Record<ReadName, number>> = { home: 150, plan: 120, bills: 120, limits: 120, category: 120 };

/**
 * Pinned on the first green run (2026-12-28), dataset D-14 at the stated size (seed "pf-tracker-v1") with the bills,
 * card and limits below, month start day 1, today 2026-08-16. A change here changes the cost of these screens: re-pin it
 * on purpose.
 */
const PINNED: Record<Size, Record<ReadName, Cost>> = {
  1000: {
    home: { reads: 16, rows: 2155, cells: 9392 },
    plan: { reads: 20, rows: 2233, cells: 10337 },
    bills: { reads: 11, rows: 1126, cells: 6232 },
    limits: { reads: 21, rows: 2067, cells: 13255 },
    billFor: { reads: 10, rows: 1123, cells: 6211 },
    category: { reads: 13, rows: 213, cells: 2721 },
  },
  10000: {
    home: { reads: 22, rows: 21720, cells: 90585 },
    plan: { reads: 26, rows: 22140, cells: 95976 },
    bills: { reads: 17, rows: 11569, cells: 59937 },
    limits: { reads: 37, rows: 20844, cells: 127350 },
    billFor: { reads: 16, rows: 11566, cells: 59916 },
    category: { reads: 16, rows: 1732, cells: 23368 },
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

const table: string[] = [];
const extra: string[] = [];
/** One untimed warm-up, then `SAMPLES` timed runs. `budget` is compared at 10k only, and never fails. */
async function time(size: Size, what: string, read: () => Promise<unknown>, budget?: number) {
  const samples: number[] = [];
  for (let i = -1; i < SAMPLES; i += 1) {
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

describe.each(SIZES)('plan reads on D-14 at %i rows', (size) => {
  let data: LoadedD14;
  let counted: Counted<SqlDatabase>;
  let services: AppServices;
  let plain: AppServices;
  let subject: Subject;
  const clock = testClock(ANCHOR_TIMESTAMP);

  /** Seven bills, a second card with a due day and one spend on it, and three limits, all through the services. */
  async function addPlanData(): Promise<Subject> {
    const { accountIds, categoryIds } = data;
    const category = (name: string) => categoryIds[name]!;
    clock.set(DATASET_START);
    const secondCard = unwrap(
      await plain.accounts.create({ name: 'Second card', subtype: 'card', openingBalance: paise(0), dueDay: 5 }),
    );
    const spends = (name: string, rupees: number, nextDue: string, categoryName: string, payeeName?: string) => ({
      name,
      kind: 'out' as const,
      categoryId: category(categoryName),
      expected: paise(rupees * 100),
      cadence: 'monthly' as const,
      nextDue,
      accountId: accountIds.Bank,
      ...(payeeName === undefined ? {} : { payeeName }),
    });
    const bills = [
      spends('Rent', 22000, '2025-07-03', 'Home & Rent', 'Landlord'),
      spends('Broadband', 599, '2025-07-12', 'Bills & Utilities', 'Broadband'),
      spends('Electricity', 2200, '2025-07-10', 'Bills & Utilities'),
      // No payee, on the category with the most rows of the dataset.
      spends('Groceries', 600, '2025-07-08', 'Food & Groceries'),
      { ...spends('Video streaming', 649, '2025-07-15', 'Subscriptions', 'Video Streaming'), accountId: accountIds.Card },
      {
        name: 'Card payment',
        kind: 'move' as const,
        toAccountId: accountIds.Card,
        expected: paise(1300000),
        cadence: 'monthly' as const,
        nextDue: '2025-07-20',
        accountId: accountIds.Bank,
      },
      { ...spends('Insurance', 1200, '2025-07-25', 'Health'), cadence: 'annual' as const },
    ];
    const ids = [];
    for (const bill of bills) ids.push(unwrap(await plain.commitments.create(bill)));
    clock.set(ANCHOR_TIMESTAMP);
    unwrap(
      await plain.transactions.record({
        chip: 'Spent',
        amount: paise(150000),
        date: '2026-08-10',
        accountId: secondCard,
        categoryId: category('Shopping'),
      }),
    );
    for (const [name, rupees] of [
      ['Food & Groceries', 30000],
      ['Eating Out', 6000],
      ['Transport', 4000],
    ] as const) {
      unwrap(await plain.limits.create(category(name), paise(rupees * 100)));
    }
    const rent = (await plain.commitments.detail(ids[0]!))!;
    return { billedTransaction: rent.matched[0]!.transactionId!, limitedCategory: category('Food & Groceries') };
  }

  beforeAll(async () => {
    data = await loadD14(size);
    plain = unwrap(await createServices({ db: data.db, clock, newId: seededIdGenerator(`d14-plan-time-${size}`) }));
    subject = await addPlanData();
    counted = countingExecutor(data.db);
    services = unwrap(await createServices({ db: counted.executor, clock, newId: seededIdGenerator(`d14-plan-count-${size}`) }));
    expect((await runStartupChecks(data.db, { clock })).failures).toEqual([]);
  });
  afterAll(async () => {
    await data.db.close();
  });

  test('the bills, card and limits are the ones the pins describe', async () => {
    const bills = await plain.commitments.list();
    expect(bills).toHaveLength(7);
    expect((await plain.limits.overview()).rows).toHaveLength(3);
    const report = await plain.plan.plan();
    // Both card paths are live: the move bill pays one card, and the other card is due by itself.
    expect(report.promisedItems.some((i) => i.kind === 'card')).toBe(true);
    expect(await plain.commitments.billFor(subject.billedTransaction)).not.toBeNull();
    const stored = await commitmentRepository(data.db).stored();
    const names = new Map(bills.map((b) => [b.commitment.id, b.commitment.name]));
    const perBill: Record<string, number> = {};
    for (const s of stored) {
      const key = `${names.get(s.commitmentId)} ${s.status}`;
      perBill[key] = (perBill[key] ?? 0) + 1;
    }
    extra.push(
      `${size} rows: stored occurrence rows ${stored.length} ${JSON.stringify(perBill)}; open (overdue or due-now) dates ${report.overdue.length}; ` +
        `promised items ${report.promisedItems.length}`,
    );
  });

  test('each read costs exactly the pinned statements, rows and cells', async () => {
    const found = {} as Record<ReadName, Cost>;
    for (const name of READS) {
      counted.reset();
      await run[name](services, subject);
      found[name] = costOf(counted);
      const largest = [...counted.reads].sort((a, b) => b.rows - a.rows).slice(0, 3);
      extra.push(
        `${size} rows: ${LABEL[name]} ${JSON.stringify(found[name])}, largest reads ${largest
          .map((r) => `${r.rows} [${r.sql.replace(/\s+/g, ' ').replace(/^SELECT .*? FROM /, '').slice(0, 60)}]`)
          .join('; ')}`,
      );
    }
    expect(found).toEqual(PINNED[size]);
  });

  test('plan.home() reads no spending limit (M8)', async () => {
    const limitReads = () => counted.reads.filter((r) => r.sql.includes('spending_limits')).length;
    counted.reset();
    await services.plan.plan();
    // The detector sees a limit read where there is one.
    expect(limitReads()).toBeGreaterThan(0);
    counted.reset();
    await services.plan.home();
    expect(counted.reads.length).toBeGreaterThan(0);
    expect(limitReads()).toBe(0);
  });

  test('the typical rows are complete past one 500-row chunk (Task 9 review)', async () => {
    const [start, end] = ['2025-07-01', '2026-08-16'];
    const rows = await transactionRepository(data.db).typicalRows(start, end, []);
    const counted500 = await data.db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE kind IN ('out', 'back') AND date >= ? AND date <= ?`,
      [start, end],
    );
    expect(rows.length).toBeGreaterThan(500);
    expect(rows.length).toBe(counted500!.n);
  });

  test('records the wall-clock of each read, and of the reads of each screen', async () => {
    for (const name of READS) await time(size, LABEL[name], () => run[name](plain, subject), BUDGET_P95_MS[name]);
    // The service reads of each screen's load, without the render.
    await time(
      size,
      'Home screen reads',
      () =>
        Promise.all([
          plain.accounts.listUser(false),
          plain.plan.home(),
          plain.transactionQuery.hasAny(),
          plain.reports.home(),
        ]),
      150,
    );
    await time(size, 'Plan screen reads', () => Promise.all([plain.plan.plan(), plain.commitments.list()]), 120);
    // A loaded machine takes about a second per 10k read, so the default timeout is too short for all the samples.
  }, 600000);
});
