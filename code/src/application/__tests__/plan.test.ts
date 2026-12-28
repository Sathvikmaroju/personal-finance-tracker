/** @jest-environment node */
/// <reference types="node" />
/**
 * PlanService (Phase 5 Task 14; M-12, M-13, D-20, FX-07, FX-28, PL5-8, PL5-14, PL5-31, P0-11, T-49, T-92, M8).
 * Every expected figure is a literal. Accounts and payments go through the services, bills straight into the
 * repository (CommitmentService is another task). "Today" is 2026-08-16; the month start day is 1.
 *
 * The base month: bank 50,000 (72,000 less the rent paid on the 5th), a card owing 8,000 due on the 20th, rent 22,000
 * due on the 5th, internet 1,000 paid by card and due on the 25th, a SIP move of 5,000 due on the 10th and unpaid,
 * and a buffer of 2,000.
 */
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { createWriter } from '../../data/writer';
import { SYSTEM_IDS, type AccountId, type CategoryId, type CommitmentId } from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { Commitment } from '../../domain/planning';
import type { ExplanationPanel } from '../../domain/reports';
import type { Result } from '../../domain/result';
import type { SqlExecutor, SqlValue } from '../../data/sqlite/sqlDatabase';
import { testClock } from '../../testfixtures/clock';
import { countingExecutor } from '../../testfixtures/countingExecutor';
import { seededIdGenerator } from '../../testfixtures/ids';
import { createAccountService } from '../accountService';
import { createServices, type AppServices } from '../createServices';
import { panelFromReport } from '../planPanels';
import { createPlanService } from '../planService';

const TODAY = '2026-08-16T12:00:00+05:30';
const CREATED = '2026-08-01T09:00:00+05:30';
const AUG = { start: '2026-08-01', end: '2026-08-31' };
const PANELS = ['promised', 'leftToSpend', 'monthlyLoad', 'setAside'] as const;

const unwrap = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
};
/** Whole rupees as paise. */
const rs = (rupees: number): Money => paise(rupees * 100);
const idFor = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as CommitmentId;

const RENT = idFor(1);
const NET = idFor(2);
const SIP = idFor(3);

let db: SqlDatabase;
let clock: ReturnType<typeof testClock>;
let s: AppServices;
let bank: AccountId;
let card: AccountId;
let categories: { id: CategoryId; name: string }[];
const cat = (name: string): CategoryId => categories.find((c) => c.name === name)!.id;

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  clock = testClock(CREATED);
  s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('plan-tests') }));
  categories = await s.categories.list({ kind: 'out' });
});
afterEach(async () => {
  await db.close();
});

const bill = (id: CommitmentId, over: Partial<Commitment> & Pick<Commitment, 'name'>): Commitment => ({
  id,
  kind: 'out',
  payeeId: null,
  categoryId: cat('Other'),
  accountId: bank,
  toAccountId: null,
  expected: rs(1000),
  cadence: 'monthly',
  anchor: '2026-08-25',
  isActive: true,
  createdAt: CREATED,
  updatedAt: CREATED,
  ...over,
});
const insert = (b: Commitment) => commitmentRepository(db).insert(b);

const spend = async (date: string, amount: Money, category: string, accountId: AccountId = bank) =>
  unwrap(await s.transactions.record({ chip: 'Spent', amount, date, accountId, categoryId: cat(category) }));
const move = async (date: string, amount: Money, to: AccountId) =>
  unwrap(await s.transactions.record({ chip: 'Moved', amount, date, accountId: bank, destinationAccountId: to }));

/** Bank and card only, with `today` as the clock. */
async function accounts(dueDay = 20, today = TODAY) {
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rs(72000) }));
  card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: rs(8000), dueDay }));
  clock.set(today);
}

async function baseMonth() {
  await accounts();
  clock.set('2026-08-05T12:00:00+05:30');
  await spend('2026-08-05', rs(22000), 'Home & Rent');
  clock.set(TODAY);
  await insert(bill(RENT, { name: 'Rent', categoryId: cat('Home & Rent'), expected: rs(22000), anchor: '2026-08-05' }));
  await insert(bill(NET, { name: 'Internet', categoryId: cat('Bills & Utilities'), accountId: card }));
  await insert(
    bill(SIP, { name: 'SIP', kind: 'move', categoryId: null, toAccountId: SYSTEM_IDS.outside, expected: rs(5000), anchor: '2026-08-10' }),
  );
  unwrap(await s.preferences.setBuffer(rs(2000)));
}

