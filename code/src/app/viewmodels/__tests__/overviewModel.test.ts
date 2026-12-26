/** @jest-environment node */
import { createServices, type AppServices } from '../../../application/createServices';
import type { OverviewReport } from '../../../application/reportService';
import { openNodeSqliteDatabase } from '../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../data/sqlite/sqlDatabase';
import type { Category } from '../../../domain/entities';
import { paise, sumMoney } from '../../../domain/money';
import type { MonthKey } from '../../../domain/reports';
import type { Result } from '../../../domain/result';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { buildD02 } from '../../../testfixtures/d02';
import { buildD08 } from '../../../testfixtures/d08';
import type { DatasetSpec } from '../../../testfixtures/dataset';
import { seededIdGenerator } from '../../../testfixtures/ids';
import { loadDataset } from '../../../testfixtures/load';
import { formatMoneyRow } from '../../format/money';
import { buildOverviewModel, type OverviewModel } from '../overviewModel';
import { NO_PERCENTAGES } from '../reportCopy';

jest.setTimeout(120000);

const opened: SqlDatabase[] = [];
afterAll(async () => {
  while (opened.length > 0) await opened.pop()!.close();
});

async function read(spec: DatasetSpec, month: MonthKey): Promise<{ report: OverviewReport; categories: Category[] }> {
  const { services, db } = await loadDataset(spec);
  opened.push(db);
  return { report: await services.reports.overview(month), categories: await services.categories.list({ includeSystem: true }) };
}

const build = (r: { report: OverviewReport; categories: Category[] }): OverviewModel =>
  buildOverviewModel({ ...r, today: ANCHOR_DATE, timeline: 'month' });

const money = (value: number) => formatMoneyRow(paise(value), value < 0 ? '−' : 'none');
const row = (m: OverviewModel, title: string) => m.summary.find((r) => r.title === title)!;

describe('buildOverviewModel on D-02 July', () => {
  let data: { report: OverviewReport; categories: Category[] };
  let model: OverviewModel;
  beforeAll(async () => {
    data = await read(buildD02(), { month: '2026-07' });
    model = build(data);
  });

  it('names the past month and matches the report in the hero and the summary rows', () => {
    const { report } = data;
    expect(model.hero).toEqual({ label: 'Spent in Jul 2026', value: money(report.spent.value!), note: 'Across Jul 2026.' });
    expect(model.summaryTitle).toBe('Jul 2026');
    expect(row(model, 'Money received').amount).toBe(money(report.received.value!));
    expect(row(model, 'Money spent').amount).toBe(money(report.spent.value!));
    expect(row(model, 'Money spent').action).toEqual({ kind: 'drill', title: 'Money spent', query: report.spent.drillQuery });
    expect(row(model, 'Money received').action).toEqual({ kind: 'drill', title: 'Money received', query: report.received.drillQuery });
    expect(row(model, 'Kept').action).toEqual({ kind: 'panel', id: 'kept' });
    expect(row(model, 'Kept').sub).toBe(`${report.keptPct.value!.percent}% of what came in`);
  });

  it('lists every category as the report does, with its share and group', () => {
    const { report, categories } = data;
    const bars = model.categories!.bars;
    expect(bars.map((b) => [b.name, b.amountText, b.sub, b.aside, b.widthRatio])).toEqual(
      report.categories.map((c) => [
        categories.find((k) => k.id === c.categoryId)!.name,
        money(c.amount.value!),
        `${c.share}% of spending`,
        c.mustPay ? 'Must-pay' : 'Flexible',
        c.widthRatio,
      ]),
    );
    expect(model.categories!.aside).toBeUndefined();
    expect(model.categories!.noShares).toBeNull();
  });

  it('has bar amounts that sum to Money spent', () => {
    const total = sumMoney(model.categories!.bars.map((b) => b.value));
    expect(total).toBe(data.report.spent.value);
    expect(money(total)).toBe(row(model, 'Money spent').amount);
  });
});

