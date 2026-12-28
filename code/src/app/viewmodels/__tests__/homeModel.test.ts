import type { AccountSummary } from '../../../application/accountService';
import type { PlanHome } from '../../../application/planService';
import type { HomeReport } from '../../../application/reportService';
import { paise } from '../../../domain/money';
import { insufficientMetric, okMetric, type ExplanationPanel } from '../../../domain/reports';
import { buildHomeModel, buildLeftToSpendModel, buildPromisedModel } from '../homeModel';

const summary: AccountSummary = { available: paise(4450000), owed: paise(0), inCredit: paise(0), whatYouHave: paise(5450000) };
const period = { start: '2026-08-01', end: '2026-08-31' };
function report(over: Partial<HomeReport> & { amount?: number } = {}): HomeReport {
  const { amount = 2350000, ...rest } = over;
  return {
    spent: okMetric(paise(amount), period, { range: period, scope: 'spent' }),
    comparison: { kind: 'none' },
    reliability: null,
    promptCheck: false,
    period,
    ...rest,
  };
}
/** `left` in paise; `bills: false` is "no bills and no card owing" (PL5-16). */
function plan(over: { summary?: AccountSummary; left?: number; promised?: number; buffer?: number; bills?: boolean } = {}): PlanHome {
  const { left = 3000000, promised = 1250000, buffer = 200000, bills = true } = over;
  const estimate = { basis: 'money', estimate: true } as const;
  return {
    summary: over.summary ?? summary,
    leftToSpend: okMetric(paise(left), period, null, { ...estimate, explain: 'leftToSpend' }),
    promised: bills
      ? okMetric(paise(promised), period, null, { ...estimate, explain: 'promised' })
      : insufficientMetric('noBills', period, { basis: 'money', explain: 'promised' }),
    buffer: paise(buffer),
    billsKnown: bills,
    period,
  };
}
const base = { plan: plan(), accountCount: 2, entryCount: 3, today: '2026-08-16', report: report() } as const;

describe('buildHomeModel (S-01)', () => {
  it('formats the hero and owed lines with their separate labels', () => {
    const m = buildHomeModel({ ...base, plan: plan({ summary: { ...summary, owed: paise(1840000) } }) });
    expect(m.hero).toBe('₹44,500');
    expect(m.heroLabel).toBe('Money available, ₹44,500. Opens your accounts.');
    expect(m.owedLine).toBe('You owe ₹18,400');
    expect(m.owedLabel).toBe('Separately, you owe ₹18,400. Opens your accounts.');
    expect(m.dateLine).toBe('16 Aug · Aug 2026');
  });
  it('keeps the minus of a negative Money available, shown and spoken (doc 13 §9, prototype money())', () => {
    const m = buildHomeModel({ ...base, plan: plan({ summary: { ...summary, available: paise(-50000) } }) });
    expect(m.hero).toBe('−₹500');
    expect(m.heroLabel).toBe('Money available, −₹500. Opens your accounts.');
  });
  it('states "You owe nothing" at zero', () => {
    const m = buildHomeModel(base);
    expect([m.owedLine, m.owedLabel]).toEqual(['You owe nothing', 'You owe nothing.']);
  });
  it('shows the period range when the month does not start on the 1st (D-15)', () => {
    const shifted = report({ period: { start: '2026-08-05', end: '2026-09-04' } });
    expect(buildHomeModel({ ...base, report: shifted }).dateLine).toBe('16 Aug · 5 Aug – 4 Sep');
  });
  it('picks the state from the counts', () => {
    expect(buildHomeModel({ ...base, accountCount: 0, entryCount: 0 }).state).toBe('noAccounts');
    expect(buildHomeModel({ ...base, entryCount: 0 }).state).toBe('firstUse');
    expect(buildHomeModel(base).state).toBe('ready');
  });
});

