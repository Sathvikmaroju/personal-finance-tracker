/** @jest-environment node */
/// <reference types="node" />
/**
 * ReportService (Phase 4 Task 8; doc 25 §6, doc 26 §9, doc 28 Phase 4 "Done when"). Every expected figure is a literal
 * in paise; the drills are checked against the figures through the SQL drill and through `periodFigures`.
 * "Today" is 2026-08-16 (the dataset anchor); the month start day is 1.
 */
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase, SqlExecutor, SqlValue } from '../../data/sqlite/sqlDatabase';
import { createWriter, type Writer } from '../../data/writer';
import type { AccountId, CategoryId, TransactionId } from '../../domain/entities';
import { summarize } from '../../domain/listing';
import { baselineSpend, comparisonWindow, countQualifying, dayAlignedEnd, monthQuality, spendComparison } from '../../domain/metrics/comparison';
import { reliabilityFacts, type ReliabilityRule } from '../../domain/metrics/reliability';
import { paise, type Money } from '../../domain/money';
import { elapsedDays, periodRange, type PeriodRange } from '../../domain/periods';
import type { DrillQuery, FigureRow, ReportRow } from '../../domain/reports';
import type { Result } from '../../domain/result';
import { testClock } from '../../testfixtures/clock';
import { countingExecutor } from '../../testfixtures/countingExecutor';
import { buildD02 } from '../../testfixtures/d02';
import { loadD14 } from '../../testfixtures/d14';
import { sha256Hex } from '../../testfixtures/hash';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { drillRows, expectDrillsAgree as expectDrillsAgreeIn } from '../../testfixtures/reportWalk';
import { createServices, type AppServices } from '../createServices';
import { ReportReadUnstableError, createReportService, type ReportService } from '../reportService';
import { createRevisionTracker } from '../revisionTracker';

jest.setTimeout(60000);

const TODAY = '2026-08-16T12:00:00+05:30';
const AUG = { month: '2026-08' } as const;
const JUL = { month: '2026-07' } as const;

const unwrap = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
};
/** Whole rupees as paise. */
const rs = (rupees: number): Money => paise(rupees * 100);

let db: SqlDatabase;
let clock: ReturnType<typeof testClock>;
let s: AppServices;
let cash: AccountId;
let bank: AccountId;
let card: AccountId;
let food: CategoryId; // must-pay by default (prototype 1056)
let fun: CategoryId;
let eating: CategoryId;
let transport: CategoryId;
let salary: CategoryId;

async function open(writer?: Writer): Promise<AppServices> {
  return unwrap(await createServices({ db, clock, newId: seededIdGenerator(`reports-${Math.random()}`), ...(writer ? { writer } : {}) }));
}

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  clock = testClock('2026-01-01T09:00:00+05:30');
  s = await open();
  cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: rs(100000) }));
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rs(100000) }));
  card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: rs(1000), dueDay: 5 }));
  const cats = await s.categories.list({ kind: 'out' });
  const named = (name: string) => cats.find((c) => c.name === name)!.id;
  food = named('Food & Groceries');
  fun = named('Entertainment');
  eating = named('Eating Out');
  transport = named('Transport');
  salary = (await s.categories.list({ kind: 'in' })).find((c) => c.name === 'Salary')!.id;
  clock.set(TODAY);
});
afterEach(async () => {
  await db.close();
});

const spend = async (date: string, rupees: number, categoryId: CategoryId = food, accountId: AccountId = cash): Promise<TransactionId> =>
  unwrap(await s.transactions.record({ chip: 'Spent', amount: rs(rupees), date, accountId, categoryId }));
const receive = async (date: string, rupees: number, accountId: AccountId = bank) =>
  unwrap(await s.transactions.record({ chip: 'Received', amount: rs(rupees), date, accountId, categoryId: salary }));
const back = async (purchase: TransactionId, date: string, rupees: number) =>
  unwrap(await s.transactions.recordMoneyBack(purchase, rs(rupees), date, cash));
/** A balance check dated today that moves the account's balance by `delta` rupees (signed like the balance). */
async function check(accountId: AccountId, delta: number) {
  const balance = unwrap(await s.accounts.balance(accountId));
  return unwrap(await s.balanceChecks.submit(accountId, paise(balance + delta * 100), balance));
}

/**
 * The hand-made August: Food 4,000 (must-pay), Fun 1,000 less 500 back on a July purchase, Eating 200, Transport 100,
 * salary 10,000, a move, a money-out fix of 300, a found-money fix of 200 and an owed-less fix of 100.
 */
async function handMadeAugust() {
  const julyFun = await spend('2026-07-20', 800, fun);
  await spend('2026-08-03', 4000, food);
  await spend('2026-08-05', 1000, fun);
  await spend('2026-08-10', 200, eating);
  await spend('2026-08-11', 100, transport);
  await back(julyFun, '2026-08-12', 500);
  await receive('2026-08-01', 10000);
  unwrap(await s.transactions.record({ chip: 'Moved', amount: rs(700), date: '2026-08-02', accountId: bank, destinationAccountId: cash }));
  const lost = await check(cash, -300);
  await check(bank, 200);
  await check(card, 100); // owes 900 instead of 1,000: in no figure (D-18a)
  return { lost };
}

const expectDrillsAgree = (report: unknown, reports: ReportService = s.reports): Promise<number> =>
  expectDrillsAgreeIn(db, report, reports);

const sum = (xs: readonly (Money | null)[]): number => xs.reduce<number>((a, x) => a + (x ?? 0), 0);

