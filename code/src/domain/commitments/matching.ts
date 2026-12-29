/**
 * Bill matching (Phase 5 Task 5; PL5-1, PL5-3, PL5-4, PL5-5, PL5-7, PL5-11, PL5-12, PL5-23, PL5-29; doc 07 §7,
 * INV-08, FX-08). Occurrences are derived: every status comes from `resolveOccurrences` over EVERY bill. A subset gives
 * a different result (H4), so a caller filters the output and never the input.
 *
 * A `matched` occurrence with no transaction is settled: nothing to pay, though no payment holds it. It is a move to a
 * credit card settled by the card itself (PL5-29: nothing is owed, or the date is of an earlier period and the card's
 * balance carries it), or an open row left on a turned-off bill (P5-9). It is derived, so it is never stored and it
 * does not settle a period for an edit.
 */
import type { Account, AccountId, CategoryId, CommitmentId, OccurrenceId, PayeeId, TransactionId } from '../entities';
import { addDays } from '../listing';
import { absMoney, addMoney, compareMoney, paise, subtractMoney, type Money } from '../money';
import { daysInRange, periodRange, type PeriodRange } from '../periods';
import {
  CARD_WINDOW_AFTER_DAYS,
  CARD_WINDOW_BEFORE_DAYS,
  LINK_LOOKBACK_DAYS,
  LINK_MAX,
  MATCH_TOLERANCE_PCT,
  MATCH_WINDOW_DAYS,
  MOVE_TO_CARD_USES_CARD_TEST,
  type Cadence,
  type Commitment,
  type MatchCandidate,
  type OccurrenceStatus,
  type OccurrenceView,
  type StoredOccurrence,
} from '../planning';
import type { IsoDate } from '../time';
import { firstDateOnOrAfter, isDueNowWindow, scheduleDates } from './schedule';

export interface ResolveInput {
  /** EVERY bill. Active ones give derived occurrences; inactive ones show only their stored rows. */
  commitments: readonly Commitment[];
  stored: readonly StoredOccurrence[];
  /** The payments that may match, with every transaction a stored row holds. */
  candidates: readonly MatchCandidate[];
  accountsById: ReadonlyMap<AccountId, Account>;
  /** `cardAmountDue` at D = `due`; `cardPaid` holds the resolved card-paid occurrences of that card. */
  cardAmountDueAt: (cardId: AccountId, due: IsoDate, cardPaid: readonly OccurrenceView[]) => Money;
  today: IsoDate;
  monthStartDay: number;
  /** The last derived due date. Stored rows are returned whatever their date. */
  to: IsoDate;
  /**
   * For a caller that no move into a card can answer: pass 3 does not run, `cardAmountDueAt` is never asked, and the
   * open move-to-card dates are left out. Every other date is unchanged.
   */
  withoutCardTest?: boolean;
}

/** Not paid by a transaction, not skipped and not settled. */
export function isOpen(o: Pick<OccurrenceView, 'status'>): boolean {
  return o.status !== 'matched' && o.status !== 'skipped';
}

/** A payment or a skip: what an edit keeps. A settled card move is not one. */
const isFact = (o: OccurrenceView) => o.status === 'skipped' || o.transactionId !== null;

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A move into `accountId` from another account. */
export function movesInto(
  t: Pick<MatchCandidate, 'toAccountId' | 'fromAccountId'> & { kind: string },
  accountId: AccountId | null,
): boolean {
  return t.kind === 'move' && t.toAccountId === accountId && t.fromAccountId !== accountId;
}

/** The bill's kind and key: its payee, else its category; for a move bill, its account (P5-4, PL5-5). */
export function hasBillKey(
  c: Commitment,
  t: Pick<MatchCandidate, 'toAccountId' | 'fromAccountId' | 'payeeId' | 'categoryId'> & { kind: string },
): boolean {
  if (c.kind === 'move') return movesInto(t, c.toAccountId);
  return t.kind === 'out' && (c.payeeId !== null ? t.payeeId === c.payeeId : t.categoryId === c.categoryId);
}

