/** @jest-environment node */
/// <reference types="node" />
/**
 * Phase 4 "Done when" (Task 24, doc 28; Review Focus 1 and 2): on D-02, D-05, D-06, D-08, D-09 and D-10, for every
 * month with data, every figure of every report either equals its drill total and the sum of every drill page to the
 * paise, or is an exempt figure with an explanation; and level-2 rows sum to level 1. No tolerance, nothing skipped.
 * The Settings figures (`categoryTotals`) equal the category screen's, and D-02 runs a second time with month start
 * day 15 and an archived account that holds history (PL4-9).
 *
 * Within one dataset the database does not change, so a drill query shared by several figures is read once
 * (`drillOutcome` cache); every figure is still compared with the result of its own query.
 */
import { categoryRepository } from '../../data/repositories/categoryRepository';
import { SYSTEM_IDS, type CategoryId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { MetricResult, MonthKey, ReportExplainId } from '../../domain/reports';
import { ANCHOR_DATE } from '../../testfixtures/clock';
import type { DatasetSpec } from '../../testfixtures/dataset';
import { buildD02 } from '../../testfixtures/d02';
import { buildD05 } from '../../testfixtures/d05';
import { buildD06 } from '../../testfixtures/d06';
import { buildD08 } from '../../testfixtures/d08';
import { buildD09 } from '../../testfixtures/d09';
import { buildD10 } from '../../testfixtures/d10';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { drillMismatch, drillOutcome, metricsOf, type DrillOutcome } from '../../testfixtures/reportWalk';
import type { CategoryRowView } from '../reportService';

jest.setTimeout(120000);

const EXPLAIN_IDS: readonly ReportExplainId[] = ['notRecordedOut', 'notRecordedIn', 'kept', 'keptPct', 'topThree'];

/** Changes a loaded dataset before the walk, and proves the change took effect. */
type Prepare = (loaded: LoadedDataset) => Promise<void>;

/**
 * Month start day 15 and the UPI wallet archived with its history. There is no month start setter (G-60), so the
 * preference is written directly; the wallet is emptied into the bank first (EX-01).
 */
const midMonthAndArchived: Prepare = async ({ db, services, accountIds }) => {
  const { accounts, reports, transactionQuery, transactions } = services;
  await db.run('UPDATE preferences SET month_start_day = 15');
  const wallet = accountIds['UPI wallet']!;
  const first = await accounts.archive(wallet);
  if (!first.ok || first.value.kind !== 'requiresBalanceMove') throw new Error('expected the wallet to hold money');
  const moved = await transactions.record({
    chip: 'Moved',
    amount: first.value.remaining,
    date: ANCHOR_DATE,
    accountId: wallet,
    destinationAccountId: accountIds['Bank']!,
  });
  expect(moved.ok).toBe(true);
  expect(await accounts.archive(wallet)).toEqual({ ok: true, value: { kind: 'archived' } });

  expect((await reports.overview('this')).period.start).toMatch(/-15$/);
  const visible = await transactionQuery.summary({ period: 'all' });
  const all = await transactionQuery.summary({ period: 'all', includeArchived: true });
  // The archived wallet holds spending that the reports must hide.
  expect(all.spent).toBeGreaterThan(visible.spent);
};

const DATASETS: [string, () => DatasetSpec, Prepare | null][] = [
  ['D-02', () => buildD02(), null],
  ['D-05', () => buildD05(), null],
  ['D-06', () => buildD06(), null],
  ['D-08', () => buildD08(), null],
  ['D-09', () => buildD09(), null],
  ['D-10', () => buildD10(), null],
  ['D-02 (month start 15, archived wallet)', () => buildD02(), midMonthAndArchived],
];

interface Tally {
  dataset: string;
  months: number;
  from: string;
  to: string;
  drilled: number;
  exempt: number;
  lines: number;
  settings: number;
  drills: number;
}
const tallies: Tally[] = [];

afterAll(() => {
  const total = (k: 'months' | 'drilled' | 'exempt' | 'lines' | 'settings' | 'drills') => tallies.reduce((n, t) => n + t[k], 0);
  process.stdout.write(
    [
      '',
      'report figures checked against their drills (Phase 4 T24)',
      ...tallies.map(
        (t) =>
          `${t.dataset}: ${t.months} months (${t.from} to ${t.to}), ${t.drilled} drilled, ${t.exempt} exempt, ${t.lines} panel lines, ${t.settings} settings totals, ${t.drills} distinct drills`,
      ),
      `TOTAL figures checked: ${total('drilled') + total('exempt') + total('lines') + total('settings')} (${total('drilled')} drilled, ${total('exempt')} exempt, ${total('lines')} panel lines, ${total('settings')} settings totals) over ${total('months')} dataset months, ${total('drills')} distinct drills`,
      '',
    ].join('\n'),
  );
});

/** Sum of paise values; a null is a failure, not a zero. */
const sum = (xs: readonly (number | null)[]): number => xs.reduce<number>((a, x) => a + (x ?? Number.NaN), 0);
const amounts = (rows: readonly CategoryRowView[]): number => sum(rows.map((r) => r.amount.value));

test.each(DATASETS)('%s: every figure of every month drills exactly, and level-2 rows sum to level 1', async (name, build, prepare) => {
  const loaded = await loadDataset(build());
  const { db, services } = loaded;
  try {
    await prepare?.(loaded);
    const { reports } = services;
    const cache = new Map<string, DrillOutcome>();
    const mismatches: string[] = [];
    let drilled = 0;
    let exempt = 0;
    let lines = 0;
    let settings = 0;

    /** A level-2 or cross-report equality; both values are reported. */
    const same = (what: string, actual: unknown, expected: unknown) => {
      if (!Object.is(actual, expected)) mismatches.push(`${name} ${what}: ${String(actual)}, expected ${String(expected)}`);
    };
    const drills = async (where: string, figure: unknown, q: NonNullable<MetricResult['drillQuery']>) => {
      const wrong = drillMismatch(figure, await drillOutcome(db, reports, q, cache));
      if (wrong !== null) mismatches.push(`${name} ${where}: ${wrong}; query ${JSON.stringify(q)}`);
    };
    const walk = async (where: string, report: unknown) => {
      for (const { path, metric } of metricsOf(report)) {
        if (metric.drillQuery === null) {
          if (metric.explain === null && metric.dataState.kind === 'ok') mismatches.push(`${name} ${where} ${path}: no drill and no explanation`);
          exempt += 1;
          continue;
        }
        if (metric.dataState.kind !== 'ok') mismatches.push(`${name} ${where} ${path}: a drill on a figure that is not ok`);
        await drills(`${where} ${path}`, metric.value, metric.drillQuery);
        drilled += 1;
      }
    };

    const months = await reports.monthsWithData();
    // Every category, system and hidden ones included.
    const categoryIds: CategoryId[] = (await categoryRepository(db).listAll()).map((c) => c.id);

    const home = await reports.home();
    await walk('home', home);
    const hub = await reports.hub();
    await walk('hub', hub);
    same('home Spent', home.spent.value, (await reports.overview('this')).spent.value);
    same('hub Spent', hub.overviewSpent.value, home.spent.value);

    for (const month of months) {
      const m: MonthKey = { month };
      const o = await reports.overview(m);
      const w = await reports.whereItGoes(m);
      const must = await reports.split(m, true);
      const flex = await reports.split(m, false);
      await walk(`${month} overview`, o);
      await walk(`${month} whereItGoes`, w);
      await walk(`${month} split(must-pay)`, must);
      await walk(`${month} split(flexible)`, flex);

      const spent = o.spent.value!;
      const fixes = o.notRecordedOut.value!;
      same(`${month} overview categories + Not recorded`, amounts(o.categories) + fixes, spent);
      same(`${month} overview must-pay + flexible + fixes`, o.mustPay.value! + o.flexible.value! + fixes, spent);
      same(`${month} overview days`, sum(o.daily.map((d) => d.spent.value)), spent);
      same(`${month} whereItGoes Spent`, w.spent.value, spent);
      same(`${month} whereItGoes categories + Not recorded`, amounts(w.categories) + w.notRecordedOut.value!, spent);
      same(`${month} whereItGoes must-pay + flexible + fixes`, w.mustPay.value! + w.flexible.value! + w.notRecordedOut.value!, spent);
      same(`${month} split must-pay rows`, amounts(must.categories), must.total.value);
      same(`${month} split flexible rows`, amounts(flex.categories), flex.total.value);
      same(`${month} split must-pay total`, must.total.value, o.mustPay.value);
      same(`${month} split flexible total`, flex.total.value, o.flexible.value);
      if (o.sharesState.kind === 'ok') same(`${month} shares`, sum(o.categories.map((c) => c.share)), 100);

      const overviewRow = new Map(o.categories.map((c) => [c.categoryId, c.amount.value] as const));
      let categorySpent = 0;
      // The Settings figures: one total per category with spending rows, and no other key.
      const totals = await reports.categoryTotals(m);
      same(`${month} categoryTotals unknown ids`, [...totals.keys()].filter((id) => !categoryIds.includes(id)).join(), '');
      for (const id of categoryIds) {
        const c = (await reports.category(m, id))!;
        await walk(`${month} category(${id})`, c);
        const where = `${month} category(${id})`;
        // The system "Not recorded" category holds the balance fixes: its level-1 figure is `notRecordedOut`, not a row.
        const isFixes = id === SYSTEM_IDS.notRecorded;
        same(`${where} Spent vs overview`, c.spent.value, isFixes ? fixes : (overviewRow.get(id) ?? 0));
        const column = c.months.find((col) => col.month === month);
        if (column !== undefined) same(`${where} month column`, column.spent.value, c.spent.value);
        const header = await drillOutcome(db, reports, c.spent.drillQuery!, cache);
        same(`${where} header count`, c.count, header.count);
        // "Not recorded" holds only corrections, which are in no category total; Settings never lists a system category.
        same(`${where} in categoryTotals`, totals.has(id), !isFixes && c.count > 0);
        if (!isFixes) same(`${where} categoryTotals`, totals.get(id) ?? paise(0), c.spent.value);
        settings += 1;
        if (!isFixes) categorySpent += c.spent.value!;
      }
      same(`${month} every category screen + Not recorded`, categorySpent + fixes, spent);

      for (const id of EXPLAIN_IDS) {
        const panel = await reports.explain(id, m);
        const where = `${month} explain(${id})`;
        for (const line of panel.lines) {
          lines += 1;
          if (line.drillQuery !== null) await drills(`${where} line ${line.key}`, line.amount, line.drillQuery);
          else if (id !== 'notRecordedOut' && id !== 'notRecordedIn') mismatches.push(`${name} ${where} line ${line.key}: no drill`);
        }
        const amountsOfPanel = panel.lines.map((l) => l.amount);
        // Correction lines have no drill (doc 08 §9): they must sum to the exempt figure they explain.
        if (id === 'notRecordedOut') same(`${where} lines`, sum(amountsOfPanel), fixes);
        if (id === 'notRecordedIn') same(`${where} lines`, sum(amountsOfPanel), o.notRecordedIn.value);
        if (id === 'kept' || id === 'keptPct') {
          same(`${where} received - spent`, (amountsOfPanel[0] ?? Number.NaN) - (amountsOfPanel[1] ?? Number.NaN), o.kept.value);
        }
        if (id === 'topThree' && panel.dataState.kind === 'ok') {
          same(`${where} lines`, amountsOfPanel.join(), o.categories.slice(0, 3).map((c) => c.amount.value).join());
        }
      }
    }

    tallies.push({
      dataset: name,
      months: months.length,
      from: months[months.length - 1]!,
      to: months[0]!,
      drilled,
      exempt,
      lines,
      settings,
      drills: cache.size,
    });
    expect(mismatches).toEqual([]);
    // Not vacuous: more than one month, and drills that reach real rows.
    expect(months.length).toBeGreaterThan(1);
    expect([...cache.values()].some((d) => d.rows > 0)).toBe(true);
  } finally {
    await db.close();
  }
});
