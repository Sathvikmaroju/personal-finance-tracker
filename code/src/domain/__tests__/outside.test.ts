import type { Transaction } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { paise } from '../money';
import { outsideLabelKey, outsideLabelSummaries } from '../outside';

const AT = '2026-08-16T12:00:00+05:30';

function row(patch: Partial<Transaction> = {}): Transaction {
  return {
    id: 't1', kind: 'move', amount: paise(2000000), date: '2026-08-10', time: null, fromAccountId: 'bank', toAccountId: SYSTEM_IDS.outside,
    categoryId: null, payeeId: null, note: null, essential: null, repeating: null, backOfId: null, commitmentId: null,
    groupId: null, outsideLabel: 'Mutual fund', excludeFromTypical: false, createdAt: AT, updatedAt: AT, ...patch,
  };
}
/** Money put in: a move to Outside. */
const put = row;
/** Money taken back: a move from Outside. */
const took = (patch: Partial<Transaction> = {}) => row({ id: 't2', fromAccountId: SYSTEM_IDS.outside, toAccountId: 'bank', ...patch });

describe('outsideLabelKey', () => {
  it('trims, folds case and collapses inner spaces', () => {
    expect(outsideLabelKey('  Mutual   FUND ')).toBe('mutual fund');
  });
  it('a missing or blank label shares the Untitled key', () => {
    expect(outsideLabelKey(null)).toBe('untitled');
    expect(outsideLabelKey('   ')).toBe('untitled');
  });
});

describe('outsideLabelSummaries (EX-06)', () => {
  it('returns nothing for no rows', () => {
    expect(outsideLabelSummaries([])).toEqual([]);
  });

  it('T-28: money put in shows as put in', () => {
    const rows = [put()];
    expect(outsideLabelSummaries(rows)).toEqual([{ key: 'mutual fund', label: 'Mutual fund', putIn: 2000000, withdrawn: false, rows }]);
  });

  it('T-29: taking back more than was put in reads fully withdrawn, with no amount', () => {
    const [s] = outsideLabelSummaries([put(), took({ amount: paise(5000000), date: '2026-08-11' })]);
    expect(s).toMatchObject({ putIn: null, withdrawn: true });
    expect(s.rows.map((r) => r.id)).toEqual(['t2', 't1']);
  });

  it('a net of exactly zero is withdrawn', () => {
    const [s] = outsideLabelSummaries([put(), took()]);
    expect(s).toMatchObject({ putIn: null, withdrawn: true });
  });

  it('a partial withdrawal leaves the difference', () => {
    const [s] = outsideLabelSummaries([put(), took({ amount: paise(500000) })]);
    expect(s).toMatchObject({ putIn: 1500000, withdrawn: false });
  });

  it('groups spellings of one label and shows the newest one', () => {
    const summaries = outsideLabelSummaries([
      put({ id: 'old', date: '2026-08-10' }),
      put({ id: 'new', outsideLabel: ' mutual  FUND ', date: '2026-08-12' }),
    ]);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ key: 'mutual fund', label: 'mutual FUND', putIn: 4000000 });
  });

  it('a row with no label is Untitled', () => {
    expect(outsideLabelSummaries([put({ outsideLabel: null })])).toMatchObject([{ key: 'untitled', label: 'Untitled' }]);
  });

  it('orders rows newest first by date, then time, then creation', () => {
    const [s] = outsideLabelSummaries([
      put({ id: 'a', date: '2026-08-10' }),
      put({ id: 'b', date: '2026-08-12', time: null, createdAt: '2026-08-12T08:00:00+05:30' }),
      put({ id: 'c', date: '2026-08-12', time: '09:00', createdAt: '2026-08-12T07:00:00+05:30' }),
      put({ id: 'd', date: '2026-08-12', time: null, createdAt: '2026-08-12T10:00:00+05:30' }),
    ]);
    expect(s.rows.map((r) => r.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('sorts labels by the amount put in, withdrawn ones last', () => {
    const summaries = outsideLabelSummaries([
      // Newest-first rows would list Gone, then Small, then Big: only the final sort gives the expected order.
      put({ id: '1', outsideLabel: 'Big', amount: paise(900), date: '2026-08-01' }),
      put({ id: '2', outsideLabel: 'Small', amount: paise(100), date: '2026-08-05' }),
      put({ id: '3', outsideLabel: 'Gone', date: '2026-08-09' }),
      took({ id: '4', outsideLabel: 'Gone', date: '2026-08-10' }),
    ]);
    expect(summaries.map((s) => s.label)).toEqual(['Big', 'Small', 'Gone']);
  });

  it('equal amounts and several withdrawn labels are ordered by key', () => {
    const summaries = outsideLabelSummaries([
      put({ id: '1', outsideLabel: 'Zed', amount: paise(500), date: '2026-08-09' }),
      put({ id: '2', outsideLabel: 'Alpha', amount: paise(500), date: '2026-08-01' }),
      put({ id: '3', outsideLabel: 'Yonder', date: '2026-08-08' }),
      took({ id: '4', outsideLabel: 'Yonder', date: '2026-08-08' }),
      put({ id: '5', outsideLabel: 'Beta', date: '2026-08-07' }),
      took({ id: '6', outsideLabel: 'Beta', date: '2026-08-07' }),
    ]);
    expect(summaries.map((s) => s.label)).toEqual(['Alpha', 'Zed', 'Beta', 'Yonder']);
  });

  it('ignores rows that do not move money to or from Outside', () => {
    expect(outsideLabelSummaries([row({ toAccountId: 'cash', outsideLabel: null })])).toEqual([]);
  });
});