/** A spending bill with no payee: it matches by its category. */
const byCategory = (c: Commitment) => c.kind === 'out' && c.payeeId === null;

/**
 * Whether bill `c` may hold `t` without the user's link: it has the bill's key, and (H3) a category bill never takes a
 * payment whose payee another active spending bill names. `commitments` is every bill.
 */
export function automaticHold(commitments: readonly Commitment[]) {
  const named = new Set<PayeeId>(
    commitments.flatMap((c) => (c.isActive && c.kind === 'out' && c.payeeId !== null ? [c.payeeId] : [])),
  );
  return (c: Commitment, t: Parameters<typeof hasBillKey>[1]): boolean =>
    hasBillKey(c, t) && !(byCategory(c) && t.payeeId !== null && named.has(t.payeeId));
}

/** PL5-24: the kind of payment a bill can hold, `out` for a spending bill and a move into its account for a move bill. */
export function fitsBill(c: Commitment, t: { kind: string; toAccountId: AccountId | null }): boolean {
  return c.kind === 'out' ? t.kind === 'out' : t.kind === 'move' && t.toAccountId === c.toAccountId;
}

/**
 * PL5-24, M4: what becomes of a stored row when its payment no longer holds it. Null deletes the row: the schedule
 * derives the date again, or the bill is off and owes nothing (P5-9). A date of an earlier schedule would be lost, so
 * its row stays, open, at its own amount.
 */
export function releasedRow(c: Commitment, row: StoredOccurrence): StoredOccurrence | null {
  if (!c.isActive || scheduleDates(c, row.dueDate, row.dueDate).length > 0) return null;
  return { ...row, status: 'upcoming', transactionId: null, matchedAt: null };
}

const daysApart = (a: IsoDate, b: IsoDate) => daysInRange(a <= b ? { start: a, end: b } : { start: b, end: a }) - 1;

/** doc 07 §7, Q-4: how far from `target` a payment may be, in whole paise: `off ≤ floor(target × 20 / 100)`. */
export function toleranceBand(target: Money): Money {
  return paise(Math.floor(paise(target * MATCH_TOLERANCE_PCT) / 100));
}

/**
 * The payment for one due date: inside `[due − before, due + after]` and within 20 per cent of `target`, both
 * inclusive. The smallest day distance wins, then the smallest amount difference, the earliest date and the lowest id.
 */
export function bestPayment(
  payments: Iterable<MatchCandidate>,
  due: IsoDate,
  target: Money,
  window: { before: number; after: number },
  eligible: (t: MatchCandidate) => boolean,
): MatchCandidate | undefined {
  const from = addDays(due, -window.before);
  const to = addDays(due, window.after);
  const band = toleranceBand(target);
  let best: { t: MatchCandidate; days: number; off: Money } | undefined;
  for (const t of payments) {
    if (t.date < from || t.date > to || !eligible(t)) continue;
    const off = absMoney(subtractMoney(t.amount, target));
    if (compareMoney(off, band) > 0) continue;
    const days = daysApart(t.date, due);
    const order =
      best === undefined
        ? -1
        : days - best.days || compareMoney(off, best.off) || compareText(t.date, best.t.date) || compareText(t.id, best.t.id);
    if (order < 0) best = { t, days, off };
  }
  return best?.t;
}

export interface Slot {
  bill: Commitment;
  view: OccurrenceView;
}

/** What decides which dates a bill has and which of them are open. */
export type SlotInput = Pick<ResolveInput, 'commitments' | 'stored' | 'accountsById' | 'today' | 'monthStartDay' | 'to'>;

const slotKey = (id: CommitmentId, due: IsoDate) => `${id}|${due}`;

