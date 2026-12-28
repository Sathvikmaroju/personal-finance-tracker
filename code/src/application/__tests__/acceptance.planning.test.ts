/** @jest-environment node */
/// <reference types="node" />
/**
 * Planning acceptance (Phase 5 Task 31): doc 22 Group H (T-106 to T-112), T-40, T-44, T-49, T-87, T-88, T-92, the
 * design accept lines (FX-08, FX-18/BD-02, P0-11, P1-12, P1-15, P2-14, P2-15), the revision cases H1 to H4, P5-9 to
 * P5-12, PL5-29, M3, no write on read, BD-79, and the Task 14 gaps carried in the plan's Deferred section.
 *
 * Most cases run over D-02B with constructed bills. The dataset is loaded once and copied for each case. Every
 * expected figure is a manifest figure, a plain integer sum over the generated rows, or a literal in paise or text;
 * none comes from the code under test.
 */
import { copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBillModel } from '../../app/viewmodels/billModel';
import { buildHomeModel } from '../../app/viewmodels/homeModel';
import { buildLimitsModel } from '../../app/viewmodels/limitsModel';
import { metaRepository } from '../../data/repositories/metaRepository';
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../../data/startupChecks';
import type { AccountId, CategoryId, CommitmentId, TransactionId } from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { OccurrenceView } from '../../domain/planning';
import type { Result } from '../../domain/result';
import { testClock } from '../../testfixtures/clock';
import { buildD02Bills } from '../../testfixtures/d02bills';
import type { GeneratedTransaction } from '../../testfixtures/dataset';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { readBillState } from '../billState';
import type { CommitmentCommand } from '../commitmentService';
import { createServices, type AppServices } from '../createServices';
import type { RecordTransactionCommand } from '../transactionService';

jest.setTimeout(180000);

const unwrap = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
};
const ruleOf = (r: Result<unknown>): string => (r.ok ? 'ok' : r.error.rule);
/** Whole rupees as paise. */
const rs = (rupees: number): Money => paise(rupees * 100);
const at = (date: string) => `${date}T12:00:00+05:30`;
const TODAY = '2026-08-16';

// --- D-02B figures, from the generated rows and the manifest only ------------------------------------------------

const spec = buildD02Bills();
const manifest = spec.manifest;
const rowOf = (date: string, payee: string): GeneratedTransaction => spec.transactions.find((t) => t.date === date && t.payee === payee)!;
const RENT_AUG = rowOf('2026-08-03', 'Landlord');
const ELEC_APR = rowOf('2026-04-10', 'Electricity Board');
const ELEC_MAY = rowOf('2026-05-10', 'Electricity Board');
const ELEC_AUG = rowOf('2026-08-10', 'Electricity Board');
/** Money available: every account that counts, which for D-02 is every account but the card. */
const AVAILABLE = paise(
  manifest.balancesByAccount['Bank']! + manifest.balancesByAccount['Cash']! + manifest.balancesByAccount['UPI wallet']!,
);
const CARD_OWED = paise(-manifest.balancesByAccount['Card']!);
/** The manifest's Promised at the anchor: the August card payment and the April and May electricity dates. */
const PROMISED = 1_720_000;

// --- the loaded copy ----------------------------------------------------------------------------------------------

let base: LoadedDataset;
const snapshotPath = join(tmpdir(), `t31-${process.pid}-${Date.now()}.db`);
let copies = 0;

let db: SqlDatabase;
let s: AppServices;
let clock: ReturnType<typeof testClock>;
let copyPath: string | null = null;
let bank: AccountId;
let card: AccountId;
let categoryIds: Map<string, CategoryId>;
const cat = (name: string): CategoryId => categoryIds.get(name)!;
const billId = (name: string): CommitmentId => base.commitmentIds[name]!;
const txnId = (row: GeneratedTransaction): TransactionId => base.transactionIds[row.ref]!;

beforeAll(async () => {
  base = await loadDataset(spec);
  await base.db.exec(`VACUUM INTO '${snapshotPath}'`);
});
afterAll(async () => {
  await base.db.close();
  rmSync(snapshotPath, { force: true });
});

/** A fresh copy of D-02B, "today" at the anchor. */
beforeEach(async () => {
  copies += 1;
  copyPath = `${snapshotPath}.${copies}`;
  copyFileSync(snapshotPath, copyPath);
  db = openNodeSqliteDatabase(copyPath);
  clock = testClock(at(TODAY));
  s = unwrap(await createServices({ db, clock, newId: seededIdGenerator(`t31:${copies}`) }));
  bank = base.accountIds['Bank']!;
  card = base.accountIds['Card']!;
  categoryIds = new Map((await s.categories.list({ includeSystem: true })).map((c) => [c.name, c.id]));
});
afterEach(async () => {
  expect(await runStartupChecks(db, { clock })).toEqual({ ok: true, failures: [] });
  await db.close();
  rmSync(copyPath!, { force: true });
});

// --- helpers ------------------------------------------------------------------------------------------------------

const on = (date: string) => clock.set(at(date));

const command = (over: Partial<CommitmentCommand> & Pick<CommitmentCommand, 'name' | 'expected' | 'nextDue'>): CommitmentCommand => ({
  kind: 'out',
  categoryId: cat('Transport'),
  accountId: bank,
  cadence: 'monthly',
  ...over,
});

/** Creates a bill as if on `created`, then returns to the date the clock showed. */
async function createOn(
  created: string,
  over: Partial<CommitmentCommand> & Pick<CommitmentCommand, 'name' | 'expected' | 'nextDue'>,
): Promise<CommitmentId> {
  const now = clock.today();
  on(created);
  const id = unwrap(await s.commitments.create(command(over)));
  on(now);
  return id;
}

const spend = async (
  date: string,
  amount: Money,
  over: Partial<RecordTransactionCommand> = {},
): Promise<TransactionId> =>
  unwrap(await s.transactions.record({ chip: 'Spent', amount, date, accountId: bank, categoryId: cat('Transport'), ...over }));

const moveToCard = async (date: string, amount: Money): Promise<TransactionId> =>
  unwrap(await s.transactions.record({ chip: 'Moved', amount, date, accountId: bank, destinationAccountId: card }));

