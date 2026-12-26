import type { Account, Category, Transaction } from '../../entities';
import { summarize } from '../../listing';
import { paise } from '../../money';
import type { ReportRow } from '../../reports';
import { dailySpent, drillFigures, isMustPay, matchesDrill, periodFigures } from '../periodMetrics';
import { categoryShares, topThree } from '../shares';

const acc = (id: string, cls: Account['class'], subtype: Account['subtype']): Account => ({
  id, name: id, icon: 'bank', class: cls, subtype, countsAsAvailable: cls === 'asset', dueDay: null,
  isSystem: false, isArchived: false, isPrivate: false, sortOrder: 0, createdAt: 't', updatedAt: 't',
});
const accounts = [acc('bank', 'asset', 'bank'), acc('cash', 'asset', 'cash'), acc('card', 'owed', 'card')];

const cat = (id: string, essentialDefault: boolean, kind: Category['kind'] = 'out'): Category => ({
  id, name: id, icon: 'other', kind, essentialDefault, repeatingDefault: false,
  isSystem: id === 'not_recorded', sortOrder: 0, createdAt: 't', updatedAt: 't',
});
const categories = [
  cat('food', true), cat('rent', true), cat('fun', false), cat('travel', false),
  cat('not_recorded', false), cat('salary', false, 'in'),
];
const byId = new Map(categories.map((c) => [c.id, c] as const));

/** Whole rupees as paise. */
const r = (rupees: number) => paise(rupees * 100);

let n = 0;
const row = (p: Partial<ReportRow> & Pick<ReportRow, 'kind' | 'amount'>): ReportRow => ({
  id: `t${++n}`, date: '2026-08-10', fromAccountId: null, toAccountId: null, categoryId: null, payeeId: null,
  essential: null, backOfId: null, parentCategoryId: null, parentPayeeId: null, ...p,
});
const out = (rupees: number, categoryId: string, p: Partial<ReportRow> = {}) =>
  row({ kind: 'out', amount: r(rupees), fromAccountId: 'bank', categoryId, ...p });
const back = (rupees: number, parentCategoryId: string, p: Partial<ReportRow> = {}) =>
  row({ kind: 'back', amount: r(rupees), toAccountId: 'bank', backOfId: 'parent', parentCategoryId, ...p });
const income = (rupees: number, p: Partial<ReportRow> = {}) =>
  row({ kind: 'in', amount: r(rupees), toAccountId: 'bank', categoryId: 'salary', ...p });
const spentFix = (rupees: number, p: Partial<ReportRow> = {}) =>
  row({ kind: 'correction', amount: r(rupees), fromAccountId: 'bank', categoryId: 'not_recorded', ...p });
const receivedFix = (rupees: number) =>
  row({ kind: 'correction', amount: r(rupees), toAccountId: 'cash', categoryId: 'not_recorded' });
const owedLess = (rupees: number) =>
  row({ kind: 'correction', amount: r(rupees), toAccountId: 'card', categoryId: 'not_recorded' });

/** The hand-made month of the plan's Task 2 Step 1. */
const month = () => [
  out(4000, 'food'),
  out(1000, 'fun'),
  back(500, 'fun'), // the purchase was bought last month: it still counts under Fun, in this month (doc 04 §4)
  spentFix(300),
  receivedFix(200),
  owedLess(100),
  income(10000),
  row({ kind: 'move', amount: r(700), fromAccountId: 'bank', toAccountId: 'cash' }),
  row({ kind: 'start', amount: r(900), toAccountId: 'bank' }),
];