const isCard = (accountsById: ReadonlyMap<AccountId, Account>, id: AccountId | null) =>
  id !== null && accountsById.get(id)?.subtype === 'card';

/** PL5-29: a move bill to a card is matched by the card test, after every other bill. */
const byCardTest = (accountsById: ReadonlyMap<AccountId, Account>, c: Commitment) =>
  MOVE_TO_CARD_USES_CARD_TEST && c.kind === 'move' && isCard(accountsById, c.toAccountId);

/**
 * Every date of every bill before any matching, sorted by due date then bill: the one place that decides which dates
 * are open (`isOpen`). A stored row replaces the derived date it names; an open row of an active bill off the schedule
 * is a date of its own, at its own amount. `payments` only fills in what a row's payment paid.
 */
export function buildSlots(i: SlotInput, payments: ReadonlyMap<TransactionId, MatchCandidate> = new Map()): Slot[] {
  const bills = new Map(i.commitments.map((c) => [c.id, c]));

  const cardPaid = (c: Commitment) =>
    c.kind === 'out' && isCard(i.accountsById, c.accountId) && !i.accountsById.get(c.accountId as AccountId)?.isArchived;

  const openStatus = (c: Commitment, due: IsoDate): OccurrenceStatus => {
    if (isDueNowWindow(c, due, i.today, i.monthStartDay)) return 'dueNow';
    return due >= i.today ? 'upcoming' : 'overdue';
  };
  const slot = (bill: Commitment, due: IsoDate, expected: Money, row?: StoredOccurrence): Slot => {
    // A turned-off bill owes nothing (P5-9), whatever an open row of it says.
    const status = row && row.status !== 'upcoming' ? row.status : bill.isActive ? openStatus(bill, due) : 'matched';
    const paid = row?.transactionId == null ? undefined : payments.get(row.transactionId);
    return {
      bill,
      view: {
        commitmentId: bill.id,
        dueDate: due,
        expected,
        status,
        transactionId: row?.transactionId ?? null,
        paidAmount: paid?.amount ?? null,
        paidOn: paid?.date ?? null,
        stored: row !== undefined,
        manual: row?.status === 'matched' && row.matchedAt !== null,
        cardPaid: cardPaid(bill),
      },
    };
  };

  const slots = new Map<string, Slot>();
  for (const c of i.commitments) {
    if (!c.isActive) continue;
    for (const due of scheduleDates(c, c.anchor, i.to)) slots.set(slotKey(c.id, due), slot(c, due, c.expected));
  }
  for (const s of i.stored) {
    const bill = bills.get(s.commitmentId);
    if (bill) slots.set(slotKey(bill.id, s.dueDate), slot(bill, s.dueDate, s.expected, s));
  }
  return [...slots.values()].sort(
    (a, b) => compareText(a.view.dueDate, b.view.dueDate) || compareText(a.bill.id, b.bill.id),
  );
}

export type MatchKey =
  | { kind: 'payee'; payeeId: PayeeId }
  | { kind: 'category'; categoryId: CategoryId }
  | { kind: 'moveTo'; toAccountId: AccountId };

/** The key `hasBillKey` tests, as a value a read can ask for. */
function matchKey(c: Commitment): MatchKey {
  if (c.kind === 'move' && c.toAccountId !== null) return { kind: 'moveTo', toAccountId: c.toAccountId };
  if (c.kind === 'out' && c.payeeId !== null) return { kind: 'payee', payeeId: c.payeeId };
  if (c.kind === 'out' && c.categoryId !== null) return { kind: 'category', categoryId: c.categoryId };
  // Validation forbids such a bill, and leaving it out of a read would silently unpay it.
  throw new Error('A bill has nothing to match by');
}

export interface BillWindows {
  commitmentId: CommitmentId;
  key: MatchKey;
  /** One per open date, both ends included. */
  windows: PeriodRange[];
  /** Both ends included, wide enough for every open date of the bill. Null: any amount. */
  band: { min: Money; max: Money } | null;
}

