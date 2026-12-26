/**
 * D-06 Credit-card user, 12 months (doc 23). Bank and two cards (due days 5 and 12, doc 23 requirement 6),
 * 2025-08 to 2026-07, every date on or before the anchor.
 *
 * Reading of doc 23 D-06 (the assistant's call, test data only; doc 23 does not say what repeats monthly):
 * - each month: a salary into Bank, 20-30 card purchases across both cards, one full payment per card on its due
 *   day (everything owed at that moment), and 3 refunds through `back` of a purchase of that month or the one
 *   before, on or after its date (BD-03);
 * - a refund returns to the parent's card, except one each quarter that goes into Bank (D-23);
 * - "occasional partial payment": every third month, an extra payment of 40% of what one card owes on day 22;
 * - over the year, not each month: one annual fee per card and two interest charges in `Interest & charges`,
 *   one cash advance, and one overpayment (the last day of 2026-07) that leaves Card A in credit at the end;
 * - the cash advance is Card -> Bank, not Card -> Cash (doc 04 §7.1), because doc 23 lists no cash account.
 *   It is the same `move`: Owed rises and Spent does not.
 * Spending is card spending only, so Spent = purchases + fees and interest - refunds.
 *
 * Only `+ - * /`, Math.floor and the seeded PRNG are used, so output is identical on every engine.
 */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import {
  buildManifest,
  INTEREST_CATEGORY,
  uniformInt,
  type DatasetSpec,
  type GeneratedAccount,
  type GeneratedTransaction,
} from './dataset';
import { rngFromSeed } from './prng';

const OPENED = '2025-08-01';
const MONTH_COUNT = 12;

const BANK = 'Bank';
const CARD_A = 'Card A';
const CARD_B = 'Card B';

const SALARY = 9000000;
const CASH_ADVANCE = 500000;
const OVERPAY_EXTRA = 250000;

/** Month indexes (0 = 2025-08) of the events that do not happen every month. */
const PARTIAL: Readonly<Record<number, string>> = { 1: CARD_A, 4: CARD_B, 7: CARD_A, 10: CARD_B };
const ANNUAL_FEE: Readonly<Record<number, { card: string; amount: number }>> = {
  3: { card: CARD_A, amount: 99900 },
  9: { card: CARD_B, amount: 149900 },
};
const INTEREST: Readonly<Record<number, string>> = { 5: CARD_A, 11: CARD_B };
const CASH_ADVANCE_MONTH = 6;
const OVERPAY_MONTH = 11;

/** Purchase categories: weight (they total 100), the Rs range and payees. Amount = lo + (hi - lo) * u1 * u2. */
const PURCHASES: readonly { name: string; weight: number; lo: number; hi: number; payees: readonly string[] }[] = [
  { name: 'Food & Groceries', weight: 28, lo: 100, hi: 2500, payees: ['Fresh Mart', 'Corner Kirana', 'Daily Needs'] },
  { name: 'Eating Out', weight: 20, lo: 150, hi: 2200, payees: ['Udupi Cafe', 'Biryani House', 'Food Delivery'] },
  { name: 'Transport', weight: 14, lo: 80, hi: 1500, payees: ['Cab Ride', 'Petrol Pump'] },
  { name: 'Shopping', weight: 20, lo: 300, hi: 6000, payees: ['Online Store', 'City Mall'] },
  { name: 'Entertainment', weight: 9, lo: 200, hi: 1800, payees: ['Cinema', 'Concert Hall'] },
  { name: 'Health', weight: 9, lo: 150, hi: 2500, payees: ['Pharmacy', 'City Clinic'] },
];