describe('periodFigures (doc 06 M-04 to M-09)', () => {
  it('computes the hand-made month; the owed-less correction is in no figure (D-18a)', () => {
    expect(periodFigures(month(), accounts, categories)).toEqual({
      spent: r(4800),
      received: r(10200),
      kept: r(5400),
      keptPct: { numerator: r(5400), denominator: r(10200), percent: 53 },
      notRecordedOut: r(300),
      notRecordedIn: r(200),
      mustPay: r(4000),
      flexible: r(500),
      categories: [
        { categoryId: 'food', amount: r(4000), mustPay: true },
        { categoryId: 'fun', amount: r(500), mustPay: false },
      ],
      mustPayCategoryIds: ['food'],
      count: 8,
    });
  });

  it('level-2 lines add up: must-pay + flexible + fixes = spent, and categories + fixes = spent', () => {
    const f = periodFigures(month(), accounts, categories);
    expect(f.mustPay + f.flexible + f.notRecordedOut).toBe(f.spent);
    expect(f.categories.reduce((sum, c) => sum + c.amount, 0) + f.notRecordedOut).toBe(f.spent);
    expect(categoryShares(f.categories)?.denominator).toBe(f.spent - f.notRecordedOut);
  });

  it('Spent and Received are the figures of the Transactions list summary over the same rows (P1-14)', () => {
    const rows = month();
    const asTransactions: Transaction[] = rows.map((x) => ({
      ...x, time: null, note: null, repeating: null, commitmentId: null, groupId: null, outsideLabel: null,
      excludeFromTypical: false, createdAt: 't', updatedAt: 't',
    }));
    const list = summarize(asTransactions, accounts);
    const f = periodFigures(rows, accounts, categories);
    expect([f.spent, f.received, f.count]).toEqual([list.spent, list.received, list.count]);
  });

  it('orders categories by amount, largest first, then by id', () => {
    const f = periodFigures([out(100, 'travel'), out(300, 'rent'), out(100, 'fun'), out(50, 'food'), out(60, 'food')], accounts, categories);
    expect(f.categories.map((c) => c.categoryId)).toEqual(['rent', 'food', 'fun', 'travel']);
    expect(f.mustPayCategoryIds).toEqual(['rent', 'food']);
  });

  it('keeps a category whose backs cover or exceed its spending, as zero or negative', () => {
    const f = periodFigures([out(200, 'fun'), back(200, 'fun'), back(1000, 'travel')], accounts, categories);
    expect(f.categories).toEqual([
      { categoryId: 'fun', amount: r(0), mustPay: false },
      { categoryId: 'travel', amount: r(-1000), mustPay: false },
    ]);
    expect(f.spent).toBe(r(-1000));
  });

  it('zero income: keptPct is null, never 0% (T-45)', () => {
    const f = periodFigures([out(100, 'food')], accounts, categories);
    expect(f.received).toBe(r(0));
    expect(f.kept).toBe(r(-100));
    expect(f.keptPct).toBeNull();
  });

  it('money back above spending: Spent is negative and Kept % is above 100 (T-46)', () => {
    const f = periodFigures([out(1000, 'food'), back(3000, 'fun'), income(5000)], accounts, categories);
    expect(f.spent).toBe(r(-2000));
    expect(f.kept).toBe(r(7000));
    expect(f.keptPct?.percent).toBe(140);
    expect(categoryShares(f.categories)).toBeNull();
    expect(topThree(f.categories)).toBeNull();
  });

  it('spending above income: Kept and Kept % are negative', () => {
    const f = periodFigures([out(1500, 'food'), income(1000)], accounts, categories);
    expect(f.kept).toBe(r(-500));
    expect(f.keptPct?.percent).toBe(-50);
  });

  it('top-3 = the three largest over Spent without corrections (T-47)', () => {
    const f = periodFigures([out(4000, 'rent'), out(3000, 'food'), out(2000, 'fun'), out(1000, 'travel'), spentFix(500)], accounts, categories);
    expect(f.spent).toBe(r(10500));
    expect(topThree(f.categories)).toEqual({ numerator: r(9000), denominator: r(10000), percent: 90 });
  });

  it('corrections are in no share (T-65)', () => {
    const f = periodFigures([out(100, 'food'), spentFix(900), receivedFix(50)], accounts, categories);
    expect(f.categories.map((c) => c.categoryId)).toEqual(['food']);
    expect(categoryShares(f.categories)?.shares).toEqual([{ categoryId: 'food', amount: r(100), percent: 100 }]);
  });

  it('an empty period is all zeros with no categories', () => {
    const f = periodFigures([], accounts, categories);
    expect([f.spent, f.received, f.kept, f.mustPay, f.flexible, f.count]).toEqual([r(0), r(0), r(0), r(0), r(0), 0]);
    expect(f.keptPct).toBeNull();
    expect(f.categories).toEqual([]);
  });

  it('refuses a spending row with no category rather than dropping its money', () => {
    expect(() => periodFigures([back(10, 'food', { parentCategoryId: null })], accounts, categories)).toThrow('category');
  });
});