describe('overview of a hand-made month', () => {
  test('equals the period-metric identities; category rows plus "Not recorded" sum to Spent', async () => {
    await handMadeAugust();
    const o = await s.reports.overview(AUG);
    expect(o.period).toEqual({ start: '2026-08-01', end: '2026-08-31' });
    expect(o).toMatchObject({ isCurrent: true, day: 16, revised: false });
    expect(o.spent.value).toBe(rs(5100));
    expect(o.received.value).toBe(rs(10200));
    expect(o.kept.value).toBe(rs(5100));
    expect(o.keptPct.value).toEqual({ numerator: rs(5100), denominator: rs(10200), percent: 50 });
    expect(o.notRecordedOut.value).toBe(rs(300));
    expect(o.notRecordedIn.value).toBe(rs(200));
    expect(o.mustPay.value).toBe(rs(4000));
    expect(o.flexible.value).toBe(rs(800));
    expect(o.categories.map((c) => [c.categoryId, c.amount.value, c.share, c.mustPay])).toEqual([
      [food, rs(4000), 83, true],
      [fun, rs(500), 11, false],
      [eating, rs(200), 4, false],
      [transport, rs(100), 2, false],
    ]);
    expect(o.sharesState).toEqual({ kind: 'ok' });
    expect(sum(o.categories.map((c) => c.amount.value)) + o.notRecordedOut.value!).toBe(o.spent.value);
    expect(o.mustPay.value! + o.flexible.value! + o.notRecordedOut.value!).toBe(o.spent.value);
    expect(sum(o.categories.map((c) => c.share as Money))).toBe(100);
    // Bars and calendar steps come from domain ratios (MT4-2): the largest positive amount is 1, "Not recorded" included.
    expect(o.categories.map((c) => c.widthRatio)).toEqual([1, 500 / 4000, 200 / 4000, 100 / 4000]);
    expect(o.notRecordedWidthRatio).toBe(300 / 4000);
    expect(o.daily).toHaveLength(31);
    expect(o.daily.find((d) => d.date === '2026-08-03')).toMatchObject({ widthRatio: 1 });
    expect(o.daily.find((d) => d.date === '2026-08-12')!.spent.value).toBe(rs(-500));
    expect(o.daily.find((d) => d.date === '2026-08-12')!.widthRatio).toBe(0);
    expect(o.comparison).toEqual({ kind: 'needMonths', monthsToGo: 2 });
  });

  test('every figure with a drill equals its drill total and the sum of every drill page', async () => {
    await handMadeAugust();
    const o = await s.reports.overview(AUG);
    // spent, received, mustPay, flexible, 4 category rows and 31 days.
    expect(await expectDrillsAgree(o)).toBe(4 + 4 + 31);
    expect(o.mustPay.drillQuery).toEqual({ range: o.period, scope: 'spent', categoryIds: [food] });
    expect(o.flexible.drillQuery).toEqual({ range: o.period, scope: 'spent', categoryIds: [fun, eating, transport] });
    expect(o.received.drillQuery).toEqual({ range: o.period, scope: 'received' });
    expect(await expectDrillsAgree(await s.reports.whereItGoes(AUG))).toBeGreaterThan(0);
    expect(await expectDrillsAgree(await s.reports.split(AUG, false))).toBe(4);
    expect(await expectDrillsAgree(await s.reports.home())).toBe(1);
    expect(await expectDrillsAgree(await s.reports.hub())).toBe(1);
  });

  test('a back in August of a July purchase counts in August Food, and in must-pay while Food is must-pay', async () => {
    const julyFood = await spend('2026-07-20', 800, food);
    await spend('2026-08-03', 1000, food);
    await back(julyFood, '2026-08-12', 300);
    const aug = await s.reports.overview(AUG);
    expect(aug.categories.map((c) => [c.categoryId, c.amount.value])).toEqual([[food, rs(700)]]);
    expect(aug.mustPay.value).toBe(rs(700));
    expect(aug.flexible.value).toBe(rs(0));
    expect(aug.flexible.drillQuery).toEqual({ range: aug.period, scope: 'spent', categoryIds: [] });
    expect((await s.reports.overview(JUL)).categories.map((c) => c.amount.value)).toEqual([rs(800)]);
    await expectDrillsAgree(aug);
  });
});

describe('P1-14: list = Home = R-01, archived accounts (PL4-9)', () => {
  async function archivedSpender() {
    clock.set('2026-01-01T09:00:00+05:30');
    const old = unwrap(await s.accounts.create({ name: 'Old', subtype: 'bank', openingBalance: rs(1000) }));
    clock.set(TODAY);
    await spend('2026-08-05', 300, food, old);
    unwrap(await s.transactions.record({ chip: 'Moved', amount: rs(700), date: '2026-08-06', accountId: old, destinationAccountId: bank }));
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    await spend('2026-08-07', 100, food);
    return old;
  }

  test('the list summary, Overview and the drill agree, and hide the archived-only row', async () => {
    await archivedSpender();
    const listed = (await s.transactionQuery.summary({ period: AUG })).spent;
    const overview = await s.reports.overview(AUG);
    const home = await s.reports.home();
    expect(listed).toBe(rs(100));
    expect(overview.spent.value).toBe(listed);
    expect(home.spent.value).toBe(listed);
    expect((await s.reports.drillTotal(overview.spent.drillQuery!)).value).toBe(listed);
  });

  test('with the switch flipped through the test seam, the report and its drill include the row and still agree', async () => {
    await archivedSpender();
    const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => 1 });
    const flipped = createReportService({ db, clock, tracker, balanceChecks: s.balanceChecks }, { includeArchivedOnlyRows: true });
    const overview = await flipped.overview(AUG);
    expect(overview.spent.value).toBe(rs(400));
    expect((await flipped.drillTotal(overview.spent.drillQuery!)).value).toBe(rs(400));
    expect((await s.transactionQuery.summary({ period: AUG, includeArchived: true })).spent).toBe(rs(400));
    await expectDrillsAgree(overview, flipped);
  });

  test('a month holding only hidden rows is not a qualifying month, and does not make the next month complete', async () => {
    clock.set('2026-01-01T09:00:00+05:30');
    const old = unwrap(await s.accounts.create({ name: 'Old', subtype: 'bank', openingBalance: rs(1000) }));
    clock.set(TODAY);
    for (let d = 1; d <= 10; d += 1) await spend(`2026-06-${String(d).padStart(2, '0')}`, 100, food, old);
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    // The first visible entry is 5 July, so July is a part month (FX-20) although it holds 10 entries.
    for (let d = 5; d <= 14; d += 1) await spend(`2026-07-${String(d).padStart(2, '0')}`, 100);
    expect((await s.reports.home()).comparison).toEqual({ kind: 'needMonths', monthsToGo: 2 });
    expect(await s.reports.completeMonths()).toBe(0);
  });
});

