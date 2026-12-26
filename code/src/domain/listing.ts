/**
 * List maths, quick categories and search matching (doc 04 §4-5, doc 17 §1, BD-04, BD-47, prototype
 * `isSpendRow`, `quickCats`, the Transactions filter at lines 4340-4375). Pure domain code.
 */
import type { Account, AccountId, Category, CategoryId, CategoryKind, Transaction } from './entities';
import { ZERO_MONEY, absMoney, addMoney, subtractMoney, type Money } from './money';
import { DEFAULT_CATEGORIES } from './defaultCategories';
import { SYSTEM_IDS } from './entities';
import { normalizePayeeName } from './payees';
import type { IsoDate } from './time';

/** What the row classes and the summary read; a `Transaction` and a report row both fit. */
export type SummaryRow = Pick<Transaction, 'kind' | 'amount' | 'fromAccountId' | 'toAccountId'>;

/** Spent rows: `out`, `back` (it nets against Spent) and a correction that took money out. The owed-less correction is in neither list (D-18a). */
export function isSpendRow(row: Pick<Transaction, 'kind' | 'fromAccountId'>): boolean {
  return row.kind === 'out' || row.kind === 'back' || (row.kind === 'correction' && row.fromAccountId !== null);
}

/** Received rows: `in`, and a correction into an asset account. A correction into a card (owed less) counts nowhere. */
export function isIncomeRow(row: Pick<Transaction, 'kind' | 'toAccountId'>, accountsById: ReadonlyMap<AccountId, Account>): boolean {
  if (row.kind === 'in') return true;
  if (row.kind !== 'correction' || row.toAccountId === null) return false;
  return accountsById.get(row.toAccountId)?.class === 'asset';
}

/**
 * Whether a row enters category metrics: shares, limits, baselines (INV-09, D-19a). A back counts under its parent's
 * category (doc 04 §4). A correction never does.
 */
export function inCategoryMetrics(row: Pick<Transaction, 'kind'>): boolean {
  return row.kind === 'out' || row.kind === 'back';
}

export interface ListSummary {
  readonly count: number;
  /** Net of money that came back. */
  readonly spent: Money;
  readonly cameBack: Money;
  readonly received: Money;
}

/** `count` is the rows the user entered: `start` rows are not counted. */
export function summarize(rows: readonly SummaryRow[], accounts: readonly Account[]): ListSummary {
  const byId = new Map(accounts.map((a) => [a.id, a] as const));
  let spent = ZERO_MONEY;
  let cameBack = ZERO_MONEY;
  let received = ZERO_MONEY;
  let count = 0;
  for (const row of rows) {
    if (row.kind !== 'start') count += 1;
    if (isSpendRow(row)) spent = row.kind === 'back' ? subtractMoney(spent, row.amount) : addMoney(spent, row.amount);
    if (row.kind === 'back') cameBack = addMoney(cameBack, row.amount);
    if (isIncomeRow(row, byId)) received = addMoney(received, row.amount);
  }
  return { count, spent, cameBack, received };
}

export interface DayGroup {
  readonly date: IsoDate;
  readonly rows: readonly Transaction[];
  /** Spend rows of the day net of backs (P1-14). */
  readonly spent: Money;
}

/** Descending order on plain strings (ISO dates, HH:MM, ids). */
const cmpDesc = (a: string, b: string): number => (a === b ? 0 : a > b ? -1 : 1);

/** Newest day first; inside a day, latest time first, then id (prototype line 4355). */
export function groupByDay(rows: readonly Transaction[]): DayGroup[] {
  const sorted = [...rows].sort(
    (a, b) => cmpDesc(a.date, b.date) || cmpDesc(a.time ?? '', b.time ?? '') || cmpDesc(a.id, b.id),
  );
  const groups: { date: IsoDate; rows: Transaction[]; spent: Money }[] = [];
  for (const row of sorted) {
    let g = groups[groups.length - 1];
    if (g === undefined || g.date !== row.date) {
      g = { date: row.date, rows: [], spent: ZERO_MONEY };
      groups.push(g);
    }
    g.rows.push(row);
    if (isSpendRow(row)) g.spent = row.kind === 'back' ? subtractMoney(g.spent, row.amount) : addMoney(g.spent, row.amount);
  }
  return groups;
}

export const QUICK_CATEGORY_LIMIT = 7;
export const QUICK_WINDOW_DAYS = 90;

/** Prototype `catGroupDefs` (line 1400), by category icon key, which is the prototype's category id (BD-20). */
const GROUP_ORDER: Record<CategoryKind, readonly string[]> = {
  out: ['food', 'eating_out', 'transport', 'shopping', 'home_rent', 'bills', 'emi', 'subs', 'health', 'family', 'other'],
  in: ['salary', 'other_income'],
};