describe('isMustPay (PL4-7: the category flag decides, not the row flag)', () => {
  it('an out row marked not essential in a must-pay category still counts as must-pay', () => {
    const x = out(100, 'food', { essential: false });
    expect(isMustPay(x, byId)).toBe(true);
    expect(periodFigures([x], accounts, categories).mustPay).toBe(r(100));
  });

  it('an out row marked essential in a flexible category counts as flexible', () => {
    const x = out(100, 'fun', { essential: true });
    expect(isMustPay(x, byId)).toBe(false);
    expect(periodFigures([x], accounts, categories).flexible).toBe(r(100));
  });

  it('a back takes its purchase’s category', () => {
    expect(isMustPay(back(10, 'rent'), byId)).toBe(true);
    expect(isMustPay(back(10, 'fun'), byId)).toBe(false);
  });
});

describe('dailySpent (the calendar)', () => {
  it('gives every day of the range, net of money back, without rows outside it', () => {
    const rows = [
      out(400, 'food', { date: '2026-02-27' }),
      back(100, 'food', { date: '2026-02-27' }),
      spentFix(30, { date: '2026-03-01' }),
      back(50, 'fun', { date: '2026-03-02' }),
      income(9999, { date: '2026-02-28' }),
      out(1, 'food', { date: '2026-03-03' }),
      out(1, 'food', { date: '2026-02-26' }),
    ];
    expect(dailySpent(rows, { start: '2026-02-27', end: '2026-03-02' })).toEqual([
      { date: '2026-02-27', spent: r(300) },
      { date: '2026-02-28', spent: r(0) },
      { date: '2026-03-01', spent: r(30) },
      { date: '2026-03-02', spent: r(-50) },
    ]);
  });
});

describe('drillFigures: the domain mirror of a drill (Task 8, MT4-1)', () => {
  const AUG = { start: '2026-08-01', end: '2026-08-31' };
  const rows = () => [...month(), out(50, 'food', { date: '2026-07-31' })];

  it('scope spent: Spent, its entries and what came back, inside the range only', () => {
    expect(drillFigures(rows(), { range: AUG, scope: 'spent' }, accounts)).toEqual({ total: r(4800), count: 4, cameBack: r(500) });
  });
  it('scope received: money in and the asset to-side correction, never the owed-less one', () => {
    expect(drillFigures(rows(), { range: AUG, scope: 'received' }, accounts)).toEqual({ total: r(10200), count: 2, cameBack: r(0) });
  });
  it('a category list takes a back under its purchase category and no correction', () => {
    expect(drillFigures(rows(), { range: AUG, scope: 'spent', categoryIds: ['fun'] }, accounts)).toEqual({ total: r(500), count: 2, cameBack: r(500) });
    expect(drillFigures(rows(), { range: AUG, scope: 'spent', categoryIds: ['food'] }, accounts).total).toBe(r(4000));
    // Like the SQL filter, a correction matches only when 'not_recorded' itself is listed; no report drill lists it.
    expect(drillFigures(rows(), { range: AUG, scope: 'spent', categoryIds: ['food', 'not_recorded'] }, accounts).total).toBe(r(4300));
  });
  it('an empty category list matches no row, never every row', () => {
    expect(drillFigures(rows(), { range: AUG, scope: 'spent', categoryIds: [] }, accounts)).toEqual({ total: r(0), count: 0, cameBack: r(0) });
  });
  it('matchesDrill is the row test behind it: one day, by scope', () => {
    const byAccount = new Map(accounts.map((a) => [a.id, a] as const));
    const day = { range: { start: '2026-07-31', end: '2026-07-31' }, scope: 'spent' as const };
    expect(rows().filter((x) => matchesDrill(x, day, byAccount))).toHaveLength(1);
  });
});