describe('exempt figures and their panels (doc 08 §9, T-69)', () => {
  test('"Spent but not recorded" has no drill; its panel names each check date, and no date once the check is gone', async () => {
    const { lost } = await handMadeAugust();
    const o = await s.reports.overview(AUG);
    expect(o.notRecordedOut).toMatchObject({ drillQuery: null, explain: 'notRecordedOut' });
    expect(o.notRecordedIn).toMatchObject({ drillQuery: null, explain: 'notRecordedIn' });
    expect(o.kept).toMatchObject({ drillQuery: null, explain: 'kept' });
    expect(o.keptPct).toMatchObject({ drillQuery: null, explain: 'keptPct' });
    const panel = await s.reports.explain('notRecordedOut', AUG);
    expect(panel).toEqual({
      id: 'notRecordedOut',
      period: o.period,
      dataState: { kind: 'ok' },
      // Input lines only: the sheet renders the total from the figure (Task 11 contract).
      lines: [{ key: lost.createdTransactionId, amount: rs(300), drillQuery: null, date: '2026-08-16' }],
    });
    expect((await s.reports.explain('notRecordedIn', AUG)).lines.map((l) => l.amount)).toEqual([rs(200)]);
    await db.run('UPDATE balance_checks SET resulting_transaction_id = NULL WHERE resulting_transaction_id = ?', [lost.createdTransactionId!]);
    expect((await s.reports.explain('notRecordedOut', AUG)).lines[0]).toEqual({ key: lost.createdTransactionId, amount: rs(300), drillQuery: null });
  });

  test('the Kept panel lines carry their own drills, and the Top three panel lists its three categories (inputs only, no total line)', async () => {
    await handMadeAugust();
    const o = await s.reports.overview(AUG);
    const kept = await s.reports.explain('kept', AUG);
    expect(kept.lines).toEqual([
      { key: 'received', amount: rs(10200), drillQuery: o.received.drillQuery },
      { key: 'spent', amount: rs(5100), drillQuery: o.spent.drillQuery },
    ]);
    expect((await s.reports.explain('keptPct', AUG)).lines).toEqual(kept.lines);
    const top = await s.reports.explain('topThree', AUG);
    expect(top.lines.map((l) => [l.key, l.amount])).toEqual([
      [food, rs(4000)],
      [fun, rs(500)],
      [eating, rs(200)],
    ]);
    for (const line of top.lines) expect((await s.reports.drillTotal(line.drillQuery!)).value).toBe(line.amount);
  });

  test('zero income: Kept % is insufficient "noIncome" with no value (T-45 shape)', async () => {
    await spend('2026-08-03', 400);
    const o = await s.reports.overview(AUG);
    expect(o.keptPct).toMatchObject({ value: null, dataState: { kind: 'insufficient', reason: 'noIncome' }, drillQuery: null });
    expect(o.kept.value).toBe(rs(-400));
    expect((await s.reports.explain('keptPct', AUG)).dataState).toEqual({ kind: 'insufficient', reason: 'noIncome' });
  });

  test('categories that net to 0 or below: no shares and no top three ("noCategorised"); no rows at all: "noSpending"', async () => {
    const julyFood = await spend('2026-07-20', 1000, food);
    expect((await s.reports.overview(AUG)).sharesState).toEqual({ kind: 'insufficient', reason: 'noSpending' });
    expect((await s.reports.whereItGoes(AUG)).topThree.dataState).toEqual({ kind: 'insufficient', reason: 'noSpending' });
    await back(julyFood, '2026-08-12', 1000);
    await spend('2026-08-13', 500, fun);
    const o = await s.reports.overview(AUG);
    expect(o.spent.value).toBe(rs(-500));
    expect(o.sharesState).toEqual({ kind: 'insufficient', reason: 'noCategorised' });
    expect(o.categories.map((c) => c.share)).toEqual([null, null]);
    const w = await s.reports.whereItGoes(AUG);
    expect(w.topThree).toMatchObject({ value: null, dataState: { kind: 'insufficient', reason: 'noCategorised' }, explain: 'topThree' });
    await expectDrillsAgree(o);
  });
});

