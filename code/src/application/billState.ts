/**
 * The bill-state reader (Phase 5 Task 9; PL5-1, PL5-29, H4, M7): the only path to occurrence statuses. It reads every
 * bill, every stored row and the payments that may match, and asks `resolveOccurrences` over all of them. It never
 * writes, and it does no arithmetic of its own (REPORT-ARITH).
 *
 * Snapshot: the read takes several statements and a write may land between them, so `canonical_version` is read before
 * and after, and the read runs once more when it moved. A second move throws `ReportReadUnstableError`.
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { commitmentRepository } from '../data/repositories/commitmentRepository';
import { metaRepository } from '../data/repositories/metaRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import { balancesFromInputs } from '../domain/balance';
import { cardAmountDueFor, cardOwedAt } from '../domain/commitments/cardDues';
import { resolveOccurrences } from '../domain/commitments/matching';
import type { Account, AccountId, CommitmentId, TransactionId } from '../domain/entities';
import { addDays } from '../domain/listing';
import { ZERO_MONEY } from '../domain/money';
import { periodRange } from '../domain/periods';
import {
  MATCH_WINDOW_DAYS,
  MOVE_TO_CARD_USES_CARD_TEST,
  type Commitment,
  type MatchCandidate,
  type OccurrenceView,
  type StoredOccurrence,
} from '../domain/planning';
import type { Clock, IsoDate } from '../domain/time';
import { ReportReadUnstableError } from './readErrors';

export interface BillState {
  commitments: Commitment[];
  stored: StoredOccurrence[];
  /** Sorted by due date, then bill. */
  occurrences: OccurrenceView[];
  /** The payments read for matching, with every transaction a stored row holds, each once. */
  candidates: MatchCandidate[];
}

/** The read and one retry. */
const READ_ATTEMPTS = 2;
/** The `to` of a caller that needs each bill's next date: about 13 months, so a yearly bill paid early has one. */
export const BILL_DAYS_AHEAD = 400;

/** The non-null values, each once. */
const distinct = <T>(ids: readonly (T | null)[]): T[] => [...new Set(ids.filter((id): id is T => id !== null))];

async function read(
  ex: SqlExecutor,
  deps: { clock: Clock; monthStartDay: number },
  to: IsoDate,
): Promise<BillState> {
  const bills = commitmentRepository(ex);
  const transactions = transactionRepository(ex);
  const commitments = await bills.list();
  const stored = await bills.stored();
  const accounts = await accountRepository(ex).listAll();
  const accountsById = new Map<AccountId, Account>(accounts.map((a) => [a.id, a]));
  const held = await transactions.byIds(distinct<TransactionId>(stored.map((s) => s.transactionId)));

  // Only an active bill or a stored open row can still take a payment, from 7 days before its date.
  const active = commitments.filter((c) => c.isActive);
  const earliest = [...active.map((c) => c.anchor), ...stored.filter((s) => s.status === 'upcoming').map((s) => s.dueDate)].sort()[0];
  const from = earliest === undefined ? null : addDays(earliest, -MATCH_WINDOW_DAYS);
  const spending = active.filter((c) => c.kind === 'out');
  const moveTargets = distinct<AccountId>(active.filter((c) => c.kind === 'move').map((c) => c.toAccountId));
  const found =
    from === null
      ? []
      : await transactions.billCandidates({
          start: from,
          end: addDays(to, MATCH_WINDOW_DAYS),
          payeeIds: distinct(spending.map((c) => c.payeeId)),
          categoryIds: distinct(spending.map((c) => (c.payeeId === null ? c.categoryId : null))),
          toAccountIds: moveTargets,
        });
  // By id: a held payment inside the window comes from both reads, and the card test must add it once.
  const candidates = [...new Map([...found, ...held].map((t) => [t.id, t])).values()];

  // The card test (PL5-29) needs what each target card owed at the end of D − 1, for D from `from` on.
  const cards = MOVE_TO_CARD_USES_CARD_TEST ? moveTargets.filter((id) => accountsById.get(id)?.subtype === 'card') : [];
  const owedAt =
    from === null || cards.length === 0
      ? () => ZERO_MONEY
      : cardOwedAt(
          cards,
          balancesFromInputs(cards, await transactions.balanceInputs(cards)),
          await transactions.rowsAfter(cards, from),
        );

  const occurrences = resolveOccurrences({
    commitments,
    stored,
    candidates,
    accountsById,
    cardAmountDueAt: (cardId, dueDate, cardPaid) =>
      cardAmountDueFor({
        cardId,
        dueDate,
        periodStart: periodRange('this', dueDate, deps.monthStartDay).start,
        owedAt,
        payments: candidates,
        cardPaid,
      }),
    today: deps.clock.today(),
    monthStartDay: deps.monthStartDay,
    to,
  });
  return { commitments, stored, occurrences, candidates };
}

/**
 * The only path to occurrence statuses (Review Focus 1). Reads, never writes. `to` is the last derived due date (about
 * 13 months ahead gives a yearly bill paid early its next date). `only` filters the returned occurrences and never the
 * input, so a subset always equals its part of the full result (H4).
 */
export async function readBillState(
  ex: SqlExecutor,
  deps: { clock: Clock; monthStartDay: number },
  opts: { to: IsoDate; only?: readonly CommitmentId[] },
): Promise<BillState> {
  const meta = metaRepository(ex);
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    const before = await meta.canonicalVersion();
    const state = await read(ex, deps, opts.to);
    if ((await meta.canonicalVersion()) !== before) continue;
    const { only } = opts;
    return only === undefined ? state : { ...state, occurrences: state.occurrences.filter((o) => only.includes(o.commitmentId)) };
  }
  throw new ReportReadUnstableError();
}