export interface MatchWindows {
  /** Bills with an open date. */
  bills: BillWindows[];
  /** Per card: no date before this is asked of what the card owed (D − 1 of its earliest open card-test date). */
  cardOwedFrom: Map<AccountId, IsoDate>;
}

/**
 * The payments `resolveOccurrences` can need besides the ones stored rows hold (Task 28b): per bill, those with its key,
 * inside a window of an open date and inside the band. It is a superset: resolving over them gives what resolving over
 * every payment gives. The card test takes any amount, as what a card owes is known only after the read.
 */
export function matchWindows(i: SlotInput & Pick<ResolveInput, 'withoutCardTest'>): MatchWindows {
  const bills = new Map<CommitmentId, BillWindows>();
  const cardOwedFrom = new Map<AccountId, IsoDate>();
  for (const { bill, view } of buildSlots(i)) {
    const cardTest = byCardTest(i.accountsById, bill);
    if (!isOpen(view) || (cardTest && i.withoutCardTest)) continue;
    const cardId = bill.toAccountId as AccountId;
    // Slots are sorted by due date, so a card's first one is its earliest.
    if (cardTest && !cardOwedFrom.has(cardId)) cardOwedFrom.set(cardId, addDays(view.dueDate, -1));

    let found = bills.get(bill.id);
    if (!found) bills.set(bill.id, (found = { commitmentId: bill.id, key: matchKey(bill), windows: [], band: null }));
    // Covers the card test's [D − 5, D + 7] too.
    found.windows.push({
      start: addDays(view.dueDate, -MATCH_WINDOW_DAYS),
      end: addDays(view.dueDate, MATCH_WINDOW_DAYS),
    });
    if (cardTest) continue;
    const off = toleranceBand(view.expected);
    const min = subtractMoney(view.expected, off);
    const max = addMoney(view.expected, off);
    found.band = {
      min: found.band && compareMoney(found.band.min, min) < 0 ? found.band.min : min,
      max: found.band && compareMoney(found.band.max, max) > 0 ? found.band.max : max,
    };
  }
  return { bills: [...bills.values()], cardOwedFrom };
}

export function resolveOccurrences(i: ResolveInput): OccurrenceView[] {
  const payments = new Map(i.candidates.map((t) => [t.id, t]));
  const free = new Map(payments);
  for (const s of i.stored) if (s.transactionId !== null) free.delete(s.transactionId);
  const period = periodRange('this', i.today, i.monthStartDay);
  const all = buildSlots(i, payments);
  const open = all.filter((s) => isOpen(s.view));
  const cardTest = new Set(open.filter((s) => byCardTest(i.accountsById, s.bill)));

  const take = (view: OccurrenceView, t: MatchCandidate) => {
    free.delete(t.id);
    view.status = 'matched';
    view.transactionId = t.id;
    view.paidAmount = t.amount;
    view.paidOn = t.date;
  };
  const mayHold = automaticHold(i.commitments);
  const matchBill = ({ bill, view }: Slot) => {
    const window = { before: MATCH_WINDOW_DAYS, after: MATCH_WINDOW_DAYS };
    const found = bestPayment(free.values(), view.dueDate, view.expected, window, (t) => mayHold(bill, t));
    if (found) take(view, found);
  };

  // Pass 1: payee bills and move bills. Pass 2: category bills.
  for (const s of open) if (!byCategory(s.bill) && !byCardTest(i.accountsById, s.bill)) matchBill(s);
  for (const s of open) if (byCategory(s.bill)) matchBill(s);

  // Without the card test these dates have no answer, so they are left out rather than shown as open.
  if (i.withoutCardTest) return all.filter((s) => !cardTest.has(s)).map((s) => s.view);

  // Pass 3: move bills to a card, after the card-paid occurrences their amount due covers (PL5-29).
  for (const { bill, view } of cardTest) {
    const cardId = bill.toAccountId as AccountId;
    const covered = all
      .filter((s) => s.view.cardPaid && s.bill.kind === 'out' && s.bill.accountId === cardId)
      .map((s) => s.view);
    const amountDue = i.cardAmountDueAt(cardId, view.dueDate, covered);
    const window = { before: CARD_WINDOW_BEFORE_DAYS, after: CARD_WINDOW_AFTER_DAYS };
    const found = bestPayment(free.values(), view.dueDate, amountDue, window, (t) => movesInto(t, cardId));
    if (found) take(view, found);
    // Settled, never unpaid: an earlier period is carried by the card's balance, so it is never promised again; up to
    // this period, nothing owed is nothing to pay. A later period's amount is not known yet, so it stays open.
    else if (view.dueDate < period.start || (amountDue <= 0 && view.dueDate <= period.end)) view.status = 'matched';
  }

  return all.map((s) => s.view);
}

