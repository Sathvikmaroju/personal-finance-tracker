/**
 * The view models of Where it goes (R-02, brief §5.4) and of the Must-pay and Flexible pages (brief §5.5): plain strings,
 * drill targets and panel targets for the screens. No financial arithmetic happens here (REPORT-ARITH): every figure
 * comes from `ReportService.whereItGoes()` or `split()`. The bars and the must-pay rows are the Overview's own.
 */
import type { CategoryRowView, SplitReport, WhereItGoesReport } from '../../application/reportService';
import type { Category, CategoryId } from '../../domain/entities';
import { isNegative, isZero, type Money } from '../../domain/money';
import { elapsedDays, monthKeyOf } from '../../domain/periods';
import type { MonthKey } from '../../domain/reports';
import type { IsoDate } from '../../domain/time';
import { formatPercent } from '../format/percent';
import { periodLabel } from './homeModel';
import {
  barsOf,
  figure,
  NEGATIVE_NOTE,
  periodTextOf,
  splitRows,
  type OverviewBar,
  type OverviewRow,
  type PanelId,
} from './overviewModel';
import { NO_PERCENTAGES } from './reportCopy';

export const PERIOD_GROUP = 'Period';
export const EMPTY_TITLE = 'No spending in this period';
export const EMPTY_BODY = 'Pick another month above, or record something to start the breakdown.';
export const EMPTY_ACTION = 'Record something';
export const FOOTER_NOTE =
  'Shares are of categorised spending. Anything found by a balance check is shown hatched and left out of the percentages.';
export const CATEGORIES = 'Categories';
const MUST_PAY_NOTE =
  'The things you would struggle to skip. You can change what counts as must-pay for each category in Settings.';
const FLEXIBLE_NOTE = 'What you choose month to month.';

export interface MonthChip {
  key: string;
  label: string;
  /** What the route takes when the chip is pressed. */
  month: MonthKey;
}

/** The panels this screen can open: the ones the shared bars and rows may name, and the top three. */
export type WherePanelId = PanelId | 'topThree';
type PanelFigure = { total: Money | null; percent: number | null };

export interface WhereItGoesModel {
  periodStart: IsoDate;
  periodText: string;
  today: IsoDate;
  /** The key of the month this report was read for. */
  monthKey: string;
  chips: MonthChip[];
  hero: {
    label: string;
    value: string;
    note: string;
    /** False in a period with no spending: there is no figure to explain. */
    explains: boolean;
  };
  revised: boolean;
  /** No bar to show (prototype 3399). */
  emptyBanner: boolean;
  /** Null with no bar (ND4-10). */
  categories: { aside: string; bars: OverviewBar[] } | null;
  /** The must-pay rows, shown in an empty period too. */
  split: OverviewRow[];
  categoryName: (id: string) => string;
  /** What the explanation sheet shows as total and percent: the figure's own, never a sum of its lines. */
  panels: Record<'topThree' | 'notRecordedOut', PanelFigure> & Partial<Record<WherePanelId, PanelFigure>>;
}

export interface WhereItGoesInput {
  report: WhereItGoesReport;
  categories: readonly Category[];
  /** The months with data, newest first; the current one leads (`monthsWithData`). */
  months: readonly string[];
  today: IsoDate;
}

const namesOf = (categories: readonly Category[]) => {
  const names = new Map<string, string>(categories.map((c) => [c.id, c.name] as const));
  return (id: string): string => names.get(id) ?? 'Category';
};

/** Prototype 3397: what the top three add up to, out of what, and what a balance check left out. */
function heroNote(report: WhereItGoesReport, names: readonly string[], noRows: boolean): string {
  if (noRows) return 'Nothing recorded yet.';
  const top = report.topThree.value;
  if (top === null) return NO_PERCENTAGES;
  const verb = names.length === 1 ? 'makes up' : 'make up';
  const fixes = report.notRecordedOut.value!;
  const tail = isZero(fixes)
    ? '.'
    : ` (${figure(report.spent.value!)} spent in all, with ${figure(fixes)} found by a balance check).`;
  return `${names.join(', ')} ${verb} ${figure(top.numerator)} of ${figure(top.denominator)} categorised spending${tail}`;
}

export function buildWhereItGoesModel({ report, categories, months, today }: WhereItGoesInput): WhereItGoesModel {
  const periodText = periodTextOf(report.period, today);
  const categoryName = namesOf(categories);
  const shown = monthKeyOf(report.period);
  const top = report.topThree.value;
  const noRows = report.sharesState.kind === 'insufficient' && report.sharesState.reason === 'noSpending';
  const isCurrent = report.period.start <= today && today <= report.period.end;
  const bars = barsOf(report, categories);
  return {
    periodStart: report.period.start,
    periodText,
    today,
    monthKey: shown,
    chips: months.map((key, index) => ({
      key,
      label: index === 0 ? 'This month' : periodLabel(`${key}-01`, 1),
      month: index === 0 ? 'this' : { month: key },
    })),
    hero: {
      label: `Top three categories in ${periodText}`,
      value: top === null ? '—' : formatPercent(top.percent, { nonZero: !isZero(top.numerator) }),
      note: heroNote(report, report.topThreeIds.map(categoryName), noRows),
      explains: !noRows,
    },
    revised: report.revised,
    emptyBanner: bars.length === 0,
    categories: bars.length === 0 ? null : { aside: isCurrent ? `to day ${elapsedDays(report.period, today)}` : 'full month', bars },
    split: splitRows(report),
    categoryName,
    panels: {
      topThree: { total: top?.denominator ?? null, percent: top?.percent ?? null },
      notRecordedOut: { total: report.notRecordedOut.value, percent: null },
    },
  };
}

export interface SplitBar {
  categoryId: CategoryId;
  name: string;
  sub: string;
  amountText: string;
  widthRatio: number;
  note?: string;
}

export interface SplitModel {
  hero: { label: string; value: string; note: string };
  bars: SplitBar[];
  /** Set when the group has no category. */
  emptyText: string | null;
  /** Set once when the categories have no percentages (NC4-4). */
  noShares: string | null;
}

function splitBar(row: CategoryRowView, name: string): SplitBar {
  const value = row.amount.value!;
  return {
    categoryId: row.categoryId,
    name,
    sub: row.share === null ? '' : `${formatPercent(row.share, { nonZero: !isZero(value) })} of all spending`,
    amountText: figure(value),
    widthRatio: row.widthRatio,
    ...(isNegative(value) ? { note: NEGATIVE_NOTE } : {}),
  };
}

export function buildSplitModel(report: SplitReport, categories: readonly Category[], today: IsoDate): SplitModel {
  const periodText = periodTextOf(report.period, today);
  const categoryName = namesOf(categories);
  return {
    hero: {
      label: `${report.mustPay ? 'Must-pay' : 'Flexible'} in ${periodText}`,
      value: figure(report.total.value!),
      note: report.mustPay ? MUST_PAY_NOTE : FLEXIBLE_NOTE,
    },
    bars: report.categories.map((row) => splitBar(row, categoryName(row.categoryId))),
    emptyText: report.categories.length === 0 ? `Nothing in this group in ${periodText}.` : null,
    noShares: report.categories.some((row) => row.share === null) ? NO_PERCENTAGES : null,
  };
}
