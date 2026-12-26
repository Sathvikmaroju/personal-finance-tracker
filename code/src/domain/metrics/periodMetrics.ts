/**
 * Period metrics M-04 to M-09 and the calendar's daily Spent (doc 06, doc 04 §4-5, D-18a, D-19a). Pure: the rows are
 * those of one range, and every figure comes from them.
 */
import type { Account, AccountId, Category, CategoryId } from '../entities';
import { addDays, inCategoryMetrics, isIncomeRow, isSpendRow, summarize } from '../listing';
import { ZERO_MONEY, addMoney, compareMoney, subtractMoney, type Money } from '../money';
import type { PeriodRange } from '../periods';
import type { DrillQuery, Ratio, ReportRow } from '../reports';
import type { IsoDate } from '../time';
import { ratio } from './shares';

export interface CategoryNet {
  readonly categoryId: CategoryId;
  /** Spending less money back; may be 0 or negative. */
  readonly amount: Money;
  readonly mustPay: boolean;
}

export interface PeriodFigures {
  /** M-04: out less back, plus corrections that took money out. May be negative. */
  readonly spent: Money;
  /** M-05: in, plus corrections into an asset account. */
  readonly received: Money;
  /** M-06. */
  readonly kept: Money;
  /** M-07: null when nothing was received (the caller says 'noIncome', never 0%). */
  readonly keptPct: Ratio | null;
  /** "Spent but not recorded". */
  readonly notRecordedOut: Money;
  /** "Received but not recorded". */
  readonly notRecordedIn: Money;
  /** M-08. */
  readonly mustPay: Money;
  /** M-09. */
  readonly flexible: Money;
  /** Largest first, then by id. */
  readonly categories: readonly CategoryNet[];
  /** The must-pay ids among `categories`, in the same order. */
  readonly mustPayCategoryIds: readonly CategoryId[];
  /** Entries, `start` rows excluded. */
  readonly count: number;
}

/** A back carries no category of its own: it counts under its purchase's (doc 04 §4). */
const categoryOf = (row: ReportRow): CategoryId | null => row.categoryId ?? row.parentCategoryId;

/**
 * PL4-7 (Awaiting owner 5). Default: the flag of the row's category, or of its purchase's category for a back
 * (prototype 3288-3289, 4027). The row's own `essential` flag does not decide.
 */
export function isMustPay(row: ReportRow, categoriesById: ReadonlyMap<CategoryId, Category>): boolean {
  const id = categoryOf(row);
  return id !== null && categoriesById.get(id)?.essentialDefault === true;
}

/** An amount of spending as it counts in Spent: money back reduces it. */
const addSpending = (total: Money, row: ReportRow): Money =>
  row.kind === 'back' ? subtractMoney(total, row.amount) : addMoney(total, row.amount);

export function periodFigures(
  rows: readonly ReportRow[],
  accounts: readonly Account[],
  categories: readonly Category[],
): PeriodFigures {
  // The same function as the Transactions list summary, so the two cannot disagree (P1-14).
  const { spent, received, count } = summarize(rows, accounts);
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  const categoriesById = new Map(categories.map((c) => [c.id, c] as const));
  const nets = new Map<CategoryId, CategoryNet>();
  let notRecordedOut = ZERO_MONEY;
  let notRecordedIn = ZERO_MONEY;
  let mustPay = ZERO_MONEY;
  let flexible = ZERO_MONEY;

  for (const row of rows) {
    if (row.kind === 'correction') {
      // An owed-less correction has neither side here: it is in no figure (D-18a).
      if (row.fromAccountId !== null) notRecordedOut = addMoney(notRecordedOut, row.amount);
      else if (isIncomeRow(row, accountsById)) notRecordedIn = addMoney(notRecordedIn, row.amount);
    }
    if (!inCategoryMetrics(row)) continue;
    const categoryId = categoryOf(row);
    // Dropping the row would break "categories + fixes = Spent" in silence.
    if (categoryId === null) throw new Error('A spending row in a period has no category');
    const essential = isMustPay(row, categoriesById);
    if (essential) mustPay = addSpending(mustPay, row);
    else flexible = addSpending(flexible, row);
    const net = nets.get(categoryId) ?? { categoryId, amount: ZERO_MONEY, mustPay: essential };
    nets.set(categoryId, { ...net, amount: addSpending(net.amount, row) });
  }

  const ordered = [...nets.values()].sort(
    (a, b) => compareMoney(b.amount, a.amount) || (a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0),
  );
  const kept = subtractMoney(received, spent);
  return {
    spent,
    received,
    kept,
    keptPct: received > 0 ? ratio(kept, received) : null,
    notRecordedOut,
    notRecordedIn,
    mustPay,
    flexible,
    categories: ordered,
    mustPayCategoryIds: ordered.filter((c) => c.mustPay).map((c) => c.categoryId),
    count,
  };
}

/** Spent for every day of the range, 0 on a day with none (the calendar). */
export function dailySpent(rows: readonly ReportRow[], range: PeriodRange): { date: IsoDate; spent: Money }[] {
  const byDate = new Map<IsoDate, ReportRow[]>();
  for (const row of rows) {
    const day = byDate.get(row.date);
    if (day === undefined) byDate.set(row.date, [row]);
    else day.push(row);
  }
  const days: { date: IsoDate; spent: Money }[] = [];
  for (let date = range.start; date <= range.end; date = addDays(date, 1)) {
    // No accounts: they decide only what counts as received.
    days.push({ date, spent: summarize(byDate.get(date) ?? [], []).spent });
  }
  return days;
}

/**
 * The domain mirror of the drill filter (`buildPageQuery` with `scope`, `categoryIds` and a range): a row's own
 * category, or its purchase's for a back. An empty category list matches no row.
 */
export function matchesDrill(row: ReportRow, query: DrillQuery, accountsById: ReadonlyMap<AccountId, Account>): boolean {
  if (row.kind === 'start' || row.date < query.range.start || row.date > query.range.end) return false;
  if (!(query.scope === 'spent' ? isSpendRow(row) : isIncomeRow(row, accountsById))) return false;
  if (query.categoryIds === undefined) return true;
  const id = categoryOf(row);
  return id !== null && query.categoryIds.includes(id);
}

export interface DrillFigures {
  /** Spent (scope spent) or Received (scope received) of the matching rows. */
  readonly total: Money;
  /** The matching rows: the drill list's row count. */
  readonly count: number;
  /** Money back among them (the "net of Y came back" line, P1-14). */
  readonly cameBack: Money;
}

/** The figures of the rows a drill lists, from the same `summarize` as every Spent (MT4-1). */
export function drillFigures(rows: readonly ReportRow[], query: DrillQuery, accounts: readonly Account[]): DrillFigures {
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  const summary = summarize(rows.filter((row) => matchesDrill(row, query, accountsById)), accounts);
  return { total: query.scope === 'spent' ? summary.spent : summary.received, count: summary.count, cameBack: summary.cameBack };
}
