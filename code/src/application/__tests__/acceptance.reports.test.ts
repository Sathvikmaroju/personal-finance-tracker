/** @jest-environment node */
/// <reference types="node" />
/**
 * Doc 22 Group B report cases (Phase 4 Task 23): T-33, T-34, T-35, T-45, T-46, T-47, T-58, T-64 (Kept), T-65
 * (shares), T-69, T-89, T-95 and design doc 30 P1-14. Every expected value is a dataset manifest figure, a plain integer
 * sum over the generated rows, or a literal in paise; none comes from the code under test.
 * T-55 (typical) is out (EX-10): there is no comparison line from three qualifying months.
 */
import { buildOverviewModel, type OverviewBar } from '../../app/viewmodels/overviewModel';
import { testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import { buildD05 } from '../../testfixtures/d05';
import { buildD08 } from '../../testfixtures/d08';
import { buildD09 } from '../../testfixtures/d09';
import { buildManifest, type DatasetSpec, type GeneratedTransaction } from '../../testfixtures/dataset';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { createServices, type AppServices } from '../createServices';
import type { TransactionPage } from '../transactionQueryService';

jest.setTimeout(180000);

const sum = (values: readonly number[]): number => values.reduce((total, v) => total + v, 0);
const inMonth = (spec: DatasetSpec, month: string) => spec.transactions.filter((t) => t.date.startsWith(month));

/** A spending row's amount as it counts in Spent: money back reduces it. */
const signed = (t: { kind: string; amount: number }) => (t.kind === 'back' ? -t.amount : t.amount);

/** The category and payee of a generated row; money back takes its purchase's. */
function source(spec: DatasetSpec, t: GeneratedTransaction): GeneratedTransaction {
  return t.kind === 'back' ? spec.transactions.find((p) => p.ref === t.backOfRef)! : t;
}

async function categoryIdsOf(services: AppServices) {
  return new Map((await services.categories.list({ includeSystem: true })).map((c) => [c.name, c.id] as const));
}

async function overviewModel(services: AppServices, month: string) {
  const report = await services.reports.overview({ month });
  const categories = await services.categories.list({ includeSystem: true });
  const model = buildOverviewModel({ report, categories, today: services.clock.today(), timeline: 'month' });
  return { report, model };
}

/** A shown share line ("12% of spending", "under 1% of spending") as its whole percent. */
function shownPercent(bar: OverviewBar): number {
  if (bar.sub.startsWith('under 1%')) return 0;
  const match = /^(−?)(\d+)% of spending$/.exec(bar.sub);
  if (match === null) throw new Error(`not a share line: ${bar.sub}`);
  return (match[1] === '' ? 1 : -1) * Number(match[2]);
}

describe('D-02: drills, category totals, top three, starting balances and P1-14', () => {
  const spec = buildD02();
  const m = spec.manifest;
  const months = Object.keys(m.spentByMonth).sort();
  let loaded: LoadedDataset;
  let ids: Awaited<ReturnType<typeof categoryIdsOf>>;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
    ids = await categoryIdsOf(loaded.services);
  });
  afterAll(async () => {
    await loaded?.db.close();
  });

  test('the dataset has its 14 months', () => {
    expect([months.length, months[0], months[13]]).toEqual([14, '2025-07', '2026-08']);
  });

  test('T-33: Spent = category rows + Not recorded, and each category = the sum of its drill rows', async () => {
    const { reports } = loaded.services;
    for (const month of months) {
      const o = await reports.overview({ month });
      expect([month, o.spent.value]).toEqual([month, m.spentByMonth[month]]);
      expect(sum(o.categories.map((c) => c.amount.value!)) + o.notRecordedOut.value!).toBe(m.spentByMonth[month]);
      const expected = Object.entries(m.spentByCategoryByMonth[month]!).map(([name, amount]) => [ids.get(name)!, amount] as const);
      expect(new Map(o.categories.map((c) => [c.categoryId, c.amount.value]))).toEqual(new Map(expected));

      for (const [categoryId, amount] of expected) {
        const category = (await reports.category({ month }, categoryId))!;
        const rows = [...category.rows.rows];
        let cursor: TransactionPage['nextCursor'] = category.rows.nextCursor;
        while (cursor !== null) {
          const page: TransactionPage = await reports.drillDown(category.spent.drillQuery!, cursor);
          rows.push(...page.rows);
          cursor = page.nextCursor;
        }
        expect([month, categoryId, category.spent.value]).toEqual([month, categoryId, amount]);
        expect([month, categoryId, sum(rows.map(signed))]).toEqual([month, categoryId, amount]);
      }
    }
  });

  test.each([
    ['2026-03', 'Eating Out', 'Food Delivery'],
    ['2026-02', 'Shopping', 'Online Store'],
    ['2026-07', 'Food & Groceries', 'Fresh Mart'],
  ])('T-33: %s %s at %s: the list filtered by category and payee sums to those rows', async (month, category, payee) => {
    const rows = inMonth(spec, month).filter((t) => {
      if (t.kind !== 'out' && t.kind !== 'back') return false;
      const from = source(spec, t);
      return from.category === category && from.payee === payee;
    });
    expect(rows.length).toBeGreaterThan(0);
    const [found] = await loaded.db.all<{ id: string }>('SELECT id FROM payees WHERE name = ?', [payee]);
    const filter = { period: { month }, categoryId: ids.get(category)!, payeeId: found!.id, kind: 'out' as const };
    const summary = await loaded.services.transactionQuery.summary(filter);
    expect([summary.count, summary.spent]).toEqual([rows.length, sum(rows.map(signed))]);
  });

  test("T-34: every category's total equals its transaction list, to the paise", async () => {
    for (const month of months) {
      const o = await loaded.services.reports.overview({ month });
      for (const [name, amount] of Object.entries(m.spentByCategoryByMonth[month]!)) {
        const categoryId = ids.get(name)!;
        const list = await loaded.services.transactionQuery.summary({ period: { month }, categoryId });
        const row = o.categories.find((c) => c.categoryId === categoryId);
        expect([month, name, list.spent, row?.amount.value]).toEqual([month, name, amount, amount]);
      }
    }
  });

  test('T-47: top three = the three largest categories over Spent less balance fixes', async () => {
    for (const month of months) {
      const report = await loaded.services.reports.whereItGoes({ month });
      const { topThree, denominator } = m.topThreeByMonth[month]!;
      expect(denominator).toBe(m.spentByMonth[month]! - (m.notRecordedByMonth[month] ?? 0));
      // Half up, in integers.
      const percent = Math.floor((topThree * 200 + denominator) / (2 * denominator));
      expect([month, report.topThree.value]).toEqual([month, { numerator: topThree, denominator, percent }]);
      const panel = await loaded.services.reports.explain('topThree', { month });
      expect(sum(panel.lines.map((l) => l.amount!))).toBe(topThree);
    }
  });

  test('T-89: the starting balances are in no figure', async () => {
    // Three accounts open with money on 2025-07-01; the rows are there, so the figures below exclude them.
    expect(await loaded.db.all("SELECT date, COUNT(*) AS n, SUM(amount_paise) AS total FROM transactions WHERE kind = 'start' GROUP BY date")).toEqual([
      { date: '2025-07-01', n: 3, total: 12500000 },
    ]);
    const { reports, transactionQuery } = loaded.services;
    const july = inMonth(spec, '2025-07');
    const o = await reports.overview({ month: '2025-07' });
    expect(o.spent.value).toBe(m.spentByMonth['2025-07']);
    expect(o.received.value).toBe(9500000); // the salary alone
    const received = await reports.drillDown(o.received.drillQuery!);
    expect(received.rows.map((r) => [r.kind, r.amount])).toEqual([['in', 9500000]]);
    const list = await transactionQuery.summary({ period: { month: '2025-07' } });
    expect([list.count, list.received]).toEqual([july.length, 9500000]);
    const opening = july.filter((t) => t.date === '2025-07-01' && (t.kind === 'out' || t.kind === 'back'));
    expect(o.daily[0]!.spent.value).toBe(sum(opening.map(signed)));
    expect((await transactionQuery.summary({ period: 'all' })).received).toBe(sum(Object.values(m.receivedByMonth)));
  });

  test('P1-14: for every month the list summary spent = Overview Money spent; this month, Home too', async () => {
    const { reports, transactionQuery } = loaded.services;
    for (const month of months) {
      const list = await transactionQuery.summary({ period: { month } });
      const o = await reports.overview({ month });
      expect([month, list.spent, o.spent.value]).toEqual([month, m.spentByMonth[month], m.spentByMonth[month]]);
    }
    expect((await reports.home()).spent.value).toBe(m.spentByMonth['2026-08']);
  });
});

