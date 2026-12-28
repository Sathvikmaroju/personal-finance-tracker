/**
 * ReportService (Phase 4 Task 8; doc 25 §6, doc 26 §8-§9, doc 28 Phase 4 "Done when"). It picks ranges, reads the rows
 * of a report once, asks the domain for every number, and attaches a `DrillQuery` or an explanation to every figure.
 * It does no arithmetic of its own (REPORT-ARITH): Spent and its drill both come from `summarize`, so a figure and the
 * rows it opens cannot disagree.
 *
 * Snapshot: a report read takes several statements, and a write may land between them (the write queue orders writes,
 * not reads). Each report reads `canonical_version` before and after its reads and reads again when it moved, at most
 * `READ_ATTEMPTS` times; a read that never settles throws rather than return a torn figure.
 *
 * Home shows no category figure, so it reads lean rows (`figureRows`) and no category list; its Spent is `summarize`,
 * the function behind every report's Spent.
 *
 * PL4-9: rows that touch only archived accounts are hidden, as in the Transactions list, unless
 * `ARCHIVED_ONLY_ROWS_IN_REPORTS` (or the test seam) says otherwise; the drills use the same rule.
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { balanceCheckRepository } from '../data/repositories/balanceCheckRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import { metaRepository } from '../data/repositories/metaRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import {
  cursorOf,
  transactionRepository,
  type TransactionCursor,
  type TransactionPageFilter,
} from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Account, AccountId, Category, CategoryId, Transaction } from '../domain/entities';
import { isIncomeRow, isSpendRow, summarize } from '../domain/listing';
import {
  baselineSpend,
  comparisonWindow,
  countQualifying,
  dayAlignedEnd,
  monthQuality,
  spendComparison,
  type SpendComparison,
} from '../domain/metrics/comparison';
import { dailySpent, drillFigures, periodFigures, type PeriodFigures } from '../domain/metrics/periodMetrics';
import { RELIABILITY_RULE, reliabilityFacts, reliabilityState, type ReliabilityRule, type ReliabilityState } from '../domain/metrics/reliability';
import { onTrack } from '../domain/metrics/limits';
import { categoryShares, topThree, widthRatios } from '../domain/metrics/shares';
import { isZero, type Money } from '../domain/money';
import { completeMonthsBefore, elapsedDays, periodKeysOf, periodRange, periodsThrough, type PeriodRange } from '../domain/periods';
import {
  ARCHIVED_ONLY_ROWS_IN_REPORTS,
  insufficientMetric,
  okMetric,
  type DataState,
  type DrillQuery,
  type ReportExplainId,
  type ExplanationPanel,
  type FigureRow,
  type MetricResult,
  type MonthKey,
  type Ratio,
  type ReportRow,
} from '../domain/reports';
import type { LimitRow } from '../domain/planning';
import type { Clock, IsoDate } from '../domain/time';
import type { BalanceCheckService } from './balanceCheckService';
import { readLimitRows } from './limitService';
import { ReportReadUnstableError } from './readErrors';
import type { RevisionTracker } from './revisionTracker';
import { pageOf, type TransactionPage } from './transactionQueryService';

export interface HomeReport {
  spent: MetricResult;
  comparison: SpendComparison;
  reliability: ReliabilityState | null;
  promptCheck: boolean;
  period: PeriodRange;
}

export interface HubReport {
  overviewSpent: MetricResult;
  reliability: ReliabilityState | null;
  lastMonthHasSpending: boolean;
  /** This month's limits: how many are on, and how many are over. */
  limits: { total: number; over: number };
}

/** S-18. */
export interface LimitsReport {
  period: PeriodRange;
  day: number;
  rows: LimitRow[];
  onTrack: { ok: number; total: number; over: number };
}

export interface CategoryRowView {
  categoryId: CategoryId;
  amount: MetricResult;
  /** Whole and signed; null when the period has no shares (PL4-8). */
  share: number | null;
  /** 0 to 1 of the largest positive bar in the same list (domain `widthRatios`; MT4-2). Not money. */
  widthRatio: number;
  mustPay: boolean;
}

export interface DayView {
  date: IsoDate;
  spent: MetricResult;
  /** 0 to 1 of the month's largest day (MT4-2). */
  widthRatio: number;
}

export interface MonthColumn {
  month: string;
  spent: MetricResult;
  /** 0 to 1 of the largest column (MT4-2). */
  widthRatio: number;
}

