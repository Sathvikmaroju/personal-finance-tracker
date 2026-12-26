import type { Account, Category, Transaction } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import { MASKED, MASKED_LABEL } from '../../format/money';
import { buildAccountDetailModel, RECENT_LIMIT } from '../accountDetailModel';
import type { RowContext } from '../transactionListModel';

const stamp = '2026-08-16T12:00:00+05:30';

function account(extra: Partial<Account> = {}): Account {
  return {
    id: 'a1', name: 'HDFC Bank', icon: 'bank', class: 'asset', subtype: 'bank', countsAsAvailable: true, dueDay: null,
    isSystem: false, isArchived: false, isPrivate: false, sortOrder: 0, createdAt: stamp, updatedAt: stamp, ...extra,
  };
}
const food: Category = { id: 'food', name: 'Food', icon: 'food', kind: 'out', essentialDefault: false, repeatingDefault: false, isSystem: false, sortOrder: 0, createdAt: stamp, updatedAt: stamp };

function tx(n: number): Transaction {
  return {
    id: `t${n}`, kind: 'out', amount: paise(10000 + n), date: '2026-08-16', time: null, fromAccountId: 'a1', toAccountId: null,
    categoryId: 'food', payeeId: null, note: null, essential: null, repeating: null, backOfId: null, commitmentId: null,
    groupId: null, outsideLabel: null, excludeFromTypical: false, createdAt: stamp, updatedAt: stamp,
  };
}

function ctx(a: Account, hideAll = false): RowContext {
  return { accounts: new Map([[a.id, a]]), categories: new Map([[food.id, food]]), payeeNames: {}, parentOf: {}, refunds: {}, hideAll, showNotes: false, today: '2026-08-16' };
}

describe('buildAccountDetailModel (S-12, G-61)', () => {
  it('labels an asset "Balance" and shows its formatted balance', () => {
    const a = account();
    const m = buildAccountDetailModel(a, paise(4250000), [], ctx(a));
    expect(m.heroLabel).toBe('Balance');
    expect(m.heroValue).toBe('₹42,500');
  });

  it('reads "owed ₹X" for an owed account and "₹X in credit" when prepaid (BD-11)', () => {
    const card = account({ class: 'owed', subtype: 'card' });
    const owed = buildAccountDetailModel(card, paise(-1840000), [], ctx(card));
    expect(owed.heroLabel).toBe('You owe');
    expect(owed.heroValue).toBe('₹18,400');
    const credit = buildAccountDetailModel(card, paise(50000), [], ctx(card));
    expect(credit.heroLabel).toBe('Balance');
    expect(credit.heroValue).toBe('₹500 in credit');
  });

  it('titles a row by its payee and gives the date as its sub line (prototype 3806)', () => {
    const a = account();
    const rows = [tx(1), { ...tx(2), date: '2026-08-15' }, { ...tx(3), date: '2026-08-10' }];
    const m = buildAccountDetailModel(a, paise(0), rows, { ...ctx(a), payeeNames: { t1: 'Big Bazaar' } });
    expect(m.rows[0].title).toBe('Big Bazaar');
    expect(m.rows.map((r) => r.sub)).toEqual(['Today', 'Yesterday', '10 Aug']);
  });

  it('masks a private account and Hide all, and prefixes the private label', () => {
    const priv = account({ isPrivate: true });
    const received = { ...tx(1), kind: 'in' as const, fromAccountId: null, toAccountId: 'a1' };
    const m = buildAccountDetailModel(priv, paise(80000), [received, tx(2)], ctx(priv));
    expect(m.heroLabel).toBe('Private balance · Balance');
    expect(m.heroValue).toBe(MASKED);
    expect(m.heroSpoken).toBe(MASKED_LABEL);
    expect(m.rows[0].amount).toBe(MASKED); // Received is masked (D-05c)
    expect(m.rows[1].amount).not.toBe(MASKED); // a spend is not
    const plain = account();
    expect(buildAccountDetailModel(plain, paise(80000), [], ctx(plain, true)).heroValue).toBe(MASKED);
  });

  it('keeps at most 12 rows in the order given, with no running balance', () => {
    const a = account();
    const rows = Array.from({ length: 15 }, (_, i) => tx(i + 1));
    const m = buildAccountDetailModel(a, paise(0), rows, ctx(a));
    expect(m.rows).toHaveLength(RECENT_LIMIT);
    expect(m.rows.map((r) => r.id)).toEqual(rows.slice(0, 12).map((r) => r.id));
    expect(Object.keys(m.rows[0]).sort()).toEqual(['amount', 'iconName', 'id', 'label', 'sub', 'title', 'tone']);
  });

  it('flags an archived account', () => {
    const a = account({ isArchived: true });
    expect(buildAccountDetailModel(a, paise(0), [], ctx(a)).archived).toBe(true);
  });
});