describe('buildHomeModel: Spent this month (S-01, BD-38, phase-4 brief §5.1)', () => {
  const lineFor = (comparison: HomeReport['comparison']) => buildHomeModel({ ...base, report: report({ comparison }) });

  it('shows the Spent figure; with no comparison line the label has no middle part (NC4-3, EX-10)', () => {
    const m = buildHomeModel(base);
    expect(m.spentLine).toBe('₹23,500');
    expect(m.comparisonLine).toBeNull();
    expect(m.spentLabel).toBe('Spent this month, ₹23,500. Opens the month.');
  });
  it('keeps the minus of a negative month (MT4-3)', () => {
    const m = buildHomeModel({ ...base, report: report({ amount: -400000 }) });
    expect(m.spentLine).toBe('−₹4,000');
    expect(m.spentLabel).toBe('Spent this month, −₹4,000. Opens the month.');
  });
  it('words the months still needed, singular and plural (NC4-1, FX-34)', () => {
    expect(lineFor({ kind: 'needMonths', monthsToGo: 2 }).comparisonLine).toBe(
      'Keep recording — a comparison with last month starts after 2 more complete months of recording',
    );
    const one = lineFor({ kind: 'needMonths', monthsToGo: 1 });
    expect(one.comparisonLine).toBe('Keep recording — a comparison with last month starts after 1 more complete month of recording');
    expect(one.spentLabel).toBe(
      'Spent this month, ₹23,500. Keep recording — a comparison with last month starts after 1 more complete month of recording. Opens the month.',
    );
  });
  it('words the comparison with last month: more, less and the same (prototype 4582, NC4-2)', () => {
    const last = (difference: number) => lineFor({ kind: 'lastMonth', difference: paise(difference), day: 16 }).comparisonLine;
    expect(last(125000)).toBe('₹1,250 more than last month by day 16');
    expect(last(-90000)).toBe('₹900 less than last month by day 16');
    expect(last(0)).toBe('The same as last month by day 16');
  });
  it('has no reliability line and no prompt without a state (G-40)', () => {
    const m = buildHomeModel(base);
    expect([m.reliabilityLine, m.showCheckPrompt]).toEqual([null, false]);
  });
  it('words each reliability state; the prompt follows the report (prototype 1839, 1847, 1848)', () => {
    const state = (reliability: HomeReport['reliability'], promptCheck = false) => {
      const m = buildHomeModel({ ...base, report: report({ reliability, promptCheck }) });
      return [m.reliabilityLine, m.showCheckPrompt];
    };
    expect(state('starting')).toEqual(['Just starting — after a month of recording I can start comparing', false]);
    expect(state('gaps', true)).toEqual(['A few things may be missing — check your balance?', true]);
    expect(state('gaps')).toEqual(['A few things may be missing — check your balance?', false]);
    expect(state('ok')).toEqual(['Your spending picture looks reliable', false]);
  });
});

describe('buildHomeModel: Left to spend (Phase 5 brief §5.1, T-49)', () => {
  const why = '₹44,500 available, ₹12,500 of bills and dues still to come, ₹2,000 buffer kept back';

  it('words the figure, the maths and the estimate', () => {
    const m = buildHomeModel(base);
    expect([m.leftLine, m.leftNegative]).toEqual(['₹30,000', false]);
    expect(m.leftWhy).toBe(why);
    expect(m.leftLabel).toBe(`Left to spend, about ₹30,000, an estimate. ${why}. Opens how it is worked out.`);
  });
  it('keeps the minus below zero and says "short by"', () => {
    const m = buildHomeModel({ ...base, plan: plan({ left: -900000 }) });
    expect([m.leftLine, m.leftNegative]).toEqual(['−₹9,000', true]);
    expect(m.leftLabel).toBe(`Left to spend, short by about ₹9,000, an estimate. ${why}. Opens how it is worked out.`);
  });
  it('says it does not know the bills only when they are unknown, not when nothing is promised (PL5-16)', () => {
    const unknown = buildHomeModel({ ...base, plan: plan({ bills: false }) });
    expect(unknown.leftWhy).toBe('I don\u2019t know your bills yet \u2014 add them for a better picture');
    expect(buildHomeModel({ ...base, plan: plan({ promised: 0 }) }).leftWhy).toBe(
      '₹44,500 available, ₹0 of bills and dues still to come, ₹2,000 buffer kept back',
    );
  });
  it('keeps the minus of an overdrawn Money available in the maths', () => {
    const m = buildHomeModel({ ...base, plan: plan({ summary: { ...summary, available: paise(-50000) } }) });
    expect(m.leftWhy).toMatch(/^−₹500 available, /);
  });
  it('has no Left to spend with no accounts (FX-28)', () => {
    const none = { ...plan(), leftToSpend: insufficientMetric('noAccounts', period, { basis: 'money' }) };
    expect(buildHomeModel({ ...base, accountCount: 0, plan: none }).leftLine).toBeNull();
  });
});

type PanelLines = ExplanationPanel['lines'];
type LineOver = Omit<Partial<PanelLines[number]>, 'commitmentId'> & { commitmentId?: string };
const line = (ref: NonNullable<PanelLines[number]['ref']>, amount: number, over: LineOver = {}): PanelLines[number] =>
  ({ key: ref, ref, amount: paise(amount), drillQuery: null, ...over }) as PanelLines[number];
