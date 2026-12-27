/** @jest-environment node */
/// <reference types="node" />
/**
 * Doc 22 Group C, data completeness (Phase 4 Task 23): T-50 to T-54, T-58 and T-59.
 *
 * Test-data choice (the assistant's call): a history of a given length is D-01, D-02 or D-05 cut to the rows with
 * `date <= cut`, with the manifest rebuilt from those rows and the clock set to the cut date. Every expected value is
 * that manifest, a plain integer sum over the generated rows, or a literal. T-55 (typical) is out (EX-10).
 */
import { paise } from '../../domain/money';
import { testClock } from '../../testfixtures/clock';
import { buildD01 } from '../../testfixtures/d01';
import { buildD02 } from '../../testfixtures/d02';
import { buildD05 } from '../../testfixtures/d05';
import { buildD12 } from '../../testfixtures/d12';
import { buildManifest, type DatasetSpec } from '../../testfixtures/dataset';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { createServices, type AppServices } from '../createServices';

jest.setTimeout(180000);

const sum = (values: readonly number[]): number => values.reduce((total, v) => total + v, 0);

function truncate(spec: DatasetSpec, cut: string): DatasetSpec {
  const transactions = spec.transactions.filter((t) => t.date <= cut);
  return { ...spec, transactions, manifest: buildManifest(spec.id, spec.accounts, transactions) };
}

/** Money out less money back between the dates, over the generated rows. */
const spentBetween = (spec: DatasetSpec, from: string, to: string): number =>
  sum(
    spec.transactions
      .filter((t) => t.date >= from && t.date <= to && (t.kind === 'out' || t.kind === 'back'))
      .map((t) => (t.kind === 'back' ? -t.amount : t.amount)),
  );

async function sessionAt(loaded: LoadedDataset, date: string): Promise<AppServices> {
  const created = await createServices({ db: loaded.db, clock: testClock(`${date}T12:00:00+05:30`), newId: seededIdGenerator(`groupC-${date}`) });
  if (!created.ok) throw new Error('createServices failed');
  return created.value;
}

/** Every object key anywhere in a report, and every `isEstimate` value. */
function shapeOf(value: unknown, keys = new Set<string>(), estimates: unknown[] = []) {
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (!Array.isArray(value)) keys.add(key);
      if (key === 'isEstimate') estimates.push(child);
      shapeOf(child, keys, estimates);
    }
  }
  return { keys, estimates };
}

/** No report carries a projection, a typical month or an estimate. */
function expectActualsOnly(...reports: unknown[]) {
  const { keys, estimates } = shapeOf(reports);
  expect([...keys].filter((k) => /project|forecast|predict|typical|pace|estimated/i.test(k))).toEqual([]);
  expect(estimates.length).toBeGreaterThan(0);
  expect(estimates.filter((e) => e !== false)).toEqual([]);
}

/** Loads the cut dataset, reads it on the cut date and checks the exact balances. */
function onCut(build: () => DatasetSpec, cut: string, cases: (get: () => { spec: DatasetSpec; s: AppServices }) => void) {
  const spec = truncate(build(), cut);
  let loaded: LoadedDataset;
  let s: AppServices;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
    s = await sessionAt(loaded, cut);
  });
  afterAll(async () => {
    await loaded?.db.close();
  });
  test('balances are exact', async () => {
    for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
      expect([name, await s.accounts.balance(loaded.accountIds[name]!)]).toEqual([name, { ok: true, value: expected }]);
    }
  });
  cases(() => ({ spec, s }));
}

describe('T-50: day 1', () => {
  onCut(buildD01, '2026-08-14', (get) => {
    test('spending is exact and there is no comparison: 2 more months are needed', async () => {
      const { spec, s } = get();
      expect(spec.transactions).toHaveLength(2);
      const home = await s.reports.home();
      expect(home.spent.value).toBe(sum(spec.transactions.map((t) => t.amount)));
      expect(home.spent.value).toBe(spec.manifest.spentByMonth['2026-08']);
      expect(home.comparison).toEqual({ kind: 'needMonths', monthsToGo: 2 });
      expect(spec.manifest.balancesByAccount.Bank).toBe(4500000 - home.spent.value!);
    });
  });
});

describe('T-51: five days', () => {
  onCut(buildD02, '2025-07-05', (get) => {
    test('the categories are there, and nothing is projected', async () => {
      const { spec, s } = get();
      const ids = new Map((await s.categories.list({ includeSystem: true })).map((c) => [c.name, c.id] as const));
      const where = await s.reports.whereItGoes('this');
      const expected = Object.entries(spec.manifest.spentByCategoryByMonth['2025-07']!).map(([name, a]) => [ids.get(name)!, a] as const);
      expect(expected.length).toBeGreaterThan(1);
      expect(new Map(where.categories.map((c) => [c.categoryId, c.amount.value]))).toEqual(new Map(expected));
      expectActualsOnly(where, await s.reports.overview('this'), await s.reports.home());
    });
  });
});

