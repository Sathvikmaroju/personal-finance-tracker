/**
 * The view model of the category screen (S-32, brief §5.6): plain strings for the screen. It does no financial arithmetic
 * (REPORT-ARITH): every figure, the row count and the column ratios come from `ReportService.category()` (MT4-1, MT4-2),
 * and the month columns are the ones the service chose (MT4-7).
 */
import type { CategoryReport } from '../../application/reportService';
import { isNegative, type Money } from '../../domain/money';
import { monthKeyOf } from '../../domain/periods';
import type { IsoDate } from '../../domain/time';
import { formatMoneyRow } from '../format/money';
import { monthLabel } from './filterModel';
import { periodLabel } from './homeModel';

export const NEGATIVE_NOTE = 'More came back here than was spent in this period.';
export const COLUMNS_CAPTION = 'Compare this category month by month.';
export const LOAD_MORE = 'Load more';
export const MORE_FAILED = 'More transactions could not be loaded.';

/**
 * The longest amount that fits above a 48 dp column at font scale 1; a longer one, or a shorter one at a larger scale
 * (D-11), is left to the spoken label and the table (FX-13).
 */
const COLUMN_TOP_CHARS = 7;

export interface ColumnModel {
  /** `YYYY-MM`, the month a tap opens. */
  month: string;
  label: string;
  /** Null when the amount is too long for the column: it is never cut or shortened to "k". */
  top: string | null;
  /** 0 to 1, from the domain. */
  ratio: number;
  spoken: string;
  /** The period that holds today: the last column. */
  current: boolean;
  /** The month the screen shows. */
  selected: boolean;
  /** The table row. */
  period: string;
  amount: string;
}

/** The limit section's bar (brief §5.14, prototype 3546). */
export interface CategoryLimitModel {
  name: string;
  amountText: string;
  /** "{x} left" or "{x} over". */
  sub: string;
  /** 0 to 1, from the domain. */
  fill: number;
  markerAt: number | null;
  over: boolean;
  /** "{category}, S of L, P per cent" (doc 12). */
  label: string;
}

export interface CategoryReportModel {
  heroLabel: string;
  heroValue: string;
  negativeNote: string | null;
  /** The key of the "Revised" chip, or null when the period is not revised. */
  revisedKey: string | null;
  /** Null when the category has no limit. */
  limit: CategoryLimitModel | null;
  columns: ColumnModel[];
  listTitle: string;
  /** Null when the period has rows. */
  emptyText: string | null;
}

/** `formatMoneyRow(x, 'none')` drops the minus of a negative figure, so the sign is passed (MT4-3). */
const figure = (value: Money | null): string => (value === null ? '—' : formatMoneyRow(value, isNegative(value) ? '−' : 'none'));

function limitModel(row: CategoryReport['limit'], categoryName: string): CategoryLimitModel | null {
  if (row === null) return null;
  const spent = figure(row.spent);
  const limit = figure(row.limit);
  // The formatter drops the sign, so an over amount reads as its size.
  const rest = formatMoneyRow(row.remaining, 'none');
  return {
    name: `Limit ${limit}`,
    amountText: spent,
    sub: `${rest} ${row.over ? 'over' : 'left'}`,
    fill: row.fill,
    markerAt: row.markerAt,
    over: row.over,
    label: `${categoryName}, ${spent} of ${limit}, ${row.percent} per cent`,
  };
}

export function buildCategoryReportModel(
  report: CategoryReport,
  categoryName: string,
  monthStartDay: number,
  today: IsoDate,
  fontScale = 1,
): CategoryReportModel {
  const shown = periodLabel(report.period.start, monthStartDay, today);
  const spent = report.spent.value;
  return {
    heroLabel: `${categoryName} in ${shown}`,
    heroValue: figure(spent),
    negativeNote: spent !== null && isNegative(spent) ? NEGATIVE_NOTE : null,
    revisedKey: report.revised ? report.period.start : null,
    limit: limitModel(report.limit, categoryName),
    columns: report.months.map((m, index) => {
      const amount = figure(m.spent.value);
      return {
        month: m.month,
        label: monthLabel(m.month).slice(0, 3),
        top: amount.length * fontScale <= COLUMN_TOP_CHARS ? amount : null,
        ratio: m.widthRatio,
        spoken: `${monthLabel(m.month)}: ${amount}`,
        current: index === report.months.length - 1,
        selected: m.month === monthKeyOf(report.period),
        period: periodLabel(m.spent.period.start, monthStartDay, today),
        amount,
      };
    }),
    listTitle: `${report.count} transaction${report.count === 1 ? '' : 's'}`,
    emptyText: report.count === 0 ? `Nothing recorded under ${categoryName} in ${shown}.` : null,
  };
}