describe('home().comparison (PL4-4, INV-17, FX-34, EX-10)', () => {
  const tenEntries = async (month: string, firstDay = 1) => {
    for (let d = firstDay; d < firstDay + 10; d += 1) await spend(`${month}-${String(d).padStart(2, '0')}`, 100);
  };

  test('needs 2 more months on a fresh database', async () => {
    expect((await s.reports.home()).comparison).toEqual({ kind: 'needMonths', monthsToGo: 2 });
  });

  test('with two qualifying months: this month to day 16 against last month to day 16, never the full month (T-95 shape)', async () => {
    await tenEntries('2026-06');
    await tenEntries('2026-07');
    await spend('2026-07-20', 5000); // after day 16: not in the comparison
    await spend('2026-08-02', 1500);
    expect((await s.reports.home()).comparison).toEqual({ kind: 'lastMonth', difference: rs(500), day: 16 });
    expect(await s.reports.completeMonths()).toBe(2);
    expect((await s.reports.overview(AUG)).comparison).toEqual({ kind: 'lastMonth', difference: rs(500), day: 16 });
    expect((await s.reports.overview(JUL)).comparison).toBeNull();
  });

  test('with three qualifying months there is no line', async () => {
    await tenEntries('2026-05');
    await tenEntries('2026-06');
    await tenEntries('2026-07');
    expect((await s.reports.home()).comparison).toEqual({ kind: 'none' });
  });

  test('a month whose fixes pass 15 % of Spent does not qualify, the owed-less fix included (doc 04 §5)', async () => {
    await tenEntries('2026-06');
    await tenEntries('2026-07'); // Spent 1,000 each
    clock.set('2026-07-25T12:00:00+05:30');
    await check(card, 200); // owed-less fix of 200 = 20 % of July's Spent; in no figure, but in the drift
    clock.set(TODAY);
    expect((await s.reports.overview(JUL)).spent.value).toBe(rs(1000));
    expect((await s.reports.home()).comparison).toEqual({ kind: 'needMonths', monthsToGo: 1 });
  });
});

describe('reliability behind the G-40 seam', () => {
  const gaps: ReliabilityRule = { isStarting: () => false, hasGaps: () => true };

  test('is null with the default rule, and no prompt shows', async () => {
    await spend('2026-08-03', 400);
    expect(await s.reports.home()).toMatchObject({ reliability: null, promptCheck: false });
    expect((await s.reports.hub()).reliability).toBeNull();
  });

  test('with an injected rule returning gaps: prompt, none after noting every asset account today, again the next day', async () => {
    await spend('2026-08-03', 400);
    const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => 1 });
    const reports = createReportService({ db, clock, tracker, balanceChecks: s.balanceChecks }, { reliabilityRule: gaps });
    expect(await reports.home()).toMatchObject({ reliability: 'gaps', promptCheck: true });
    expect((await reports.hub()).reliability).toBe('gaps');
    reports.noteHomePrompt([cash]);
    expect((await reports.home()).promptCheck).toBe(true); // Bank may still prompt
    reports.noteHomePrompt([bank]);
    expect((await reports.home()).promptCheck).toBe(false);
    clock.set('2026-08-17T12:00:00+05:30');
    expect((await reports.home()).promptCheck).toBe(true);
  });
});

describe('revised (PL4-11, BD-18)', () => {
  test('a back recorded today on a July purchase marks July; a new services instance starts with none', async () => {
    clock.set('2026-07-10T12:00:00+05:30');
    const purchase = await spend('2026-07-10', 800, fun);
    clock.set(TODAY);
    expect((await s.reports.overview(JUL)).revised).toBe(false);
    await back(purchase, '2026-08-16', 100);
    expect((await s.reports.overview(JUL)).revised).toBe(true);
    expect((await s.reports.whereItGoes(JUL)).revised).toBe(true);
    expect((await s.reports.category(JUL, fun))!.revised).toBe(true);
    expect((await s.reports.overview(AUG)).revised).toBe(false);
    const restarted = await open();
    expect((await restarted.reports.overview(JUL)).revised).toBe(false);
  });

  test('the observer sits outside an injected writer, so its writes still mark (T-86 wrapper)', async () => {
    let runs = 0;
    const inner = createWriter(db, { clock });
    const counting: Writer = { ...inner, run: (p) => ((runs += 1), inner.run(p)), write: (plan, fn) => inner.write(plan, fn) };
    const wrapped = await open(counting);
    unwrap(await wrapped.transactions.record({ chip: 'Spent', amount: rs(50), date: '2026-07-03', accountId: cash, categoryId: food }));
    expect(runs).toBe(1);
    expect((await wrapped.reports.overview(JUL)).revised).toBe(true);
  });
});