const amounts = (panel: ExplanationPanel) => panel.lines.map((l) => l.amount!);
const total = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
/** available − every line of money going out − buffer = left, on the Left to spend panel. */
function expectSheetToAdd(panel: ExplanationPanel) {
  const of = (ref: string) => total(panel.lines.filter((l) => l.ref === ref).map((l) => l.amount!));
  expect(of('available') - of('bills') - of('bill') - of('move') - of('card') - of('buffer')).toBe(of('left'));
}

describe('the base month', () => {
  beforeEach(baseMonth);

  test('home: Promised 13,000 and Left to spend 35,000, both estimates (M-12, M-13, D-20, T-49)', async () => {
    const home = await s.plan.home();
    expect(home.period).toEqual(AUG);
    expect(home.promised).toEqual({
      value: rs(13000),
      basis: 'money',
      period: AUG,
      isEstimate: true,
      dataState: { kind: 'ok' },
      drillQuery: null,
      explain: 'promised',
    });
    expect(home.leftToSpend).toEqual({
      value: rs(35000),
      basis: 'money',
      period: AUG,
      isEstimate: true,
      dataState: { kind: 'ok' },
      drillQuery: null,
      explain: 'leftToSpend',
    });
    expect(home.buffer).toBe(rs(2000));
    expect(home.billsKnown).toBe(true);
    expect(home.summary).toEqual(await s.accounts.summary());
    expect(home.summary.available).toBe(rs(50000));
  });

  test('plan: the items sum to Promised; the card-paid internet is not in the due of the 20th', async () => {
    const plan = await s.plan.plan();
    expect(plan.promisedItems).toEqual([
      { kind: 'move', commitmentId: SIP, dueDate: '2026-08-10', status: 'overdue', amount: rs(5000) },
      { kind: 'card', accountId: card, dueDate: '2026-08-20', amount: rs(8000) },
    ]);
    expect(total(plan.promisedItems.map((i) => i.amount))).toBe(plan.promised.value);
    expect(plan.leftToSpend).toEqual((await s.plan.home()).leftToSpend);
    expect(plan.overdue.map((o) => [o.commitmentId, o.dueDate, o.status])).toEqual([[SIP, '2026-08-10', 'overdue']]);
    expect(plan.bills).toEqual({
      active: 3,
      monthlyLoad: rs(28000),
      next: { commitmentId: NET, name: 'Internet', dueDate: '2026-08-25' },
      overdueCount: 1,
    });
    expect(plan.setAside).toEqual({ total: 0, items: [] });
    expect([...plan.names].sort()).toEqual(
      [
        [card, 'Card'],
        [NET, 'Internet'],
        [RENT, 'Rent'],
        [SIP, 'SIP'],
      ].sort(),
    );
  });

  test('the Left to spend and Promised panels sum exactly (PL5-14)', async () => {
    const sheet = await s.plan.panel('leftToSpend');
    expect(sheet).toEqual({
      id: 'leftToSpend',
      period: AUG,
      dataState: { kind: 'ok' },
      lines: [
        { key: 'available', ref: 'available', amount: rs(50000), drillQuery: null },
        { key: 'bills', ref: 'bills', amount: 0, count: 0, drillQuery: null },
        { key: `${SIP}|2026-08-10`, commitmentId: SIP, ref: 'move', amount: rs(5000), date: '2026-08-10', status: 'overdue', drillQuery: null },
        { key: card, ref: 'card', amount: rs(8000), date: '2026-08-20', status: 'due', drillQuery: null },
        { key: 'buffer', ref: 'buffer', amount: rs(2000), drillQuery: null },
        { key: 'left', ref: 'left', amount: rs(35000), drillQuery: null },
      ],
    });
    expectSheetToAdd(sheet);

    const promised = await s.plan.panel('promised');
    expect(promised).toEqual({
      id: 'promised',
      period: AUG,
      dataState: { kind: 'ok' },
      lines: [
        { key: `${SIP}|2026-08-10`, commitmentId: SIP, ref: 'move', amount: rs(5000), date: '2026-08-10', status: 'overdue', drillQuery: null },
        { key: card, ref: 'card', amount: rs(8000), date: '2026-08-20', status: 'due', drillQuery: null },
      ],
    });
    expect(total(amounts(promised))).toBe(rs(13000));
  });

  test('a plain bill still to come is counted in the "bills" line, with its number and oldest date', async () => {
    await insert(bill(idFor(4), { name: 'Maid', expected: rs(1500), anchor: '2026-08-28' }));
    await insert(bill(idFor(5), { name: 'Milk', categoryId: cat('Health'), expected: rs(600), anchor: '2026-08-18' }));
    const sheet = await s.plan.panel('leftToSpend');
    expect(sheet.lines[1]).toEqual({ key: 'bills', ref: 'bills', amount: rs(2100), count: 2, date: '2026-08-18', drillQuery: null });
    expectSheetToAdd(sheet);
    const promised = await s.plan.panel('promised');
    expect(promised.lines.slice(0, 2).map((l) => [l.ref, l.status])).toEqual([
      ['move', 'overdue'],
      ['bill', 'due'],
    ]);
    expect(total(amounts(promised))).toBe((await s.plan.home()).promised.value);
  });

  test('P0-11: recording the SIP for its bill takes it out of Promised and leaves Left to spend as it was', async () => {
    const before = await s.plan.home();
    unwrap(
      await s.transactions.record({
        chip: 'Moved',
        amount: rs(5000),
        date: '2026-08-16',
        accountId: bank,
        destinationAccountId: SYSTEM_IDS.outside,
        bill: { commitmentId: SIP, dueDate: '2026-08-10' },
      }),
    );
    const after = await s.plan.plan();
    expect(after.promised.value).toBe(rs(8000));
    expect(after.leftToSpend.value).toBe(before.leftToSpend.value);
    expect(after.summary.available).toBe(rs(45000));
    expect(after.overdue).toEqual([]);
    const sheet = await s.plan.panel('leftToSpend');
    expect(sheet.lines[2]).toEqual({
      key: `${SIP}|2026-08-10`,
      commitmentId: SIP,
      ref: 'move',
      amount: 0,
      date: '2026-08-16',
      status: 'paid',
      drillQuery: null,
    });
    expectSheetToAdd(sheet);
  });

  test('a card payment in the window settles the due: the rest of the balance is not promised (P1-12a)', async () => {
    await move('2026-08-16', rs(7000), card);
    const home = await s.plan.home();
    expect(home.promised.value).toBe(rs(5000));
    expect(home.leftToSpend.value).toBe(rs(36000)); // 43,000 - 5,000 - 2,000
    const sheet = await s.plan.panel('leftToSpend');
    expect(sheet.lines[3]).toEqual({ key: card, ref: 'card', amount: 0, date: '2026-08-16', status: 'paid', drillQuery: null });
    expectSheetToAdd(sheet);
  });

  /** Paid by the card on the 25th, first due in July and never recorded: the August due of the card holds July's. */
  const cloud = (expected = rs(500)) =>
    bill(idFor(12), {
      name: 'Cloud',
      categoryId: cat('Health'),
      accountId: card,
      expected,
      anchor: '2026-07-25',
      createdAt: '2026-06-01T09:00:00+05:30',
    });

  test('BD-76: an unrecorded card-paid date after the previous card due is in this one, once', async () => {
    await insert(cloud());
    const home = await s.plan.home();
    expect(home.promised.value).toBe(rs(13500));
    expect(home.leftToSpend.value).toBe(rs(34500)); // 50,000 - 13,500 - 2,000
    const promised = await s.plan.panel('promised');
    expect(promised.lines.map((l) => [l.key, l.ref, l.amount])).toEqual([
      [`${SIP}|2026-08-10`, 'move', rs(5000)],
      [card, 'card', rs(8500)],
    ]);
    expectSheetToAdd(await s.plan.panel('leftToSpend'));

    // The statement is paid: nothing of it is promised again, though July's date stays open.
    await move('2026-08-16', rs(8000), card);
    expect((await s.plan.home()).promised.value).toBe(rs(5000));
    const paid = await s.plan.panel('leftToSpend');
    expect(paid.lines.find((l) => l.ref === 'card')).toMatchObject({ amount: 0, status: 'paid' });
    expectSheetToAdd(paid);
  });

  const cardPayment = () =>
    bill(idFor(6), { name: 'Card payment', kind: 'move', categoryId: null, toAccountId: card, expected: rs(8000), anchor: '2026-08-20' });

  test('BD-76: a move bill to the card holds its card-paid dates; they are never added on top', async () => {
    await insert(cloud());
    await insert(cardPayment());
    const home = await s.plan.home();
    expect(home.promised.value).toBe(rs(13000));
    expect(home.leftToSpend.value).toBe(rs(35000));
    for (const id of ['promised', 'leftToSpend'] as const) {
      const panel = await s.plan.panel(id);
      expect(panel.lines.filter((l) => l.commitmentId === idFor(12))).toEqual([]);
    }
    expectSheetToAdd(await s.plan.panel('leftToSpend'));
  });

  test('PL5-29, BD-76: the move bill’s card test counts the dates after the previous due date', async () => {
    await insert(cloud(rs(4000)));
    await insert(cardPayment());
    // 8,000 owed and July's 4,000: 12,000 pays it, which is outside the band of 8,000 alone.
    await move('2026-08-16', rs(12000), card);
    expect((await s.plan.home()).promised.value).toBe(rs(5000));
  });

  test('BD-76: a card with no due day: each card-paid date up to today is its own item and sheet line', async () => {
    await db.run('UPDATE accounts SET due_day = NULL WHERE id = ?', [card]);
    await insert(cloud());
    clock.set('2026-08-26T12:00:00+05:30');
    const home = await s.plan.home();
    // The SIP, Cloud of July and August, and August's internet.
    expect(home.promised.value).toBe(rs(7000));
    expect(home.leftToSpend.value).toBe(rs(41000));
    const line = (id: CommitmentId, dueDate: string, amount: Money) => ({
      key: `${id}|${dueDate}`,
      commitmentId: id,
      ref: 'bill',
      amount,
      date: dueDate,
      status: 'overdue',
      drillQuery: null,
    });
    const lines = [line(idFor(12), '2026-07-25', rs(500)), line(NET, '2026-08-25', rs(1000)), line(idFor(12), '2026-08-25', rs(500))];
    const own = (panel: ExplanationPanel) => panel.lines.filter((l) => l.ref === 'bill');
    expect(own(await s.plan.panel('promised'))).toEqual(lines);
    const sheet = await s.plan.panel('leftToSpend');
    expect(own(sheet)).toEqual(lines);
    expect(sheet.lines[1]).toEqual({ key: 'bills', ref: 'bills', amount: 0, count: 0, drillQuery: null });
    expectSheetToAdd(sheet);

    unwrap(await s.commitments.skip(idFor(12), '2026-07-25'));
    expect((await s.plan.home()).promised.value).toBe(rs(6500));
  });

  test('a move bill to the card is its due: never counted twice (PL5-6); off, the card has its own due again', async () => {
    const pay = bill(idFor(6), { name: 'Card payment', kind: 'move', categoryId: null, toAccountId: card, expected: rs(8000) });
    await insert(pay);
    const plan = await s.plan.plan();
    expect(plan.promisedItems.map((i) => [i.kind, i.amount])).toEqual([
      ['move', rs(5000)],
      ['move', rs(8000)],
    ]);
    expect(plan.promised.value).toBe(rs(13000));
    expect(plan.names.get(card)).toBe('Card');

    await commitmentRepository(db).update(pay, { ...pay, isActive: false });
    const off = await s.plan.plan();
    expect(off.promisedItems.map((i) => i.kind)).toEqual(['move', 'card']);
    expect(off.promised.value).toBe(rs(13000));
  });

  test('due now: in the overdue list, not counted as overdue, and never "next" once its date has passed', async () => {
    await insert(bill(idFor(7), { name: 'Gym', anchor: '2026-08-12', createdAt: TODAY }));
    const plan = await s.plan.plan();
    expect(plan.overdue.map((o) => [o.commitmentId, o.status])).toEqual([
      [SIP, 'overdue'],
      [idFor(7), 'dueNow'],
    ]);
    expect(plan.bills.overdueCount).toBe(1);
    expect(plan.bills.next!.commitmentId).toBe(NET);
  });

  test('two overdue months of one bill are one overdue bill', async () => {
    await insert(bill(idFor(8), { name: 'Cook', anchor: '2026-07-01', createdAt: '2026-06-01T09:00:00+05:30' }));
    const plan = await s.plan.plan();
    expect(plan.overdue.filter((o) => o.commitmentId === idFor(8))).toHaveLength(2);
    expect(plan.bills.overdueCount).toBe(2); // the SIP and the cook
  });

  test('two open dates of one bill are two lines with their own keys, each naming the bill', async () => {
    const COOK = idFor(8);
    const CHIT = idFor(9);
    const old = { anchor: '2026-07-01', createdAt: '2026-06-01T09:00:00+05:30' };
    await insert(bill(COOK, { name: 'Cook', ...old }));
    await insert(bill(CHIT, { name: 'Chit', kind: 'move', categoryId: null, toAccountId: SYSTEM_IDS.outside, expected: rs(700), ...old }));
    const names = (await s.plan.plan()).names;

    for (const id of ['promised', 'leftToSpend'] as const) {
      const { lines } = await s.plan.panel(id);
      expect(new Set(lines.map((l) => l.key)).size).toBe(lines.length);
      const moves = lines.filter((l) => l.commitmentId === CHIT);
      expect(moves.map((l) => [l.key, names.get(l.commitmentId!)])).toEqual([
        [`${CHIT}|2026-07-01`, 'Chit'],
        [`${CHIT}|2026-08-01`, 'Chit'],
      ]);
    }
    const promised = await s.plan.panel('promised');
    expect(promised.lines.filter((l) => l.commitmentId === COOK).map((l) => l.key)).toEqual([`${COOK}|2026-07-01`, `${COOK}|2026-08-01`]);
  });

  test('set aside and monthly load: per bill, and the panels sum to their figures (P5-8, PL5-8, PL5-31)', async () => {
    const INSURANCE = idFor(10);
    const DOMAIN = idFor(11);
    await insert(bill(INSURANCE, { name: 'Insurance', categoryId: cat('Health'), cadence: 'quarterly', anchor: '2026-10-05' }));
    // Paid early: the next date (2027-08-20) is more than 12 months away and still has to be found.
    await insert(bill(DOMAIN, { name: 'Domain', categoryId: cat('Shopping'), cadence: 'annual', expected: rs(12000), anchor: '2026-08-20' }));
    await spend('2026-08-15', rs(12000), 'Shopping');

    const plan = await s.plan.plan();
    expect(plan.setAside).toEqual({
      total: rs(1500),
      items: [
        { commitmentId: DOMAIN, name: 'Domain', amount: rs(12000), dueDate: '2027-08-20', months: 12, perMonth: rs(1000) },
        { commitmentId: INSURANCE, name: 'Insurance', amount: rs(1000), dueDate: '2026-10-05', months: 2, perMonth: rs(500) },
      ],
    });
    // 28,000 + 1,000 a year / 12 months + 1,000 a quarter / 3 months, each term to the paise.
    expect(plan.bills.monthlyLoad).toBe(2800000 + 100000 + 33333);

    const aside = await s.plan.panel('setAside');
    expect(aside.lines).toEqual([
      { key: DOMAIN, commitmentId: DOMAIN, ref: 'bill', amount: rs(1000), date: '2027-08-20', drillQuery: null },
      { key: INSURANCE, commitmentId: INSURANCE, ref: 'bill', amount: rs(500), date: '2026-10-05', drillQuery: null },
    ]);
    expect(total(amounts(aside))).toBe(plan.setAside.total);

    const load = await s.plan.panel('monthlyLoad');
    expect(load.lines.map((l) => [l.key, l.ref, l.amount])).toEqual([
      [DOMAIN, 'bill', 100000],
      [INSURANCE, 'bill', 33333],
      [NET, 'bill', rs(1000)],
      [RENT, 'bill', rs(22000)],
      [SIP, 'move', rs(5000)],
    ]);
    expect(total(amounts(load))).toBe(plan.bills.monthlyLoad);
  });

  test('a panel built from the Plan screen report is the service panel, line for line', async () => {
    await insert(bill(idFor(10), { name: 'Insurance', categoryId: cat('Health'), cadence: 'quarterly', anchor: '2026-10-05' }));
    await insert(bill(idFor(11), { name: 'Old gym', categoryId: cat('Health'), isActive: false }));
    const report = await s.plan.plan({ billSummaries: true });
    const shown = { promised: report.promised.value, monthlyLoad: report.bills.monthlyLoad, setAside: report.setAside.total };
    for (const id of ['promised', 'monthlyLoad', 'setAside'] as const) {
      const panel = panelFromReport(id, report);
      expect(panel).toEqual(await s.plan.panel(id));
      expect(total(amounts(panel))).toBe(shown[id]);
    }
  });

  test('the Plan screen report has every bill as commitments.list() gives it', async () => {
    unwrap(
      await s.commitments.create({ name: 'Power', kind: 'out', categoryId: cat('Bills & Utilities'), payeeName: 'Power Board', expected: rs(900), cadence: 'monthly', nextDue: '2026-08-20' }),
    );
    const report = await s.plan.plan({ billSummaries: true });
    expect(report.billSummaries).toEqual(await s.commitments.list());
    expect(report.billSummaries.map((b) => b.payeeName)).toContain('Power Board');
    // Without the option the report is the same, with no summaries.
    const { billSummaries, ...rest } = report;
    expect(await s.plan.plan()).toEqual(rest);
  });

  test('only monthly bills: the set-aside panel is a known ₹0 with no lines, not "noBills"', async () => {
    expect(await s.plan.panel('setAside')).toEqual({ id: 'setAside', period: AUG, dataState: { kind: 'ok' }, lines: [] });
  });

  test('limits: one row function for the plan, the limits report and the limits list', async () => {
    await spend('2026-08-10', rs(1500), 'Shopping');
    unwrap(await s.limits.set(cat('Shopping'), rs(1000)));
    unwrap(await s.limits.set(cat('Food & Groceries'), rs(6000)));
    const plan = await s.plan.plan();
    expect(plan.limits).toHaveLength(2);
    expect(plan.limits).toEqual((await s.reports.limits('this')).rows);
    expect(plan.limits).toEqual((await s.limits.overview()).rows);
    expect(plan.limitsOver).toBe(1);
  });

  test('M8: home() issues no spending_limits statement', async () => {
    unwrap(await s.limits.set(cat('Shopping'), rs(1000)));
    const counted = countingExecutor(db);
    const plan = createPlanService({
      db: counted.executor,
      clock,
      accounts: createAccountService({
        db: counted.executor,
        clock,
        newId: seededIdGenerator('plan-count'),
        writer: createWriter(counted.executor, { clock }),
      }),
    });
    await plan.home();
    expect(counted.reads.length).toBeGreaterThan(0);
    expect(counted.reads.filter((r) => r.sql.includes('spending_limits'))).toEqual([]);
    await plan.plan();
    expect(counted.reads.filter((r) => r.sql.includes('spending_limits'))).toHaveLength(1);
  });

  test('T28b: with a move-to-card bill, home() reads the balance inputs once', async () => {
    const CARD_BILL = idFor(4);
    await insert(bill(CARD_BILL, { name: 'Card bill', kind: 'move', categoryId: null, toAccountId: card, expected: rs(8000), anchor: '2026-08-18' }));
    // Matched by the card test only if the card is known to owe ₹8,000.
    await move('2026-08-15', rs(8000), card);
    const counted = countingExecutor(db);
    const plan = createPlanService({
      db: counted.executor,
      clock,
      accounts: createAccountService({
        db: counted.executor,
        clock,
        newId: seededIdGenerator('plan-count'),
        writer: createWriter(counted.executor, { clock }),
      }),
    });
    await plan.home();
    expect(counted.reads.filter((r) => r.sql.startsWith('SELECT amount_paise'))).toHaveLength(1);
    const promised = await plan.panel('promised');
    expect(promised.lines.filter((l) => l.commitmentId === CARD_BILL)).toEqual([]);
  });

  test('T28b: two writes during the bill read are caught by the outer retry, never thrown', async () => {
    let writes = 0;
    const moving: SqlExecutor = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) => db.run(sql, params),
      get: <R,>(sql: string, params?: readonly SqlValue[]) => db.get<R>(sql, params),
      async all<R>(sql: string, params?: readonly SqlValue[]) {
        const rows = await db.all<R>(sql, params);
        if (/FROM commitments\b/.test(sql) && writes < 2) {
          writes += 1;
          await metaRepository(db).bumpCanonicalVersion();
        }
        return rows;
      },
    };
    const plan = createPlanService({ db: moving, clock, accounts: s.accounts });
    expect(await plan.home()).toEqual(await s.plan.home());
    expect(writes).toBe(2);
  });

  test('no read writes (PL5-1)', async () => {
    unwrap(await s.limits.set(cat('Shopping'), rs(1000)));
    const changes = async () => (await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
    const version = await metaRepository(db).canonicalVersion();
    const changed = await changes();
    await s.plan.home();
    await s.plan.plan();
    for (const id of PANELS) await s.plan.panel(id);
    await s.reports.limits('this');
    await s.reports.hub();
    await s.reports.category('this', cat('Shopping'));
    expect(await metaRepository(db).canonicalVersion()).toBe(version);
    expect(await changes()).toBe(changed);
  });

  test('a write during the read makes it read again', async () => {
    let calls = 0;
    const plan = createPlanService({
      db,
      clock,
      accounts: {
        summary: s.accounts.summary,
        async listWithBalances(includeArchived) {
          const listed = await s.accounts.listWithBalances(includeArchived);
          calls += 1;
          if (calls === 1) await spend('2026-08-16', rs(100), 'Other');
          return listed;
        },
      },
    });
    expect((await plan.home()).leftToSpend.value).toBe(rs(34900));
    expect(calls).toBe(2);
  });
});

