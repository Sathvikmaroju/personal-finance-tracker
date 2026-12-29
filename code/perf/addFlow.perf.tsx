/// <reference types="node" />
/**
 * Add-flow cost gate and wall-clock record (phase-2 Task 41; BD-25 to BD-28, BD-33; doc 21 section 2a).
 *
 * GATED (deterministic, no timing): rows and cells read per save, and per add-sheet open, on D-14-shaped data at 1k
 * and 10k rows, counted with `countingExecutor`. A change to a pinned number fails until it is re-pinned on purpose.
 *
 * RECORDED, never failing: wall-clock p50 and p95 of `transactions.record()` on node:sqlite and of an `<AddSheet>`
 * first mount in the React test renderer. This is JavaScript and SQLite work only: no native layout, no paint, no phone CPU.
 *
 * Run with `npm run perf`. `npm test` does not match this file.
 */
import type { ReactElement } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../src/application/createServices';
import { paise } from '../src/domain/money';
import type { Result } from '../src/domain/result';
import { ToastHost } from '../src/app/components/ToastHost';
import { setPerfSink, timedMark } from '../src/app/perf/marks';
import { AddSheetHost, useAddSheet } from '../src/app/screens/add/AddSheetHost';
import { HomeScreen } from '../src/app/screens/home/HomeScreen';
import { TransactionsScreen } from '../src/app/screens/transactions/TransactionsScreen';
import { ServicesProvider, usePrewarm, type Prewarm } from '../src/app/ServicesContext';
import { ThemeProvider } from '../src/app/theme/ThemeProvider';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, testClock } from '../src/testfixtures/clock';
import { countingExecutor, type Counted } from '../src/testfixtures/countingExecutor';
import { loadD14, type LoadedD14 } from '../src/testfixtures/d14';
import { seededIdGenerator } from '../src/testfixtures/ids';
import type { SqlDatabase } from '../src/data/sqlite/sqlDatabase';

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.setTimeout(900000);

const SIZES = [1000, 10000] as const;
type Size = (typeof SIZES)[number];
/** Rows in the accounts table of a D-14 database: the 4 user accounts and 2 system accounts. */
const ACCOUNT_TABLE_ROWS = 6;
const WARMUP = 5;
const SAVE_SAMPLES = 40;
const MOUNT_SAMPLES = 8;
const SPLIT_SAMPLES = 12;
/** Doc 21 section 2: the p95 budget for a save is 80 ms (BD-33 fallback trigger). */
const SAVE_P95_BUDGET_MS = 80;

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

/**
 * Pinned on the first green run (2026-12-26), dataset D-14 at the stated size (seed "pf-tracker-v1", D-02 account and
 * category structure, scaled by density), one Spent save with a payee from the Card account (the account with the most rows).
 * `save` is `transactions.record()` alone; `prewarm` is the three reads the add sheet's cache makes after that save
 * (quick categories of kind out, the Spent default account, six recent payees).
 * A change here changes the cost of every save: re-pin it on purpose.
 */
const PINNED: Record<Size, { save: Cost; prewarm: Cost }> = {
  1000: { save: { reads: 11, rows: 736, cells: 2392 }, prewarm: { reads: 5, rows: 241, cells: 683 } },
  10000: { save: { reads: 11, rows: 8060, cells: 24364 }, prewarm: { reads: 5, rows: 2217, cells: 4635 } },
};

/**
 * One whole Home load (`plan.home()`, account list, hasAny and `reports.home()`), Phase 5 Task 17.
 * Before Left to spend it was {11, 1518, 6201} at 1k and {13, 14856, 59229} at 10k. `plan.home()` replaced the summary
 * read: the bill state, the card rows and the buffer are the 10 new statements. D-14 has no bill, so there is one
 * balance-input read, with a move-to-card bill too: `plan.home()` passes its balances to `readBillState` (Task 28b).
 * That also drops the two `canonical_version` reads of `readBillState`, as `plan.home()` checks the version itself: it
 * was {21, 1548, 6368} at 1k and {23, 15008, 59884} at 10k.
 *
 * The history before that:
 * Before the report read it was {6, 1019, 3178} at 1k and {6, 10019, 30178} at 10k; the report's rows are the rest.
 * With the full report read it was {12, 1534, 9790} and {21, 14872, 93184}; the lean read (`figureRows`) dropped the
 * category list, the purchase lookup and seven columns, and reads 2,000 rows a statement.
 */
const PINNED_HOME: Record<Size, Cost> = {
  1000: { reads: 19, rows: 1546, cells: 6368 },
  10000: { reads: 21, rows: 15006, cells: 59884 },
};

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}
const ms = (n: number): string => (Math.round(n * 10) / 10).toString();

interface Row {
  size: Size;
  what: string;
  p50: number;
  p95: number;
  n: number;
}
const table: Row[] = [];
const extra: string[] = [];
function record(size: Size, what: string, samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  table.push({ size, what, p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), n: samples.length });
}

