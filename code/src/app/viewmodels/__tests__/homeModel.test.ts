import type { AccountSummary } from '../../../application/accountService';
import type { HomeReport } from '../../../application/reportService';
import { paise } from '../../../domain/money';
import { okMetric } from '../../../domain/reports';
import { buildHomeModel } from '../homeModel';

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
const base = { summary, accountCount: 2, entryCount: 3, today: '2026-08-16', report: report() } as const;

describe('buildHomeModel (S-01)', () => {
  it('formats the hero and owed lines with their separate labels', () => {
    const m = buildHomeModel({ ...base, summary: { ...summary, owed: paise(1840000) } });
    expect(m.hero).toBe('₹44,500');
    expect(m.heroLabel).toBe('Money available, ₹44,500. Opens your accounts.');
    expect(m.owedLine).toBe('You owe ₹18,400');
    expect(m.owedLabel).toBe('Separately, you owe ₹18,400. Opens your accounts.');
    expect(m.dateLine).toBe('16 Aug · Aug 2026');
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