describe('Where it goes, the split pages and the category screen', () => {
  test('top-3 parts equal the domain topThree; the split rows are whole categories that sum to the figure', async () => {
    await handMadeAugust();
    const o = await s.reports.overview(AUG);
    const w = await s.reports.whereItGoes(AUG);
    expect(w.topThree).toMatchObject({ value: { numerator: rs(4700), denominator: rs(4800), percent: 98 }, explain: 'topThree', drillQuery: null });
    expect(w.topThreeIds).toEqual([food, fun, eating]);
    expect(w.spent.value).toBe(o.spent.value);
    expect(w.notRecordedOut.value).toBe(rs(300));
    const must = await s.reports.split(AUG, true);
    const flex = await s.reports.split(AUG, false);
    expect(must.total.value).toBe(o.mustPay.value);
    expect(flex.total.value).toBe(o.flexible.value);
    expect(sum(must.categories.map((c) => c.amount.value))).toBe(must.total.value);
    expect(sum(flex.categories.map((c) => c.amount.value))).toBe(flex.total.value);
    const overviewRow = new Map(o.categories.map((c) => [c.categoryId, c] as const));
    for (const row of [...must.categories, ...flex.categories]) {
      expect(row.amount.value).toBe(overviewRow.get(row.categoryId)!.amount.value);
      expect(row.share).toBe(overviewRow.get(row.categoryId)!.share);
      expect(row.amount.drillQuery).toEqual({ range: o.period, scope: 'spent', categoryIds: [row.categoryId] });
    }
    expect(flex.categories.map((c) => c.widthRatio)).toEqual([1, 200 / 500, 100 / 500]);
  });

  test('category(m, food).spent equals the Overview Food row; the header has the row count and what came back (MT4-1)', async () => {
    await handMadeAugust();
    const o = await s.reports.overview(AUG);
    const c = (await s.reports.category(AUG, food))!;
    expect(c.spent.value).toBe(o.categories.find((r) => r.categoryId === food)!.amount.value);
    const f = (await s.reports.category(AUG, fun))!;
    expect(f).toMatchObject({ count: 2, cameBack: rs(500) });
    expect(f.spent.value).toBe(rs(500));
    expect(f.rows.rows.map((t) => t.kind).sort()).toEqual(['back', 'out']);
    expect(await expectDrillsAgree(f)).toBe(1 + f.months.length);
    const drill = await s.reports.drillTotal(f.spent.drillQuery!);
    expect({ count: drill.count, cameBack: drill.cameBack }).toEqual({ count: 2, cameBack: rs(500) });
  });

  test('the month columns end at the current month and skip months before the first entry (MT4-7, prototype 3541, 1347)', async () => {
    await handMadeAugust(); // first entry 20 July
    const aug = (await s.reports.category(AUG, fun))!;
    expect(aug.months.map((m) => m.month)).toEqual(['2026-07', '2026-08']);
    expect(aug.months.map((m) => m.spent.value)).toEqual([rs(800), rs(500)]);
    expect(aug.months.map((m) => m.widthRatio)).toEqual([1, 500 / 800]);
    const jul = (await s.reports.category(JUL, fun))!;
    expect(jul.months.map((m) => m.month)).toEqual(['2026-07', '2026-08']);
    expect(jul.spent.value).toBe(rs(800));
    await spend('2026-01-15', 10, fun);
    expect((await s.reports.category(JUL, fun))!.months.map((m) => m.month)).toEqual(['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08']);
    expect(await s.reports.category(AUG, 'no-such-category')).toBeNull();
  });

  test('categoryTotals, monthsWithData and completeMonths', async () => {
    await handMadeAugust();
    expect([...(await s.reports.categoryTotals(AUG)).entries()]).toEqual([
      [food, rs(4000)],
      [fun, rs(500)],
      [eating, rs(200)],
      [transport, rs(100)],
    ]);
    expect(await s.reports.monthsWithData()).toEqual(['2026-08', '2026-07']);
    expect(await s.reports.completeMonths()).toBe(0);
  });

  test('hub: this month spent, and whether last month had any spending', async () => {
    expect((await s.reports.hub()).lastMonthHasSpending).toBe(false);
    await spend('2026-07-20', 800, fun);
    await spend('2026-08-03', 100);
    const hub = await s.reports.hub();
    expect(hub.lastMonthHasSpending).toBe(true);
    expect(hub.overviewSpent.value).toBe(rs(100));
  });
});

describe('drills', () => {
  test('categoryIds [] drills to nothing, never to all spending', async () => {
    await handMadeAugust();
    const q: DrillQuery = { range: { start: '2026-08-01', end: '2026-08-31' }, scope: 'spent', categoryIds: [] };
    expect(await s.reports.drillTotal(q)).toMatchObject({ value: rs(0), count: 0, cameBack: rs(0) });
    expect((await s.reports.drillDown(q)).rows).toEqual([]);
  });

  test('a one-day drill lists that day only', async () => {
    await handMadeAugust();
    const q: DrillQuery = { range: { start: '2026-08-12', end: '2026-08-12' }, scope: 'spent' };
    expect(await s.reports.drillTotal(q)).toMatchObject({ value: rs(-500), count: 1, cameBack: rs(500) });
  });
});

describe('a report read is one snapshot (Task 6 review)', () => {
  /** Runs `onRead` once, the first time the report read's statement runs. */
  function interrupting(onRead: () => Promise<void>, always = false): { ex: SqlExecutor; reads: () => number } {
    let reads = 0;
    const isReportRead = (sql: string) => sql.includes('AS row_no');
    const ex: SqlExecutor = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) => db.run(sql, params),
      get: (sql, params) => db.get(sql, params),
      async all<R>(sql: string, params?: readonly SqlValue[]) {
        if (isReportRead(sql)) {
          reads += 1;
          const rows = await db.all<R>(sql, params);
          if (reads === 1 || always) await onRead();
          return rows;
        }
        return db.all<R>(sql, params);
      },
    };
    return { ex, reads: () => reads };
  }

  test('a write during the read makes it read again, so the figure and its drill agree', async () => {
    await spend('2026-08-03', 400);
    const { ex, reads } = interrupting(async () => {
      await spend('2026-08-04', 250);
    });
    const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => 1 });
    const reports = createReportService({ db: ex, clock, tracker, balanceChecks: s.balanceChecks });
    const o = await reports.overview(AUG);
    expect(reads()).toBe(2);
    expect(o.spent.value).toBe(rs(650));
    expect((await reports.drillTotal(o.spent.drillQuery!)).value).toBe(rs(650));
  });

  test('a read that never settles fails after bounded retries instead of returning a torn figure', async () => {
    const { ex, reads } = interrupting(async () => {
      await db.run('UPDATE app_meta SET canonical_version = canonical_version + 1 WHERE id = 1');
    }, true);
    const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => 1 });
    const reports = createReportService({ db: ex, clock, tracker, balanceChecks: s.balanceChecks });
    const failed = await reports.overview(AUG).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(ReportReadUnstableError);
    expect(failed).toMatchObject({ code: 'report_read_unstable', name: 'ReportReadUnstableError' });
    expect(reads()).toBe(3);
  });
});

