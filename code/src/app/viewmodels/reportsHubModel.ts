/**
 * The view model of the Reports hub (S-15, brief §5.2): plain strings for the screen. It does no financial arithmetic
 * (REPORT-ARITH): the figures come from `ReportService.hub()`, money through the money formatter. The rows are
 * Overview and Limits (PL5-27). With no reliability rule (G-40) the reliability slot is null and nothing renders.
 */
import type { HubReport } from '../../application/reportService';
import type { ReliabilityState } from '../../domain/metrics/reliability';
import { isNegative, type Money } from '../../domain/money';
import { monthKeyOf } from '../../domain/periods';
import { formatMoneyRow } from '../format/money';

export const HUB_INTRO = 'Reports read your own numbers back to you. Nothing here is advice.';
export const HUB_SECTION = 'Reports';
export const HUB_OVERVIEW_TITLE = 'Overview';
export const HUB_LIMITS_TITLE = 'Limits';
export const HUB_FILL_IN_TITLE = 'Reports fill in as you record';
export const HUB_FILL_IN_BODY =
  'Balances and totals are exact from day one. Comparisons wait until there is enough of your own history to be honest about.';
export const HUB_GAPS_TITLE = 'A few things may be missing — check your balance?';
export const HUB_GAPS_BODY = 'A balance check finds anything that was not recorded.';
export const HUB_CHECK_ACTION = 'Check a balance';

/** The note of the two states that offer no action (brief §5.1). */
const NOTES: Record<Exclude<ReliabilityState, 'gaps'>, string> = {
  starting: 'Just starting — after a month of recording I can start comparing',
  ok: 'Your spending picture looks reliable',
};

export type HubReliability = { kind: 'gaps' } | { kind: 'note'; text: string };

export interface HubModel {
  reliability: HubReliability | null;
  /** The "Reports fill in as you record" banner: last month has no spending (prototype 3152). */
  showFillIn: boolean;
  /** Null when the figure cannot be computed: the row then has no sub line, never a zero. */
  overviewSub: string | null;
  /** How this month's limits stand (prototype 3138). */
  limitsSub: string;
  /** The key of the month of that figure, for the Overview the row opens. */
  monthKey: string;
}

/** `formatMoneyRow(x, 'none')` drops the minus of a negative figure, so the sign is passed (MT4-3). */
const figure = (value: Money): string => formatMoneyRow(value, isNegative(value) ? '−' : 'none');

function reliabilityOf(state: ReliabilityState | null): HubReliability | null {
  if (state === null) return null;
  return state === 'gaps' ? { kind: 'gaps' } : { kind: 'note', text: NOTES[state] };
}

function limitsSubOf({ total, over }: HubReport['limits']): string {
  if (total === 0) return 'No limits set';
  const limits = total === 1 ? 'limit' : 'limits';
  return over > 0 ? `${over} of ${total} ${limits} over` : `All ${total} ${limits} within the amount`;
}

export function buildHubModel(report: HubReport): HubModel {
  const spent = report.overviewSpent.value;
  return {
    reliability: reliabilityOf(report.reliability),
    showFillIn: !report.lastMonthHasSpending,
    overviewSub: spent === null ? null : `${figure(spent)} spent so far`,
    limitsSub: limitsSubOf(report.limits),
    monthKey: monthKeyOf(report.overviewSpent.period),
  };
}