/** The first date of the bill from today that is not paid, skipped or settled. `occ` is sorted by due date. */
export function nextUnresolved(occ: readonly OccurrenceView[], id: CommitmentId, today: IsoDate): OccurrenceView | null {
  return occ.find((o) => o.commitmentId === id && o.dueDate >= today && isOpen(o)) ?? null;
}

/** The "Next due" of a terms edit: its prefill and its range (PL5-11, PL5-25). `period` is the current one. */
export function editDefaults(
  c: Commitment,
  occ: readonly OccurrenceView[],
  stored: readonly StoredOccurrence[],
  today: IsoDate,
  period: PeriodRange,
): { prefill: IsoDate; min: IsoDate; max: IsoDate; settledUntil: IsoDate | null } {
  const facts = occ.filter((o) => o.commitmentId === c.id && isFact(o));
  const taken = [...stored.filter((s) => s.commitmentId === c.id), ...facts].map((o) => o.dueDate);
  const min = taken.reduce((latest, due) => (due >= latest ? addDays(due, 1) : latest), today);
  const prefill = firstDateOnOrAfter(c, min);
  const yearOn = firstDateOnOrAfter({ anchor: today, cadence: 'annual' }, addDays(today, 1));
  const settled = facts.some((o) => o.dueDate >= period.start && o.dueDate <= period.end);
  return { prefill, min, max: prefill > yearOn ? prefill : yearOn, settledUntil: settled ? period.end : null };
}

/** `update` changes a row in place, keeping its id and (bill, due date); no row is ever re-dated (M2). */
export interface FreezePlan {
  insert: StoredOccurrence[];
  update: StoredOccurrence[];
  remove: StoredOccurrence[];
}

/**
 * What to store before a terms edit (`next` set, PL5-11) or a turn-off (`next` null, PL5-12). `occurrences` come from
 * every bill resolved under the OLD terms. A date that already has a stored row is not inserted again. A matched or
 * skipped row is never touched. An open row becomes `matched` in place when a payment now matches it, so that a later
 * edit cannot lose the match. On an edit, an open row of this period is removed when the new schedule re-dates this
 * month, and else takes the new amount in place (PL5-11). An open row of an earlier period keeps its amount (P5-10); it
 * is removed only when a card settled it, so that a new "Moves to" cannot owe it again.
 */