describe('T-95: a part month is compared with the same days of last month (INV-17)', () => {
  // Test-data choice: D-02 cut to the rows dated on or before the clock date, so that two months qualify.
  const CUT = '2025-09-16';
  const full = buildD02();
  const transactions = full.transactions.filter((t) => t.date <= CUT);
  const spec: DatasetSpec = { ...full, transactions, manifest: buildManifest('D-02', full.accounts, transactions) };
  const spentBetween = (from: string, to: string) =>
    sum(transactions.filter((t) => t.date >= from && t.date <= to && (t.kind === 'out' || t.kind === 'back')).map(signed));

  test('day 16 is set against 1-16 August, never against the whole of August', async () => {
    const loaded = await loadDataset(spec);
    try {
      const created = await createServices({ db: loaded.db, clock: testClock(`${CUT}T12:00:00+05:30`), newId: seededIdGenerator('t95') });
      if (!created.ok) throw new Error('createServices failed');
      const aligned = spentBetween('2025-09-01', CUT) - spentBetween('2025-08-01', '2025-08-16');
      const againstFullMonth = spentBetween('2025-09-01', CUT) - spentBetween('2025-08-01', '2025-08-31');
      expect(aligned).not.toBe(againstFullMonth);
      const expected = { kind: 'lastMonth', day: 16, difference: aligned };
      expect((await created.value.reports.home()).comparison).toEqual(expected);
      expect((await created.value.reports.overview('this')).comparison).toEqual(expected);
    } finally {
      await loaded.db.close();
    }
  });
});

