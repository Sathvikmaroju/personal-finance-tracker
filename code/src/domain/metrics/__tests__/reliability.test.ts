import { paise } from '../../money';
import type { ReportRow } from '../../reports';
import {
  RELIABILITY_RULE,
  reliabilityFacts,
  reliabilityState,
  type ReliabilityFacts,
  type ReliabilityRule,
} from '../reliability';

const range = { start: '2026-08-01', end: '2026-08-31' };

let seq = 0;
function row(part: Partial<ReportRow> & Pick<ReportRow, 'kind' | 'date'>): ReportRow {
  seq += 1;
  return {
    id: `t${seq}`,
    amount: paise(100),
    fromAccountId: null,
    toAccountId: null,
    categoryId: null,
    payeeId: null,
    essential: null,
    backOfId: null,
    parentCategoryId: null,
    parentPayeeId: null,
    ...part,
  };
}

const rows: ReportRow[] = [
  row({ kind: 'start', date: '2026-08-01', amount: paise(999900), toAccountId: 'bank' }),
  row({ kind: 'out', date: '2026-08-02', amount: paise(400000), fromAccountId: 'bank' }),
  row({ kind: 'out', date: '2026-08-02', amount: paise(100000), fromAccountId: 'bank' }),
  row({ kind: 'back', date: '2026-08-03', amount: paise(50000), toAccountId: 'bank' }),
  row({ kind: 'in', date: '2026-08-04', amount: paise(1000000), toAccountId: 'bank' }),
  row({ kind: 'correction', date: '2026-08-05', amount: paise(30000), fromAccountId: 'bank' }),
  row({ kind: 'correction', date: '2026-08-05', amount: paise(20000), toAccountId: 'bank' }),
  row({ kind: 'correction', date: '2026-08-06', amount: paise(10000), toAccountId: 'card' }), // owed less
];

describe('reliabilityFacts (doc 07 §11, doc 04 §5 note; G-40 seam)', () => {
  const facts = reliabilityFacts(rows, '2026-07-03', '2026-08-06', range, '2026-08-10');

  it('sums every correction, owed-less included', () => {
    expect(facts.correctionTotal).toBe(paise(60000));
  });

  it('Spent is out minus back plus the from-side correction', () => {
    expect(facts.periodSpent).toBe(paise(480000));
  });

  it('counts distinct days with an entry, never a start row', () => {
    expect(facts.recordedDays).toBe(5); // 2, 3, 4, 5, 6 August; not the start row on 1 August
  });

  it('counts history, elapsed and since-last days from the dates', () => {
    expect(facts.historyDays).toBe(39); // 3 July to 10 August, both ends counted
    expect(facts.elapsedDays).toBe(10);
    expect(facts.daysSinceLastEntry).toBe(4);
  });

  it('ignores rows outside the period', () => {
    const outside = [row({ kind: 'correction', date: '2026-07-31', fromAccountId: 'bank' })];
    const f = reliabilityFacts(outside, '2026-07-31', '2026-07-31', range, '2026-08-10');
    expect(f).toMatchObject({ recordedDays: 0, correctionTotal: paise(0), periodSpent: paise(0) });
  });

  it('ignores a row after the end and keeps one on the last day (inclusive end)', () => {
    const rows = [
      row({ kind: 'correction', date: '2026-08-31', fromAccountId: 'bank', amount: paise(500) }),
      row({ kind: 'correction', date: '2026-09-01', fromAccountId: 'bank', amount: paise(700) }),
    ];
    const f = reliabilityFacts(rows, '2026-08-31', '2026-09-01', range, '2026-09-01');
    expect(f.correctionTotal).toBe(paise(500));
  });

  it('has no days since last entry and no history with no entry', () => {
    const f = reliabilityFacts([], null, null, range, '2026-08-10');
    expect(f.daysSinceLastEntry).toBeNull();
    expect(f.historyDays).toBe(0);
  });

  it.each([
    ['2026-07-31', 0],
    ['2026-08-01', 1],
    ['2026-08-31', 31],
    ['2026-09-15', 31],
  ])('elapsed days on %s is %i', (today, expected) => {
    expect(reliabilityFacts([], null, null, range, today).elapsedDays).toBe(expected);
  });
});

describe('reliabilityState (EX-04 order; rule injected until G-40 is decided)', () => {
  const facts: ReliabilityFacts = {
    historyDays: 1,
    recordedDays: 0,
    elapsedDays: 1,
    daysSinceLastEntry: null,
    correctionTotal: paise(0),
    periodSpent: paise(0),
  };
  const stub = (starting: boolean, gaps: boolean): ReliabilityRule => ({
    isStarting: () => starting,
    hasGaps: () => gaps,
  });

  it('ships no rule, so there is no state', () => {
    expect(RELIABILITY_RULE).toBeNull();
    expect(reliabilityState(facts)).toBeNull();
    expect(reliabilityState(facts, null)).toBeNull();
  });

  it.each([
    [true, true, 'starting'],
    [true, false, 'starting'],
    [false, true, 'gaps'],
    [false, false, 'ok'],
  ] as const)('starting=%s gaps=%s gives %s', (starting, gaps, expected) => {
    expect(reliabilityState(facts, stub(starting, gaps))).toBe(expected);
  });

  it('hands the facts to the rule', () => {
    const rule: ReliabilityRule = { isStarting: jest.fn(() => false), hasGaps: jest.fn(() => false) };
    reliabilityState(facts, rule);
    expect(rule.isStarting).toHaveBeenCalledWith(facts);
    expect(rule.hasGaps).toHaveBeenCalledWith(facts);
  });
});