describe('the lean Home read gives the figures of the full report read', () => {
  /** Every figure Home takes from rows, through the domain functions that both reads feed. */
  async function figuresOf(
    source: SqlDatabase,
    read: 'reportRows' | 'figureRows',
    today: string,
    monthStartDay: number,
  ) {
    const repo = transactionRepository(source);
    const accounts = await accountRepository(source).listAll();
    const hide = accounts.filter((a) => a.isArchived).map((a) => a.id);
    const { first, last } = await repo.firstAndLastEntry(hide);
    const current = periodRange('this', today, monthStartDay);
    const previous = periodRange('last', today, monthStartDay);
    const { months, start } = comparisonWindow(today, monthStartDay, first);
    const rows: FigureRow[] = await repo[read](start, current.end, hide);
    const inRange = (r: { date: string }, p: PeriodRange) => r.date >= p.start && r.date <= p.end;
    const day = elapsedDays(current, today);
    const quality = months.map((m) => monthQuality(rows.filter((r) => inRange(r, m.range))));
    const comparisonInput = {
      qualifying: countQualifying(quality),
      thisToDate: baselineSpend(rows, current.start, dayAlignedEnd(current, day)),
      lastToSameDay: baselineSpend(rows, previous.start, dayAlignedEnd(previous, day)),
      day,
    };
    return {
      spent: summarize(rows.filter((r) => inRange(r, current)), accounts).spent,
      comparisonInput,
      comparison: spendComparison(comparisonInput),
      quality,
      facts: reliabilityFacts(rows.filter((r) => inRange(r, current)), first, last, current, today),
    };
  }

  const TODAYS = ['2025-09-03', '2025-10-31', '2026-03-01', '2026-08-16'] as const;

  async function expectSameFigures(source: SqlDatabase): Promise<void> {
    for (const today of TODAYS) {
      for (const monthStartDay of [1, 15]) {
        expect(await figuresOf(source, 'figureRows', today, monthStartDay)).toEqual(await figuresOf(source, 'reportRows', today, monthStartDay));
      }
    }
  }

  test('on D-02, with its money back, balance-check fixes and an archived account', async () => {
    const loaded = await loadDataset(buildD02());
    try {
      const services = loaded.services;
      const held = unwrap(await services.accounts.balance(loaded.accountIds.Cash!));
      unwrap(await services.balanceChecks.submit(loaded.accountIds.Cash!, paise(held - 50000), held));
      await expectSameFigures(loaded.db);
      // Not vacuous: two months of history hold a comparison with real amounts.
      const early = await figuresOf(loaded.db, 'figureRows', '2025-09-03', 1);
      expect(early.comparison.kind).toBe('lastMonth');
      expect(early.spent).not.toBe(0);
      await loaded.db.run('UPDATE accounts SET is_archived = 1 WHERE id = ?', [loaded.accountIds.Cash!]);
      await expectSameFigures(loaded.db);
    } finally {
      await loaded.db.close();
    }
  });

  test('on the hand-made August, with money-in and owed-less fixes', async () => {
    await handMadeAugust();
    await expectSameFigures(db);
  });

  test('on D-14 at 1,000 rows', async () => {
    const loaded = await loadD14(1000);
    try {
      await expectSameFigures(loaded.db);
    } finally {
      await loaded.db.close();
    }
  });

  test('home() reports the Spent and comparison of the full read, and says the same as Overview', async () => {
    await handMadeAugust();
    const full = await figuresOf(db, 'reportRows', '2026-08-16', 1);
    const home = await s.reports.home();
    expect(home.spent.value).toBe(full.spent);
    expect(home.spent.value).toBe((await s.reports.overview('this')).spent.value);
    expect(home.comparison).toEqual(full.comparison);
  });

  test('home() takes five statements and one per 2,000 rows: no category read and no join', async () => {
    await handMadeAugust();
    const counted = countingExecutor(db);
    const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => 1 });
    const reports = createReportService({ db: counted.executor, clock, tracker, balanceChecks: s.balanceChecks });
    await reports.home();
    // canonical_version, preferences, accounts, first and last entry, the rows, canonical_version.
    expect(counted.reads).toHaveLength(6);
    for (const read of counted.reads) expect(read.sql).not.toMatch(/JOIN|FROM categories/);
  });

  test('a write during the Home read makes it read again', async () => {
    await spend('2026-08-03', 400);
    let reads = 0;
    const ex: SqlExecutor = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) => db.run(sql, params),
      get: (sql, params) => db.get(sql, params),
      async all<R>(sql: string, params?: readonly SqlValue[]) {
        const rows = await db.all<R>(sql, params);
        if (sql.includes('AS row_no') && (reads += 1) === 1) await spend('2026-08-04', 250);
        return rows;
      },
    };
    const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => 1 });
    const reports = createReportService({ db: ex, clock, tracker, balanceChecks: s.balanceChecks });
    expect((await reports.home()).spent.value).toBe(rs(650));
    expect(reads).toBe(2);
  });
});