describe('D-05: months with no income (T-45, T-58)', () => {
  const spec = buildD05();
  const m = spec.manifest;
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded?.db.close();
  });

  test.each(['2025-09', '2026-03'])('%s: Kept %% is suppressed, "no income recorded", spending unaffected', async (month) => {
    expect(m.receivedByMonth[month]).toBeUndefined();
    const { report, model } = await overviewModel(loaded.services, month);
    expect(report.received.value).toBe(0);
    expect(report.keptPct.value).toBeNull();
    expect(report.keptPct.dataState).toEqual({ kind: 'insufficient', reason: 'noIncome' });
    expect(model.summary.find((r) => r.title === 'Kept')!.sub).toBe('No income recorded');
    expect(report.spent.value).toBe(m.spentByMonth[month]);
    expect(sum(report.categories.map((c) => c.amount.value!))).toBe(m.spentByMonth[month]);
    expect(report.sharesState).toEqual({ kind: 'ok' });
  });
});

describe('D-09: money back above spending (T-46)', () => {
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(buildD09());
  });
  afterAll(async () => {
    await loaded?.db.close();
  });

  test('July: Spent −₹4,000, Kept % above 100 with its explanation, no shares, no error', async () => {
    const { report, model } = await overviewModel(loaded.services, '2026-07');
    expect(report.spent.value).toBe(-400000);
    expect(report.received.value).toBe(9500000);
    expect(report.kept.value).toBe(9900000);
    // 99,000 of 95,000 is 104.2 %.
    expect(report.keptPct.value).toEqual({ numerator: 9900000, denominator: 9500000, percent: 104 });
    expect(report.keptPct.dataState).toEqual({ kind: 'ok' });
    expect(report.sharesState).toEqual({ kind: 'insufficient', reason: 'noCategorised' });
    expect(model.summary.find((r) => r.title === 'Kept')!.sub).toBe(
      '104% of what came in — money came back, so spending is lower than what you paid out',
    );
  });
});

