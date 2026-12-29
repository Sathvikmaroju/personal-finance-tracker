/**
 * Test-only (T-128): every report output a service tree gives at its clock's date, as stable JSON keyed by call. Two
 * snapshots that are equal key by key mean no figure, row or panel changed between them.
 */
import type { AppServices } from '../application/createServices';
import type { DrillQuery, MonthKey, PlanExplainId, ReportExplainId } from '../domain/reports';
import { stableJson } from './hash';
import { metricsOf } from './reportWalk';

const REPORT_PANELS: readonly ReportExplainId[] = ['notRecordedOut', 'notRecordedIn', 'kept', 'keptPct', 'topThree'];
const PLAN_PANELS: readonly PlanExplainId[] = ['promised', 'leftToSpend', 'monthlyLoad', 'setAside'];

export async function reportSnapshot(services: AppServices): Promise<Record<string, string>> {
  const { reports, plan, limits, commitments, accounts, categories, transactionQuery } = services;
  const out: Record<string, string> = {};
  /** The drill of every figure seen, by its own JSON: many figures share one. */
  const drills = new Map<string, DrillQuery>();

  async function take<T>(call: string, read: Promise<T>): Promise<T> {
    const value = await read;
    out[call] = stableJson(value);
    for (const { metric } of metricsOf(value)) {
      const q = metric.drillQuery;
      // One-day drills (the daily calendar) are left out: their figure is in the report, and their pages are most of the time.
      if (q !== null && q.range.start !== q.range.end) drills.set(stableJson(q), q);
    }
    return value;
  }

  // The Home figures.
  await take('accounts.listWithBalances', accounts.listWithBalances(false));
  await take('accounts.summary', accounts.summary());
  await take('transactionQuery.hasAny', transactionQuery.hasAny());
  await take('reports.home', reports.home());

  await take('reports.hub', reports.hub());
  await take('reports.limits', reports.limits('this'));
  const months = await take('reports.monthsWithData', reports.monthsWithData());
  await take('reports.completeMonths', reports.completeMonths());
  const categoryList = await take('categories.list', categories.list({ includeSystem: true }));

  // The current period and the oldest one with an entry (the list is newest first).
  const shown: readonly (readonly [string, MonthKey])[] = [
    ['this', 'this'],
    ['oldest', { month: months[months.length - 1]! }],
  ];
  for (const [label, month] of shown) {
    await take(`reports.overview(${label})`, reports.overview(month));
    await take(`reports.whereItGoes(${label})`, reports.whereItGoes(month));
    await take(`reports.split(${label}, mustPay)`, reports.split(month, true));
    await take(`reports.split(${label}, flexible)`, reports.split(month, false));
    await take(`reports.categoryTotals(${label})`, reports.categoryTotals(month));
    for (const id of REPORT_PANELS) await take(`reports.explain(${id}, ${label})`, reports.explain(id, month));
    for (const category of categoryList) {
      await take(`reports.category(${label}, ${category.name})`, reports.category(month, category.id));
    }
  }

  await take('plan.home', plan.home());
  await take('plan.plan', plan.plan({ billSummaries: true }));
  for (const id of PLAN_PANELS) await take(`plan.panel(${id})`, plan.panel(id));
  await take('limits.overview', limits.overview());
  await take('commitments.list', commitments.list());

  for (const [key, query] of [...drills]) {
    await take(`reports.drillTotal(${key})`, reports.drillTotal(query));
    await take(`reports.drillDown(${key})`, reports.drillDown(query));
  }
  return out;
}
