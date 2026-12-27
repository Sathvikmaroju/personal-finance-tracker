/**
 * Card dues (Phase 5 Task 5; PL5-6, PL5-30, P5-12, D-20, P1-12a, FX-06, BD-01). A card with an active move bill has no
 * due of its own: the bill is its due.
 */
import type { Account, AccountId } from '../entities';
import { addDays } from '../listing';
import { ZERO_MONEY, addMoney, compareMoney, sumMoney, type Money } from '../money';
import type { PeriodRange } from '../periods';
import {
  CARD_WINDOW_AFTER_DAYS,
  CARD_WINDOW_BEFORE_DAYS,
  type CardDue,
  type Commitment,
  type MatchCandidate,
  type OccurrenceView,
} from '../planning';
import type { IsoDate } from '../time';
import { bestPayment, isOpen, movesInto } from './matching';
import { dayInPeriod } from './schedule';

/** P5-12: owed at D − 1, with the payments of D − 5 to D − 1 added back, plus the unpaid card-paid bills up to D. */
export function cardAmountDue(owedAtDayBefore: Money, paymentsInWindowBeforeD: Money, unpaidCardPaidToD: Money): Money {
  return addMoney(addMoney(owedAtDayBefore, paymentsInWindowBeforeD), unpaidCardPaidToD);
}

/** The card-paid bills of ONE card still unpaid, dated from the period start to D (PL5-30). */
export function unpaidCardPaid(occurrences: readonly OccurrenceView[], periodStart: IsoDate, due: IsoDate): Money {
  return sumMoney(
    occurrences.filter((o) => o.cardPaid && isOpen(o) && o.dueDate >= periodStart && o.dueDate <= due).map((o) => o.expected),
  );
}

export function cardDues(i: {
  cards: readonly Account[];
  moveBillTargets: ReadonlySet<AccountId>;
  /** Live owed; positive means the card is owed. */
  owedNow: ReadonlyMap<AccountId, Money>;
  owedAt: (accountId: AccountId, date: IsoDate) => Money;
  /** Moves into the cards, across the period border. */
  payments: readonly MatchCandidate[];
  occurrences: readonly OccurrenceView[];
  /** Every bill: it names the card that pays each card-paid occurrence. */
  commitments: readonly Commitment[];
  period: PeriodRange;
}): CardDue[] {
  const paidFrom = new Map(i.commitments.map((c) => [c.id, c.accountId]));
  const dues: CardDue[] = [];
  for (const card of i.cards) {
    if (card.subtype !== 'card' || card.isArchived || card.dueDay === null || i.moveBillTargets.has(card.id)) continue;
    const dueDate = dayInPeriod(card.dueDay, i.period);
    const unpaid = unpaidCardPaid(
      i.occurrences.filter((o) => paidFrom.get(o.commitmentId) === card.id),
      i.period.start,
      dueDate,
    );
    const from = addDays(dueDate, -CARD_WINDOW_BEFORE_DAYS);
    const early = i.payments.filter((t) => movesInto(t, card.id) && t.date >= from && t.date < dueDate);
    const amountDue = cardAmountDue(i.owedAt(card.id, addDays(dueDate, -1)), sumMoney(early.map((t) => t.amount)), unpaid);
    const window = { before: CARD_WINDOW_BEFORE_DAYS, after: CARD_WINDOW_AFTER_DAYS };
    const paid = bestPayment(i.payments, dueDate, amountDue, window, (t) => movesInto(t, card.id));
    const owed = i.owedNow.get(card.id) ?? ZERO_MONEY;
    dues.push({
      accountId: card.id,
      dueDate,
      amountDue,
      paid: paid ? { transactionId: paid.id, date: paid.date } : null,
      counted: paid ? ZERO_MONEY : addMoney(compareMoney(owed, ZERO_MONEY) > 0 ? owed : ZERO_MONEY, unpaid),
    });
  }
  return dues;
}