const editTxn = async (
  id: TransactionId,
  patch: Omit<Parameters<AppServices['transactions']['edit']>[1], 'expectedUpdatedAt'>,
) => unwrap(await s.transactions.edit(id, { expectedUpdatedAt: unwrap(await s.transactions.get(id)).updatedAt, ...patch }));

/** What the bill form sends on Save: every term as stored, "Next due" prefilled, then the change. */
async function editBill(id: CommitmentId, over: Partial<CommitmentCommand>): Promise<Result<void>> {
  const { commitment: c, payeeName } = (await s.commitments.detail(id))!;
  const { prefill } = await s.commitments.editDefaults(id);
  return s.commitments.update(id, {
    name: c.name,
    kind: c.kind,
    ...(c.categoryId === null ? {} : { categoryId: c.categoryId }),
    ...(c.toAccountId === null ? {} : { toAccountId: c.toAccountId }),
    payeeName,
    accountId: c.accountId,
    expected: c.expected,
    cadence: c.cadence,
    nextDue: prefill,
    ...over,
  });
}

const detail = async (id: CommitmentId) => (await s.commitments.detail(id))!;
const dates = (occ: readonly OccurrenceView[]) => occ.map((o) => o.dueDate);
const paidBy = async (id: CommitmentId) => Object.fromEntries((await detail(id)).matched.map((o) => [o.dueDate, o.transactionId]));
const promised = async () => (await s.plan.home()).promised.value;
const leftToSpend = async () => (await s.plan.home()).leftToSpend.value;

/** Promised's items as `name date status amount`, in their order. */
async function items(): Promise<string[]> {
  const report = await s.plan.plan();
  return report.promisedItems.map((i) =>
    i.kind === 'card'
      ? `${report.names.get(i.accountId)} ${i.dueDate} card ${i.amount}`
      : `${report.names.get(i.commitmentId)} ${i.dueDate} ${i.status} ${i.amount}`,
  );
}
const BASE_ITEMS = [
  'Electricity 2026-04-10 overdue 210000',
  'Electricity 2026-05-10 overdue 210000',
  'Card payment 2026-08-20 upcoming 1300000',
];

async function billModelOf(id: CommitmentId) {
  const d = await detail(id);
  const accounts = new Map((await s.accounts.listWithBalances(true)).map((l) => [l.account.id, l.account]));
  return buildBillModel({
    detail: d,
    accounts,
    payments: [],
    rowContext: { accounts, categories: new Map(), hideAll: false, showNotes: false, today: clock.today() },
    today: clock.today(),
    monthStartDay: 1,
  });
}

