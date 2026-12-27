/**
 * Test-only walker over report results (Phase 4 T08, T24; doc 28 Phase 4 "Done when"): every `MetricResult` inside a
 * report, and the check that its drill total and the sum of every drill page both equal it, to the paise, and that
 * every drilled row belongs in the drill (`matchesDrill`, the domain predicate, not the SQL under test).
 */
import type { ReportService } from '../application/reportService';
import type { TransactionPage } from '../application/transactionQueryService';
import { accountRepository } from '../data/repositories/accountRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Transaction } from '../domain/entities';
import { matchesDrill, periodFigures } from '../domain/metrics/periodMetrics';
import type { Money } from '../domain/money';
import type { DrillQuery, MetricResult, ReportRow } from '../domain/reports';

export interface FoundMetric {
  /** Where the figure sits in the report, e.g. `categories[2].amount`. */
  path: string;
  metric: MetricResult<unknown>;
}

/** Every MetricResult inside a report, wherever it sits. */
export function metricsOf(value: unknown, path = '', found: FoundMetric[] = []): FoundMetric[] {
  if (value === null || typeof value !== 'object') return found;
  if ('dataState' in value && 'drillQuery' in value && 'explain' in value) {
    found.push({ path, metric: value as MetricResult<unknown> });
  } else {
    for (const [key, v] of Object.entries(value)) {
      metricsOf(v, Array.isArray(value) ? `${path}[${key}]` : path === '' ? key : `${path}.${key}`, found);
    }
  }
  return found;
}

const toReportRow = (t: Transaction, page: TransactionPage): ReportRow => ({
  id: t.id,
  kind: t.kind,
  amount: t.amount,
  date: t.date,
  fromAccountId: t.fromAccountId,
  toAccountId: t.toAccountId,
  categoryId: t.categoryId,
  payeeId: t.payeeId,
  essential: t.essential,
  backOfId: t.backOfId,
  parentCategoryId: page.parentOf[t.id]?.categoryId ?? null,
  parentPayeeId: null,
});

/** Every row of every drill page. */
export async function drillRows(reports: ReportService, q: DrillQuery): Promise<ReportRow[]> {
  const rows: ReportRow[] = [];
  let cursor: TransactionPage['nextCursor'] = null;
  do {
    const page: TransactionPage = await reports.drillDown(q, cursor ?? undefined);
    rows.push(...page.rows.map((t) => toReportRow(t, page)));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return rows;
}

export interface DrillOutcome {
  /** `drillTotal(q).value` and its row count. */
  total: Money | null;
  count: number;
  /** Spent or Received (by the query's scope) of every page's rows, through `periodFigures`. */
  pageSum: Money;
  rows: number;
  distinctRows: number;
  /** Drilled rows the query does not ask for (wrong kind, category or date): they can add nothing to the sum. */
  strays: readonly ReportRow[];
}

/**
 * The drill of one query. `cache` (keyed by the whole query) may be passed only while the database does not change:
 * many figures share a query, and each is still compared with its own drill.
 */
export async function drillOutcome(
  db: SqlExecutor,
  reports: ReportService,
  q: DrillQuery,
  cache?: Map<string, DrillOutcome>,
): Promise<DrillOutcome> {
  const key = JSON.stringify([q.range.start, q.range.end, q.scope, q.categoryIds ?? null]);
  const cached = cache?.get(key);
  if (cached !== undefined) return cached;
  const total = await reports.drillTotal(q);
  const rows = await drillRows(reports, q);
  const accounts = await accountRepository(db).listAll();
  const f = periodFigures(rows, accounts, await categoryRepository(db).listAll());
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  const outcome: DrillOutcome = {
    total: total.value,
    count: total.count,
    pageSum: q.scope === 'spent' ? f.spent : f.received,
    rows: rows.length,
    distinctRows: new Set(rows.map((r) => r.id)).size,
    strays: rows.filter((r) => !matchesDrill(r, q, accountsById)),
  };
  cache?.set(key, outcome);
  return outcome;
}

/** Null when the figure, its drill total and the drill's pages agree and no row is a stray; else what is wrong. */
export function drillMismatch(figure: unknown, o: DrillOutcome): string | null {
  const agree = Object.is(o.total, figure) && Object.is(o.pageSum, figure) && o.count === o.rows && o.rows === o.distinctRows && o.strays.length === 0;
  return agree
    ? null
    : `figure ${String(figure)}, drillTotal ${String(o.total)}, page sum ${o.pageSum}, count ${o.count}, rows ${o.rows} (${o.distinctRows} distinct), ${o.strays.length} stray rows ${JSON.stringify(o.strays.slice(0, 3))}`;
}

/**
 * The figure equals its drill total, and the drill's rows, every page, all belong in it and sum to it; a figure with no drill explains
 * itself (doc 08 §9). Returns the number of figures with a drill.
 */
export async function expectDrillsAgree(db: SqlExecutor, report: unknown, reports: ReportService): Promise<number> {
  let checked = 0;
  for (const { path, metric } of metricsOf(report)) {
    if (metric.drillQuery === null) {
      expect({ path, explain: metric.explain }).not.toEqual({ path, explain: null });
      continue;
    }
    expect({ path, mismatch: drillMismatch(metric.value, await drillOutcome(db, reports, metric.drillQuery)) }).toEqual({
      path,
      mismatch: null,
    });
    checked += 1;
  }
  return checked;
}