describe('T-52: two weeks', () => {
  onCut(buildD02, '2025-07-14', (get) => {
    test('the month to date only: no day after the 14th and no comparison', async () => {
      const { spec, s } = get();
      const o = await s.reports.overview('this');
      expect([o.isCurrent, o.day]).toEqual([true, 14]);
      expect(o.spent.value).toBe(spentBetween(spec, '2025-07-01', '2025-07-14'));
      expect(o.spent.value).toBe(spec.manifest.spentByMonth['2025-07']);
      expect(o.daily.filter((d) => d.date > '2025-07-14' && d.spent.value !== paise(0))).toEqual([]);
      expect(o.comparison).toEqual({ kind: 'needMonths', monthsToGo: 2 });
      expect(await s.reports.monthsWithData()).toEqual(['2025-07']);
    });
  });
});

describe('T-53: one month', () => {
  onCut(buildD02, '2025-08-16', (get) => {
    test('the level of each month, one more month needed, no typical', async () => {
      const { spec, s } = get();
      const home = await s.reports.home();
      expect(home.spent.value).toBe(spec.manifest.spentByMonth['2025-08']);
      expect(home.comparison).toEqual({ kind: 'needMonths', monthsToGo: 1 });
      expect((await s.reports.overview({ month: '2025-07' })).spent.value).toBe(spec.manifest.spentByMonth['2025-07']);
      expect(await s.reports.completeMonths()).toBe(1);
      expectActualsOnly(home, await s.reports.overview('this'));
    });
  });
});

describe('T-54: two months', () => {
  onCut(buildD02, '2025-09-10', (get) => {
    test('this month to day 10 against last month to day 10', async () => {
      const { spec, s } = get();
      const difference = spentBetween(spec, '2025-09-01', '2025-09-10') - spentBetween(spec, '2025-08-01', '2025-08-10');
      const expected = { kind: 'lastMonth', day: 10, difference };
      expect((await s.reports.home()).comparison).toEqual(expected);
      expect((await s.reports.overview('this')).comparison).toEqual(expected);
    });
  });
});

describe('T-58: a month with no income', () => {
  onCut(buildD05, '2025-09-30', (get) => {
    test('falls back to spending only: no Kept %, Spent and categories as entered', async () => {
      const { spec, s } = get();
      expect(spec.manifest.receivedByMonth['2025-09']).toBeUndefined();
      const o = await s.reports.overview('this');
      expect(o.received.value).toBe(0);
      expect(o.keptPct.value).toBeNull();
      expect(o.keptPct.dataState).toEqual({ kind: 'insufficient', reason: 'noIncome' });
      expect(o.spent.value).toBe(spec.manifest.spentByMonth['2025-09']);
      expect(sum(o.categories.map((c) => c.amount.value!))).toBe(spec.manifest.spentByMonth['2025-09']);
      expect((await s.reports.home()).spent.value).toBe(spec.manifest.spentByMonth['2025-09']);
    });
  });
});

describe('T-59: backdated entries recompute their months and mark them revised', () => {
  const { base, backdated } = buildD12();
  const after = buildManifest('D-12', base.accounts, [...base.transactions, ...backdated]);
  const touched = ['2026-04', '2026-05', '2026-06', '2026-07'];
  let loaded: LoadedDataset;
  let s: AppServices;
  beforeAll(async () => {
    loaded = await loadDataset(base);
    s = await sessionAt(loaded, '2026-08-16');
    const ids = new Map((await s.categories.list({ includeSystem: true })).map((c) => [c.name, c.id] as const));
    for (const t of backdated) {
      const common = { amount: t.amount, date: t.date, accountId: loaded.accountIds[t.from!]! };
      const result = await s.transactions.record(
        t.kind === 'move'
          ? { ...common, chip: 'Moved', destinationAccountId: loaded.accountIds[t.to!]! }
          : { ...common, chip: 'Spent', categoryId: ids.get(t.category!)! },
      );
      if (!result.ok) throw new Error(`backdated entry failed with rule "${result.error.rule}"`);
    }
  });
  afterAll(async () => {
    await loaded?.db.close();
  });

  test('exactly the touched closed months are revised, and every month equals its manifest', async () => {
    expect(backdated.length).toBeGreaterThanOrEqual(30);
    expect([...new Set(backdated.map((t) => t.date.slice(0, 7)))].sort()).toEqual(touched);
    const months = Object.keys(after.spentByMonth).sort();
    expect(months).toHaveLength(14);
    for (const month of months) {
      const o = await s.reports.overview({ month });
      const where = await s.reports.whereItGoes({ month });
      expect([month, o.spent.value, o.revised, where.revised]).toEqual([
        month,
        after.spentByMonth[month],
        touched.includes(month),
        touched.includes(month),
      ]);
    }
  });
});