test('a card due early in the month is paid from the month before (D - 5 across the border)', async () => {
  clock.set('2026-07-01T09:00:00+05:30');
  await accounts(2);
  clock.set('2026-07-30T12:00:00+05:30');
  await move('2026-07-30', rs(7000), card);
  clock.set(TODAY);
  const sheet = await s.plan.panel('leftToSpend');
  expect(sheet.lines.find((l) => l.ref === 'card')).toEqual({
    key: card,
    ref: 'card',
    amount: 0,
    date: '2026-07-30',
    status: 'paid',
    drillQuery: null,
  });
  expect((await s.plan.home()).promised.value).toBe(0);
});

describe('too little data', () => {
  test('no accounts: Left to spend is noAccounts, Promised is noBills (FX-28)', async () => {
    clock.set(TODAY);
    const home = await s.plan.home();
    expect(home.leftToSpend).toMatchObject({ value: null, dataState: { kind: 'insufficient', reason: 'noAccounts' } });
    expect(home.promised).toMatchObject({ value: null, dataState: { kind: 'insufficient', reason: 'noBills' } });
    expect(home.billsKnown).toBe(false);
    for (const id of PANELS) {
      const panel = await s.plan.panel(id);
      expect(panel.dataState.kind).toBe('insufficient');
      expect(panel.lines).toEqual([]);
    }
    expect((await s.plan.panel('leftToSpend')).dataState).toEqual({ kind: 'insufficient', reason: 'noAccounts' });
  });

  test('no bills and no card owing: noBills, and Left to spend is Money available less the buffer (PL5-16)', async () => {
    bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rs(10000) }));
    unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: rs(0), dueDay: 20 }));
    clock.set(TODAY);
    unwrap(await s.preferences.setBuffer(rs(2000)));
    const home = await s.plan.home();
    expect(home.promised).toMatchObject({ value: null, dataState: { kind: 'insufficient', reason: 'noBills' } });
    expect(home.leftToSpend.value).toBe(rs(8000));
    expect(home.billsKnown).toBe(false);
    const sheet = await s.plan.panel('leftToSpend');
    expect(sheet.lines.map((l) => [l.ref, l.amount])).toEqual([
      ['available', rs(10000)],
      ['buffer', rs(2000)],
      ['left', rs(8000)],
    ]);
  });

  test('a card owing and no bills: Promised is known', async () => {
    await accounts();
    const home = await s.plan.home();
    expect(home.billsKnown).toBe(true);
    expect(home.promised.value).toBe(rs(8000));
    expect(home.leftToSpend.value).toBe(rs(64000));
  });

  test('every bill paid: Promised is 0, still known', async () => {
    bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rs(30000) }));
    clock.set(TODAY);
    await insert(bill(RENT, { name: 'Rent', categoryId: cat('Home & Rent'), expected: rs(22000), anchor: '2026-08-05' }));
    await spend('2026-08-05', rs(22000), 'Home & Rent');
    const home = await s.plan.home();
    expect(home.promised).toMatchObject({ value: 0, dataState: { kind: 'ok' } });
    expect(home.leftToSpend.value).toBe(rs(8000));
    expect(home.billsKnown).toBe(true);
  });
});
