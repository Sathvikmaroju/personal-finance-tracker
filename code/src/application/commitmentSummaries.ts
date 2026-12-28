/**
 * The summary of each bill (Phase 5 Task 11), built from a bill state the caller has already read: for
 * `CommitmentService.list()` and `detail()`, and for the Plan screen's overdue rows. The only read here is the names of
 * the bills' payees.
 */
import { payeeRepository } from '../data/repositories/payeeRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import { setAside } from '../domain/commitments/amounts';
import { isOpen, nextUnresolved } from '../domain/commitments/matching';
import type { PayeeId } from '../domain/entities';
import type { Money } from '../domain/money';
import type { PeriodRange } from '../domain/periods';
import type { Commitment, OccurrenceView } from '../domain/planning';
import type { IsoDate } from '../domain/time';

export interface CommitmentSummary {
  commitment: Commitment;
  /** The date of this period: the first one still open, else the last. */
  current: OccurrenceView | null;
  /** The first date from today still open. */
  next: OccurrenceView | null;
  overdue: OccurrenceView[];
  setAside: { months: number; perMonth: Money } | null;
  payeeName: string | null;
}

/** What a summary is worked out from: the resolved dates of one bill-state read, and the calendar they were read for. */
export interface SummaryRead {
  occurrences: readonly OccurrenceView[];
  today: IsoDate;
  monthStartDay: number;
  period: PeriodRange;
}

export function summaryOf(
  commitment: Commitment,
  { occurrences, today, monthStartDay, period }: SummaryRead,
  payeeName: string | null,
): CommitmentSummary {
  const own = occurrences.filter((o) => o.commitmentId === commitment.id);
  const inPeriod = own.filter((o) => o.dueDate >= period.start && o.dueDate <= period.end);
  const next = nextUnresolved(own, commitment.id, today);
  return {
    commitment,
    current: inPeriod.find(isOpen) ?? inPeriod[inPeriod.length - 1] ?? null,
    next,
    overdue: own.filter((o) => o.status === 'overdue'),
    setAside: next === null ? null : setAside(commitment, next.dueDate, today, monthStartDay),
    payeeName,
  };
}

export async function readPayeeNames(ex: SqlExecutor, commitments: readonly Commitment[]): Promise<ReadonlyMap<PayeeId, string>> {
  const ids = [...new Set(commitments.flatMap((c) => (c.payeeId === null ? [] : [c.payeeId])))];
  return new Map((await payeeRepository(ex).getByIds(ids)).map((p) => [p.id, p.name]));
}

/** One summary for each bill, in the order given. */
export async function readSummaries(
  ex: SqlExecutor,
  commitments: readonly Commitment[],
  read: SummaryRead,
): Promise<CommitmentSummary[]> {
  const names = await readPayeeNames(ex, commitments);
  return commitments.map((c) => summaryOf(c, read, c.payeeId === null ? null : (names.get(c.payeeId) ?? null)));
}