afterAll(() => {
  const lines = [
    '',
    'desktop proxy (node:sqlite, test renderer); not the reference phone',
    'rows  measure                      p50 ms   p95 ms   samples',
    ...table.map((r) => `${String(r.size).padEnd(5)} ${r.what.padEnd(28)} ${ms(r.p50).padStart(6)}   ${ms(r.p95).padStart(6)}   ${r.n}`),
    ...extra,
    '',
  ];
  process.stdout.write(lines.join('\n'));
});

let seen: Prewarm;
let openSheet: () => void;
function Probe() {
  seen = usePrewarm();
  openSheet = useAddSheet().open;
  return null;
}

async function mountSheet(services: AppServices) {
  return render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <AddSheetHost>
            <Probe />
          </AddSheetHost>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});

test('a save mark prints a label and whole milliseconds only, and passes the result and a throw through', async () => {
  const lines: string[] = [];
  setPerfSink((line) => lines.push(line));
  try {
    await expect(timedMark('save_ms', async () => 'result')).resolves.toBe('result');
    await expect(timedMark('save_ms', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  } finally {
    setPerfSink(null);
  }
  expect(lines).toHaveLength(2);
  for (const line of lines) expect(line).toMatch(/^\[perf\] save_ms=\d+$/);
});

describe.each(SIZES)('D-14 at %i rows', (size) => {
  let data: LoadedD14;
  let counted: Counted<SqlDatabase>;
  let services: AppServices;
  const saveCmd = () => ({
    chip: 'Spent' as const,
    amount: paise(34000),
    date: ANCHOR_DATE,
    accountId: data.accountIds.Card,
    categoryId: data.categoryIds['Food & Groceries'],
    payeeName: 'Fresh Mart',
  });

  beforeAll(async () => {
    data = await loadD14(size);
    counted = countingExecutor(data.db);
    services = unwrap(
      await createServices({ db: counted.executor, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator(`d14-count-${size}`) }),
    );
  });
  afterAll(async () => {
    await data.db.close();
  });

  test('the dataset holds the stated number of rows', () => {
    expect(data.transactionCount).toBe(size);
  });

  test('a save reads exactly the pinned rows and cells, and its cache refresh too', async () => {
    counted.reset();
    unwrap(await services.transactions.record(saveCmd()));
    const save = costOf(counted);
    counted.reset();
    await services.transactionQuery.quickCategories('out');
    await services.transactionQuery.defaultAccount('Spent');
    await services.payees.recent(6);
    const prewarm = costOf(counted);
    extra.push(`${size} rows: save reads ${JSON.stringify(save)}; cache refresh reads ${JSON.stringify(prewarm)}`);
    expect({ save, prewarm }).toEqual(PINNED[size]);
  });

  test('an add-sheet open reads zero rows (service reads only; the Modal content remounts on a device)', async () => {
    const openMs: number[] = [];
    const marks: string[] = [];
    setPerfSink((line) => marks.push(line));
    try {
      // One unrecorded mount first: the first one pays for module and JIT warm-up.
      for (let i = -1; i < MOUNT_SAMPLES; i += 1) {
        const view = await mountSheet(services);
        await waitFor(() => expect(seen.loaded).toBe(true));
        counted.reset();
        const t0 = performance.now();
        await act(async () => openSheet());
        if (i >= 0) openMs.push(performance.now() - t0);
        expect(screen.getByRole('header', { name: 'Record something' })).toBeOnTheScreen();
        expect(counted.reads).toEqual([]);
        await view.unmount();
      }
    } finally {
      setPerfSink(null);
    }
    record(size, 'add sheet first mount+open', openMs);
    // The dev mark names a label and whole milliseconds only (doc 20 section 3).
    expect(marks.length).toBeGreaterThan(0);
    for (const line of marks) expect(line).toMatch(/^\[perf\] add_sheet_open_ms=\d+$/);
  });

  test('records the Home first-use count read (summary over all rows), which is not gated', async () => {
    counted.reset();
    const t0 = performance.now();
    const summary = await services.transactionQuery.summary({ period: 'all' });
    const took = performance.now() - t0;
    extra.push(`${size} rows: Home summary({period:'all'}) reads ${JSON.stringify(costOf(counted))} in ${ms(took)} ms (count ${summary.count})`);
    expect(summary.count).toBeGreaterThan(0);
  });

  test('Home first-use read is one statement and one row (hasAny, doc 21 Home budget)', async () => {
    counted.reset();
    expect(await services.transactionQuery.hasAny()).toBe(true);
    const cost = costOf(counted);
    extra.push(`${size} rows: Home hasAny() reads ${JSON.stringify(cost)}`);
    expect(cost.reads).toBe(1);
    expect(cost.rows).toBeLessThanOrEqual(1);
  });

  /** Reads that fetch account rows, and reads that fetch balance inputs (every transaction row of the listed accounts). */
  const accountReads = () => counted.reads.filter((r) => /FROM accounts/.test(r.sql) && !/FROM transactions/.test(r.sql));
  const balanceReads = () => counted.reads.filter((r) => /^\s*SELECT amount_paise, from_account_id, to_account_id FROM transactions/.test(r.sql));

  /**
   * Mounts the add-sheet host first and waits for its cache pre-warm, so the pre-warm's own account read is not counted;
   * then resets the counter and mounts `screen`. Returns the view for unmount.
   */
  async function mountScreenCounted(screenNode: ReactElement, onStart?: () => void) {
    const tree = (show: boolean) => (
      <ThemeProvider>
        <ServicesProvider services={services}>
          <ToastHost>
            <AddSheetHost>
              <Probe />
              {show ? screenNode : null}
            </AddSheetHost>
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>
    );
    const view = await render(tree(false));
    await waitFor(() => expect(seen.loaded).toBe(true));
    counted.reset();
    onStart?.();
    await view.rerender(tree(true));
    return view;
  }
  const navigation = { navigate: jest.fn(), isFocused: () => true, addListener: () => () => {} };

  test('a Transactions load (every filter or search change) looks account names up in one read of the accounts table, with no balance read', async () => {
    const view = await mountScreenCounted(
      <TransactionsScreen navigation={navigation as never} route={{ params: { filter: { period: 'all' } } }} />,
    );
    await waitFor(() => expect(screen.getByTestId('transaction-list').props.data.some((i: { type: string }) => i.type === 'row')).toBe(true));
    const lookup = accountReads();
    extra.push(
      `${size} rows: Transactions load account lookup ${lookup.length} read(s), ${lookup.reduce((n, r) => n + r.rows, 0)} row(s); balance reads ${balanceReads().length}`,
    );
    expect(balanceReads()).toHaveLength(0);
    // The name lookup, plus one account read each inside the list and the summary (the privacy rule), 6 rows each.
    expect(lookup).toHaveLength(3);
    for (const read of lookup) expect(read.rows).toBe(ACCOUNT_TABLE_ROWS);
    await view.unmount();
  });

  test('the account name lookup is one read of the accounts table and no transaction row', async () => {
    counted.reset();
    expect(await services.accounts.listUser(true)).toHaveLength(Object.keys(data.accountIds).length);
    expect(counted.reads).toHaveLength(1);
    expect(counted.reads[0]!.rows).toBe(ACCOUNT_TABLE_ROWS);
    expect(balanceReads()).toHaveLength(0);
  });

  test('a Home load reads the balance inputs once (in plan.home()), not twice, and costs exactly the pinned reads', async () => {
    const view = await mountScreenCounted(<HomeScreen navigation={navigation as never} />);
    await screen.findByRole('button', { name: /^Money available, / });
    const balances = balanceReads();
    extra.push(`${size} rows: Home load balance reads ${balances.length} (${balances.reduce((n, r) => n + r.rows, 0)} rows)`);
    expect(balances).toHaveLength(1);
    const cost = costOf(counted);
    extra.push(`${size} rows: Home load reads ${JSON.stringify(cost)}`);
    expect(cost).toEqual(PINNED_HOME[size]);
    await view.unmount();

    // Wall-clock of the whole load, mount to Money available on screen: recorded, never failing. The first is warm-up.
    const samples: number[] = [];
    for (let i = -1; i < MOUNT_SAMPLES; i += 1) {
      let t0 = 0;
      const timed = await mountScreenCounted(<HomeScreen navigation={navigation as never} />, () => (t0 = performance.now()));
      await screen.findByRole('button', { name: /^Money available, / });
      if (i >= 0) samples.push(performance.now() - t0);
      await timed.unmount();
    }
    record(size, 'Home full load', samples);

    // The split of that load: each service read timed alone, one after the other. What is left over is React work.
    const plain = unwrap(
      await createServices({ db: data.db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator(`d14-home-split-${size}`) }),
    );
    const parts: [string, () => Promise<unknown>][] = [
      ['  Home: reports.home()', () => plain.reports.home()],
      ['  Home: plan.home()', () => plain.plan.home()],
      ['  Home: list+hasAny+version', async () => [await plain.accounts.listUser(false), await plain.transactionQuery.hasAny(), await plain.transactionQuery.dataVersion()]],
    ];
    for (const [what, read] of parts) {
      const took: number[] = [];
      for (let i = -1; i < SPLIT_SAMPLES; i += 1) {
        const t0 = performance.now();
        await read();
        if (i >= 0) took.push(performance.now() - t0);
      }
      record(size, what, took);
    }
  });

  test('wall-clock of transactions.record() is recorded; BD-33 is reported if the p95 is over budget', async () => {
    const plain = unwrap(
      await createServices({ db: data.db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator(`d14-time-${size}`) }),
    );
    const samples: number[] = [];
    for (let i = 0; i < WARMUP + SAVE_SAMPLES; i += 1) {
      const t0 = performance.now();
      unwrap(await plain.transactions.record(saveCmd()));
      if (i >= WARMUP) samples.push(performance.now() - t0);
    }
    record(size, 'transactions.record()', samples);
    const p95 = percentile([...samples].sort((a, b) => a - b), 0.95);
    if (p95 > SAVE_P95_BUDGET_MS) extra.push(`BD-33 TRIGGER: ${size} rows save p95 ${ms(p95)} ms is over ${SAVE_P95_BUDGET_MS} ms; report to the owner`);
  });
});
