import { buildD02 } from '../../testfixtures/d02';
import type { Account, Category, Transaction } from '../entities';
import {
  groupByDay, inCategoryMetrics, isIncomeRow, isPickableCategory, isSpendRow, matchesAmountDigits, matchesSearch, matchesText,
  rankQuickCategories, summarize,
} from '../listing';
import { paise } from '../money';

const acc = (id: string, cls: Account['class'], subtype: Account['subtype'] = 'bank'): Account => ({
  id, name: id, icon: 'bank', class: cls, subtype, countsAsAvailable: cls === 'asset', dueDay: null,
  isSystem: false, isArchived: false, isPrivate: false, sortOrder: 0, createdAt: 't', updatedAt: 't',
});
const accounts = [acc('bank', 'asset'), acc('card', 'owed', 'card')];
let n = 0;
const tx = (p: Partial<Transaction> & Pick<Transaction, 'kind' | 'amount'>): Transaction => ({
  id: `t${++n}`, date: '2026-08-01', time: null, fromAccountId: null, toAccountId: null, categoryId: null,
  payeeId: null, note: null, essential: null, repeating: null, backOfId: null, commitmentId: null, groupId: null,
  outsideLabel: null, excludeFromTypical: false, createdAt: 't', updatedAt: 't', ...p,
});

describe('row classes (doc 04 §4-5)', () => {
  test('out, back and a correction with a from side are spend rows', () => {
    expect(isSpendRow(tx({ kind: 'out', amount: paise(1) }))).toBe(true);
    expect(isSpendRow(tx({ kind: 'back', amount: paise(1) }))).toBe(true);
    expect(isSpendRow(tx({ kind: 'correction', amount: paise(1), fromAccountId: 'bank' }))).toBe(true);
    expect(isSpendRow(tx({ kind: 'move', amount: paise(1) }))).toBe(false);
  });
  test('income: in, and a correction into an asset; the owed-less correction counts nowhere (D-18a)', () => {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    expect(isIncomeRow(tx({ kind: 'in', amount: paise(1) }), byId)).toBe(true);
    expect(isIncomeRow(tx({ kind: 'correction', amount: paise(1), toAccountId: 'bank' }), byId)).toBe(true);
    const owedLess = tx({ kind: 'correction', amount: paise(1), toAccountId: 'card' });
    expect(isIncomeRow(owedLess, byId)).toBe(false);
    expect(isSpendRow(owedLess)).toBe(false);
  });
});

describe('inCategoryMetrics (INV-09, D-19a, T-65)', () => {
  test('out and back count; both correction sides do not', () => {
    expect(inCategoryMetrics(tx({ kind: 'out', amount: paise(1), fromAccountId: 'bank' }))).toBe(true);
    expect(inCategoryMetrics(tx({ kind: 'back', amount: paise(1), toAccountId: 'bank' }))).toBe(true);
    expect(inCategoryMetrics(tx({ kind: 'correction', amount: paise(1), fromAccountId: 'bank' }))).toBe(false);
    expect(inCategoryMetrics(tx({ kind: 'correction', amount: paise(1), toAccountId: 'bank' }))).toBe(false);
  });
  test('move, in and start do not count', () => {
    for (const kind of ['move', 'in', 'start'] as const) expect(inCategoryMetrics(tx({ kind, amount: paise(1) }))).toBe(false);
  });
});

describe('summarize', () => {
  test('counts, spent net of backs, cameBack, received', () => {
    const rows = [
      tx({ kind: 'out', amount: paise(10000) }),
      tx({ kind: 'out', amount: paise(5000) }),
      tx({ kind: 'back', amount: paise(2000) }),
      tx({ kind: 'in', amount: paise(70000) }),
      tx({ kind: 'move', amount: paise(999) }),
      tx({ kind: 'correction', amount: paise(300), fromAccountId: 'bank' }),
      tx({ kind: 'correction', amount: paise(400), toAccountId: 'bank' }),
      tx({ kind: 'correction', amount: paise(900), toAccountId: 'card' }),
    ];
    expect(summarize(rows, accounts)).toEqual({
      count: 8, spent: paise(10000 + 5000 - 2000 + 300), cameBack: paise(2000), received: paise(70000 + 400),
    });
  });
  test('start rows are not counted', () => {
    const rows = [tx({ kind: 'start', amount: paise(500), toAccountId: 'bank' }), tx({ kind: 'out', amount: paise(100) })];
    expect(summarize(rows, accounts).count).toBe(1);
  });
  test('D-02 August rows: spent equals the manifest oracle', () => {
    const spec = buildD02();
    const rows = spec.transactions
      .filter((t) => t.date.startsWith('2026-08'))
      .map((t) => tx({ kind: t.kind as Exclude<typeof t.kind, 'check'>, amount: t.amount, date: t.date, fromAccountId: t.from, toAccountId: t.to })); // D-02 has no checks
    let independent = 0;
    for (const r of rows) {
      if (r.kind === 'out') independent += r.amount;
      if (r.kind === 'back') independent -= r.amount;
    }
    const s = summarize(rows, spec.accounts.map((a) => acc(a.name, a.subtype === 'card' ? 'owed' : 'asset')));
    expect(rows.length).toBeGreaterThan(0);
    expect(s.spent).toBe(independent);
    expect(s.spent).toBe(spec.manifest.spentByMonth['2026-08']);
    expect(s.count).toBe(rows.length);
  });
});

