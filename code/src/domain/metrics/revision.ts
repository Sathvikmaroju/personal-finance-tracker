/**
 * Which closed periods a committed write revises (doc 04 §4, doc 15 §5 step 5, PL4-11). Pure: nothing is stored.
 * A `start` row never revises; an edit revises only when a figure of a past report can move.
 */
import type { Transaction } from '../entities';
import { periodRange } from '../periods';
import type { IsoDate } from '../time';

export interface RevisingPlan {
  readonly inserted: readonly Transaction[];
  readonly updated: readonly { before: Transaction; after: Transaction }[];
  readonly deleted: readonly Transaction[];
}

const REVISING_FIELDS = ['amount', 'date', 'kind', 'categoryId', 'essential', 'fromAccountId', 'toAccountId'] as const;

/** The rows that revise a period; an edit gives both its `before` and its `after`. */
export function revisingRows(plan: RevisingPlan): Transaction[] {
  const edited = plan.updated.filter(({ before, after }) => REVISING_FIELDS.some((f) => before[f] !== after[f]));
  return [...plan.inserted, ...edited.flatMap((u) => [u.before, u.after]), ...plan.deleted].filter((t) => t.kind !== 'start');
}

/** The dates a committed plan revises, unique. */
export function revisingDates(plan: RevisingPlan): IsoDate[] {
  return [...new Set(revisingRows(plan).map((t) => t.date))];
}

/** Starts of the closed periods (those before the one holding `today`) that hold these dates, unique. */
export function closedPeriodStarts(dates: readonly IsoDate[], today: IsoDate, monthStartDay: number): IsoDate[] {
  const current = periodRange('this', today, monthStartDay).start;
  const starts = dates.map((date) => periodRange('this', date, monthStartDay).start);
  return [...new Set(starts.filter((start) => start < current))];
}
