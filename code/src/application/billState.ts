/**
 * The bill-state reader (Phase 5 Task 9; PL5-1, PL5-29, H4, M7): the only path to occurrence statuses. It reads every
 * bill, every stored row, the payments that can answer an open date (`matchWindows`, Task 28b) and those the stored
 * rows hold, and asks `resolveOccurrences` over all of them. It never writes, and it does no arithmetic of its own
 * (REPORT-ARITH).
 *
 * Snapshot: the read takes several statements and a write may land between them, so `canonical_version` is read before
 * and after, and the read runs once more when it moved. A second move throws `ReportReadUnstableError`. A caller that
 * checks the version itself, around its own reads and this one, passes `outerSnapshot` (or `balances`), so there is no
 * check or retry here.
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { commitmentRepository } from '../data/repositories/commitmentRepository';
import { metaRepository } from '../data/repositories/metaRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import { balancesFromInputs } from '../domain/balance';
import { cardAmountDueFor, cardOwedAt } from '../domain/commitments/cardDues';
import { matchWindows, resolveOccurrences } from '../domain/commitments/matching';
import { previousDueDate } from '../domain/commitments/schedule';
import type { Account, AccountId, CommitmentId, TransactionId } from '../domain/entities';
import { ZERO_MONEY, type Money } from '../domain/money';
import type { Commitment, MatchCandidate, OccurrenceView, StoredOccurrence } from '../domain/planning';
import type { Clock, IsoDate } from '../domain/time';
import { ReportReadUnstableError } from './readErrors';

export interface BillState {
  commitments: Commitment[];
  stored: StoredOccurrence[];
  /** Sorted by due date, then bill. */
  occurrences: OccurrenceView[];
  /** The payments that can answer an open date, with every transaction a stored row holds, each once. */
  candidates: MatchCandidate[];
}

/** The read and one retry. */
const READ_ATTEMPTS = 2;
/** The `to` of a caller that needs each bill's next date: about 13 months, so a yearly bill paid early has one. */
export const BILL_DAYS_AHEAD = 400;

/** The non-null values, each once. */
const distinct = <T>(ids: readonly (T | null)[]): T[] => [...new Set(ids.filter((id): id is T => id !== null))];

/** What a caller may already hold, or may not need. Neither changes a date it returns. */
export interface BillReadOptions {
  /**
   * Balances the caller has read, by account id, as `listWithBalances` gives them. A card missing from it is read here.
   * The caller must check `canonical_version` around its own read and this one, and retry both together, so `balances`
   * implies `outerSnapshot`.
   */
  balances?: ReadonlyMap<AccountId, Money>;
  /**
   * For a caller that no move into a card can answer: the open move-to-card dates are left out and nothing of a card
   * is read.
   */
  withoutCardTest?: boolean;
  /**
   * The caller checks `canonical_version` around this read and retries it: no version check, retry or error here. A
   * retry here could not re-read what the caller has read, and its error would escape the caller's own retry.
   */
  outerSnapshot?: boolean;
}

async function read(
  ex: SqlExecutor,
  deps: { clock: Clock; monthStartDay: number },
  to: IsoDate,
  { balances, withoutCardTest }: BillReadOptions,
): Promise<BillState> {
  const bills = commitmentRepository(ex);
  const transactions = transactionRepository(ex);
  const commitments = await bills.list();
  const stored = await bills.stored();
  const accounts = await accountRepository(ex).listAll();
  const accountsById = new Map<AccountId, Account>(accounts.map((a) => [a.id, a]));
  // Whatever its date (M7, BD-79).
  const held = await transactions.byIds(distinct<TransactionId>(stored.map((s) => s.transactionId)));
  const slots = { commitments, stored, accountsById, today: deps.clock.today(), monthStartDay: deps.monthStartDay, to, withoutCardTest };

  const windows = matchWindows(slots);
  const found = await transactions.billWindowCandidates(windows);
  // By id: a held payment inside a window comes from both reads, and the card test must add it once.
  const candidates = [...new Map([...found, ...held].map((t) => [t.id, t])).values()];

  // The card test (PL5-29) needs what each card owed at the end of D − 1, for each of its open card-test dates.
  const cards = [...windows.cardOwedFrom.keys()];
  const owedFrom = [...windows.cardOwedFrom.values()].sort()[0];
  let owedAt: (cardId: AccountId, date: IsoDate) => Money = () => ZERO_MONEY;
  if (owedFrom !== undefined) {
    const missing = cards.filter((id) => !balances?.has(id));
    const readNow = balancesFromInputs(missing, await transactions.balanceInputs(missing));
    owedAt = cardOwedAt(
      cards,
      new Map([...(balances ?? []), ...readNow]),
      // One bound for every card: the earliest, so no card misses a row.
      await transactions.rowsAfter(cards, owedFrom),
    );
  }

  const occurrences = resolveOccurrences({
    ...slots,
    candidates,
    cardAmountDueAt: (cardId, dueDate, cardPaid) =>
      cardAmountDueFor({
        cardId,
        dueDate,
        previousDue: previousDueDate(dueDate),
        owedAt,
        payments: candidates,
        cardPaid,
      }),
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
  opts: { to: IsoDate; only?: readonly CommitmentId[] } & BillReadOptions,
): Promise<BillState> {
  const meta = metaRepository(ex);
  const checks = !opts.outerSnapshot && opts.balances === undefined;
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    const before = checks ? await meta.canonicalVersion() : 0;
    const state = await read(ex, deps, opts.to, opts);
    if (checks && (await meta.canonicalVersion()) !== before) continue;
    const { only } = opts;
    return only === undefined ? state : { ...state, occurrences: state.occurrences.filter((o) => only.includes(o.commitmentId)) };
  }
  throw new ReportReadUnstableError();
}