describe('groupByDay', () => {
  test('newest day first, day total net of backs, non-spend rows add nothing', () => {
    const a = tx({ kind: 'out', amount: paise(500), date: '2026-08-02', time: '09:00' });
    const b = tx({ kind: 'back', amount: paise(200), date: '2026-08-02', time: '10:00' });
    const c = tx({ kind: 'in', amount: paise(9000), date: '2026-08-02', time: '08:00' });
    const d = tx({ kind: 'out', amount: paise(100), date: '2026-07-31' });
    const g = groupByDay([d, a, c, b]);
    expect(g.map((x) => x.date)).toEqual(['2026-08-02', '2026-07-31']);
    expect(g[0].rows.map((r) => r.id)).toEqual([b.id, a.id, c.id]);
    expect(g[0].spent).toBe(paise(300));
    expect(g[1].spent).toBe(paise(100));
  });
});

describe('rankQuickCategories', () => {
  const DEFAULT_NAMES: Record<string, string> = {'food': 'Food & Groceries', 'eating_out': 'Eating Out', 'transport': 'Transport', 'home_rent': 'Home & Rent', 'bills': 'Bills & Utilities', 'health': 'Health', 'shopping': 'Shopping', 'entertainment': 'Entertainment', 'subs': 'Subscriptions', 'family': 'Family & Gifts', 'other': 'Other', 'salary': 'Salary'};
  const cat = (id: string, icon: string, order: number, kind: Category['kind'] = 'out', isSystem = false): Category => ({
    id, name: DEFAULT_NAMES[icon] ?? id, icon: icon as Category['icon'], kind, essentialDefault: false, repeatingDefault: false, isSystem,
    sortOrder: order, createdAt: 't', updatedAt: 't',
  });
  const cats = [
    cat('c_food', 'food', 1), cat('c_eat', 'eating_out', 2), cat('c_tr', 'transport', 3), cat('c_home', 'home_rent', 4),
    cat('c_bills', 'bills', 5), cat('c_health', 'health', 6), cat('c_shop', 'shopping', 7), cat('c_ent', 'entertainment', 8),
    cat('c_subs', 'subs', 9), cat('c_fam', 'family', 10), cat('c_other', 'other', 11), cat('c_sal', 'salary', 12, 'in'),
    cat('c_sys', 'other', 0, 'out', true),
  ];
  test('with no use: prototype group order, 7 at most, no system category', () => {
    expect(rankQuickCategories([], cats, 'out', '2026-08-16')).toEqual([
      'c_food', 'c_eat', 'c_tr', 'c_shop', 'c_home', 'c_bills', 'c_subs',
    ]);
  });
  test('a category used 5 times beats one used once; ties go to the most recent', () => {
    const uses = [
      ...Array.from({ length: 5 }, () => ({ categoryId: 'c_health', date: '2026-08-01' })),
      { categoryId: 'c_fam', date: '2026-08-10' },
      { categoryId: 'c_ent', date: '2026-08-12' },
    ];
    expect(rankQuickCategories(uses, cats, 'out', '2026-08-16').slice(0, 3)).toEqual(['c_health', 'c_ent', 'c_fam']);
  });
  test('uses older than 90 days, other kinds and system categories are ignored; income uses its own list', () => {
    const uses = [
      { categoryId: 'c_health', date: '2026-05-01' },
      { categoryId: 'c_sys', date: '2026-08-10' },
      { categoryId: 'c_sal', date: '2026-08-10' },
    ];
    expect(rankQuickCategories(uses, cats, 'out', '2026-08-16')[0]).toBe('c_food');
    expect(rankQuickCategories(uses, cats, 'out', '2026-08-16')).not.toContain('c_sys');
    expect(rankQuickCategories(uses, cats, 'in', '2026-08-16')).toEqual(['c_sal']);
  });
  test('a full tie on count and last use goes to list order, then id', () => {
    const uses = [
      { categoryId: 'c_fam', date: '2026-08-10' },
      { categoryId: 'c_health', date: '2026-08-10' },
    ];
    expect(rankQuickCategories(uses, cats, 'out', '2026-08-16').slice(0, 2)).toEqual(['c_health', 'c_fam']);
    const twin = [cat('b', 'other', 5), cat('a', 'other', 5)];
    twin[0] = { ...twin[0], name: 'X' };
    twin[1] = { ...twin[1], name: 'Y' };
    const u2 = [{ categoryId: 'b', date: '2026-08-10' }, { categoryId: 'a', date: '2026-08-10' }];
    expect(rankQuickCategories(u2, twin, 'out', '2026-08-16')).toEqual(['a', 'b']);
  });
  test('a user category that reuses a default icon does not jump the top-up order', () => {
    const mine = { ...cat('c_mine', 'food', 0), name: 'My snacks' };
    const r = rankQuickCategories([], [mine, ...cats], 'out', '2026-08-16');
    expect(r[0]).toBe('c_food');
    expect(r.indexOf('c_mine')).toBe(-1);
  });
  test('"Interest & charges" is pickable for Spent only; Not recorded and other system rows never are (BD-31, BD-55)', () => {
    const interest = cat('interest', 'interest', 0, 'out', true);
    expect(isPickableCategory(interest, 'out')).toBe(true);
    expect(isPickableCategory(interest, 'in')).toBe(false);
    expect(isPickableCategory(cat('not_recorded', 'not_recorded', 0, 'out', true), 'out')).toBe(false);
    expect(isPickableCategory(cat('c_sys', 'other', 0, 'out', true), 'out')).toBe(false);
    expect(isPickableCategory(cat('c_sal', 'salary', 1, 'in'), 'in')).toBe(true);
    expect(isPickableCategory(cat('c_sal', 'salary', 1, 'in'), 'out')).toBe(false);
  });
  test('"Interest & charges" joins the quick grid only by use, never by top-up (BD-55)', () => {
    const interest = cat('interest', 'interest', 0, 'out', true);
    expect(rankQuickCategories([], [interest, cats[0]], 'out', '2026-08-16')).toEqual(['c_food']);
    const used = [{ categoryId: 'interest', date: '2026-08-10' }];
    expect(rankQuickCategories(used, [interest, cats[0]], 'out', '2026-08-16')).toEqual(['interest', 'c_food']);
  });
  test('a use exactly 90 days back still counts', () => {
    const r = rankQuickCategories([{ categoryId: 'c_health', date: '2026-05-18' }], cats, 'out', '2026-08-16');
    expect(r[0]).toBe('c_health');
  });
});