export interface OverviewReport {
  period: PeriodRange;
  isCurrent: boolean;
  day: number;
  revised: boolean;
  spent: MetricResult;
  received: MetricResult;
  kept: MetricResult;
  keptPct: MetricResult<Ratio>;
  /** Exempt figures: no drill, an explanation (doc 08 §9). */
  notRecordedOut: MetricResult;
  notRecordedIn: MetricResult;
  /** The current period only. */
  comparison: SpendComparison | null;
  categories: CategoryRowView[];
  /** The width of the hatched "Not recorded" bar, on the same scale as `categories`. */
  notRecordedWidthRatio: number;
  /** 'noSpending' with no category row; 'noCategorised' when the rows net to 0 or below (PL4-8). */
  sharesState: DataState;
  mustPay: MetricResult;
  flexible: MetricResult;
  daily: DayView[];
}

export interface WhereItGoesReport {
  period: PeriodRange;
  revised: boolean;
  topThree: MetricResult<Ratio>;
  topThreeIds: CategoryId[];
  categories: CategoryRowView[];
  notRecordedWidthRatio: number;
  sharesState: DataState;
  mustPay: MetricResult;
  flexible: MetricResult;
  notRecordedOut: MetricResult;
  spent: MetricResult;
}

/** Rows are whole categories and open `CategoryReport` (prototype 4031). */
export interface SplitReport {
  period: PeriodRange;
  mustPay: boolean;
  total: MetricResult;
  categories: CategoryRowView[];
}

export interface CategoryReport {
  period: PeriodRange;
  revised: boolean;
  categoryId: CategoryId;
  spent: MetricResult;
  /** The header's row count and money back (MT4-1). */
  count: number;
  cameBack: Money;
  /** Up to six periods ending at the current one, oldest first (MT4-7, prototype 3541, 1347). */
  months: MonthColumn[];
  /** The first page of the category's drill. */
  rows: TransactionPage;
  /** The category's limit against the shown month; null without a limit. */
  limit: LimitRow | null;
}

/** A drill's total with its row count and money back, for the drill list header (MT4-1). */
export type DrillTotal = MetricResult & { readonly count: number; readonly cameBack: Money };

export interface ReportService {
  home(): Promise<HomeReport>;
  hub(): Promise<HubReport>;
  limits(month: MonthKey): Promise<LimitsReport>;
  overview(month: MonthKey): Promise<OverviewReport>;
  whereItGoes(month: MonthKey): Promise<WhereItGoesReport>;
  split(month: MonthKey, mustPay: boolean): Promise<SplitReport>;
  /** Null when the category does not exist. */
  category(month: MonthKey, categoryId: CategoryId): Promise<CategoryReport | null>;
  categoryTotals(month: MonthKey): Promise<ReadonlyMap<CategoryId, Money>>;
  /** The R-02 chips, newest first: the current period, then every period that holds a visible entry (PL4-9). */
  monthsWithData(): Promise<string[]>;
  completeMonths(): Promise<number>;
  /** Input lines only: the sheet shows the total from the figure itself (Task 11). */
  explain(id: ReportExplainId, month: MonthKey): Promise<ExplanationPanel>;
  drillDown(query: DrillQuery, cursor?: TransactionCursor): Promise<TransactionPage>;
  drillTotal(query: DrillQuery): Promise<DrillTotal>;
  /** Session record for T-68: the Home prompt showed for these accounts today. */
  noteHomePrompt(accountIds: readonly AccountId[]): void;
}

export interface ReportServiceOptions {
  /** Tests only: production passes none, so `RELIABILITY_RULE` (null, G-40) applies. */
  reliabilityRule?: ReliabilityRule | null;
  /** Tests only: flips PL4-9. */
  includeArchivedOnlyRows?: boolean;
}

export { ReportReadUnstableError };

/** Reads of one report before it gives up on a database that keeps changing under it. */
const READ_ATTEMPTS = 3;
/** Month columns on the category screen (prototype 3541). */
const CATEGORY_COLUMNS = 6;
/** Rows per statement while a drill total scans its set. */
const SCAN_CHUNK = 500;
/** No upper bound on periods: the first entry ends the walk. */
const ALL_PERIODS = Number.MAX_SAFE_INTEGER;

/** What every read needs before its rows. */
interface Ledger {
  today: IsoDate;
  monthStartDay: number;
  accounts: Account[];
  hide: AccountId[];
  first: IsoDate | null;
  last: IsoDate | null;
}

interface Context extends Ledger {
  categories: Category[];
}