describe('category() on D-02 gives the Phase 4 results (Task 30, Phase 4 M2)', () => {
  /** Doc 23: 2025-07 to 2026-08. The first eight months lie before the six columns (2026-03 to 2026-08). */
  const MONTHS = [
    '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01',
    '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08',
  ] as const;
  /** Computed with the unfiltered read, before the change. `shown` is "spent/count/cameBack" in paise, per month. */
  const PHASE_4: Record<string, { shown: string; columns: string }> = {
    'Food & Groceries': {
      shown: '952500/30/0 718200/21/0 990600/28/0 596300/17/0 571400/21/0 649100/23/0 583400/20/0 486000/15/0 728500/25/0 689700/20/0 819000/23/0 611200/20/0 597800/20/0 274700/9/0',
      columns: '2026-03:728500 2026-04:689700 2026-05:819000 2026-06:611200 2026-07:597800 2026-08:274700',
    },
    'Eating Out': {
      shown: '565700/13/0 363100/9/0 570900/14/0 694500/17/4200 744000/17/21700 508800/14/16500 418600/12/0 537800/15/0 337900/13/15400 689600/11/0 544800/13/0 602700/12/0 522500/18/9700 220900/5/0',
      columns: '2026-03:337900 2026-04:689600 2026-05:544800 2026-06:602700 2026-07:522500 2026-08:220900',
    },
    Transport: {
      shown: '131600/11/0 212600/15/0 299800/17/0 245400/11/0 55500/5/0 260800/12/0 266900/13/0 281200/12/0 140000/9/0 118700/12/0 139900/11/0 258900/13/0 151500/11/0 130800/8/0',
      columns: '2026-03:140000 2026-04:118700 2026-05:139900 2026-06:258900 2026-07:151500 2026-08:130800',
    },
    'Home & Rent': {
      shown: '2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0 2200000/1/0',
      columns: '2026-03:2200000 2026-04:2200000 2026-05:2200000 2026-06:2200000 2026-07:2200000 2026-08:2200000',
    },
    'Bills & Utilities': {
      shown: '304200/2/0 293100/2/0 287600/2/0 272700/2/0 298200/2/0 296700/2/0 260400/2/0 249400/2/0 308200/2/0 316800/2/0 312500/2/0 301200/2/0 242400/2/0 263100/2/0',
      columns: '2026-03:308200 2026-04:316800 2026-05:312500 2026-06:301200 2026-07:242400 2026-08:263100',
    },
    Health: {
      shown: '50800/2/0 237800/4/0 75100/2/0 16000/1/0 323400/5/0 538600/6/0 335800/3/0 330400/8/0 231200/5/0 60900/2/0 272300/4/0 262400/7/0 463300/9/0 152700/2/0',
      columns: '2026-03:231200 2026-04:60900 2026-05:272300 2026-06:262400 2026-07:463300 2026-08:152700',
    },
    Shopping: {
      shown: '1428300/10/0 725200/8/0 462600/5/0 1432000/15/0 870100/10/138400 575300/7/0 739800/9/0 1082800/13/43900 738500/7/0 726900/12/0 981000/9/0 684200/8/0 584600/7/0 93000/2/0',
      columns: '2026-03:738500 2026-04:726900 2026-05:981000 2026-06:684200 2026-07:584600 2026-08:93000',
    },
    Entertainment: {
      shown: '106500/2/0 246600/6/0 251600/5/0 233600/7/0 157100/5/0 217000/5/0 431700/7/0 62300/3/0 157700/3/0 211300/6/0 282900/5/0 256500/7/0 217500/6/0 98700/1/0',
      columns: '2026-03:157700 2026-04:211300 2026-05:282900 2026-06:256500 2026-07:217500 2026-08:98700',
    },
    Subscriptions: {
      shown: '64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0 64900/1/0',
      columns: '2026-03:64900 2026-04:64900 2026-05:64900 2026-06:64900 2026-07:64900 2026-08:64900',
    },
    'Family & Gifts': {
      shown: '293600/2/0 141900/3/0 130300/3/0 291900/5/0 813400/9/0 233300/3/0 209100/6/0 315200/4/0 359900/5/0 406100/7/0 285300/4/0 457700/5/0 89500/2/0 371600/4/0',
      columns: '2026-03:359900 2026-04:406100 2026-05:285300 2026-06:457700 2026-07:89500 2026-08:371600',
    },
    Other: {
      shown: '170400/10/0 350000/14/0 103100/6/0 87500/7/0 258600/8/0 177900/10/0 250200/10/0 240600/10/0 380000/13/0 142900/10/0 233000/11/0 167700/8/0 187100/7/0 188800/8/0',
      columns: '2026-03:380000 2026-04:142900 2026-05:233000 2026-06:167700 2026-07:187100 2026-08:188800',
    },
  };
  /**
   * Every field of every result (rows, cursor, ratios, ranges and drills too), from the same run.
   * Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only.
   */
  const PHASE_4_SHA = '1d4ba110fe7864b21a2d355a93a5af0422ec93223c3eb842f61a2c024c9db0a8';

  test('for every category and month', async () => {
    const loaded = await loadDataset(buildD02());
    try {
      const reports = loaded.services.reports;
      const all: unknown[] = [];
      const found: typeof PHASE_4 = {};
      for (const category of await loaded.services.categories.list({ includeSystem: true })) {
        const shown: string[] = [];
        const columns = new Set<string>();
        let entries = 0;
        for (const month of MONTHS) {
          const r = (await reports.category({ month }, category.id))!;
          all.push(r);
          entries += r.count;
          shown.push(`${r.spent.value}/${r.count}/${r.cameBack}`);
          columns.add(r.months.map((m) => `${m.month}:${m.spent.value}`).join(' '));
        }
        // The columns end at the current month, so the shown month never changes them.
        expect(columns.size).toBe(1);
        if (entries > 0) found[category.name] = { shown: shown.join(' '), columns: [...columns][0]! };
      }
      expect(found).toEqual(PHASE_4);
      expect(sha256Hex(JSON.stringify(all))).toBe(PHASE_4_SHA);
    } finally {
      await loaded.db.close();
    }
  });
});

