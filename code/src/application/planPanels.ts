/**
 * The lines of the Promised, monthly-load and set-aside panels (Phase 5 Task 14; PL5-14, PL5-31). Pure: the figures are
 * the ones a Plan read already returned, so the lines of a panel opened from a report sum to the total it shows. No read
 * here and no formula: the monthly load of one bill comes from domain/.
 */
import { monthlyLoad, type SetAsideItem } from '../domain/commitments/amounts';
import type { CommitmentId } from '../domain/entities';
import type { PeriodRange } from '../domain/periods';
import type { Commitment, PromisedItem } from '../domain/planning';
import type { ExplanationPanel, InsufficientReason, PlanExplainId } from '../domain/reports';
import type { IsoDate } from '../domain/time';
import type { PlanScreenReport } from './planService';

export type PanelLine = ExplanationPanel['lines'][number];

/** Every Plan panel but Left to spend, whose sheet needs more than a report holds. */
export type BillPanelId = Exclude<PlanExplainId, 'leftToSpend'>;

/** One bill can have several open dates, so a line of one date is keyed by both. */
export const dateKey = (commitmentId: CommitmentId, dueDate: IsoDate) => `${commitmentId}|${dueDate}`;

/** A line says 'due' for a date that is simply still to come. */
export const lineStatus = (status: 'upcoming' | 'dueNow' | 'overdue') => (status === 'upcoming' ? 'due' : status);

export const promisedLine = (item: PromisedItem): PanelLine => ({
  ...(item.kind === 'card'
    ? { key: item.accountId }
    : { key: dateKey(item.commitmentId, item.dueDate), commitmentId: item.commitmentId }),
  ref: item.kind,
  amount: item.amount,
  date: item.dueDate,
  status: item.kind === 'card' ? 'due' : lineStatus(item.status),
  drillQuery: null,
});

/** `lines` null when the figure cannot be computed; `reason` then says why. */
export function panelWith(
  id: PlanExplainId,
  period: PeriodRange,
  lines: PanelLine[] | null,
  reason: InsufficientReason,
): ExplanationPanel {
  return lines === null
    ? { id, period, dataState: { kind: 'insufficient', reason }, lines: [] }
    : { id, period, dataState: { kind: 'ok' }, lines };
}

export interface BillPanelFigures {
  period: PeriodRange;
  billsKnown: boolean;
  promisedItems: readonly PromisedItem[];
  /** The bills that are on. */
  activeBills: readonly Commitment[];
  setAsideItems: readonly SetAsideItem[];
}

export function billPanel(id: BillPanelId, figures: BillPanelFigures): ExplanationPanel {
  const { period, billsKnown, promisedItems, activeBills, setAsideItems } = figures;
  const panel = (lines: PanelLine[] | null) => panelWith(id, period, lines, 'noBills');

  if (id === 'promised') return panel(billsKnown ? promisedItems.map(promisedLine) : null);
  if (id === 'monthlyLoad') {
    const lines = activeBills.map(
      (c): PanelLine => ({
        key: c.id,
        commitmentId: c.id,
        ref: c.kind === 'move' ? 'move' : 'bill',
        amount: monthlyLoad([c]),
        drillQuery: null,
      }),
    );
    return panel(lines.length === 0 ? null : lines);
  }
  id satisfies 'setAside';
  const lines = setAsideItems.map(
    (i): PanelLine => ({
      key: i.commitmentId,
      commitmentId: i.commitmentId,
      ref: 'bill',
      amount: i.perMonth,
      date: i.dueDate,
      drillQuery: null,
    }),
  );
  // With bills that are all monthly there is nothing to set aside: a known zero, not missing data.
  return panel(activeBills.length === 0 ? null : lines);
}

/** The same panel as `PlanService.panel(id)`, from a report already on screen. */
export function panelFromReport(id: BillPanelId, report: PlanScreenReport): ExplanationPanel {
  return billPanel(id, {
    period: report.period,
    billsKnown: report.billsKnown,
    promisedItems: report.promisedItems,
    // The summaries keep the order of the read, which is the order the service's panel has.
    activeBills: report.billSummaries.map((s) => s.commitment).filter((c) => c.isActive),
    setAsideItems: report.setAside.items,
  });
}