const panel = (id: 'leftToSpend' | 'promised', lines: PanelLines): ExplanationPanel => ({ id, period, dataState: { kind: 'ok' }, lines });
const names = new Map([
  ['rent', 'Rent'],
  ['sip', 'SIP'],
  ['card', 'Axis card'],
]);
const sheet = (lines: PanelLines, masked: ReadonlySet<string> = new Set()) =>
  buildLeftToSpendModel({ panel: panel('leftToSpend', lines), names, masked, today: '2026-08-16' });
const row = (l: { label: string; value: string; sub?: string }) => [l.label, l.value, l.sub];

describe('buildLeftToSpendModel (brief §5.2)', () => {
  it('words each line: paid moves and dues show "Paid", a due now has no date', () => {
    const m = sheet([
      line('available', 4450000),
      line('bills', 0, { count: 0 }),
      line('move', 0, { key: 'sip|2026-08-10', commitmentId: 'sip', date: '2026-08-12', status: 'paid' }),
      line('move', 500000, { key: 'sip|2026-09-10', commitmentId: 'sip', date: '2026-08-16', status: 'dueNow' }),
      line('card', 0, { key: 'card', date: '2026-08-11', status: 'paid' }),
      line('buffer', 0),
      line('left', -100),
    ]);
    expect(m.lines.map(row)).toEqual([
      ['Money available', '₹44,500', undefined],
      ['Bills still to come', '₹0', '0 left this month'],
      ['SIP \u00B7 paid 12 Aug', 'Paid', undefined],
      ['SIP \u00B7 due now', '−₹5,000', undefined],
      ['Axis card \u00B7 paid 11 Aug', 'Paid', undefined],
      ['Buffer kept back', '₹0', undefined],
      ['Left to spend', '−₹1', undefined],
    ]);
    expect(m.note).toBeNull();
    expect(m.periodText).toBe('Aug 2026');
    expect(m.lines.filter((l) => l.opensPromised).map((l) => l.label)).toEqual(['Bills still to come']);
    expect(m.lines.filter((l) => l.strong).map((l) => l.label)).toEqual(['Left to spend']);
  });

  it('says "including overdue" when a counted bill is dated before this period (OQ5-2)', () => {
    const bills = (date: string) => sheet([line('bills', 2100000, { count: 2, date })]).lines[0]!;
    expect(bills('2026-07-25').sub).toBe('An estimate \u2014 2 still to pay, including overdue, at the amounts you gave me');
    expect(bills('2026-08-01').sub).toBe('2 left this month');
  });

  it('shows a card-paid "bill" line by name and date, and keeps its amount in the list (BD-76)', () => {
    const m = sheet([
      line('bill', 100000, { key: 'rent|2026-07-25', commitmentId: 'rent', date: '2026-07-25', status: 'overdue' }),
      line('bill', 200000, { key: 'rent|2026-07-28', commitmentId: 'rent', date: '2026-07-28', status: 'due' }),
    ]);
    expect(m.lines.map(row)).toEqual([
      ['Rent \u00B7 was due 25 Jul', '−₹1,000', undefined],
      ['Rent \u00B7 due 28 Jul', '−₹2,000', undefined],
    ]);
    expect(m.lines.map((l) => l.amount)).toEqual([100000, 200000]);
  });

  it('has the unknown-bills sentence above the box when the panel has no bills line', () => {
    const m = sheet([line('available', 100), line('buffer', 0), line('left', 100)]);
    expect(m.note).toBe('I don\u2019t know your bills yet \u2014 add them for a better picture');
  });

  it('masks only a card due with an amount', () => {
    const m = sheet([line('card', 1840000, { key: 'card', date: '2026-08-20', status: 'due' })], new Set(['card']));
    expect([m.lines[0]!.value, m.lines[0]!.valueLabel]).toEqual(['₹•••••', 'Amount hidden']);
  });
});

describe('buildPromisedModel (brief §5.12)', () => {
  it('lists every item unsigned, then the total it was given', () => {
    const m = buildPromisedModel({
      panel: panel('promised', [
        line('move', 500000, { key: 'sip|2026-08-10', commitmentId: 'sip', date: '2026-08-10', status: 'overdue' }),
        line('card', 1840000, { key: 'card', date: '2026-08-20', status: 'due' }),
      ]),
      names,
      masked: new Set(),
      total: paise(2340000),
      today: '2026-08-16',
    });
    expect(m.lines.map(row)).toEqual([
      ['SIP \u00B7 was due 10 Aug', '₹5,000', undefined],
      ['Axis card \u00B7 due 20 Aug', '₹18,400', undefined],
      ['Bills and dues still to come', '₹23,400', undefined],
    ]);
  });
});