export function freezeRows(i: {
  commitment: Commitment;
  occurrences: readonly OccurrenceView[];
  stored: readonly StoredOccurrence[];
  next: { anchor: IsoDate; cadence: Cadence; expected: Money } | null;
  period: PeriodRange;
  newId: () => OccurrenceId;
}): FreezePlan {
  const { commitment: c, next, period } = i;
  const stored = i.stored.filter((s) => s.commitmentId === c.id);
  const rows = new Map(stored.map((s) => [s.dueDate, s]));
  const redated = next !== null && scheduleDates(next, period.start, period.end).length > 0;
  const insert: StoredOccurrence[] = [];
  const update: StoredOccurrence[] = [];
  const dropped: StoredOccurrence[] = [];
  const add = (dueDate: IsoDate, status: 'matched' | 'upcoming', expected: Money, transactionId: TransactionId | null) =>
    insert.push({ id: i.newId(), commitmentId: c.id, dueDate, expected, status, transactionId, matchedAt: null });

  for (const o of i.occurrences) {
    if (o.commitmentId !== c.id) continue;
    const row = rows.get(o.dueDate);
    if (row) {
      if (row.status !== 'upcoming') continue;
      if (o.transactionId !== null) {
        update.push({ ...row, status: 'matched', transactionId: o.transactionId, matchedAt: null });
      } else if (o.dueDate < period.start) {
        if (next !== null && !isOpen(o)) dropped.push(row);
      } else if (next !== null && o.dueDate <= period.end) {
        if (redated) dropped.push(row);
        else if (compareMoney(row.expected, next.expected) !== 0) update.push({ ...row, expected: next.expected });
      }
    } else if (o.transactionId !== null) add(o.dueDate, 'matched', o.expected, o.transactionId);
    else if (next === null) continue;
    else if (o.dueDate < period.start) {
      // A settled card move of an earlier period owed nothing, so it is not kept as an open date.
      if (isOpen(o)) add(o.dueDate, 'upcoming', o.expected, null);
    } else if (o.dueDate <= period.end && !redated) add(o.dueDate, 'upcoming', next.expected, null);
  }
  // Turning a bill off drops its unpaid rows (PL5-12); a row that was just matched stays.
  const paid = new Set(update.map((r) => r.id));
  const remove = next === null ? stored.filter((s) => s.status === 'upcoming' && !paid.has(s.id)) : dropped;
  return { insert, update, remove };
}

/** The stored form of a derived match: `row`, or a new one, `matched` to the view's payment with no `matchedAt`. */
export function matchedRow(view: OccurrenceView, row: StoredOccurrence | null, newId: () => OccurrenceId): StoredOccurrence {
  const match = { status: 'matched', transactionId: view.transactionId, matchedAt: null } as const;
  return row
    ? { ...row, ...match }
    : { id: newId(), commitmentId: view.commitmentId, dueDate: view.dueDate, expected: view.expected, ...match };
}

/**
 * The derived matches `wanted` names, as rows to store: an open stored row is matched in place; nothing is removed. A
 * date that is already paid or skipped by a stored row is left as it is.
 */
function storeMatches(
  i: { occurrences: readonly OccurrenceView[]; stored: readonly StoredOccurrence[]; newId: () => OccurrenceId },
  wanted: (o: OccurrenceView, transactionId: TransactionId) => boolean,
): FreezePlan {
  const rows = new Map(i.stored.map((s) => [slotKey(s.commitmentId, s.dueDate), s]));
  const insert: StoredOccurrence[] = [];
  const update: StoredOccurrence[] = [];
  for (const o of i.occurrences) {
    if (o.transactionId === null) continue;
    const row = rows.get(slotKey(o.commitmentId, o.dueDate));
    if ((row && row.status !== 'upcoming') || !wanted(o, o.transactionId)) continue;
    (row ? update : insert).push(matchedRow(o, row ?? null, i.newId));
  }
  return { insert, update, remove: [] };
}

/**
 * BD-75: a bill write must not take a paid month from ANOTHER bill. A derived match is stored first when the new
 * state could take its payment away: the key of the written bill covers it (which includes a payee it newly names,
 * H3), or it is a move into a card. A card's amount due follows the card-paid bills, and any bill write can change
 * which of those are paid, so every such match is kept. `occurrences` come from every bill resolved under the OLD
 * state. An open stored row is matched in place; nothing is removed.
 */