describe('review fixes (Task 8 reviews)', () => {
  test('G1: chips are the months that hold a visible entry, the current month always first, newest first', async () => {
    clock.set('2026-01-01T09:00:00+05:30');
    const old = unwrap(await s.accounts.create({ name: 'Old', subtype: 'bank', openingBalance: rs(100) }));
    clock.set(TODAY);
    await spend('2026-03-05', 100, food, old); // archived-only: hidden (PL4-9)
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    expect(await s.reports.monthsWithData()).toEqual(['2026-08']);
    await spend('2026-05-10', 100);
    await spend('2026-05-12', 100);
    expect(await s.reports.monthsWithData()).toEqual(['2026-08', '2026-05']); // June and July hold nothing
    await spend('2026-08-02', 100);
    await receive('2026-06-30', 100);
    expect(await s.reports.monthsWithData()).toEqual(['2026-08', '2026-06', '2026-05']);
  });

  test('G2: a month with only a money-out fix has Spent but no categorised spending: "noCategorised"; income only: "noSpending"', async () => {
    clock.set('2026-07-25T12:00:00+05:30');
    await check(cash, -300);
    clock.set(TODAY);
    const o = await s.reports.overview(JUL);
    expect(o.spent.value).toBe(rs(300));
    expect(o.categories).toEqual([]);
    expect(o.sharesState).toEqual({ kind: 'insufficient', reason: 'noCategorised' });
    expect((await s.reports.whereItGoes(JUL)).topThree.dataState).toEqual({ kind: 'insufficient', reason: 'noCategorised' });
    expect((await s.reports.explain('topThree', JUL)).dataState).toEqual({ kind: 'insufficient', reason: 'noCategorised' });
    await receive('2026-08-01', 500);
    expect((await s.reports.overview(AUG)).sharesState).toEqual({ kind: 'insufficient', reason: 'noSpending' });
  });

  test('G4: a drill of more than one page (PAGE_SIZE 50) follows the cursor, and every page sums to the figure', async () => {
    for (let i = 0; i < 61; i += 1) await spend(`2026-08-${String((i % 16) + 1).padStart(2, '0')}`, 10 + i, i % 2 === 0 ? food : fun);
    const o = await s.reports.overview(AUG);
    const pages = await drillRows(s.reports, o.spent.drillQuery!);
    expect(pages).toHaveLength(61);
    expect(new Set(pages.map((r) => r.id)).size).toBe(61);
    expect((await s.reports.drillDown(o.spent.drillQuery!)).nextCursor).not.toBeNull();
    expect(o.spent.value).toBe(rs(61 * 10 + (60 * 61) / 2));
    await expectDrillsAgree({ spent: o.spent, mustPay: o.mustPay, flexible: o.flexible, categories: o.categories });
  });

  test('d: category() reads its own category only: once for the columns, and once more for a month before them', async () => {
    await spend('2026-01-15', 70, fun);
    await spend('2026-01-15', 5000, food);
    await spend('2026-08-03', 30, fun);
    let reads: (readonly SqlValue[])[] = [];
    const ex: SqlExecutor = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) => db.run(sql, params),
      get: (sql, params) => db.get(sql, params),
      all: <R,>(sql: string, params?: readonly SqlValue[]) => {
        if (sql.includes('AS row_no')) reads.push(params ?? []);
        return db.all<R>(sql, params);
      },
    };
    const tracker = createRevisionTracker({ db, clock, monthStartDay: async () => 1 });
    const reports = createReportService({ db: ex, clock, tracker, balanceChecks: s.balanceChecks });

    const aug = (await reports.category(AUG, fun))!;
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain(fun);
    expect(aug.spent.value).toBe(rs(30));

    reads = [];
    const jan = (await reports.category({ month: '2026-01' }, fun))!;
    expect(reads).toHaveLength(2);
    // The columns, then the shown month alone.
    expect(reads[0]!.slice(0, 2)).toEqual(['2026-03-01', '2026-08-31']);
    expect(reads[1]!.slice(0, 2)).toEqual(['2026-01-01', '2026-01-31']);
    for (const params of reads) expect(params).toContain(fun);
    expect(jan.spent.value).toBe(rs(70));
    expect(jan.count).toBe(1);
    expect(jan.months.map((m) => m.month)).toEqual(['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08']);
    expect(jan.months.map((m) => m.spent.value)).toEqual([0, 0, 0, 0, 0, rs(30)]);
  });
});

describe('limit figures (Phase 5 T14, S-18)', () => {
  beforeEach(async () => {
    await spend('2026-07-10', 900, fun);
    await spend('2026-08-03', 1500, fun);
    await spend('2026-08-04', 2000, food);
    unwrap(await s.limits.set(fun, rs(1000)));
    unwrap(await s.limits.set(food, rs(6000)));
  });

  test('limits(month): the period, the day, the rows and how many are on track', async () => {
    const now = await s.reports.limits('this');
    expect(now.period).toEqual({ start: '2026-08-01', end: '2026-08-31' });
    expect(now.day).toBe(16);
    // Rows come oldest first; both limits were set at the same moment here, so compare by amount.
    const byLimit = <T extends { limit: number }>(rows: readonly T[]) => [...rows].sort((a, b) => a.limit - b.limit);
    expect(byLimit(now.rows).map((r) => [r.categoryId, r.limit, r.spent, r.over])).toEqual([
      [fun, rs(1000), rs(1500), true],
      [food, rs(6000), rs(2000), false],
    ]);
    expect(now.onTrack).toEqual({ ok: 1, total: 2, over: 1 });
    const july = await s.reports.limits(JUL);
    expect(july.day).toBe(31);
    expect(byLimit(july.rows).map((r) => r.spent)).toEqual([rs(900), 0]);
  });

  test('hub() counts the limits; category() carries its row for the month shown, or null', async () => {
    expect((await s.reports.hub()).limits).toEqual({ total: 2, over: 1 });
    const rows = (await s.reports.limits('this')).rows;
    expect((await s.reports.category('this', food))!.limit).toEqual(rows.find((r) => r.categoryId === food));
    expect((await s.reports.category(JUL, fun))!.limit).toMatchObject({ spent: rs(900), over: false });
    expect((await s.reports.category('this', eating))!.limit).toBeNull();
  });
});