describe('matchesText (doc 17 §1, Q-6)', () => {
  const row = tx({ kind: 'out', amount: paise(100), note: 'Birthday treat' });
  const names = { payee: 'Café Coffee Day', category: 'Eating Out' };
  test('payee, note and category name are searched', () => {
    expect(matchesText(row, names, 'coffee')).toBe(true);
    expect(matchesText(row, names, 'birthday')).toBe(true);
    expect(matchesText(row, names, 'eating')).toBe(true);
    expect(matchesText(row, names, 'zzz')).toBe(false);
  });
  test('"cafe" finds "Café"; case and punctuation do not matter', () => {
    expect(matchesText(row, names, 'cafe')).toBe(true);
    expect(matchesText(row, { payee: 'D-Mart', category: null }, 'DMART')).toBe(true);
  });
  test('minimum 2 characters', () => {
    expect(matchesText(row, names, 'c')).toBe(false);
    expect(matchesText(row, names, ' c ')).toBe(false);
    expect(matchesText(row, names, 'ca')).toBe(true);
  });
  test('still works when String.prototype.normalize throws', () => {
    const original = String.prototype.normalize;
    String.prototype.normalize = () => {
      throw new RangeError('boom');
    };
    try {
      expect(matchesText(row, names, 'coffee')).toBe(true);
      expect(matchesText(row, names, 'Café')).toBe(true);
    } finally {
      String.prototype.normalize = original;
    }
  });
  test('a missing payee or note is not searched as the word "null"', () => {
    expect(matchesText(tx({ kind: 'out', amount: paise(1) }), { payee: null, category: null }, 'null')).toBe(false);
  });
});

describe('matchesSearch', () => {
  const row = tx({ kind: 'in', amount: paise(34050), note: 'salary' });
  const names = { payee: null, category: null };
  test('text matches either way; the amount matches only when not masked', () => {
    expect(matchesSearch(row, names, '340', false)).toBe(true);
    expect(matchesSearch(row, names, '340', true)).toBe(false);
    expect(matchesSearch(row, names, 'salary', true)).toBe(true);
  });
});

describe('matchesAmountDigits (BD-04, D-25)', () => {
  const a = paise(34050);
  test('340, 34050 and 340.50 all find 340.50; commas ignored', () => {
    for (const q of ['340', '34050', '340.50', '340.5']) expect(matchesAmountDigits(a, q)).toBe(true);
    expect(matchesAmountDigits(paise(340000), '3,400')).toBe(true);
  });
  test('340 finds 3,400 and 340.50 (digit substring)', () => {
    expect(matchesAmountDigits(paise(340000), '340')).toBe(true);
    expect(matchesAmountDigits(paise(34000), '340')).toBe(true);
  });
  test('340.50 does not round to 341', () => {
    expect(matchesAmountDigits(a, '341')).toBe(false);
  });
  test('a non-numeric or empty query never matches', () => {
    expect(matchesAmountDigits(a, 'abc')).toBe(false);
    expect(matchesAmountDigits(a, '')).toBe(false);
    expect(matchesAmountDigits(a, '3a')).toBe(false);
  });
});
