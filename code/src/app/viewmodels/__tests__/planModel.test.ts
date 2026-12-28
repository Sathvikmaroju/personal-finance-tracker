import type { CommitmentSummary } from '../../../application/commitmentService';
import type { PlanReport } from '../../../application/planService';
import { SYSTEM_IDS, type Account, type Category, type CommitmentId } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import type { Commitment, LimitRow, OccurrenceView } from '../../../domain/planning';
import { insufficientMetric, okMetric } from '../../../domain/reports';
import { MASKED_LABEL } from '../../format/money';
import { buildPlanModel, type PlanInput } from '../planModel';

/** Plan hub view model (Task 19; Phase 5 UI brief §5.3). */

const TODAY = '2026-08-16';
const PERIOD = { start: '2026-08-01', end: '2026-08-31' };
const rs = (n: number) => paise(n * 100);
const id = (s: string) => s as CommitmentId;

const account = (over: Partial<Account> & Pick<Account, 'id' | 'name'>): Account =>
  ({
    class: 'asset',
    subtype: 'bank',
    dueDay: null,
    isArchived: false,
    isPrivate: false,
    ...over,
  }) as Account;
const BANK = account({ id: 'bank' as Account['id'], name: 'Bank' });
const CARD = account({ id: 'card' as Account['id'], name: 'Travel card', class: 'owed', subtype: 'card', dueDay: 5 });

const commitment = (over: Partial<Commitment> & Pick<Commitment, 'id' | 'name'>): Commitment => ({
  kind: 'out',
  payeeId: 'p1' as Commitment['payeeId'],
  categoryId: 'c1' as Commitment['categoryId'],
  accountId: BANK.id,
  toAccountId: null,
  expected: rs(2100),
  cadence: 'monthly',
  anchor: '2026-08-10',
  isActive: true,
  createdAt: '2026-01-01T09:00:00+05:30',
  updatedAt: '2026-01-01T09:00:00+05:30',
  ...over,
});
const summaryOf = (c: Commitment, payeeName: string | null = 'Electricity Board'): CommitmentSummary => ({
  commitment: c,
  current: null,
  next: null,
  overdue: [],
  setAside: null,
  payeeName,
});

const occurrence = (over: Partial<OccurrenceView> & Pick<OccurrenceView, 'commitmentId' | 'dueDate'>): OccurrenceView => ({
  expected: rs(2100),
  status: 'overdue',
  transactionId: null,
  paidAmount: null,
  paidOn: null,
  stored: false,
  manual: false,
  cardPaid: false,
  ...over,
});

const limitRow = (over: Partial<LimitRow>): LimitRow => ({
  limitId: 'l1' as LimitRow['limitId'],
  categoryId: 'c1' as LimitRow['categoryId'],
  limit: rs(5000),
  spent: rs(3000),
  remaining: rs(2000),
  over: false,
  pace: 'on',
  percent: 60,
  fill: 0.6,
  markerAt: 0.5,
  ...over,
});

const CATEGORIES = [
  { id: 'c1', name: 'Food' },
  { id: 'c2', name: 'Fuel' },
] as unknown as Category[];

const ELEC = commitment({ id: id('e'), name: 'Electricity' });
const SIP = commitment({ id: id('s'), name: 'SIP', kind: 'move', categoryId: null, payeeId: null, toAccountId: SYSTEM_IDS.outside, expected: rs(5000) });

const estimate = { basis: 'money', estimate: true } as const;

type Over = {
  left?: number | null;
  promised?: number | null;
  buffer?: number;
  items?: PlanReport['promisedItems'];
  overdue?: OccurrenceView[];
  bills?: Partial<PlanReport['bills']>;
  setAside?: PlanReport['setAside'];
  limits?: LimitRow[];
  names?: [string, string][];
};