describe('D-08: balance-check fixes (T-35, T-64 Kept, T-65 shares, T-69)', () => {
  const spec = buildD08();
  const m = spec.manifest;
  const months = Object.keys(m.spentByMonth).sort();
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded?.db.close();
  });

  test('every one of the 12 months has a fix that took money out', () => {
    expect(months).toHaveLength(12);
    expect(months.map((month) => m.notRecordedByMonth[month]! > 0)).toEqual(months.map(() => true));
  });

  test('T-35: "Not recorded" is its own row, last, with no share; the shown percents sum to 100', async () => {
    for (const month of months) {
      const { report, model } = await overviewModel(loaded.services, month);
      expect([month, report.notRecordedOut.value]).toEqual([month, m.notRecordedByMonth[month]]);
      expect(sum(report.categories.map((c) => c.amount.value!)) + report.notRecordedOut.value!).toBe(m.spentByMonth[month]);
      const bars = model.categories!.bars;
      const last = bars[bars.length - 1]!;
      expect([last.key, last.name, last.sub, last.hatched]).toEqual(['notRecorded', 'Not recorded', 'Spending found by a balance check', true]);
      expect(last.value).toBe(m.notRecordedByMonth[month]);
      expect(bars.filter((b) => b.key === 'notRecorded')).toHaveLength(1);
      expect([month, sum(bars.slice(0, -1).map(shownPercent))]).toEqual([month, 100]);
    }
  });

  test('T-64: Kept counts the fix in Spent', async () => {
    for (const month of months) {
      const o = await loaded.services.reports.overview({ month });
      const paid = sum(inMonth(spec, month).filter((t) => t.kind === 'out').map((t) => t.amount));
      expect(m.spentByMonth[month]).toBe(paid + m.notRecordedByMonth[month]!);
      expect([month, o.kept.value]).toEqual([month, m.keptByMonth[month]]);
      expect(o.kept.value).toBe(m.receivedByMonth[month]! - paid - m.notRecordedByMonth[month]!);
    }
  });

  test('T-65: shares and the top three are of categorised spending only, without the fix', async () => {
    for (const month of months) {
      const report = await loaded.services.reports.whereItGoes({ month });
      const categorised = m.spentByMonth[month]! - m.notRecordedByMonth[month]!;
      expect(m.topThreeByMonth[month]!.denominator).toBe(categorised);
      expect([month, report.topThree.value?.denominator, report.topThree.value?.numerator]).toEqual([
        month,
        categorised,
        m.topThreeByMonth[month]!.topThree,
      ]);
      expect(sum(report.categories.map((c) => c.amount.value!))).toBe(categorised);
      expect(sum(report.categories.map((c) => c.share!))).toBe(100);
      // Each share is within one point of its part of the categorised total.
      for (const c of report.categories) expect(Math.abs(c.share! * categorised - c.amount.value! * 100)).toBeLessThan(categorised);
    }
  });

  test('T-69: the fix opens an explanation panel, not a transaction list', async () => {
    for (const month of months) {
      const { report, model } = await overviewModel(loaded.services, month);
      expect([report.notRecordedOut.drillQuery, report.notRecordedOut.explain]).toEqual([null, 'notRecordedOut']);
      const bar = model.categories!.bars.find((b) => b.key === 'notRecorded')!;
      expect(bar.action).toEqual({ kind: 'panel', id: 'notRecordedOut' });
      const panel = await loaded.services.reports.explain('notRecordedOut', { month });
      const checked = inMonth(spec, month).filter((t) => t.kind === 'check' && t.from === 'Cash');
      expect(panel.lines.map((l) => [l.date, l.amount, l.drillQuery])).toEqual([
        [checked[0]!.date, m.notRecordedByMonth[month], null],
      ]);
    }
  });
});