const rowsIn = <R extends FigureRow>(rows: readonly R[], range: PeriodRange): R[] =>
  rows.filter((r) => r.date >= range.start && r.date <= range.end);

const spentDrill = (range: PeriodRange, categoryIds?: readonly CategoryId[]): DrillQuery =>
  categoryIds === undefined ? { range, scope: 'spent' } : { range, scope: 'spent', categoryIds };

const pageFilter = (q: DrillQuery, hide: readonly AccountId[]): TransactionPageFilter => ({
  start: q.range.start,
  end: q.range.end,
  scope: q.scope,
  hideAccountIds: hide,
  ...(q.categoryIds === undefined ? {} : { categoryIds: q.categoryIds }),
});

/**
 * No spend row in the period: 'noSpending'. Spend rows but no categorised total above 0 (rows that net to 0 or below,
 * or only money-out fixes): 'noCategorised' (PL4-8).
 */
function sharesStateOf(f: PeriodFigures, rows: readonly ReportRow[]): DataState {
  if (!rows.some(isSpendRow)) return { kind: 'insufficient', reason: 'noSpending' };
  return categoryShares(f.categories) === null ? { kind: 'insufficient', reason: 'noCategorised' } : { kind: 'ok' };
}

/** Category bars over the chosen categories; `alsoOnScale` joins the width scale only ("Not recorded"). */
function categoryRows(
  f: PeriodFigures,
  range: PeriodRange,
  chosen: (c: PeriodFigures['categories'][number]) => boolean,
  alsoOnScale: readonly Money[] = [],
): { rows: CategoryRowView[]; extraWidths: number[] } {
  const percents = new Map((categoryShares(f.categories)?.shares ?? []).map((s) => [s.categoryId, s.percent] as const));
  const picked = f.categories.filter(chosen);
  const widths = widthRatios([...picked.map((c) => c.amount), ...alsoOnScale]);
  return {
    rows: picked.map((c, i) => ({
      categoryId: c.categoryId,
      amount: okMetric(c.amount, range, spentDrill(range, [c.categoryId])),
      share: percents.get(c.categoryId) ?? null,
      widthRatio: widths[i]!,
      mustPay: c.mustPay,
    })),
    extraWidths: widths.slice(picked.length),
  };
}

const mustPayMetric = (f: PeriodFigures, range: PeriodRange) => okMetric(f.mustPay, range, spentDrill(range, f.mustPayCategoryIds));
const flexibleMetric = (f: PeriodFigures, range: PeriodRange) =>
  okMetric(f.flexible, range, spentDrill(range, f.categories.filter((c) => !c.mustPay).map((c) => c.categoryId)));
const notRecordedOutMetric = (f: PeriodFigures, range: PeriodRange) => okMetric(f.notRecordedOut, range, null, { explain: 'notRecordedOut' });

/** `rows` are the period's own rows. */
function topThreeMetric(f: PeriodFigures, rows: readonly ReportRow[], range: PeriodRange): MetricResult<Ratio> {
  const state = sharesStateOf(f, rows);
  const top = topThree(f.categories);
  return state.kind !== 'insufficient' && top !== null
    ? okMetric(top, range, null, { explain: 'topThree' })
    : insufficientMetric(state.kind === 'insufficient' ? state.reason : 'noCategorised', range, { explain: 'topThree' });
}