it('D-08: the category amounts and "Not recorded" (last, hatched) sum to Money spent', async () => {
  const data = await read(buildD08(), { month: '2026-07' });
  const model = build(data);
  const bars = model.categories!.bars;
  const last = bars[bars.length - 1]!;
  expect(last).toMatchObject({
    name: 'Not recorded',
    sub: 'Spending found by a balance check',
    hatched: true,
    value: data.report.notRecordedOut.value,
    action: { kind: 'panel', id: 'notRecordedOut' },
  });
  expect(last.aside).toBeUndefined();
  expect(bars.filter((b) => b.hatched)).toHaveLength(1);
  expect(sumMoney(bars.map((b) => b.value))).toBe(data.report.spent.value);
  expect(row(model, 'Spent but not recorded').amount).toBe(money(data.report.notRecordedOut.value!));
  expect(model.split!.map((r) => r.title)).toEqual(['Must-pay', 'Flexible', 'Balance fixes', 'Money spent']);
  expect(model.panels.notRecordedOut.total).toBe(data.report.notRecordedOut.value);
});

describe('buildOverviewModel copy', () => {
  let data: { report: OverviewReport; categories: Category[] };
  beforeAll(async () => {
    const db = openNodeSqliteDatabase(':memory:');
    opened.push(db);
    const result: Result<AppServices> = await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('om') });
    if (!result.ok) throw new Error('services');
    const services = result.value;
    const account = await services.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) });
    if (!account.ok) throw new Error('account');
    const category = (await services.categories.list({ kind: 'out' }))[0]!.id;
    await services.transactions.record({ chip: 'Spent', amount: paise(50000), date: ANCHOR_DATE, accountId: account.value, categoryId: category });
    data = { report: await services.reports.overview('this'), categories: await services.categories.list({ includeSystem: true }) };
  });

  const withReport = (patch: Partial<OverviewReport>) => build({ ...data, report: { ...data.report, ...patch } });

  it.each([
    [
      { kind: 'needMonths', monthsToGo: 2 } as const,
      'Keep recording — a comparison with last month starts after 2 more complete months of recording',
    ],
    [
      { kind: 'needMonths', monthsToGo: 1 } as const,
      'Keep recording — a comparison with last month starts after 1 more complete month of recording',
    ],
    [{ kind: 'lastMonth', difference: paise(25000), day: 16 } as const, '₹250 more than last month by day 16'],
    [{ kind: 'lastMonth', difference: paise(-25000), day: 16 } as const, '₹250 less than last month by day 16'],
    [{ kind: 'lastMonth', difference: paise(0), day: 16 } as const, 'The same as last month by day 16'],
    [{ kind: 'none' } as const, null],
  ])('current month note for %j', (comparison, note) => {
    const model = withReport({ comparison });
    expect(model.hero.label).toBe('Spent so far in Aug 2026');
    expect(model.hero.note).toBe(note);
  });

  it('says "to day n" and "The month so far" for the current month', () => {
    const model = withReport({});
    expect(model.summaryTitle).toBe('The month so far');
    expect(model.categories!.aside).toBe('to day 16');
  });

  it('takes the no-percentages line from the shared copy', () => {
    const model = withReport({ sharesState: { kind: 'insufficient', reason: 'noCategorised' } });
    expect(model.categories!.noShares).toBe(NO_PERCENTAGES);
    expect(NO_PERCENTAGES).toBe('Percentages are not shown, because categorised spending in this period is ₹0 or less.');
  });

  it('reads "under 1% of spending" for a share that rounds to 0', () => {
    const model = withReport({ categories: data.report.categories.map((c) => ({ ...c, share: 0 })) });
    expect(model.categories!.bars[0]!.sub).toBe('under 1% of spending');
  });

  it('labels a month that does not start on the 1st by its range (D-15)', () => {
    const model = withReport({ period: { start: '2026-07-25', end: '2026-08-24' } });
    expect(model.hero.label).toBe('Spent so far in 25 Jul – 24 Aug');
  });

  it('gives the calendar its Monday-first lead, cell texts and four steps', () => {
    const { calendar } = withReport({});
    // 1 Aug 2026 is a Saturday.
    expect(calendar.lead).toBe(5);
    expect(calendar.days).toHaveLength(31);
    expect(calendar.days[0]).toMatchObject({ text: '1 Aug', spoken: '1 Aug, nothing spent', step: -1, future: false, open: null });
    expect(calendar.days[15]).toMatchObject({ text: '16', spoken: '16 Aug, ₹500 spent', step: 3, future: false });
    expect(calendar.days[16]).toMatchObject({ spoken: '17 Aug, not yet', future: true, open: null });
  });
});
