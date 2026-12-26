/**
 * The view model of the report drill list (brief §5.7, PL4-10): plain strings for the header and the merge of a further
 * page. It does no financial arithmetic (REPORT-ARITH): the total, the row count and the money back all come from
 * `ReportService.drillTotal` (MT4-1).
 */
import type { DrillTotal } from '../../application/reportService';
import type { TransactionPage } from '../../application/transactionQueryService';
import { isNegative, isZero, type Money } from '../../domain/money';
import type { DrillQuery } from '../../domain/reports';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';
import { periodLabel } from './homeModel';

export interface DrillHeader {
  sentence: string;
  /** Null when the figure cannot be computed: no line, never a zero. */
  totalLine: string | null;
}

/** `formatMoneyRow(x, 'none')` drops the minus of a negative figure, so the sign is passed (MT4-3). */
const figure = (value: Money): string => formatMoneyRow(value, isNegative(value) ? '−' : 'none');

function totalLine(total: DrillTotal, scope: DrillQuery['scope']): string | null {
  if (total.value === null) return null;
  const count = `${total.count} transaction${total.count === 1 ? '' : 's'}`;
  if (scope === 'received') return `${count} · ${figure(total.value)} in`;
  const back = isZero(total.cameBack) ? '' : ` (net of ${figure(total.cameBack)} came back)`;
  return `${count} · ${figure(total.value)} spent${back}`;
}

export function buildDrillHeader(total: DrillTotal, query: DrillQuery, monthStartDay: number, today: IsoDate): DrillHeader {
  const { start, end } = query.range;
  // A day from the calendar reads as its date; every other drill is one period (D-15).
  const period = start === end ? formatDate(start, today, { relative: false }) : periodLabel(start, monthStartDay, today);
  return { sentence: `The entries that add up to this figure: ${period}.`, totalLine: totalLine(total, query.scope) };
}

type Pages = Pick<TransactionPage, 'rows' | 'payeeNames' | 'parentOf' | 'refunds'>;

/** A further page after the loaded ones: rows in order, and every lookup the rows need. */
export function appendPage<T extends Pages>(loaded: T, page: TransactionPage): T {
  return {
    ...loaded,
    rows: [...loaded.rows, ...page.rows],
    payeeNames: { ...loaded.payeeNames, ...page.payeeNames },
    parentOf: { ...loaded.parentOf, ...page.parentOf },
    refunds: { ...loaded.refunds, ...page.refunds },
  };
}