function report(over: Over = {}): PlanReport {
  const left = over.left === undefined ? 40000 : over.left;
  const prom = over.promised === undefined ? 8000 : over.promised;
  const limits = over.limits ?? [];
  return {
    summary: { available: rs(50000), owed: rs(0), inCredit: rs(0), whatYouHave: rs(50000) },
    leftToSpend: left === null ? insufficientMetric('noAccounts', PERIOD) : okMetric(rs(left), PERIOD, null, estimate),
    promised: prom === null ? insufficientMetric('noBills', PERIOD) : okMetric(rs(prom), PERIOD, null, estimate),
    buffer: rs(over.buffer ?? 2000),
    billsKnown: prom !== null,
    period: PERIOD,
    promisedItems: over.items ?? [{ kind: 'bill', commitmentId: ELEC.id, dueDate: '2026-08-20', status: 'upcoming', amount: rs(8000) }],
    overdue: over.overdue ?? [],
    bills: { active: 1, monthlyLoad: rs(2100), next: null, overdueCount: 0, ...over.bills },
    setAside: over.setAside ?? { total: rs(0), items: [] },
    limits,
    limitsOver: limits.filter((l) => l.over).length,
    names: new Map(over.names ?? [[ELEC.id, 'Electricity'], [SIP.id, 'SIP'], [CARD.id, 'Travel card']]),
  };
}

const build = (over: Over = {}, input: Partial<PlanInput> = {}) =>
  buildPlanModel({
    report: report(over),
    bills: [summaryOf(ELEC), summaryOf(SIP, null)],
    accounts: [BANK, CARD],
    categories: CATEGORIES,
    hideAll: false,
    today: TODAY,
    ...input,
  });

describe('buildPlanModel: hero and maths (brief §5.3)', () => {
  it('labels the hero an estimate and says what it takes off', () => {
    const m = build();
    expect(m.hero).toEqual({
      label: 'Left to spend this month · estimate',
      value: '₹40,000',
      negative: false,
      note: 'After ₹8,000 of bills still to come and a ₹2,000 buffer you asked me to keep back.',
      spoken:
        'Left to spend this month, about ₹40,000, an estimate. After ₹8,000 of bills still to come and a ₹2,000 buffer you asked me to keep back.',
    });
  });

  it('a negative figure keeps its minus and is spoken "short by"', () => {
    const m = build({ left: -1500 });
    expect(m.hero?.value).toBe('−₹1,500');
    expect(m.hero?.negative).toBe(true);
    expect(m.hero?.spoken.startsWith('Left to spend this month, short by about ₹1,500, an estimate.')).toBe(true);
    expect(m.maths?.left).toBe('−₹1,500');
    expect(m.maths?.leftNegative).toBe(true);
  });

  it('leaves out the buffer sentence at ₹0', () => {
    expect(build({ buffer: 0 }).hero?.note).toBe('After ₹8,000 of bills still to come.');
    expect(build({ buffer: 0 }).maths?.buffer).toBe('₹0');
  });

  it('says it does not know the bills, shows "—" and no number', () => {
    const m = build({ promised: null, items: [] });
    const line = 'I don’t know your bills yet — add them for a better picture';
    expect(m.hero?.note).toBe(line);
    expect(m.maths).toMatchObject({ billsKnown: false, billsSub: line, billsAmount: '—' });
  });

  it('signs the bills and buffer rows with a minus and the others not', () => {
    expect(build().maths).toMatchObject({
      available: '₹50,000',
      billsAmount: '−₹8,000',
      buffer: '−₹2,000',
      left: '₹40,000',
      billsKnown: true,
    });
  });

  it('counts the promised items in the bills sub (PL5-15)', () => {
    const item = (dueDate: string) => ({ kind: 'bill' as const, commitmentId: ELEC.id, dueDate, status: 'upcoming' as const, amount: rs(1) });
    expect(build({ items: [item('2026-08-20'), item('2026-08-28')] }).maths?.billsSub).toBe(
      'An estimate — 2 left this month, at the amounts you gave me',
    );
    expect(build({ items: [item('2026-04-10'), item('2026-08-28')] }).maths?.billsSub).toBe(
      'An estimate — 2 still to pay, including overdue, at the amounts you gave me',
    );
    expect(build({ items: [], promised: 0 }).maths?.billsSub).toBe('An estimate — nothing left to pay this month');
    expect(build({ items: [], promised: 0 }).maths?.billsAmount).toBe('₹0');
  });

  it('has no hero and no maths without an account (FX-28)', () => {
    const m = build({ left: null });
    expect(m.hero).toBeNull();
    expect(m.maths).toBeNull();
    expect(m.bills.row).not.toBeNull();
  });
});