/** Every date of a month day from the first to the last month given, inclusive. */
function monthly(first: string, last: string): string[] {
  const index = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
  return Array.from({ length: index(last) - index(first) + 1 }, (_, k) => {
    const n = index(first) + k;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-${first.slice(8)}`;
  });
}

// --- cases --------------------------------------------------------------------------------------------------------

describe('D-02B as loaded', () => {
  test('the figures the cases start from', async () => {
    expect(manifest.promised!.total).toBe(PROMISED);
    expect(await items()).toEqual(BASE_ITEMS);
    expect(await leftToSpend()).toBe(AVAILABLE - PROMISED);
  });
});

describe('doc 22 Group H', () => {
  test('T-106: occurrences are generated to 12 months ahead, and "Next due" goes at most 12 months ahead', async () => {
    const gym = unwrap(await s.commitments.create(command({ name: 'Gym', expected: rs(1000), nextDue: '2026-08-20' })));
    const upcoming = dates((await detail(gym)).upcoming).filter((d) => d <= '2027-08-31');
    expect(upcoming).toEqual(monthly('2026-08-20', '2027-08-20'));

    const quarterly = unwrap(
      await s.commitments.create(command({ name: 'Water', expected: rs(900), nextDue: '2026-08-20', cadence: 'quarterly' })),
    );
    expect(dates((await detail(quarterly)).upcoming).filter((d) => d <= '2027-08-31')).toEqual([
      '2026-08-20',
      '2026-11-20',
      '2027-02-20',
      '2027-05-20',
      '2027-08-20',
    ]);

    const tooFar = await s.commitments.create(command({ name: 'Far', expected: rs(100), nextDue: '2027-08-17' }));
    expect(ruleOf(tooFar)).toBe('bill_next_due_range');
  });

  test('T-107: a matched occurrence is not in Promised', async () => {
    // Rent, electricity and streaming are paid for August, so only the three unpaid dates are listed.
    expect(await items()).toEqual(BASE_ITEMS);
    expect(await paidBy(billId('Rent'))).toMatchObject({ '2026-08-03': txnId(RENT_AUG) });
    expect(await paidBy(billId('Electricity'))).toMatchObject({ '2026-08-10': txnId(ELEC_AUG) });
    expect(await promised()).toBe(PROMISED);
  });

  test('T-108: an overdue occurrence is in Promised and prompts, on the bill and in Plan, none on Home', async () => {
    const electricity = billId('Electricity');
    expect((await items()).slice(0, 2)).toEqual(BASE_ITEMS.slice(0, 2));
    const plan = await s.plan.plan();
    expect(plan.overdue.map((o) => `${o.commitmentId} ${o.dueDate} ${o.status}`)).toEqual([
      `${electricity} 2026-04-10 overdue`,
      `${electricity} 2026-05-10 overdue`,
    ]);
    expect(dates((await detail(electricity)).overdue)).toEqual(['2026-04-10', '2026-05-10']);
    expect((await billModelOf(electricity)).overdue.map((o) => o.text)).toEqual([
      'Overdue · was due 10 Apr',
      'Overdue · was due 10 May',
    ]);

    const home = await s.plan.home();
    expect(Object.keys(home)).not.toContain('overdue');
    const homeModel = buildHomeModel({
      plan: home,
      accountCount: 4,
      entryCount: manifest.transactionCount,
      today: TODAY,
      report: await s.reports.home(),
    });
    expect(JSON.stringify(homeModel)).not.toMatch(/Electricity|Overdue|was due/);

    // The actions. Skip: April leaves Promised; Undo brings it back.
    unwrap(await s.commitments.skip(electricity, '2026-04-10'));
    expect(await promised()).toBe(PROMISED - 210_000);
    unwrap(await s.undo.apply());
    expect(await promised()).toBe(PROMISED);
    // Link a payment: the April and May rows were too large to match, so both are offered.
    const candidates = await s.commitments.linkCandidates(electricity, '2026-05-10');
    expect(candidates.map((c) => c.id)).toEqual([txnId(ELEC_MAY), txnId(ELEC_APR)]);
    unwrap(await s.commitments.link(electricity, '2026-05-10', txnId(ELEC_MAY)));
    expect(await items()).toEqual([BASE_ITEMS[0], BASE_ITEMS[2]]);
  });

  test('T-109: a repeating category takes no limit, by set, by a category flip and by a merge', async () => {
    for (const name of ['Home & Rent', 'Bills & Utilities', 'Subscriptions']) {
      expect(ruleOf(await s.limits.set(cat(name), rs(1000)))).toBe('limit_on_repeating_category');
    }
    const eatingOut = (await s.categories.list()).find((c) => c.name === 'Eating Out')!;
    expect(
      ruleOf(await s.categories.update(eatingOut.id, { expectedUpdatedAt: eatingOut.updatedAt, repeatingDefault: true })),
    ).toBe('category_has_limit');

    expect(unwrap(await s.categories.previewMerge(eatingOut.id, cat('Subscriptions'))).limit).toBe('dropped');
    expect(unwrap(await s.categories.merge(eatingOut.id, cat('Subscriptions'))).limit).toBe('dropped');
    expect((await s.limits.overview()).rows.map((r) => r.categoryId)).toEqual([cat('Shopping')]);
  });

  test('T-110: a category has one active limit', async () => {
    expect(ruleOf(await s.limits.create(cat('Eating Out'), rs(7000)))).toBe('limit_exists');
    unwrap(await s.limits.set(cat('Eating Out'), rs(7000)));
    const rows = (await s.limits.overview()).rows.filter((r) => r.categoryId === cat('Eating Out'));
    expect(rows.map((r) => r.limit)).toEqual([700_000]);
    expect((await s.limits.overview()).rows).toHaveLength(2);
  });

  test('T-111 (history half) and P2-15: ₹649 to ₹549 reads "went down"; a ₹50 change records nothing', async () => {
    const tv = unwrap(await s.commitments.create(command({ name: 'TV', expected: rs(649), nextDue: '2026-08-20' })));
    const amounts = async () => (await detail(tv)).history.map((h) => h.amount);

    unwrap(await editBill(tv, { expected: rs(699) }));
    expect(await amounts()).toEqual([64_900]);

    unwrap(await editBill(tv, { expected: rs(549) }));
    expect(await amounts()).toEqual([54_900, 64_900]);
    expect((await detail(tv)).history[0]!.change).toEqual({ direction: 'down', perYear: 120_000 });
    const history = (await billModelOf(tv)).history!;
    expect(history.rows.map((r) => r.sub)).toEqual(['Since 16 Aug · went down', 'Before that']);
    expect(history.yearSub).toBe('₹1,200 less a year than before');

    unwrap(await editBill(tv, { expected: rs(599) }));
    expect(await amounts()).toEqual([54_900, 64_900]);
  });

  test('T-112 and P5-9: turning a bill off drops its unpaid dates and keeps the matched history', async () => {
    const electricity = billId('Electricity');
    unwrap(await s.commitments.setActive(electricity, false));

    const off = await detail(electricity);
    expect(off.upcoming).toEqual([]);
    expect(off.overdue).toEqual([]);
    const matched = Object.fromEntries(
      Object.entries(manifest.billMatches!['Electricity']!).flatMap(([month, ref]) =>
        ref === null ? [] : [[`${month}-10`, base.transactionIds[ref]!]],
      ),
    );
    expect(Object.keys(matched)).toHaveLength(12);
    expect(await paidBy(electricity)).toEqual(matched);
    expect(await items()).toEqual([BASE_ITEMS[2]]);
    expect((await s.plan.plan()).bills.active).toBe(3);

    unwrap(await s.commitments.setActive(electricity, true));
    const again = await detail(electricity);
    expect(again.overdue).toEqual([]);
    expect(again.upcoming[0]!.dueDate).toBe('2026-09-10');
    expect(await promised()).toBe(1_300_000);
  });
});

describe('T-87 and T-88', () => {
  test('T-87: two payments that fit one occurrence: one matches and the other stays unmatched', async () => {
    const gym = await createOn('2026-08-01', { name: 'Gym', expected: rs(1500), nextDue: '2026-08-12', payeeName: 'Fit Gym' });
    const near = await spend('2026-08-12', rs(1500), { payeeName: 'Fit Gym' });
    const other = await spend('2026-08-13', rs(1500), { payeeName: 'Fit Gym' });
    expect(await paidBy(gym)).toEqual({ '2026-08-12': near });
    expect(await s.commitments.billFor(other)).toBeNull();
  });

  test('T-88: a bill paid 9 days early is not matched; once overdue it prompts, and the payment can be linked', async () => {
    const gym = await createOn('2026-08-01', { name: 'Gym', expected: rs(1500), nextDue: '2026-08-25', payeeName: 'Fit Gym' });
    const early = await spend('2026-08-16', rs(1500), { payeeName: 'Fit Gym' });
    expect(await s.commitments.billFor(early)).toBeNull();
    expect((await detail(gym)).current).toMatchObject({ dueDate: '2026-08-25', status: 'upcoming' });

    on('2026-08-26');
    expect((await s.plan.plan()).overdue.map((o) => `${o.commitmentId} ${o.dueDate}`)).toContain(`${gym} 2026-08-25`);
    expect((await s.commitments.linkCandidates(gym, '2026-08-25')).map((c) => c.id)).toEqual([early]);
    unwrap(await s.commitments.link(gym, '2026-08-25', early));
    expect(await paidBy(gym)).toEqual({ '2026-08-25': early });
    expect(dates((await detail(gym)).overdue)).toEqual([]);
  });
});

describe('T-40, P2-14, T-44, T-49, T-92', () => {
  test('T-40: a yearly ₹12,000 is left out of the typical month, and set-aside guidance is shown', async () => {
    const insurance = unwrap(await s.categories.create({ name: 'Cover', kind: 'out', icon: 'other' }));
    categoryIds.set('Cover', insurance);
    await createOn('2026-07-01', {
      name: 'Insurance',
      expected: rs(12000),
      nextDue: '2026-07-05',
      cadence: 'annual',
      categoryId: insurance,
      payeeName: 'Insurer',
    });
    for (const [date, amount] of [['2026-04-05', 400], ['2026-05-05', 500], ['2026-06-05', 600]] as const) {
      await spend(date, rs(amount), { categoryId: insurance });
    }
    await spend('2026-07-05', rs(12000), { categoryId: insurance, payeeName: 'Insurer' });

    // With the yearly payment left out: the median of 400, 500, 600. With it in, the median would be 550.
    expect((await s.limits.sheet(insurance)).typical).toBe(50_000);
    // July 2027 is 11 months on from August 2026: ₹12,000 ÷ 11 rounded up to the rupee is ₹1,091.
    expect((await s.plan.plan()).setAside).toMatchObject({ total: 109_100, items: [{ months: 11, perMonth: 109_100 }] });
  });

  test('P2-14: the set-aside line of a yearly bill due in March, and the annual load per month', async () => {
    const bike = unwrap(
      await s.commitments.create(command({ name: 'Bike insurance', expected: rs(12000), nextDue: '2027-03-15', cadence: 'annual' })),
    );
    // Seven months from August to March: ₹12,000 ÷ 7 rounded up to the rupee is ₹1,715 (P5-8).
    expect((await detail(bike)).setAside).toEqual({ months: 7, perMonth: 171_500 });
    const line = (await billModelOf(bike)).setAside!;
    expect(line).toContain('₹12,000 due 15 Mar');
    expect(line).toContain('about ₹1,715 a month');
    const plan = await s.plan.plan();
    expect(plan.setAside.total).toBe(171_500);
    // Rent 22,000 + electricity 2,100 + streaming 649 + card payment 13,000 + 12,000 ÷ 12.
    expect(plan.bills.monthlyLoad).toBe(3_874_900);
  });

  test('T-44: on day 3 a limit shows progress and no pace', async () => {
    const fun = unwrap(await s.categories.create({ name: 'Pace', kind: 'out', icon: 'other' }));
    unwrap(await s.limits.set(fun, rs(3100)));
    on('2026-08-03');
    await spend('2026-08-03', rs(2000), { categoryId: fun });
    const row = (await s.limits.overview()).rows.find((r) => r.categoryId === fun)!;
    expect(row).toMatchObject({ spent: 200_000, remaining: 110_000, pace: 'none', markerAt: null, over: false, percent: 65 });
  });

  test('T-49 and T-92: estimates are labelled and are never part of an actual figure', async () => {
    const home = await s.plan.home();
    expect(home.promised.isEstimate).toBe(true);
    expect(home.leftToSpend.isEstimate).toBe(true);
    const report = await s.reports.home();
    const overview = await s.reports.overview('this');
    expect(report.spent).toMatchObject({ isEstimate: false, value: manifest.spentByMonth['2026-08'] });
    expect(overview.spent).toMatchObject({ isEstimate: false, value: manifest.spentByMonth['2026-08'] });
    expect(overview.received).toMatchObject({ isEstimate: false, value: manifest.receivedByMonth['2026-08'] });
    expect(overview.kept).toMatchObject({ isEstimate: false, value: manifest.keptByMonth['2026-08'] });

    const model = buildHomeModel({ plan: home, accountCount: 4, entryCount: manifest.transactionCount, today: TODAY, report });
    expect(model.leftLabel).toContain('an estimate');

    // A new bill moves the estimates and no actual.
    unwrap(await s.commitments.create(command({ name: 'Gym', expected: rs(1000), nextDue: '2026-08-20' })));
    expect(await promised()).toBe(PROMISED + 100_000);
    expect((await s.reports.overview('this')).spent.value).toBe(manifest.spentByMonth['2026-08']);
  });
});

describe('design accept lines', () => {
  test('FX-08: paid 4 days early across the month, 6 days late, 8 days off and 20.08 % off', async () => {
    const make = (name: string, amount: number, nextDue: string) =>
      createOn('2026-08-01', { name, expected: paise(amount), nextDue, payeeName: `${name} Co` });
    const flat = await make('Flat', 1_800_000, '2026-09-01');
    const phone = await make('Phone', 59_900, '2026-08-28');
    const gym = await make('Gym', 100_000, '2026-08-05');
    const over = await make('Over', 125_000, '2026-08-05');
    const edge = await make('Edge', 125_000, '2026-08-05');
    on('2026-09-05');
    const pay = (date: string, amount: number, name: string) => spend(date, paise(amount), { payeeName: `${name} Co` });
    const flatPaid = await pay('2026-08-28', 1_800_000, 'Flat');
    const phonePaid = await pay('2026-09-03', 59_900, 'Phone');
    await pay('2026-08-13', 100_000, 'Gym');
    await pay('2026-08-05', 150_100, 'Over'); // 251.00 more on 1,250.00: 20.08 %
    const edgePaid = await pay('2026-08-05', 150_000, 'Edge'); // 20.00 %

    expect(await paidBy(flat)).toEqual({ '2026-09-01': flatPaid });
    expect(await paidBy(phone)).toEqual({ '2026-08-28': phonePaid });
    expect(await paidBy(gym)).toEqual({});
    expect(await paidBy(over)).toEqual({});
    expect(await paidBy(edge)).toEqual({ '2026-08-05': edgePaid });
  });

  test('FX-18 and BD-02: a second "record this payment now" is saved unlinked and Promised counts the bill once', async () => {
    const electricity = billId('Electricity');
    const bill = { commitmentId: electricity, dueDate: '2026-04-10' };
    const pay = () => spend(TODAY, rs(2100), { categoryId: cat('Bills & Utilities'), payeeName: 'Electricity Board', bill });
    const first = await pay();
    const second = await pay();
    expect(await s.commitments.billFor(first)).toMatchObject({ commitmentId: electricity, dueDate: '2026-04-10', manual: true });
    expect(await s.commitments.billFor(second)).toBeNull();
    expect(await promised()).toBe(PROMISED - 210_000);
    // The sheet warns for a paid month: rent is paid for August.
    expect((await billModelOf(billId('Rent'))).record!.bill).toMatchObject({ dueDate: '2026-08-03', alreadyPaid: true });
  });

  test('P0-11: recording a bill lowers Promised by the amount and leaves Left to spend as it was', async () => {
    const before = await leftToSpend();
    expect(before).toBe(AVAILABLE - PROMISED);
    const record = (await billModelOf(billId('Electricity'))).record!;
    expect(record.bill).toMatchObject({ commitmentId: billId('Electricity'), dueDate: '2026-04-10', alreadyPaid: false });

    await spend(TODAY, rs(2100), {
      categoryId: cat('Bills & Utilities'),
      payeeName: 'Electricity Board',
      bill: { commitmentId: billId('Electricity'), dueDate: '2026-04-10' },
    });
    expect(await promised()).toBe(PROMISED - 210_000);
    expect(await leftToSpend()).toBe(before);
    expect((await s.plan.home()).summary.available).toBe(AVAILABLE - 210_000);
  });

  test('P1-12 and D-20: a card due is counted once, with the card-paid bill inside it and never on its own', async () => {
    await createOn('2026-08-01', { name: 'Cloud', expected: rs(500), nextDue: '2026-08-18', accountId: card, payeeName: 'Cloud Co' });
    // With the move bill to the card on, that bill holds the card-paid date (PL5-30).
    expect(await items()).toEqual(BASE_ITEMS);

    unwrap(await s.commitments.setActive(billId('Card payment'), false));
    expect(await items()).toEqual([BASE_ITEMS[0], BASE_ITEMS[1], `Card 2026-08-20 card ${CARD_OWED + 50_000}`]);
    const sheet = await s.plan.panel('leftToSpend');
    expect(sheet.lines.map((l) => [l.ref, l.amount])).toEqual([
      ['available', AVAILABLE],
      ['bills', 420_000],
      ['card', CARD_OWED + 50_000],
      ['buffer', 0],
      ['left', AVAILABLE - 420_000 - CARD_OWED - 50_000],
    ]);
  });

  test('P1-15: no limit offered for Rent; no "Ahead" on day 8, nor at pace 1.20 on day 16; "4 of 5 on track"', async () => {
    unwrap(await s.limits.set(cat('Eating Out'), rs(1_000_000)));
    unwrap(await s.limits.set(cat('Shopping'), rs(1_000_000)));
    const make = async (name: string) => {
      const id = unwrap(await s.categories.create({ name, kind: 'out', icon: 'other' }));
      unwrap(await s.limits.set(id, rs(3100)));
      return id;
    };
    const [slow, fast, over] = [await make('Slow'), await make('Fast'), await make('Over')];
    const paceOf = async (id: CategoryId) => (await s.limits.overview()).rows.find((r) => r.categoryId === id)!.pace;

    on('2026-08-08');
    // Day 8 of 31: the line is ₹800. ₹960 is pace 1.20, ₹1,200 is 1.50; neither warns before day 11.
    await spend('2026-08-08', rs(960), { categoryId: slow });
    await spend('2026-08-08', rs(1200), { categoryId: fast });
    expect([await paceOf(slow), await paceOf(fast)]).toEqual(['on', 'on']);

    on(TODAY);
    // Day 16: the line is ₹1,600. ₹1,920 is pace 1.20; ₹2,400 is 1.50 and ends ₹1,550 over.
    await spend(TODAY, rs(960), { categoryId: slow });
    await spend(TODAY, rs(1200), { categoryId: fast });
    await spend(TODAY, rs(4000), { categoryId: over });
    expect([await paceOf(slow), await paceOf(fast), await paceOf(over)]).toEqual(['on', 'ahead', 'on']);

    const overview = await s.limits.overview();
    const offered = overview.withoutLimit.map((w) => w.categoryId);
    for (const name of ['Home & Rent', 'Bills & Utilities', 'Subscriptions', 'EMI & Loans']) {
      expect(offered).not.toContain(cat(name));
    }
    expect(offered).toContain(cat('Food & Groceries'));
    // Ahead and over are both off track: three of five are on track until "Fast" falls back.
    expect(overview.onTrack).toEqual({ ok: 3, total: 5, over: 1 });
    unwrap(await s.limits.set(fast, rs(10_000)));
    const now = await s.limits.overview();
    expect(buildLimitsModel(now, await s.categories.list()).note).toBe('4 of 5 limits on track');
  });
});

describe('the revision cases', () => {
  async function quarterlyWater(): Promise<CommitmentId> {
    return createOn('2026-02-01', {
      name: 'Water',
      expected: rs(900),
      nextDue: '2026-02-05',
      cadence: 'quarterly',
      payeeName: 'Municipal Water',
    });
  }

  test('H1: quarterly to monthly brings back no date that was never due', async () => {
    const water = await quarterlyWater();
    expect((await s.commitments.editDefaults(water)).prefill).toBe('2026-11-05');
    unwrap(await editBill(water, { cadence: 'monthly' }));
    const after = await detail(water);
    expect(dates(after.overdue)).toEqual(['2026-02-05', '2026-05-05', '2026-08-05']);
    expect(after.overdue.map((o) => o.expected)).toEqual([90_000, 90_000, 90_000]);
    expect(dates(after.upcoming).slice(0, 3)).toEqual(['2026-11-05', '2026-12-05', '2027-01-05']);
    expect(await promised()).toBe(PROMISED + 3 * 90_000);
  });

  test('H1: a rename leaves the overdue dates alone and stores nothing', async () => {
    const water = await quarterlyWater();
    const before = (await detail(water)).overdue;
    unwrap(await editBill(water, { name: 'Water board' }));
    expect((await detail(water)).overdue).toEqual(before);
    expect(await commitmentRepository(db).stored([water])).toEqual([]);
  });

  test('H2: an unpaid month whose date moves to next month stays in Promised', async () => {
    const gas = await createOn('2026-08-01', { name: 'Gas', expected: rs(700), nextDue: '2026-08-05' });
    unwrap(await editBill(gas, { nextDue: '2026-09-10' }));
    expect((await items()).filter((i) => i.startsWith('Gas'))).toEqual(['Gas 2026-08-05 overdue 70000']);
    expect(await promised()).toBe(PROMISED + 70_000);
  });

  test('H2: re-dated inside the month, the month is in Promised once', async () => {
    const gas = await createOn('2026-08-01', { name: 'Gas', expected: rs(700), nextDue: '2026-08-05' });
    unwrap(await editBill(gas, { nextDue: '2026-08-25' }));
    expect((await items()).filter((i) => i.startsWith('Gas'))).toEqual(['Gas 2026-08-25 upcoming 70000']);
    expect(await promised()).toBe(PROMISED + 70_000);
  });

  test('H3: a category bill never takes a payee bill’s payment', async () => {
    const maintenance = await createOn('2025-07-01', {
      name: 'Maintenance',
      expected: rs(22000),
      nextDue: '2025-07-03',
      categoryId: cat('Home & Rent'),
    });
    const rent = Object.fromEntries(
      Object.entries(manifest.billMatches!['Rent']!).map(([month, ref]) => [`${month}-03`, base.transactionIds[ref!]!]),
    );
    expect(await paidBy(billId('Rent'))).toEqual(rent);
    expect(await paidBy(maintenance)).toEqual({});
    expect(dates((await detail(maintenance)).overdue)).toEqual(monthly('2025-07-03', '2026-08-03'));
  });

  test('H4: every surface shows its part of the full resolve', async () => {
    await createOn('2025-07-01', { name: 'Maintenance', expected: rs(22000), nextDue: '2025-07-03', categoryId: cat('Home & Rent') });
    await createOn('2026-08-01', { name: 'Gym', expected: rs(1500), nextDue: '2026-08-12', payeeName: 'Fit Gym' });
    await spend('2026-08-12', rs(1500), { payeeName: 'Fit Gym' });

    const deps = { clock, monthStartDay: 1 };
    const to = '2027-09-20'; // today + 400 days, what the bill screens read
    const full = await readBillState(db, deps, { to });
    const list = await s.commitments.list();
    expect(list).toHaveLength(6);
    for (const { commitment, overdue } of list) {
      const own = full.occurrences.filter((o) => o.commitmentId === commitment.id);
      expect((await readBillState(db, deps, { to, only: [commitment.id] })).occurrences).toEqual(own);
      const d = await detail(commitment.id);
      expect(d.overdue).toEqual(own.filter((o) => o.status === 'overdue'));
      expect(d.upcoming).toEqual(own.filter((o) => o.status === 'upcoming'));
      expect(d.matched).toEqual(own.filter((o) => o.transactionId !== null).reverse());
      expect(overdue).toEqual(d.overdue);
    }
    for (const o of full.occurrences.filter((x) => x.transactionId !== null)) {
      expect(await s.commitments.billFor(o.transactionId!)).toMatchObject({ commitmentId: o.commitmentId, dueDate: o.dueDate });
    }
    expect((await s.plan.plan()).overdue).toEqual(full.occurrences.filter((o) => o.status === 'overdue' || o.status === 'dueNow'));
  });

  test('P5-10: an amount edit keeps the old amount on the unpaid earlier months', async () => {
    unwrap(await editBill(billId('Electricity'), { expected: rs(2600) }));
    const after = await detail(billId('Electricity'));
    expect(after.overdue.map((o) => [o.dueDate, o.expected])).toEqual([
      ['2026-04-10', 210_000],
      ['2026-05-10', 210_000],
    ]);
    expect(after.upcoming[0]).toMatchObject({ dueDate: '2026-09-10', expected: 260_000 });
    expect(await items()).toEqual(BASE_ITEMS);
  });

  test('P5-11: an account an active bill uses cannot be archived, and the refusal names the bill', async () => {
    const cardRefused = await s.accounts.archive(card);
    expect(cardRefused).toMatchObject({ ok: false, error: { rule: 'account_has_active_bills' } });
    expect([billId('Video streaming'), billId('Card payment')]).toContain((cardRefused as { error: { commitmentId: string } }).error.commitmentId);

    const bankRefused = await s.accounts.archive(bank);
    expect(bankRefused).toMatchObject({ ok: false, error: { rule: 'account_has_active_bills' } });
    const usingBank = [billId('Rent'), billId('Electricity'), billId('Card payment')];
    expect(usingBank).toContain((bankRefused as { error: { commitmentId: string } }).error.commitmentId);

    for (const id of usingBank) unwrap(await s.commitments.setActive(id, false));
    // With no active bill the usual rule is next: the money has to be moved first (EX-01).
    expect(unwrap(await s.accounts.archive(bank)).kind).toBe('requiresBalanceMove');
  });

  test('P5-12 and PL5-29: a card payment four days early pays the move bill’s month', async () => {
    const before = await leftToSpend();
    const paid = await moveToCard(TODAY, CARD_OWED);
    expect(await paidBy(billId('Card payment'))).toMatchObject({ '2026-08-20': paid });
    expect(await items()).toEqual(BASE_ITEMS.slice(0, 2));
    // The bill stood at its own ₹13,000; the payment was what the card owed.
    expect(await leftToSpend()).toBe(before! - CARD_OWED + 1_300_000);
  });

  test('P5-12: with no move bill, the same early payment pays the card’s due', async () => {
    unwrap(await s.commitments.setActive(billId('Card payment'), false));
    await moveToCard(TODAY, CARD_OWED);
    expect(await items()).toEqual(BASE_ITEMS.slice(0, 2));
    const line = (await s.plan.panel('leftToSpend')).lines.find((l) => l.ref === 'card');
    expect(line).toMatchObject({ amount: 0, status: 'paid', date: TODAY });
    expect(await leftToSpend()).toBe(AVAILABLE - CARD_OWED - 420_000);
  });

  test('M3: deleting a split that holds a linked part releases the link in the same write, and Undo restores it', async () => {
    const electricity = billId('Electricity');
    const linked = await spend(TODAY, rs(2100), {
      categoryId: cat('Bills & Utilities'),
      payeeName: 'Electricity Board',
      bill: { commitmentId: electricity, dueDate: '2026-04-10' },
    });
    const part = await spend(TODAY, rs(50));
    // Splits have no service yet: the group is made in the table, as P0-13 will store it.
    await db.run('UPDATE transactions SET group_id = ? WHERE id IN (?, ?)', ['split-1', linked, part]);
    const rows = await commitmentRepository(db).stored([electricity]);
    expect(rows.filter((r) => r.transactionId === linked)).toHaveLength(1);

    expect(unwrap(await s.transactions.delete(part, true)).linkedDeleted).toBe(1);
    expect((await commitmentRepository(db).stored([electricity])).filter((r) => r.transactionId === linked)).toEqual([]);
    expect(await items()).toEqual(BASE_ITEMS);
    expect(await runStartupChecks(db, { clock })).toEqual({ ok: true, failures: [] });

    unwrap(await s.undo.apply());
    expect(await commitmentRepository(db).stored([electricity])).toEqual(rows);
  });

  test('no write on read: every service read leaves the database as it was, and a pending Undo still applies', async () => {
    const paid = await spend(TODAY, rs(100), { categoryId: cat('Shopping') });
    const version = () => metaRepository(db).canonicalVersion();
    const changes = async () => (await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
    const before = [await version(), await changes()];

    await s.plan.home();
    await s.plan.plan();
    for (const id of ['promised', 'leftToSpend', 'monthlyLoad', 'setAside'] as const) await s.plan.panel(id);
    for (const { commitment, overdue } of await s.commitments.list()) {
      await s.commitments.detail(commitment.id);
      await s.commitments.editDefaults(commitment.id);
      await s.commitments.linkCandidates(commitment.id, overdue[0]?.dueDate ?? '2026-08-20');
    }
    await s.commitments.billFor(txnId(RENT_AUG));
    await s.limits.overview();
    await s.limits.sheet(cat('Eating Out'));
    await s.reports.home();
    await s.reports.hub();
    await s.reports.limits('this');
    await s.reports.overview('this');
    await s.reports.whereItGoes('this');
    await s.reports.split('this', true);
    await s.reports.category('this', cat('Eating Out'));
    await s.reports.categoryTotals('this');
    await s.reports.monthsWithData();
    await s.accounts.listWithBalances(true);
    await s.categories.list();
    await s.categories.previewMerge(cat('Eating Out'), cat('Shopping'));
    await s.preferences.get();
    await s.transactions.get(paid);
    await s.transactionQuery.getDetail(txnId(RENT_AUG));

    expect([await version(), await changes()]).toEqual(before);
    unwrap(await s.undo.apply());
    expect((await s.transactions.get(paid)).ok).toBe(false);
  });
});

describe('BD-79: edits of an automatically matched payment', () => {
  test('a new amount keeps the match, and Promised does not move', async () => {
    await editTxn(txnId(RENT_AUG), { amount: rs(10_000) });
    expect(await paidBy(billId('Rent'))).toMatchObject({ '2026-08-03': txnId(RENT_AUG) });
    expect((await detail(billId('Rent'))).matched.find((o) => o.dueDate === '2026-08-03')!.manual).toBe(false);
    expect(await promised()).toBe(PROMISED);
    expect(await leftToSpend()).toBe(AVAILABLE + 1_200_000 - PROMISED);
  });

  test('a date moved 12 days past the due date keeps the match', async () => {
    await editTxn(txnId(RENT_AUG), { date: '2026-08-15' });
    expect(await paidBy(billId('Rent'))).toMatchObject({ '2026-08-03': txnId(RENT_AUG) });
    expect(await promised()).toBe(PROMISED);
  });

  test('a new payee releases the match: the month is owed again', async () => {
    await editTxn(txnId(RENT_AUG), { payeeName: 'Someone Else' });
    expect(dates((await detail(billId('Rent'))).overdue)).toEqual(['2026-08-03']);
    expect(await promised()).toBe(PROMISED + 2_200_000);
  });

  test('a payee change after an amount change releases the stored match', async () => {
    await editTxn(txnId(ELEC_AUG), { amount: rs(5000) });
    expect(await paidBy(billId('Electricity'))).toMatchObject({ '2026-08-10': txnId(ELEC_AUG) });
    await editTxn(txnId(ELEC_AUG), { payeeName: 'Someone Else' });
    expect(dates((await detail(billId('Electricity'))).overdue)).toEqual(['2026-04-10', '2026-05-10', '2026-08-10']);
    expect(await promised()).toBe(PROMISED + 210_000);
  });

  test('a category change releases a category bill’s match', async () => {
    const upkeep = await createOn('2026-08-01', { name: 'Upkeep', expected: rs(3000), nextDue: '2026-08-05', categoryId: cat('Home & Rent') });
    const paid = await spend('2026-08-05', rs(3000), { categoryId: cat('Home & Rent') });
    await editTxn(paid, { amount: rs(3100) });
    expect(await paidBy(upkeep)).toEqual({ '2026-08-05': paid });
    await editTxn(paid, { categoryId: cat('Health') });
    expect(await paidBy(upkeep)).toEqual({});
    expect(dates((await detail(upkeep)).overdue)).toEqual(['2026-08-05']);
  });

  test('a category change on a turned-off bill’s payment drops that month from its history, Promised unmoved', async () => {
    const upkeep = await createOn('2026-08-01', { name: 'Upkeep', expected: rs(3000), nextDue: '2026-08-05', categoryId: cat('Home & Rent') });
    const paid = await spend('2026-08-05', rs(3000), { categoryId: cat('Home & Rent') });
    unwrap(await s.commitments.setActive(upkeep, false));
    expect(await paidBy(upkeep)).toEqual({ '2026-08-05': paid });
    const before = await promised();
    await editTxn(paid, { categoryId: cat('Health') });
    expect(await paidBy(upkeep)).toEqual({});
    expect(await promised()).toBe(before);
  });
});

/**
 * The Task 26 review case (plan Deferred; PL5-4 H3: "a category bill never takes another bill's payment"; BD-79: an
 * edit that leaves the row without the bill's key releases automatic matches). The category bill and the payee bill are
 * both ₹1,000 due on 5 August; the payment has no payee, so the category bill takes it. Then its payee becomes the one
 * the payee bill names.
 */
describe('H3 after an edit: a category bill’s payment gets a payee that another bill names', () => {
  async function arrange() {
    const parking = await createOn('2026-08-01', { name: 'Parking', expected: rs(1000), nextDue: '2026-08-05', payeeName: 'Parking Co' });
    const upkeep = await createOn('2026-08-01', { name: 'Upkeep', expected: rs(1000), nextDue: '2026-08-05', categoryId: cat('Home & Rent') });
    const paid = await spend('2026-08-05', rs(1000), { categoryId: cat('Home & Rent') });
    expect(await paidBy(upkeep)).toEqual({ '2026-08-05': paid });
    return { parking, upkeep, paid };
  }
  async function expectParkingPaid({ parking, upkeep, paid }: Awaited<ReturnType<typeof arrange>>) {
    expect({ parking: await paidBy(parking), upkeep: await paidBy(upkeep) }).toEqual({
      parking: { '2026-08-05': paid },
      upkeep: {},
    });
  }

  test('payee edit of a derived match: the payee bill takes it', async () => {
    const world = await arrange();
    await editTxn(world.paid, { payeeName: 'Parking Co' });
    await expectParkingPaid(world);
  });

  test('payee edit of a match already stored by an amount edit: it is released to the payee bill', async () => {
    const world = await arrange();
    await editTxn(world.paid, { amount: rs(1100) });
    await editTxn(world.paid, { payeeName: 'Parking Co' });
    await expectParkingPaid(world);
  });

  test('payee and amount edited in one save: nothing pins it to the category bill', async () => {
    const world = await arrange();
    await editTxn(world.paid, { amount: rs(1100), payeeName: 'Parking Co' });
    await expectParkingPaid(world);
  });
});

/** The Task 14 review gaps (plan Deferred). Each case builds its own small database. */
describe('month start day, card windows and account flags', () => {
  let small: SqlDatabase;
  let t: AppServices;
  let time: ReturnType<typeof testClock>;
  let main: AccountId;

  beforeEach(async () => {
    small = openNodeSqliteDatabase(':memory:');
    time = testClock(at('2026-12-01'));
    t = unwrap(await createServices({ db: small, clock: time, newId: seededIdGenerator('t31:small') }));
    main = unwrap(await t.accounts.create({ name: 'Main', subtype: 'bank', openingBalance: rs(50_000) }));
  });
  afterEach(async () => {
    await small.close();
  });

  const addCard = async (owed: number, dueDay: number) =>
    unwrap(await t.accounts.create({ name: 'Visa', subtype: 'card', openingBalance: rs(owed), dueDay }));

  test('month start day 25: a card due 2 January, paid on 29 December, is not promised', async () => {
    const visa = await addCard(8000, 2);
    // A bill out of this period keeps Promised known once the card owes nothing (PL5-16).
    const categoryId = (await t.categories.list()).find((c) => c.name === 'Other')!.id;
    unwrap(await t.commitments.create({ name: 'Later', kind: 'out', categoryId, expected: rs(100), cadence: 'annual', nextDue: '2027-06-01' }));
    // No setter exists for the month start day yet (G-60).
    await small.run('UPDATE preferences SET month_start_day = ?', [25]);
    time.set(at('2026-12-30'));
    const home = await t.plan.home();
    expect(home.period).toEqual({ start: '2026-12-25', end: '2027-01-24' });
    expect(home.promised.value).toBe(800_000);
    expect((await t.plan.plan()).promisedItems).toEqual([{ kind: 'card', accountId: visa, dueDate: '2027-01-02', amount: 800_000 }]);

    unwrap(await t.transactions.record({ chip: 'Moved', amount: rs(8000), date: '2026-12-29', accountId: main, destinationAccountId: visa }));
    expect((await t.plan.home()).promised.value).toBe(0);
    expect((await t.plan.panel('leftToSpend')).lines.find((l) => l.ref === 'card')).toMatchObject({
      amount: 0,
      status: 'paid',
      date: '2026-12-29',
    });
    expect((await t.plan.home()).leftToSpend.value).toBe(4_200_000);
  });

  test('a private account counts in available; an archived card has no due', async () => {
    unwrap(await t.accounts.create({ name: 'Hidden', subtype: 'bank', openingBalance: rs(7000), isPrivate: true }));
    const old = await addCard(0, 10);
    expect(unwrap(await t.accounts.archive(old)).kind).toBe('archived');
    const home = await t.plan.home();
    expect(home.summary.available).toBe(5_700_000);
    expect(home.leftToSpend.value).toBe(5_700_000);
    expect((await t.plan.panel('leftToSpend')).lines.filter((l) => l.ref === 'card')).toEqual([]);
  });

  test('a move bill to a card that owes nothing is settled from end to end', async () => {
    const visa = await addCard(0, 20);
    const payment = unwrap(
      await t.commitments.create({ name: 'Card bill', kind: 'move', toAccountId: visa, accountId: main, expected: rs(5000), cadence: 'monthly', nextDue: '2026-12-25' }),
    );
    const d = (await t.commitments.detail(payment))!;
    expect(d.current).toMatchObject({ dueDate: '2026-12-25', status: 'matched', transactionId: null });
    expect(d.matched).toEqual([]);
    expect((await t.plan.home()).promised.value).toBe(0);
    expect((await t.plan.panel('leftToSpend')).lines.map((l) => l.ref)).toEqual(['available', 'bills', 'buffer', 'left']);

    const paid = unwrap(
      await t.transactions.record({ chip: 'Moved', amount: rs(5000), date: '2026-12-01', accountId: main, destinationAccountId: visa, bill: { commitmentId: payment, dueDate: '2026-12-25' } }),
    );
    expect(await t.commitments.billFor(paid)).toBeNull();
    expect(await commitmentRepository(small).stored([payment])).toEqual([]);
  });
});