function daysIn(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

type Draft = Omit<GeneratedTransaction, 'ref' | 'date'>;

/** A purchase, kept so a later refund can name it. `ref` is set when the row is written; `left` is not yet refunded. */
interface Purchase {
  day: number;
  card: string;
  category: string;
  amount: number;
  payee?: string;
  left: number;
  ref: string;
}

type Slot =
  | { day: number; seq: number; type: 'fixed'; make: () => Draft }
  | { day: number; seq: number; type: 'purchase'; purchase: Purchase }
  | { day: number; seq: number; type: 'back'; parent: Purchase; amount: number; toBank: boolean };

export function buildD06(seed: string = DATASET_SEED): DatasetSpec {
  const r = rngFromSeed(`${seed}:D-06`);
  const accounts: GeneratedAccount[] = [
    { name: BANK, subtype: 'bank', opening: paise(10000000), dueDay: null, openedOn: OPENED },
    { name: CARD_A, subtype: 'card', opening: paise(1200000), dueDay: 5, openedOn: OPENED },
    { name: CARD_B, subtype: 'card', opening: paise(800000), dueDay: 12, openedOn: OPENED },
  ];

  /** What each card owes as the rows are written (negative when in credit). */
  const owed: Record<string, number> = { [CARD_A]: 1200000, [CARD_B]: 800000 };
  const transactions: GeneratedTransaction[] = [];
  let previous: Purchase[] = [];

  /** A payment from Bank; a card that owes nothing here means the generator is wrong. */
  const pay = (card: string, amountOf: (due: number) => number): Draft => {
    const due = owed[card];
    const amount = due > 0 ? amountOf(due) : 0;
    if (amount <= 0) throw new Error('D-06 generator: a payment on a card that owes nothing');
    owed[card] -= amount;
    return { kind: 'move', amount: paise(amount), from: BANK, to: card, category: null, backOfRef: null };
  };
  const charge = (card: string, amount: number, payee: string): Draft => {
    owed[card] += amount;
    return { kind: 'out', amount: paise(amount), from: card, to: null, category: INTEREST_CATEGORY, backOfRef: null, payee };
  };

  for (let index = 0; index < MONTH_COUNT; index++) {
    const year = 2025 + Math.floor((7 + index) / 12);
    const month = ((7 + index) % 12) + 1;
    const monthKey = `${year}-${pad(month)}`;
    const lastDay = daysIn(year, month);
    const slots: Slot[] = [];
    let seq = 0;
    const fixed = (day: number, make: () => Draft) => slots.push({ day, seq: seq++, type: 'fixed', make });

    fixed(1, () => ({ kind: 'in', amount: paise(SALARY), from: null, to: BANK, category: 'Salary', backOfRef: null, payee: 'Employer' }));
    fixed(5, () => pay(CARD_A, (due) => due));
    fixed(12, () => pay(CARD_B, (due) => due));
    const partialCard = PARTIAL[index];
    if (partialCard !== undefined) fixed(22, () => pay(partialCard, (due) => Math.floor(due / 250) * 100));
    const fee = ANNUAL_FEE[index];
    if (fee !== undefined) fixed(18, () => charge(fee.card, fee.amount, 'Annual fee'));
    const interestCard = INTEREST[index];
    if (interestCard !== undefined) {
      const interest = uniformInt(r, 200, 900) * 100;
      fixed(20, () => charge(interestCard, interest, 'Interest'));
    }
    if (index === CASH_ADVANCE_MONTH) {
      fixed(14, () => {
        owed[CARD_B] += CASH_ADVANCE;
        return { kind: 'move', amount: paise(CASH_ADVANCE), from: CARD_B, to: BANK, category: null, backOfRef: null };
      });
    }

    const purchases: Purchase[] = [];
    const count = uniformInt(r, 20, 30);
    for (let i = 0; i < count; i++) {
      let pick = Math.floor(r() * 100);
      let cat = PURCHASES[0];
      for (const c of PURCHASES) {
        if (pick < c.weight) {
          cat = c;
          break;
        }
        pick -= c.weight;
      }
      const amount = (cat.lo + Math.floor((cat.hi - cat.lo) * r() * r())) * 100;
      const card = r() < 0.55 ? CARD_A : CARD_B;
      const named = r() < 0.75;
      const payee = cat.payees[Math.floor(r() * cat.payees.length)];
      const purchase: Purchase = {
        day: uniformInt(r, 1, lastDay),
        card,
        category: cat.name,
        amount,
        ...(named ? { payee } : {}),
        left: amount,
        ref: '',
      };
      purchases.push(purchase);
      slots.push({ day: purchase.day, seq: seq++, type: 'purchase', purchase });
    }

    // Refund slots come after every purchase slot, so a parent on the same day is written first.
    for (let i = 0; i < 3; i++) {
      const open = [...previous, ...purchases].filter((p) => p.left >= 100);
      const parent = open[Math.floor(r() * open.length)];
      const amount = uniformInt(r, 1, Math.floor(parent.left / 100)) * 100;
      parent.left -= amount;
      const day = uniformInt(r, purchases.includes(parent) ? parent.day : 1, lastDay);
      slots.push({ day, seq: seq++, type: 'back', parent, amount, toBank: i === 0 && index % 3 === 1 });
    }

    slots.sort((a, b) => a.day - b.day || a.seq - b.seq);

    let n = 0;
    const push = (day: number, draft: Draft): string => {
      n += 1;
      const ref = `${monthKey}#${n}`;
      transactions.push({ ref, date: `${monthKey}-${pad(day)}`, ...draft });
      return ref;
    };

    for (const slot of slots) {
      if (slot.type === 'fixed') push(slot.day, slot.make());
      else if (slot.type === 'purchase') {
        const p = slot.purchase;
        owed[p.card] += p.amount;
        p.ref = push(slot.day, {
          kind: 'out',
          amount: paise(p.amount),
          from: p.card,
          to: null,
          category: p.category,
          backOfRef: null,
          ...(p.payee === undefined ? {} : { payee: p.payee }),
        });
      } else {
        const to = slot.toBank ? BANK : slot.parent.card;
        if (to !== BANK) owed[to] -= slot.amount;
        push(slot.day, { kind: 'back', amount: paise(slot.amount), from: null, to, category: null, backOfRef: slot.parent.ref });
      }
    }
    // After everything else in the month, so the card is in credit when the month ends.
    if (index === OVERPAY_MONTH) push(lastDay, pay(CARD_A, (due) => due + OVERPAY_EXTRA));
    previous = purchases;
  }

  return {
    id: 'D-06',
    idSeed: `${seed}:D-06:ids`,
    accounts,
    transactions,
    manifest: buildManifest('D-06', accounts, transactions),
  };
}