export function keepOtherMatches(i: {
  /** The bill as the write leaves it. */
  after: Commitment;
  commitments: readonly Commitment[];
  occurrences: readonly OccurrenceView[];
  stored: readonly StoredOccurrence[];
  candidates: readonly MatchCandidate[];
  accountsById: ReadonlyMap<AccountId, Account>;
  newId: () => OccurrenceId;
}): FreezePlan {
  const bills = new Map(i.commitments.map((c) => [c.id, c]));
  const payments = new Map(i.candidates.map((t) => [t.id, t]));
  return storeMatches(i, (o, transactionId) => {
    if (o.commitmentId === i.after.id) return false;
    const covered = i.after.isActive && hasBillKey(i.after, payments.get(transactionId)!);
    return covered || byCardTest(i.accountsById, bills.get(o.commitmentId)!);
  });
}

/**
 * BD-75 for a CSV import (PL7-11i): `keepOtherMatches` for all the added bills at once, in one plan. An added row on
 * any account can also lower what a card owes, by paying a bill of that card (`unpaidCardPaid`), so every card move
 * match is kept when the import adds rows. `occurrences` come from every bill resolved BEFORE the import.
 */
export function keepImportMatches(i: {
  addedBills: readonly Commitment[];
  addsRows: boolean;
  commitments: readonly Commitment[];
  occurrences: readonly OccurrenceView[];
  stored: readonly StoredOccurrence[];
  candidates: readonly MatchCandidate[];
  accountsById: ReadonlyMap<AccountId, Account>;
  newId: () => OccurrenceId;
}): FreezePlan {
  const added = i.addedBills.filter((c) => c.isActive);
  if (added.length === 0 && !i.addsRows) return { insert: [], update: [], remove: [] };
  const bills = new Map(i.commitments.map((c) => [c.id, c]));
  const payments = new Map(i.candidates.map((t) => [t.id, t]));
  return storeMatches(
    i,
    (o, transactionId) =>
      byCardTest(i.accountsById, bills.get(o.commitmentId)!) ||
      added.some((c) => hasBillKey(c, payments.get(transactionId)!)),
  );
}

/**
 * BD-79: a category merge re-keys bills and payments together, so category bills of the two categories could trade
 * payments. Their derived matches are stored first. An open date of theirs can then take a free payment of the other
 * category, which lowers what a card owes if the card pays it, so every card move match is stored too (as BD-75).
 * With no such category bill the merge changes no match. `occurrences` come from every bill resolved BEFORE the move.
 */
export function keepCategoryMatches(i: {
  categoryIds: readonly CategoryId[];
  commitments: readonly Commitment[];
  occurrences: readonly OccurrenceView[];
  stored: readonly StoredOccurrence[];
  accountsById: ReadonlyMap<AccountId, Account>;
  newId: () => OccurrenceId;
}): FreezePlan {
  const merged = new Set(
    i.commitments.filter((c) => byCategory(c) && i.categoryIds.includes(c.categoryId!)).map((c) => c.id),
  );
  if (merged.size === 0) return { insert: [], update: [], remove: [] };
  const bills = new Map(i.commitments.map((c) => [c.id, c]));
  return storeMatches(i, (o) => merged.has(o.commitmentId) || byCardTest(i.accountsById, bills.get(o.commitmentId)!));
}

/**
 * "Link a payment" (PL5-23): the bill's kind and key, not held by any occurrence, from 31 days before the due date to
 * today, newest first. The amount is not tested.
 */
export function linkCandidates(
  c: Commitment,
  dueDate: IsoDate,
  candidates: readonly MatchCandidate[],
  held: ReadonlySet<TransactionId>,
  today: IsoDate,
): MatchCandidate[] {
  const from = addDays(dueDate, -LINK_LOOKBACK_DAYS);
  return candidates
    .filter((t) => hasBillKey(c, t) && t.date >= from && t.date <= today && !held.has(t.id))
    .sort((a, b) => compareText(b.date, a.date) || compareText(a.id, b.id))
    .slice(0, LINK_MAX);
}
