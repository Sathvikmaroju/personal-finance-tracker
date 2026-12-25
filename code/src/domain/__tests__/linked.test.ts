import type { Transaction } from '../entities';
import { linkedSet, refundSummary } from '../linked';
import { paise } from '../money';

const AT = '2026-08-16T12:00:00+05:30';

function row(id: string, patch: Partial<Transaction> = {}): Transaction {
  return {
    id, kind: 'out', amount: paise(1000), date: '2026-08-10', time: null, fromAccountId: 'bank', toAccountId: null,
    categoryId: 'food', payeeId: null, note: null, essential: false, repeating: false, backOfId: null,
    commitmentId: null, groupId: null, outsideLabel: null, excludeFromTypical: false, createdAt: AT, updatedAt: AT, ...patch,
  };
}

describe('linkedSet (prototype linkedSet, D-22)', () => {
  const rows = [
    row('parent', { groupId: 'g1' }),
    row('back1', { kind: 'back', fromAccountId: null, toAccountId: 'bank', categoryId: null, backOfId: 'parent' }),
    row('back2', { kind: 'back', fromAccountId: null, toAccountId: 'bank', categoryId: null, backOfId: 'parent' }),
    row('sibling', { groupId: 'g1' }),
    row('sibling-back', { kind: 'back', fromAccountId: null, toAccountId: 'bank', categoryId: null, backOfId: 'sibling' }),
    row('other'),
  ];

  it('holds the root, its group members and the backs, transitively', () => {
    expect([...linkedSet('parent', rows)].sort()).toEqual(['back1', 'back2', 'parent', 'sibling', 'sibling-back']);
  });

  it('holds only the root when nothing links to it', () => {
    expect([...linkedSet('other', rows)]).toEqual(['other']);
  });

  it('follows parent to backs only: a back as root returns only itself', () => {
    expect([...linkedSet('back1', rows)]).toEqual(['back1']);
  });
});

describe('refundSummary (detail rows "Came back in full" and "Still counted as spending")', () => {
  const back = (amount: number) => row(`b${amount}`, { kind: 'back', amount: paise(amount), fromAccountId: null, toAccountId: 'bank', categoryId: null, backOfId: 'p' });

  it('is a part: what came back, what still counts, and the number of refunds', () => {
    const s = refundSummary(paise(1000), [back(300), back(200)]);
    expect([s.cameBack, s.stillCounted, s.inFull, s.count]).toEqual([paise(500), paise(500), false, 2]);
  });

  it('is full when the backs add up to the parent', () => {
    const s = refundSummary(paise(1000), [back(1000)]);
    expect([s.cameBack, s.stillCounted, s.inFull, s.count]).toEqual([paise(1000), paise(0), true, 1]);
  });

  it('has nothing for a row with no backs', () => {
    expect(refundSummary(paise(1000), [])).toEqual({ cameBack: paise(0), stillCounted: paise(1000), inFull: false, count: 0 });
  });
});
