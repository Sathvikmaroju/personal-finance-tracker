import type { Transaction } from '../entities';
import { linkedSet } from '../linked';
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