/** `YYYY-MM-DD` shifted by `delta` calendar days. */
export function addDays(date: IsoDate, delta: number): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + delta));
  return t.toISOString().slice(0, 10);
}

/**
 * Whether a person can choose this category for `kind`. "Interest & charges" is the one system category that can be
 * chosen (BD-55); "Not recorded" never is (BD-31).
 */
export function isPickableCategory(c: Category, kind: CategoryKind): boolean {
  return c.kind === kind && c.id !== SYSTEM_IDS.notRecorded && (!c.isSystem || c.id === SYSTEM_IDS.interest);
}

/**
 * The add sheet's quick grid (prototype `quickCats`, line 1387): categories used in the last 90 days, by
 * use count then most recent use; topped up from the prototype groups, then the rest in list order. 7 at most.
 * A system category appears only if it is pickable and was used: the top-up skips it (BD-55). The full picker is a
 * separate A-Z list (BD-47).
 */
export function rankQuickCategories(
  uses: readonly { categoryId: CategoryId; date: IsoDate }[],
  categories: readonly Category[],
  kind: CategoryKind,
  today: IsoDate,
): CategoryId[] {
  const valid = categories.filter((c) => isPickableCategory(c, kind)).sort((a, b) => a.sortOrder - b.sortOrder);
  const validIds = new Set(valid.map((c) => c.id));
  const since = addDays(today, -QUICK_WINDOW_DAYS);
  const score = new Map<CategoryId, { n: number; last: IsoDate }>();
  for (const u of uses) {
    if (u.date < since || !validIds.has(u.categoryId)) continue;
    const s = score.get(u.categoryId) ?? { n: 0, last: '' };
    s.n += 1;
    if (u.date > s.last) s.last = u.date;
    score.set(u.categoryId, s);
  }
  const order = new Map(valid.map((c) => [c.id, c.sortOrder] as const));
  const ranked = [...score.keys()].sort((a, b) => {
    const sa = score.get(a)!;
    const sb = score.get(b)!;
    return sb.n - sa.n || cmpDesc(sa.last, sb.last) || order.get(a)! - order.get(b)! || (a < b ? -1 : a > b ? 1 : 0);
  });
  const seen = new Set(ranked);
  const push = (id: CategoryId) => {
    if (!seen.has(id)) {
      seen.add(id);
      ranked.push(id);
    }
  };
  for (const icon of GROUP_ORDER[kind]) {
    const seeded = DEFAULT_CATEGORIES.find((d) => d.kind === kind && d.icon === icon);
    for (const c of valid) if (seeded !== undefined && c.icon === icon && c.name === seeded.name) push(c.id);
  }
  for (const c of valid) if (!c.isSystem) push(c.id);
  return ranked.slice(0, QUICK_CATEGORY_LIMIT);
}

/** Accent-insensitive, payee-normalised form (doc 17 §1: case- and accent-insensitive). */
function searchForm(text: string): string {
  return normalizePayeeName(foldAccents(text));
}

/** Strips combining marks. A runtime without `normalize`, or one that throws, leaves the text as it was. */
function foldAccents(s: string): string {
  if (typeof ''.normalize !== 'function') return s;
  try {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  } catch {
    return s;
  }
}

export const SEARCH_MIN_CHARS = 2;

export interface SearchNames {
  readonly payee: string | null;
  readonly category: string | null;
}

/** Substring match over payee, note and category name, one combined text as the prototype does (Q-6; line 4350). */
export function matchesText(row: Transaction, names: SearchNames, query: string): boolean {
  const trimmed = query.trim();
  if ([...trimmed].length < SEARCH_MIN_CHARS) return false;
  const q = searchForm(trimmed);
  if (q === '') return false;
  const text = [names.payee, row.note, names.category].filter((p): p is string => p !== null && p !== '').join(' ');
  return searchForm(text).includes(q);
}

/**
 * Digit match on the whole rupees and on the full text with paise, commas ignored (BD-04, D-25):
 * "340", "34050" and "340.50" all find 340.50; "340" also finds 3,400. No rounding.
 */
export function matchesAmountDigits(amount: Money, query: string): boolean {
  const q = query.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(q) && !/^\.\d{1,2}$/.test(q)) return false;
  const digits = String(absMoney(amount)).padStart(3, '0'); // paise as text; the last two digits are the paise
  const rupees = digits.slice(0, -2).replace(/^0+(?=\d)/, '');
  const full = `${rupees}.${digits.slice(-2)}`;
  return [rupees, digits.replace(/^0+(?=\d)/, ''), full].some((form) => form.includes(q));
}

/** Text or amount search. The amount of a masked row never matches (doc 04 §11.1, D-05c). */
export function matchesSearch(row: Transaction, names: SearchNames, query: string, masked: boolean): boolean {
  return matchesText(row, names, query) || (!masked && matchesAmountDigits(row.amount, query));
}
