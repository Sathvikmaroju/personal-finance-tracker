import { paise } from '../money';
import { ARCHIVED_ONLY_ROWS_IN_REPORTS, insufficientMetric, okMetric, type DrillQuery } from '../reports';

const period = { start: '2026-08-01', end: '2026-08-31' };
const drill: DrillQuery = { range: period, scope: 'spent', categoryIds: ['cat-food', 'cat-rent'] };

describe('report contracts (Phase 4 Task 1; doc 26 §8-§9)', () => {
  it('okMetric carries its value, period and drill query, and is never an estimate', () => {
    expect(okMetric(paise(125000), period, drill)).toEqual({
      value: paise(125000),
      basis: 'spending',
      period,
      isEstimate: false,
      dataState: { kind: 'ok' },
      drillQuery: drill,
      explain: null,
    });
  });

  it('okMetric takes the money basis and an explain id when asked', () => {
    const m = okMetric(paise(500), period, null, { basis: 'money', explain: 'kept' });
    expect(m.basis).toBe('money');
    expect(m.explain).toBe('kept');
    expect(m.drillQuery).toBeNull();
  });

  it('insufficientMetric keeps the value null: never a substitute', () => {
    const m = insufficientMetric('noIncome', period);
    expect(m.value).toBeNull();
    expect(m.dataState).toEqual({ kind: 'insufficient', reason: 'noIncome' });
    expect(m.drillQuery).toBeNull();
  });

  it('a drill query survives JSON round-trip unchanged (navigation params)', () => {
    expect(JSON.parse(JSON.stringify(drill))).toEqual(drill);
    const oneDay: DrillQuery = { range: { start: '2026-08-14', end: '2026-08-14' }, scope: 'received' };
    expect(JSON.parse(JSON.stringify(oneDay))).toEqual(oneDay);
  });

  it('PL4-9 default: rows that touch only archived accounts stay out of reports (Awaiting owner 4)', () => {
    expect(ARCHIVED_ONLY_ROWS_IN_REPORTS).toBe(false);
  });
});