export function createReportService(
  deps: {
    db: SqlExecutor;
    clock: Clock;
    tracker: Pick<RevisionTracker, 'isRevised'>;
    balanceChecks: Pick<BalanceCheckService, 'mayPrompt'>;
  },
  options: ReportServiceOptions = {},
): ReportService {
  const { db, clock, tracker, balanceChecks } = deps;
  const repo = transactionRepository(db);
  const rule = options.reliabilityRule === undefined ? RELIABILITY_RULE : options.reliabilityRule;
  const includeArchived = options.includeArchivedOnlyRows ?? ARCHIVED_ONLY_ROWS_IN_REPORTS;
  /** The day each account last showed the Home prompt, this session only (T-68). */
  const prompted = new Map<AccountId, IsoDate>();

  async function snapshot<T>(read: () => Promise<T>): Promise<T> {
    const meta = metaRepository(db);
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
      const before = await meta.canonicalVersion();
      const result = await read();
      if ((await meta.canonicalVersion()) === before) return result;
    }
    throw new ReportReadUnstableError();
  }

  const hiddenOf = (accounts: readonly Account[]): AccountId[] =>
    includeArchived ? [] : accounts.filter((a) => a.isArchived).map((a) => a.id);

  async function ledger(): Promise<Ledger> {
    const prefs = await preferencesRepository(db).get();
    const accounts = await accountRepository(db).listAll();
    const hide = hiddenOf(accounts);
    const { first, last } = await repo.firstAndLastEntry(hide);
    return { today: clock.today(), monthStartDay: prefs.monthStartDay, accounts, hide, first, last };
  }

  async function context(): Promise<Context> {
    return { ...(await ledger()), categories: await categoryRepository(db).listAll() };
  }

  const rangeOf = (ctx: Ledger, month: MonthKey | 'this' | 'last'): PeriodRange => periodRange(month, ctx.today, ctx.monthStartDay);
  const figures = (ctx: Context, rows: readonly ReportRow[], range: PeriodRange) => periodFigures(rowsIn(rows, range), ctx.accounts, ctx.categories);
  const revisedOf = (ctx: Context, range: PeriodRange) => range.start < rangeOf(ctx, 'this').start && tracker.isRevised(range);

  const windowOf = (ctx: Ledger) => comparisonWindow(ctx.today, ctx.monthStartDay, ctx.first);

  function comparisonOf(ctx: Ledger, rows: readonly FigureRow[], current: PeriodRange, months: ReturnType<typeof windowOf>['months']): SpendComparison {
    const day = elapsedDays(current, ctx.today);
    const last = rangeOf(ctx, 'last');
    return spendComparison({
      qualifying: countQualifying(months.map((m) => monthQuality(rowsIn(rows, m.range)))),
      thisToDate: baselineSpend(rows, current.start, dayAlignedEnd(current, day)),
      lastToSameDay: baselineSpend(rows, last.start, dayAlignedEnd(last, day)),
      day,
    });
  }

  const reliabilityOf = (ctx: Ledger, rows: readonly FigureRow[], current: PeriodRange): ReliabilityState | null =>
    reliabilityState(reliabilityFacts(rowsIn(rows, current), ctx.first, ctx.last, current, ctx.today), rule);

  async function promptFor(state: ReliabilityState | null): Promise<boolean> {
    if (state !== 'gaps') return false;
    for (const account of await accountRepository(db).listActiveUser()) {
      if (account.class !== 'asset') continue;
      if (await balanceChecks.mayPrompt(account.id, prompted.get(account.id) ?? null)) return true;
    }
    return false;
  }

  /** One month's rows and figures. */
  async function monthRead(month: MonthKey) {
    const ctx = await context();
    const range = rangeOf(ctx, month);
    const rows = await repo.reportRows(range.start, range.end, ctx.hide);
    return { ctx, range, rows, f: figures(ctx, rows, range) };
  }

  async function scanDrill(q: DrillQuery, hide: readonly AccountId[]): Promise<Transaction[]> {
    const filter = pageFilter(q, hide);
    const found: Transaction[] = [];
    let after: TransactionCursor | undefined;
    for (;;) {
      const chunk = await repo.queryPage(filter, SCAN_CHUNK, after);
      for (const e of chunk) found.push(e.transaction);
      if (chunk.length < SCAN_CHUNK) return found;
      after = cursorOf(chunk[chunk.length - 1]!.transaction);
    }
  }

  return {
    async home() {
      const read = await snapshot(async () => {
        const ctx = await ledger();
        const current = rangeOf(ctx, 'this');
        const { months, start } = windowOf(ctx);
        const rows = await repo.figureRows(start, current.end, ctx.hide);
        return {
          spent: okMetric(summarize(rowsIn(rows, current), ctx.accounts).spent, current, spentDrill(current)),
          comparison: comparisonOf(ctx, rows, current, months),
          reliability: reliabilityOf(ctx, rows, current),
          period: current,
        };
      });
      return { ...read, promptCheck: await promptFor(read.reliability) };
    },

    hub: () =>
      snapshot(async () => {
        const ctx = await context();
        const current = rangeOf(ctx, 'this');
        const last = rangeOf(ctx, 'last');
        const rows = await repo.reportRows(last.start, current.end, ctx.hide);
        const limits = onTrack(await readLimitRows(db, { clock, monthStartDay: ctx.monthStartDay }, 'this'));
        return {
          overviewSpent: okMetric(figures(ctx, rows, current).spent, current, spentDrill(current)),
          reliability: reliabilityOf(ctx, rows, current),
          lastMonthHasSpending: !isZero(figures(ctx, rows, last).spent),
          limits: { total: limits.total, over: limits.over },
        };
      }),

    limits: (month) =>
      snapshot(async () => {
        const { monthStartDay } = await preferencesRepository(db).get();
        const today = clock.today();
        const period = periodRange(month, today, monthStartDay);
        const rows = await readLimitRows(db, { clock, monthStartDay }, month);
        return { period, day: elapsedDays(period, today), rows, onTrack: onTrack(rows) };
      }),

    overview: (month) =>
      snapshot(async () => {
        const ctx = await context();
        const range = rangeOf(ctx, month);
        const isCurrent = range.start === rangeOf(ctx, 'this').start;
        const window = isCurrent ? windowOf(ctx) : { months: [], start: range.start };
        const rows = await repo.reportRows(window.start, range.end, ctx.hide);
        const f = figures(ctx, rows, range);
        const bars = categoryRows(f, range, () => true, [f.notRecordedOut]);
        const days = dailySpent(rowsIn(rows, range), range);
        const dayWidths = widthRatios(days.map((d) => d.spent));
        return {
          period: range,
          isCurrent,
          day: elapsedDays(range, ctx.today),
          revised: revisedOf(ctx, range),
          spent: okMetric(f.spent, range, spentDrill(range)),
          received: okMetric(f.received, range, { range, scope: 'received' }, { basis: 'money' }),
          kept: okMetric(f.kept, range, null, { basis: 'money', explain: 'kept' }),
          keptPct:
            f.keptPct === null
              ? insufficientMetric<Ratio>('noIncome', range, { basis: 'money', explain: 'keptPct' })
              : okMetric(f.keptPct, range, null, { basis: 'money', explain: 'keptPct' }),
          notRecordedOut: notRecordedOutMetric(f, range),
          notRecordedIn: okMetric(f.notRecordedIn, range, null, { basis: 'money', explain: 'notRecordedIn' }),
          comparison: isCurrent ? comparisonOf(ctx, rows, range, window.months) : null,
          categories: bars.rows,
          notRecordedWidthRatio: bars.extraWidths[0]!,
          sharesState: sharesStateOf(f, rowsIn(rows, range)),
          mustPay: mustPayMetric(f, range),
          flexible: flexibleMetric(f, range),
          daily: days.map((d, i) => {
            const day = { start: d.date, end: d.date };
            return { date: d.date, spent: okMetric(d.spent, day, spentDrill(day)), widthRatio: dayWidths[i]! };
          }),
        };
      }),

    whereItGoes: (month) =>
      snapshot(async () => {
        const { ctx, range, rows, f } = await monthRead(month);
        const bars = categoryRows(f, range, () => true, [f.notRecordedOut]);
        return {
          period: range,
          revised: revisedOf(ctx, range),
          topThree: topThreeMetric(f, rows, range),
          topThreeIds: f.categories.slice(0, 3).map((c) => c.categoryId),
          categories: bars.rows,
          notRecordedWidthRatio: bars.extraWidths[0]!,
          sharesState: sharesStateOf(f, rows),
          mustPay: mustPayMetric(f, range),
          flexible: flexibleMetric(f, range),
          notRecordedOut: notRecordedOutMetric(f, range),
          spent: okMetric(f.spent, range, spentDrill(range)),
        };
      }),

    split: (month, mustPay) =>
      snapshot(async () => {
        const { range, f } = await monthRead(month);
        return {
          period: range,
          mustPay,
          total: mustPay ? mustPayMetric(f, range) : flexibleMetric(f, range),
          categories: categoryRows(f, range, (c) => c.mustPay === mustPay).rows,
        };
      }),

    category: (month, categoryId) =>
      snapshot(async () => {
        const ctx = await context();
        if (!ctx.categories.some((c) => c.id === categoryId)) return null;
        const range = rangeOf(ctx, month);
        const columns = periodsThrough(ctx.today, ctx.monthStartDay, CATEGORY_COLUMNS, ctx.first);
        const span = { start: columns[0]!.range.start, end: columns[columns.length - 1]!.range.end };
        // This category's rows only: one read over the columns, and one over the shown month when it lies outside them
        // (a whole period, so never partly inside). Each figure then takes its own range (`drillFigures`).
        const rows = await repo.reportRows(span.start, span.end, ctx.hide, [categoryId]);
        const shown =
          range.start >= span.start && range.end <= span.end ? rows : await repo.reportRows(range.start, range.end, ctx.hide, [categoryId]);
        const query = spentDrill(range, [categoryId]);
        const header = drillFigures(shown, query, ctx.accounts);
        const columnTotals = columns.map((c) => drillFigures(rows, spentDrill(c.range, [categoryId]), ctx.accounts).total);
        const columnWidths = widthRatios(columnTotals);
        const limits = await readLimitRows(db, { clock, monthStartDay: ctx.monthStartDay }, month);
        return {
          period: range,
          revised: revisedOf(ctx, range),
          categoryId,
          spent: okMetric(header.total, range, query),
          count: header.count,
          cameBack: header.cameBack,
          months: columns.map((c, i) => ({
            month: c.month,
            spent: okMetric(columnTotals[i]!, c.range, spentDrill(c.range, [categoryId])),
            widthRatio: columnWidths[i]!,
          })),
          rows: await pageOf(repo, pageFilter(query, ctx.hide)),
          limit: limits.find((l) => l.categoryId === categoryId) ?? null,
        };
      }),

    categoryTotals: (month) =>
      snapshot(async () => {
        const { f } = await monthRead(month);
        return new Map(f.categories.map((c) => [c.categoryId, c.amount] as const));
      }),

    monthsWithData: () =>
      snapshot(async () => {
        const ctx = await context();
        const current = periodKeysOf([ctx.today], ctx.monthStartDay);
        // Dates come newest first, so their periods do too; the current one always leads (brief §5.4).
        return [...new Set([...current, ...periodKeysOf(await repo.entryDates(ctx.hide), ctx.monthStartDay)])];
      }),

    completeMonths: () =>
      snapshot(async () => {
        const ctx = await context();
        return completeMonthsBefore(ctx.today, ctx.monthStartDay, ALL_PERIODS, ctx.first).length;
      }),

    explain: (id, month) =>
      snapshot(async () => {
        const { ctx, range, rows, f } = await monthRead(month);
        const base = { id, period: range };
        if (id === 'notRecordedOut' || id === 'notRecordedIn') {
          const accountsById = new Map(ctx.accounts.map((a) => [a.id, a] as const));
          const corrections = rowsIn(rows, range)
            .filter((r) => r.kind === 'correction' && (id === 'notRecordedOut' ? isSpendRow(r) : isIncomeRow(r, accountsById)))
            .sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1));
          const checks = await balanceCheckRepository(db).findByResultingTransactions(corrections.map((r) => r.id));
          // A correction whose check no longer names it (or never had one) shows no date.
          const checkedOn = new Map(checks.map((c) => [c.resultingTransactionId, c.checkedAt.slice(0, 10)] as const));
          return {
            ...base,
            dataState: { kind: 'ok' } as const,
            lines: corrections.map((r) => {
              const date = checkedOn.get(r.id);
              return { key: r.id, amount: r.amount, drillQuery: null, ...(date === undefined ? {} : { date }) };
            }),
          };
        }
        if (id === 'kept' || id === 'keptPct') {
          return {
            ...base,
            dataState: id === 'keptPct' && f.keptPct === null ? ({ kind: 'insufficient', reason: 'noIncome' } as const) : ({ kind: 'ok' } as const),
            lines: [
              { key: 'received', amount: f.received, drillQuery: { range, scope: 'received' } as DrillQuery },
              { key: 'spent', amount: f.spent, drillQuery: spentDrill(range) },
            ],
          };
        }
        // Compile-time guard: the only id left here is 'topThree'; a new report id must get its own branch.
        id satisfies 'topThree';
        const state = topThreeMetric(f, rows, range).dataState;
        return {
          ...base,
          dataState: state,
          lines:
            state.kind === 'ok'
              ? f.categories.slice(0, 3).map((c) => ({ key: c.categoryId, amount: c.amount, drillQuery: spentDrill(range, [c.categoryId]) }))
              : [],
        };
      }),

    async drillDown(query, cursor) {
      const hide = hiddenOf(await accountRepository(db).listAll());
      return pageOf(repo, pageFilter(query, hide), cursor);
    },

    drillTotal: (query) =>
      snapshot(async () => {
        const accounts = await accountRepository(db).listAll();
        const summary = summarize(await scanDrill(query, hiddenOf(accounts)), accounts);
        const metric = okMetric(query.scope === 'spent' ? summary.spent : summary.received, query.range, query, {
          basis: query.scope === 'spent' ? 'spending' : 'money',
        });
        return { ...metric, count: summary.count, cameBack: summary.cameBack };
      }),

    noteHomePrompt(accountIds) {
      const today = clock.today();
      for (const id of accountIds) prompted.set(id, today);
    },
  };
}
