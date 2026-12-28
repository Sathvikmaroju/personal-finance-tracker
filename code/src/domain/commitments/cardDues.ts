/**
 * Card dues (Phase 5 Task 5; PL5-6, PL5-30, BD-76, P5-12, D-20, P1-12a, FX-06, BD-01). A card with an active move bill has no
 * due of its own: the bill is its due. An unrecorded card-paid charge counts once, in the first due on or after its date.
 */
import { balancesFromInputs, type BalanceInput } from '../balance';
import type { Account, AccountId } from '../entities';
import { addDays } from '../listing';
import { ZERO_MONEY, addMoney, compareMoney, subtractMoney, sumMoney, type Money } from '../money';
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
import { dayInPeriod, previousDueDate } from './schedule';

/** P5-12: owed at D − 1, with the payments of D − 5 to D − 1 added back, plus the unpaid card-paid bills of (D_prev, D]. */
export function cardAmountDue(owedAtDayBefore: Money, paymentsInWindowBeforeD: Money, unpaidCardPaidToD: Money): Money {
  return addMoney(addMoney(owedAtDayBefore, paymentsInWindowBeforeD), unpaidCardPaidToD);
}

/**
 * The card-paid bills of ONE card still unpaid, dated after the previous due date and up to D (PL5-30, BD-76). An
 * earlier date belonged to an earlier statement, so it is not counted again.
 */
export function unpaidCardPaid(occurrences: readonly OccurrenceView[], previousDue: IsoDate, due: IsoDate): Money {
  return sumMoney(
    occurrences.filter((o) => o.cardPaid && isOpen(o) && o.dueDate > previousDue && o.dueDate <= due).map((o) => o.expected),
  );
}

/**
 * What a card owed at the end of a date (positive means owed): the live balance with the later rows taken back out.
 * `later` holds every row of the cards, opening balances aside (they were owed before any date), dated after some day
 * on or before every date asked for.
 */
export function cardOwedAt(
  cardIds: readonly AccountId[],
  balanceNow: ReadonlyMap<AccountId, Money>,
  later: readonly (BalanceInput & { date: IsoDate })[],
): (cardId: AccountId, date: IsoDate) => Money {
  return (cardId, date) => {
    const since = balancesFromInputs(cardIds, later.filter((t) => t.date > date));
    return subtractMoney(since.get(cardId) ?? ZERO_MONEY, balanceNow.get(cardId) ?? ZERO_MONEY);
  };
}

/** What each card owes now (positive means owed), and whether any card owes: M-12's minimum data (PL5-16). */
export function cardsOwedNow(
  cardIds: readonly AccountId[],
  balanceNow: ReadonlyMap<AccountId, Money>,
): { owed: Map<AccountId, Money>; anyOwing: boolean } {
  const owed = new Map(cardIds.map((id) => [id, subtractMoney(ZERO_MONEY, balanceNow.get(id) ?? ZERO_MONEY)]));
  return { owed, anyOwing: [...owed.values()].some((o) => compareMoney(o, ZERO_MONEY) > 0) };
}

/** `cardAmountDue` of one card at D = `dueDate`, from its rows. `cardPaid` holds that card's card-paid occurrences. */
export function cardAmountDueFor(i: {
  cardId: AccountId;
  dueDate: IsoDate;
  previousDue: IsoDate;
  owedAt: (cardId: AccountId, date: IsoDate) => Money;
  payments: readonly MatchCandidate[];
  cardPaid: readonly OccurrenceView[];
}): Money {
  const from = addDays(i.dueDate, -CARD_WINDOW_BEFORE_DAYS);
  const early = i.payments.filter((t) => movesInto(t, i.cardId) && t.date >= from && t.date < i.dueDate);
  return cardAmountDue(
    i.owedAt(i.cardId, addDays(i.dueDate, -1)),
    sumMoney(early.map((t) => t.amount)),
    unpaidCardPaid(i.cardPaid, i.previousDue, i.dueDate),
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
    const cardPaid = i.occurrences.filter((o) => paidFrom.get(o.commitmentId) === card.id);
    const previousDue = previousDueDate(dueDate, card.dueDay);
    const unpaid = unpaidCardPaid(cardPaid, previousDue, dueDate);
    const amountDue = cardAmountDueFor({
      cardId: card.id,
      dueDate,
      previousDue,
      owedAt: i.owedAt,
      payments: i.payments,
      cardPaid,
    });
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