describe('buildPlanModel: overdue (ND5-2)', () => {
  const overdue = [
    occurrence({ commitmentId: ELEC.id, dueDate: '2026-04-10' }),
    occurrence({ commitmentId: SIP.id, dueDate: '2026-08-10', expected: rs(5000) }),
  ];

  it('lists one row per date in the given order, with what the sheet and the add sheet need', () => {
    const section = build({ overdue }).overdue!;
    expect(section.title).toBe('Overdue');
    expect(section.rows.map((r) => [r.key, r.name, r.sub, r.amount, r.overdue, r.note])).toEqual([
      [`e|2026-04-10`, 'Electricity', 'Overdue · was due 10 Apr', '₹2,100', true, undefined],
      [`s|2026-08-10`, 'SIP', 'Overdue · was due 10 Aug', '₹5,000', true, undefined],
    ]);
    const [elec, sip] = section.rows;
    expect(elec!.title).toBe('Electricity · was due 10 Apr');
    expect(elec!.occurrence).toEqual({ dueDate: '2026-04-10', beforeThisPeriod: true, dueNow: false, kind: 'out', hasPayee: true });
    expect(sip!.occurrence).toEqual({
      dueDate: '2026-08-10',
      beforeThisPeriod: false,
      dueNow: false,
      kind: 'move',
      toAccountName: 'Somewhere else',
    });
    expect(elec!.preset).toEqual({
      chip: 'Spent',
      amount: rs(2100),
      categoryId: 'c1',
      fromId: BANK.id,
      payeeName: 'Electricity Board',
      bill: { commitmentId: ELEC.id, dueDate: '2026-04-10', name: 'Electricity', alreadyPaid: false },
    });
    expect(sip!.preset).toEqual({
      chip: 'Moved',
      amount: rs(5000),
      fromId: BANK.id,
      toId: SYSTEM_IDS.outside,
      bill: { commitmentId: SIP.id, dueDate: '2026-08-10', name: 'SIP', alreadyPaid: false },
    });
  });

  it('a date that is due now reads "due now", and only such rows title the section "Due now"', () => {
    const due = occurrence({ commitmentId: ELEC.id, dueDate: '2026-08-12', status: 'dueNow' });
    const only = build({ overdue: [due] }).overdue!;
    expect(only.title).toBe('Due now');
    expect(only.rows[0]).toMatchObject({ sub: 'Due now · 12 Aug', overdue: false, title: 'Electricity · due now' });
    expect(only.rows[0]!.occurrence.dueNow).toBe(true);
    expect(build({ overdue: [overdue[0]!, due] }).overdue!.title).toBe('Overdue');
  });

  it('a card-paid date says to record it, naming the card (BD-76)', () => {
    const bill = commitment({ id: id('v'), name: 'Video', accountId: CARD.id });
    const m = build(
      { overdue: [occurrence({ commitmentId: bill.id, dueDate: '2026-07-15', cardPaid: true })], names: [[bill.id, 'Video']] },
      { bills: [summaryOf(bill, null)] },
    );
    expect(m.overdue!.rows[0]!.note).toBe('You pay this by card. Record it to add it to what Travel card owes');
    expect(m.overdue!.rows[0]!.preset).not.toHaveProperty('payeeName');
  });

  it('has no section with nothing overdue', () => {
    expect(build().overdue).toBeNull();
  });
});

