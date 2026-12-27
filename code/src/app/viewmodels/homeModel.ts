/**
 * The view model of Home (S-01, BD-38): plain strings and a state for the screen. It does no financial arithmetic:
 * the figures come from the account summary and the Home report and go through the money formatter. Left to spend
 * (PL4-3) and the insight (G-38) are not built. The totals stay visible under Hide all (D-05e).
 * Copy: phase-4 brief §5.1.
 */
import type { AccountSummary } from '../../application/accountService';
import type { HomeReport } from '../../application/reportService';
import type { SpendComparison } from '../../domain/metrics/comparison';
import type { ReliabilityState } from '../../domain/metrics/reliability';
import { isNegative, isZero } from '../../domain/money';
import { monthKeyOf, periodRange, type PeriodRange } from '../../domain/periods';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';

export const HOME_FIRST_USE_MESSAGE = 'Add your first expense to see where your money goes.';
export const HOME_FIRST_USE_ACTION = 'Record something';
export const HOME_NO_ACCOUNTS_ACTION = 'Add an account';

export type HomeState = 'noAccounts' | 'firstUse' | 'ready';

const RELIABILITY_LINES: Record<ReliabilityState, string> = {
  starting: 'Just starting — after a month of recording I can start comparing',
  gaps: 'A few things may be missing — check your balance?',
  ok: 'Your spending picture looks reliable',
};

export interface HomeModel {
  state: HomeState;
  /** The key of the month of the Spent card, for the Overview it opens. */
  monthKey: string;
  /** Plain text under the label: "16 Aug · Aug 2026", or the range when the month does not start on the 1st (D-15). */
  dateLine: string;
  hero: string;
  heroLabel: string;
  owedLine: string;
  owedLabel: string;
  /** The figure under "Spent this month"; may be negative (money back). */
  spentLine: string;
  spentLabel: string;
  /** Null at three or more qualifying months (EX-10). */
  comparisonLine: string | null;
  /** Null while no reliability rule exists (G-40). */
  reliabilityLine: string | null;
  showCheckPrompt: boolean;
}

export interface HomeInput {
  summary: AccountSummary;
  /** Listed accounts: not archived, not system. */
  accountCount: number;
  /** Entries the user made: start rows are not counted. */
  entryCount: number;
  today: IsoDate;
  /** Its `period` also labels the date line, so the label and the Spent card come from one read. */
  report: HomeReport;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The period that holds `date`: "Aug 2026", or its range when the month starts on another day (D-15). */
export function periodLabel(date: IsoDate, monthStartDay: number, today: IsoDate = date): string {
  return rangeLabel(periodRange('this', date, monthStartDay), today);
}

/** A period that starts on the 1st is a calendar month (start days are 1 to 28). */
function rangeLabel(range: PeriodRange, today: IsoDate): string {
  if (range.start.endsWith('-01')) return `${MONTHS[Number(range.start.slice(5, 7)) - 1]} ${range.start.slice(0, 4)}`;
  return `${formatDate(range.start, today, { relative: false })} – ${formatDate(range.end, today, { relative: false })}`;
}

/** The amount of the difference carries no sign: "more" and "less" say which way (prototype 4582). Home and Overview share it. */
export function comparisonLine(comparison: SpendComparison): string | null {
  if (comparison.kind === 'none') return null;
  if (comparison.kind === 'needMonths') {
    const months = comparison.monthsToGo === 1 ? 'month' : 'months';
    return `Keep recording — a comparison with last month starts after ${comparison.monthsToGo} more complete ${months} of recording`;
  }
  const { difference, day } = comparison;
  if (isZero(difference)) return `The same as last month by day ${day}`;
  return `${formatMoneyRow(difference, 'none')} ${isNegative(difference) ? 'less' : 'more'} than last month by day ${day}`;
}

export function buildHomeModel({ summary, accountCount, entryCount, today, report }: HomeInput): HomeModel {
  const hero = formatMoneyRow(summary.available, 'none');
  const owed = isZero(summary.owed) ? null : formatMoneyRow(summary.owed, 'none');
  // Spent is always computable: an empty month is zero, never an unknown value (`ReportService.home`).
  const spent = report.spent.value!;
  const spentLine = formatMoneyRow(spent, isNegative(spent) ? '−' : 'none');
  const comparisonText = comparisonLine(report.comparison);
  return {
    state: accountCount === 0 ? 'noAccounts' : entryCount === 0 ? 'firstUse' : 'ready',
    monthKey: monthKeyOf(report.period),
    dateLine: `${formatDate(today, today, { relative: false })} · ${rangeLabel(report.period, today)}`,
    hero,
    heroLabel: `Money available, ${hero}. Opens your accounts.`,
    owedLine: owed === null ? 'You owe nothing' : `You owe ${owed}`,
    owedLabel: owed === null ? 'You owe nothing.' : `Separately, you owe ${owed}. Opens your accounts.`,
    spentLine,
    spentLabel: `Spent this month, ${spentLine}. ${comparisonText === null ? '' : `${comparisonText}. `}Opens the month.`,
    comparisonLine: comparisonText,
    reliabilityLine: report.reliability === null ? null : RELIABILITY_LINES[report.reliability],
    showCheckPrompt: report.promptCheck,
  };
}
