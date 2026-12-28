/**
 * Promised and Left to spend (Phase 5 Task 8; doc 06 M-12, M-13; D-20, FX-07, FX-28; PL5-14, PL5-15, PL5-16,
 * PL5-30). Pure: statuses come from `resolveOccurrences` and card figures from `cardDues`. Promised is always the
 * exact sum of its items, and the sheet lines are built from those items, so both add up to the paise.
 */
import type { AccountId, CommitmentId } from '../entities';
import { ZERO_MONEY, subtractMoney, sumMoney, type Money } from '../money';
import type { CardDue, Commitment, LeftToSpend, OccurrenceView, Promised, PromisedItem } from '../planning';
import type { IsoDate } from '../time';

/** What an occurrence does not say about its bill. Give every bill, the turned-off ones too. */
type BillKind = Pick<Commitment, 'id' | 'kind' | 'isActive'>;

/**
 * Items: every unpaid bill and move occurrence due on or before `horizon`, from any earlier period too (P5-7), then
 * every card due that counts something. A card-paid bill is never an item: only its card's due holds it (D-20,
 * PL5-30). Private accounts are not treated apart (D-05).
 */
export function promised(i: {
  commitments: readonly BillKind[];
  occurrences: readonly OccurrenceView[];
  cardDues: readonly CardDue[];
  horizon: IsoDate;
  activeBills: number;
  anyCardOwing: boolean;
}): Promised {
  const moveBills = new Set(i.commitments.filter((c) => c.kind === 'move').map((c) => c.id));
  const items: PromisedItem[] = [];
  for (const o of i.occurrences) {
    if (o.status === 'matched' || o.status === 'skipped' || o.cardPaid || o.dueDate > i.horizon) continue;
    items.push({
      kind: moveBills.has(o.commitmentId) ? 'move' : 'bill',
      commitmentId: o.commitmentId,
      dueDate: o.dueDate,
      status: o.status,
      amount: o.expected,
    });
  }
  for (const due of i.cardDues) {
    if (due.counted > 0) items.push({ kind: 'card', accountId: due.accountId, dueDate: due.dueDate, amount: due.counted });
  }
  return {
    total: sumMoney(items.map((item) => item.amount)),
    items,
    known: i.activeBills > 0 || i.anyCardOwing,
  };
}

/** M-13, signed and never floored. Null with no accounts (FX-28), whatever the bills say. */
export function leftToSpend(available: Money | null, p: Promised, buffer: Money): LeftToSpend | null {
  if (available === null) return null;
  return { available, promised: p.total, buffer, left: subtractMoney(subtractMoney(available, p.total), buffer) };
}

export interface SheetLines {
  bills: { amount: Money; count: number };
  moves: { commitmentId: CommitmentId; dueDate: IsoDate; amount: Money; paidOn: IsoDate | null }[];
  cards: { accountId: AccountId; dueDate: IsoDate; amount: Money; paidOn: IsoDate | null }[];
}

/**
 * The Left to spend sheet (prototype 1811-1815): one line for the plain bills, one for each move bill and one for
 * each card due. A move paid in this period (`periodStart` to `horizon`) and a card due with nothing counted show
 * with 0, so the lines still sum to `p.total`. `p` must come from the same occurrences and card dues.
 */
export function sheetLines(
  p: Promised,
  occurrences: readonly OccurrenceView[],
  cardDues: readonly CardDue[],
  horizon: IsoDate,
  context: { commitments: readonly BillKind[]; periodStart: IsoDate },
): SheetLines {
  const plain: Money[] = [];
  const moves: SheetLines['moves'] = [];
  const countedByCard = new Map<AccountId, Money>();
  for (const item of p.items) {
    if (item.kind === 'card') countedByCard.set(item.accountId, item.amount);
    else if (item.kind === 'bill') plain.push(item.amount);
    else moves.push({ commitmentId: item.commitmentId, dueDate: item.dueDate, amount: item.amount, paidOn: null });
  }

  const paidMoves = new Set(context.commitments.filter((c) => c.kind === 'move' && c.isActive).map((c) => c.id));
  for (const o of occurrences) {
    // Matched with no payment is settled (nothing was owed): neither paid nor due, so it has no line.
    if (o.status !== 'matched' || o.transactionId === null || !paidMoves.has(o.commitmentId)) continue;
    if (o.dueDate < context.periodStart || o.dueDate > horizon) continue;
    moves.push({ commitmentId: o.commitmentId, dueDate: o.dueDate, amount: ZERO_MONEY, paidOn: o.paidOn });
  }
  // By due date, then by bill, as the items are.
  moves.sort((a, b) => (a.dueDate + a.commitmentId < b.dueDate + b.commitmentId ? -1 : 1));

  return {
    bills: { amount: sumMoney(plain), count: plain.length },
    moves,
    cards: cardDues.map((due) => ({
      accountId: due.accountId,
      dueDate: due.dueDate,
      amount: countedByCard.get(due.accountId) ?? ZERO_MONEY,
      paidOn: due.paid?.date ?? null,
    })),
  };
}