describe('buildPlanModel: regular bills (P2-10)', () => {
  const next = (dueDate: string) => ({ commitmentId: ELEC.id, name: 'Rent', dueDate });
  const title = (over: Over, bills?: CommitmentSummary[]) => build(over, bills ? { bills } : {}).bills.row?.title;

  it('says the monthly load and the next bill, in days', () => {
    expect(title({ bills: { next: next('2026-08-16') } })).toBe('₹2,100 a month, next: Rent today');
    expect(title({ bills: { next: next('2026-08-17') } })).toBe('₹2,100 a month, next: Rent tomorrow');
    expect(title({ bills: { next: next('2026-09-01') } })).toBe('₹2,100 a month, next: Rent in 16 days');
    expect(title({ bills: { next: null } })).toBe('₹2,100 a month, nothing coming up');
  });

  it('puts overdue first, then due now', () => {
    const late = occurrence({ commitmentId: ELEC.id, dueDate: '2026-04-10' });
    const due = occurrence({ commitmentId: SIP.id, dueDate: '2026-08-12', status: 'dueNow' });
    expect(title({ overdue: [due, late], bills: { overdueCount: 1, next: next('2026-08-20') } })).toBe(
      '₹2,100 a month, overdue: Electricity',
    );
    expect(title({ overdue: [late], bills: { overdueCount: 2 } })).toBe('₹2,100 a month, 2 bills overdue');
    expect(title({ overdue: [due], bills: { next: next('2026-08-20') } })).toBe('₹2,100 a month, SIP is due now');
  });

  it('says when every bill is off, and has no row with no bill', () => {
    const off = summaryOf({ ...ELEC, isActive: false });
    const m = build({ bills: { active: 0, monthlyLoad: rs(0) } }, { bills: [off] });
    expect(m.bills).toMatchObject({ aside: undefined, hasMonthly: false, row: { title: 'All your bills are turned off' } });
    expect(build({ bills: { active: 0 } }, { bills: [] }).bills).toMatchObject({ row: null, hasMonthly: false, setAside: null });
  });

  it('counts the bills that are on and shows the set-aside row only when there is one', () => {
    const m = build({ bills: { active: 2 } });
    expect(m.bills).toMatchObject({ aside: '2 set up', hasMonthly: true, setAside: null });
    expect(m.bills.row?.sub).toBe('View, add or edit what repeats regularly');
    const item = { commitmentId: ELEC.id, name: 'Insurance', amount: rs(1500), dueDate: '2026-10-05', months: 2, perMonth: rs(750) };
    expect(build({ setAside: { total: rs(750), items: [item] } }).bills.setAside).toEqual({
      title: 'Set aside about ₹750 a month',
      sub: 'For quarterly and yearly bills',
    });
  });
});

describe('buildPlanModel: spending limits', () => {
  const over = limitRow({ limitId: 'l2' as LimitRow['limitId'], categoryId: 'c2' as LimitRow['categoryId'], spent: rs(5500), remaining: rs(-500), over: true, pace: 'ahead', percent: 110, fill: 1 });

  it('builds each bar with its words and its spoken label', () => {
    const [food, fuel] = build({ limits: [limitRow({}), over] }).limits.bars;
    expect(food).toEqual({
      key: 'l1',
      name: 'Food',
      amountText: '₹3,000',
      sub: '₹2,000 left of ₹5,000',
      fill: 0.6,
      markerAt: 0.5,
      over: false,
      label: 'Food, ₹3,000 of ₹5,000, 60 per cent, On pace',
    });
    expect(fuel).toMatchObject({ name: 'Fuel', sub: '₹500 over ₹5,000', over: true, label: 'Fuel, ₹5,500 of ₹5,000, 110 per cent' });
  });

  it('the aside counts over, else ahead of pace, else all on track; none with no limit', () => {
    expect(build({ limits: [limitRow({}), over] }).limits.aside).toBe('1 over');
    expect(build({ limits: [limitRow({ pace: 'ahead' }), limitRow({ limitId: 'l3' as LimitRow['limitId'] })] }).limits.aside).toBe(
      '1 ahead of pace',
    );
    expect(build({ limits: [limitRow({ pace: 'none' })] }).limits.aside).toBe('all on track');
    expect(build().limits).toEqual({ aside: undefined, bars: [] });
  });
});

describe('buildPlanModel: card masking (D-05c, OQ5-1)', () => {
  it('masks the due line of a private card, or of every card under Hide all', () => {
    expect(build().maskedCards.size).toBe(0);
    expect([...build({}, { accounts: [BANK, { ...CARD, isPrivate: true }] }).maskedCards]).toEqual([CARD.id]);
    expect([...build({}, { hideAll: true }).maskedCards]).toEqual([CARD.id]);
    expect(MASKED_LABEL).toBe('Amount hidden');
  });
});
