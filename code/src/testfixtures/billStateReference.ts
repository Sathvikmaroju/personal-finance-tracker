/**
 * Reference bill-state reader (Phase 5 Task 28b, T1): the UNBOUNDED algorithm of `application/billState.ts` as it was
 * before the bounded reads, kept as an equality oracle for them. It takes the same inputs as that reader did (every
 * bill, every stored row, every payment that has a bill's key from 7 days before the earliest open anchor to 7 days
 * after `to`, the held payments, and the whole card history for the card test) and calls the same domain functions.
 *
 * It picks its rows from `listAll()` in JavaScript, not from the queries the app uses, so a change to a query or to a
 * read window cannot change the oracle with it. No `canonical_version` retry and no `only`: a test reads a database that
 * nothing writes.
 *
 * Test-only.
 */
import type { BillState } from '../application/billState';
import { accountRepository } from '../data/repositories/accountRepository';
import { commitmentRepository } from '../data/repositories/commitmentRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import { balancesFromInputs } from '../domain/balance';
import { cardAmountDueFor, cardOwedAt } from '../domain/commitments/cardDues';
import { resolveOccurrences } from '../domain/commitments/matching';
import { previousDueDate } from '../domain/commitments/schedule';
import type { Account, AccountId, Transaction } from '../domain/entities';
import { addDays } from '../domain/listing';
import { ZERO_MONEY } from '../domain/money';
import { MATCH_WINDOW_DAYS, MOVE_TO_CARD_USES_CARD_TEST, type MatchCandidate } from '../domain/planning';
import type { Clock, IsoDate } from '../domain/time';

const candidateOf = (t: Transaction): MatchCandidate => ({
  id: t.id,
  kind: t.kind as MatchCandidate['kind'],
  date: t.date,
  amount: t.amount,
  payeeId: t.payeeId,
  categoryId: t.categoryId,
  fromAccountId: t.fromAccountId,
  toAccountId: t.toAccountId,
});

export async function readBillStateUnbounded(
  ex: SqlExecutor,
  deps: { clock: Clock; monthStartDay: number },
  opts: { to: IsoDate },
): Promise<BillState> {
  const bills = commitmentRepository(ex);
  const commitments = await bills.list();
  const stored = await bills.stored();
  const accounts = await accountRepository(ex).listAll();
  const accountsById = new Map<AccountId, Account>(accounts.map((a) => [a.id, a]));
  const ledger = await transactionRepository(ex).listAll();

  const heldIds = new Set(stored.flatMap((s) => (s.transactionId === null ? [] : [s.transactionId])));
  const held = ledger.filter((t) => heldIds.has(t.id));

  const active = commitments.filter((c) => c.isActive);
  const earliest = [...active.map((c) => c.anchor), ...stored.filter((s) => s.status === 'upcoming').map((s) => s.dueDate)].sort()[0];
  const from = earliest === undefined ? null : addDays(earliest, -MATCH_WINDOW_DAYS);
  const spending = active.filter((c) => c.kind === 'out');
  const payeeIds = new Set(spending.flatMap((c) => (c.payeeId === null ? [] : [c.payeeId])));
  const categoryIds = new Set(spending.flatMap((c) => (c.payeeId === null && c.categoryId !== null ? [c.categoryId] : [])));
  const moveTargets = [
    ...new Set(active.flatMap((c) => (c.kind === 'move' && c.toAccountId !== null ? [c.toAccountId] : []))),
  ];

  const hasKey = (t: Transaction) =>
    (t.kind === 'out' &&
      ((t.payeeId !== null && payeeIds.has(t.payeeId)) || (t.categoryId !== null && categoryIds.has(t.categoryId)))) ||
    (t.kind === 'move' && t.toAccountId !== null && moveTargets.includes(t.toAccountId));
  const found = from === null ? [] : ledger.filter((t) => t.date >= from && t.date <= addDays(opts.to, MATCH_WINDOW_DAYS) && hasKey(t));
  const candidates = [...new Map([...found, ...held].map((t) => [t.id, candidateOf(t)])).values()];

  const cards = MOVE_TO_CARD_USES_CARD_TEST ? moveTargets.filter((id) => accountsById.get(id)?.subtype === 'card') : [];
  const touchesCard = (t: Transaction) =>
    (t.fromAccountId !== null && cards.includes(t.fromAccountId)) || (t.toAccountId !== null && cards.includes(t.toAccountId));
  const rowOf = (t: Transaction) => ({ date: t.date, amount: t.amount, fromAccountId: t.fromAccountId, toAccountId: t.toAccountId });
  const owedAt =
    from === null || cards.length === 0
      ? () => ZERO_MONEY
      : cardOwedAt(
          cards,
          balancesFromInputs(cards, ledger.filter(touchesCard).map(rowOf)),
          ledger.filter((t) => t.kind !== 'start' && t.date > from && touchesCard(t)).map(rowOf),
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
        previousDue: previousDueDate(dueDate),
        owedAt,
        payments: candidates,
        cardPaid,
      }),
    today: deps.clock.today(),
    monthStartDay: deps.monthStartDay,
    to: opts.to,
  });
  return { commitments, stored, occurrences, candidates };
}
