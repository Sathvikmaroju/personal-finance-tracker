import type { Transaction } from '../entities';
import { paise } from '../money';
import { applyOrder, invertChangeSet } from '../changeSet';
import type { ApplyStep, ChangeSet, RowChange, SnapshotTable } from '../changeSet';
import { rngFromSeed } from '../../testfixtures/prng';

const AT = '2026-08-16T12:00:00+05:30';

function tx(id: string, patch: Partial<Transaction> = {}): Transaction {
  return {
    id,
    kind: 'out',
    amount: paise(1000),
    date: '2026-08-16',
    time: null,
    fromAccountId: 'acc-cash',
    toAccountId: null,
    categoryId: 'cat-a',
    payeeId: null,
    note: null,
    essential: null,
    repeating: null,
    backOfId: null,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}

function row(table: SnapshotTable, id: string, before: RowChange['before'], after: RowChange['after']): RowChange {
  return { table, id, before, after };
}

const empty: ChangeSet = { inserted: [], updated: [], deleted: [], otherRows: [] };

function names(steps: readonly ApplyStep[]): string[] {
  return steps.map((s) => {
    switch (s.op) {
      case 'insertRow':
      case 'updateRow':
      case 'deleteRow':
        return `${s.op}:${s.change.table}:${s.change.id}`;
      case 'insertTransaction':
      case 'deleteTransaction':
        return `${s.op}:${s.transaction.id}`;
      case 'updateTransaction':
        return `${s.op}:${s.after.id}`;
    }
  });
}

describe('invertChangeSet', () => {
  it('swaps inserted and deleted, before and after', () => {
    const a = tx('a');
    const b = tx('b');
    const b2 = tx('b', { note: 'x' });
    const cs: ChangeSet = {
      inserted: [a],
      updated: [{ before: b, after: b2 }],
      deleted: [],
      otherRows: [row('payees', 'p1', { n: 1 }, { n: 2 })],
    };
    const inv = invertChangeSet(cs);
    expect(inv.deleted).toEqual([a]);
    expect(inv.inserted).toEqual([]);
    expect(inv.updated).toEqual([{ before: b2, after: b }]);
    expect(inv.otherRows).toEqual([row('payees', 'p1', { n: 2 }, { n: 1 })]);
  });

  it('is the identity when applied twice (seeded random sets)', () => {
    const rand = rngFromSeed('changeSet-invert');
    const n = (k: number): number => Math.floor(rand() * k);
    for (let round = 0; round < 50; round += 1) {
      const cs: ChangeSet = {
        inserted: Array.from({ length: n(4) }, (_, i) => tx(`i${round}-${i}`, { amount: paise(100 + n(900)) })),
        updated: Array.from({ length: n(4) }, (_, i) => ({
          before: tx(`u${round}-${i}`),
          after: tx(`u${round}-${i}`, { amount: paise(100 + n(900)) }),
        })),
        deleted: Array.from({ length: n(4) }, (_, i) => tx(`d${round}-${i}`)),
        otherRows: Array.from({ length: n(4) }, (_, i) =>
          row('payees', `p${round}-${i}`, n(2) ? { c: n(9) } : null, n(2) ? { c: n(9) } : null),
        ),
      };
      expect(invertChangeSet(invertChangeSet(cs))).toEqual(cs);
    }
  });
});

describe('applyOrder', () => {
  it('inserts a deleted parent before both backs when undoing a delete', () => {
    const parent = tx('parent');
    const back1 = tx('back1', { kind: 'back', backOfId: 'parent' });
    const back2 = tx('back2', { kind: 'back', backOfId: 'parent' });
    for (const deleted of [[back1, back2, parent], [parent, back2, back1]]) {
      const order = names(applyOrder(invertChangeSet({ ...empty, deleted })));
      expect(order[0]).toBe('insertTransaction:parent');
      expect(order.slice(1).sort()).toEqual(['insertTransaction:back1', 'insertTransaction:back2']);
    }
  });

  it('deletes backs before their parent on a forward delete', () => {
    const parent = tx('parent');
    const back1 = tx('back1', { kind: 'back', backOfId: 'parent' });
    const back2 = tx('back2', { kind: 'back', backOfId: 'parent' });
    const order = names(applyOrder({ ...empty, deleted: [parent, back1, back2] }));
    expect(order[2]).toBe('deleteTransaction:parent');
  });

  it('inverts a merge-shaped set: category first, then exactly the 12 transaction updates', () => {
    const updated = Array.from({ length: 12 }, (_, i) => ({
      before: tx(`t${i}`, { categoryId: 'src' }),
      after: tx(`t${i}`, { categoryId: 'dst' }),
    }));
    const cs: ChangeSet = {
      inserted: [],
      updated,
      deleted: [],
      otherRows: [
        row('payees', 'p1', { usual_category_id: 'src' }, { usual_category_id: 'dst' }),
        row('payees', 'p2', { usual_category_id: 'src' }, { usual_category_id: 'dst' }),
        row('spending_limits', 'l1', { category_id: 'src' }, null),
        row('categories', 'src', { name: 'Src' }, null),
      ],
    };
    const order = names(applyOrder(invertChangeSet(cs)));
    expect(order[0]).toBe('insertRow:categories:src');
    expect(order[1]).toBe('insertRow:spending_limits:l1');
    const txUpdates = order.filter((s) => s.startsWith('updateTransaction:'));
    expect([...txUpdates].sort()).toEqual(updated.map((u) => `updateTransaction:${u.after.id}`).sort());
    expect(order.filter((s) => s.startsWith('updateRow:payees:')).length).toBe(2);
    const lastTx = Math.max(...order.map((s, i) => (s.startsWith('updateTransaction') ? i : -1)));
    const firstRow = order.findIndex((s) => s.startsWith('updateRow'));
    expect(lastTx).toBeLessThan(firstRow);
  });

  it('undoes same-rank updates in reverse order, so a unique key is never held twice (uq_limit_active)', () => {
    // Forward: limit A switched off, then limit B on the same category switched on.
    const cs: ChangeSet = {
      ...empty,
      otherRows: [
        row('spending_limits', 'A', { is_active: 1 }, { is_active: 0 }),
        row('spending_limits', 'B', { is_active: 0 }, { is_active: 1 }),
      ],
    };
    // Undo must switch B off before it switches A back on.
    expect(names(applyOrder(invertChangeSet(cs)))).toEqual(['updateRow:spending_limits:B', 'updateRow:spending_limits:A']);
  });

  it('puts a limit delete before its category delete on a forward write', () => {
    const cs: ChangeSet = {
      ...empty,
      otherRows: [
        row('categories', 'c', { name: 'C' }, null),
        row('accounts', 'a', { name: 'A' }, null),
        row('payees', 'p', { name: 'P' }, null),
        row('commitments', 'm', { name: 'M' }, null),
        row('spending_limits', 'l', { amount: 1 }, null),
      ],
    };
    expect(names(applyOrder(cs))).toEqual([
      'deleteRow:spending_limits:l',
      'deleteRow:commitments:m',
      'deleteRow:payees:p',
      'deleteRow:categories:c',
      'deleteRow:accounts:a',
    ]);
  });

  it('orders all six phases', () => {
    const cs: ChangeSet = {
      inserted: [tx('new')],
      updated: [{ before: tx('u'), after: tx('u', { note: 'n' }) }],
      deleted: [tx('gone')],
      otherRows: [
        row('spending_limits', 'l', null, { a: 1 }),
        row('commitments', 'm', null, { a: 1 }),
        row('accounts', 'a', null, { a: 1 }),
        row('categories', 'c', null, { a: 1 }),
        row('payees', 'p', null, { a: 1 }),
        row('payees', 'p0', { a: 1 }, { a: 2 }),
        row('payees', 'p9', { a: 1 }, null),
      ],
    };
    expect(names(applyOrder(cs))).toEqual([
      'insertRow:accounts:a',
      'insertRow:categories:c',
      'insertRow:payees:p',
      'insertRow:commitments:m',
      'insertRow:spending_limits:l',
      'insertTransaction:new',
      'updateTransaction:u',
      'updateRow:payees:p0',
      'deleteTransaction:gone',
      'deleteRow:payees:p9',
    ]);
  });

  it('applying a set then its inverse restores the row set (seeded model check)', () => {
    const rand = rngFromSeed('changeSet-roundtrip');
    for (let round = 0; round < 30; round += 1) {
      const store = new Map<string, Transaction>();
      const parents = Array.from({ length: 5 }, (_, i) => tx(`p${i}`));
      const backs = parents.slice(0, 3).map((p, i) => tx(`b${i}`, { kind: 'back', backOfId: p.id }));
      for (const t of [...parents, ...backs]) store.set(t.id, t);
      const original = new Map(store);
      const doomed = parents.filter(() => rand() < 0.5);
      const doomedIds = new Set(doomed.map((p) => p.id));
      const deleted = [...doomed, ...backs.filter((b) => doomedIds.has(b.backOfId as string))];
      const updated = parents
        .filter((p) => !doomedIds.has(p.id))
        .map((p) => ({ before: p, after: tx(p.id, { note: 'e' }) }));
      const cs: ChangeSet = { ...empty, deleted, updated, inserted: [tx(`n${round}`)] };

      const run = (c: ChangeSet): void => {
        for (const s of applyOrder(c)) {
          if (s.op === 'insertTransaction') {
            if (s.transaction.backOfId !== null && !store.has(s.transaction.backOfId)) throw new Error('FK');
            store.set(s.transaction.id, s.transaction);
          } else if (s.op === 'updateTransaction') {
            expect(store.get(s.after.id)).toEqual(s.before);
            store.set(s.after.id, s.after);
          } else if (s.op === 'deleteTransaction') {
            for (const t of store.values()) if (t.backOfId === s.transaction.id) throw new Error('RESTRICT');
            store.delete(s.transaction.id);
          }
        }
      };
      run(cs);
      run(invertChangeSet(cs));
      expect(store).toEqual(original);
    }
  });
});

describe('balance_checks rows depend on transactions (Phase 3 T01)', () => {
  const check = (id: string, before: RowChange['before'], after: RowChange['after']) => row('balance_checks', id, before, after);

  it('forward fix: the correction is inserted before the check row that names it', () => {
    const cs: ChangeSet = { ...empty, inserted: [tx('c', { kind: 'correction' })], otherRows: [check('k', null, { resulting_transaction_id: 'c' })] };
    expect(names(applyOrder(cs))).toEqual(['insertTransaction:c', 'insertRow:balance_checks:k']);
  });

  it('inverse of a fix: the check row is deleted before its correction', () => {
    const cs: ChangeSet = { ...empty, inserted: [tx('c', { kind: 'correction' })], otherRows: [check('k', null, { resulting_transaction_id: 'c' })] };
    expect(names(applyOrder(invertChangeSet(cs)))).toEqual(['deleteRow:balance_checks:k', 'deleteTransaction:c']);
  });

  it('a check update runs before the correction it stops naming is deleted', () => {
    const cs: ChangeSet = {
      ...empty,
      deleted: [tx('c', { kind: 'correction' })],
      otherRows: [check('k', { resulting_transaction_id: 'c' }, { resulting_transaction_id: null })],
    };
    expect(names(applyOrder(cs))).toEqual(['updateRow:balance_checks:k', 'deleteTransaction:c']);
  });

  it('undo of a correction delete: the correction is inserted again before the check names it', () => {
    const cs: ChangeSet = {
      ...empty,
      deleted: [tx('c', { kind: 'correction' })],
      otherRows: [check('k', { resulting_transaction_id: 'c' }, { resulting_transaction_id: null })],
    };
    expect(names(applyOrder(invertChangeSet(cs)))).toEqual(['insertTransaction:c', 'updateRow:balance_checks:k']);
  });

  it('an account deleted with its check rows: checks go first; the inverse inserts the account first', () => {
    const cs: ChangeSet = { ...empty, otherRows: [row('accounts', 'a', { a: 1 }, null), check('k', { a: 1 }, null)] };
    expect(names(applyOrder(cs))).toEqual(['deleteRow:balance_checks:k', 'deleteRow:accounts:a']);
    expect(names(applyOrder(invertChangeSet(cs)))).toEqual(['insertRow:accounts:a', 'insertRow:balance_checks:k']);
  });

  it('account and payee rows keep their Phase 2 places around the check rows', () => {
    const cs: ChangeSet = {
      inserted: [tx('new')],
      updated: [],
      deleted: [tx('gone')],
      otherRows: [
        check('k1', null, { a: 1 }),
        row('accounts', 'a', null, { a: 1 }),
        check('k2', { a: 1 }, null),
        row('payees', 'p9', { a: 1 }, null),
      ],
    };
    expect(names(applyOrder(cs))).toEqual([
      'insertRow:accounts:a',
      'insertTransaction:new',
      'insertRow:balance_checks:k1',
      'deleteRow:balance_checks:k2',
      'deleteTransaction:gone',
      'deleteRow:payees:p9',
    ]);
  });
});

describe('commitment rows (Phase 5 T03)', () => {
  const commitment = row('commitments', 'm', null, { a: 1 });
  const history = row('commitment_amount_history', 'h', null, { a: 1 });
  const occurrence = row('commitment_occurrences', 'o', null, { matched_transaction_id: 't' });

  it('an occurrence is inserted after the transaction it links, and deleted before it', () => {
    const cs: ChangeSet = { ...empty, inserted: [tx('t')], otherRows: [occurrence, history, commitment] };
    expect(names(applyOrder(cs))).toEqual([
      'insertRow:commitments:m',
      'insertRow:commitment_amount_history:h',
      'insertTransaction:t',
      'insertRow:commitment_occurrences:o',
    ]);
    expect(names(applyOrder(invertChangeSet(cs)))).toEqual([
      'deleteRow:commitment_occurrences:o',
      'deleteTransaction:t',
      'deleteRow:commitment_amount_history:h',
      'deleteRow:commitments:m',
    ]);
  });

  it('an occurrence update that drops a link runs before that transaction is deleted, and relinks after it is back', () => {
    const cs: ChangeSet = {
      ...empty,
      deleted: [tx('t')],
      otherRows: [row('commitment_occurrences', 'o', { matched_transaction_id: 't' }, { matched_transaction_id: null })],
    };
    expect(names(applyOrder(cs))).toEqual(['updateRow:commitment_occurrences:o', 'deleteTransaction:t']);
    expect(names(applyOrder(invertChangeSet(cs)))).toEqual(['insertTransaction:t', 'updateRow:commitment_occurrences:o']);
  });
});
