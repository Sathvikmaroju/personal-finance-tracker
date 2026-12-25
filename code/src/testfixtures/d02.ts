/**
 * D-02 Typical user, 14 months (doc 23), as built in Phase 1.
 *
 * Built: the four accounts, 13 complete months (2025-07 to 2026-07) plus 2026-08 days 1-16, the fixed monthly
 * rows (salary, rent, bills, subscription, card payment, cash and UPI top-ups), 0-2 `back` rows a month, and
 * discretionary `out` rows. Left out: the 4 commitments (Phase 5), so there is no commitment matching window.
 *
 * Payees (phase-2 Task 15, doc 23 requirement 4: payees repeat): each fixed income or spending row names one fixed
 * payee; a discretionary row names a payee from its category's list 3 times in 4, drawn from a separate PRNG stream
 * (`:payees`), so every amount, date and account is the same as before payees were added. Moves and backs name none.
 *
 * Only `+ - * /`, Math.floor and the seeded PRNG are used, so output is identical on every engine.
 */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import { buildManifest, uniformInt, type DatasetSpec, type GeneratedAccount, type GeneratedTransaction } from './dataset';
import { rngFromSeed } from './prng';

const OPENED = '2025-07-01';
const ROWS_PER_MONTH = 90;
const ANCHOR_DAY = 16;

const BANK = 'Bank';
const CASH = 'Cash';
const UPI = 'UPI wallet';
const CARD = 'Card';

/** Discretionary categories: weight, then the Rs range. Amount = lo + (hi - lo) * u1 * u2 (right-skewed). */
const DISCRETIONARY: readonly { name: string; weight: number; lo: number; hi: number }[] = [
  { name: 'Food & Groceries', weight: 28, lo: 40, hi: 1185 },
  { name: 'Eating Out', weight: 16, lo: 80, hi: 1460 },
  { name: 'Transport', weight: 16, lo: 30, hi: 590 },
  { name: 'Shopping', weight: 10, lo: 150, hi: 3460 },
  { name: 'Entertainment', weight: 6, lo: 100, hi: 1460 },
  { name: 'Health', weight: 6, lo: 100, hi: 1910 },
  { name: 'Family & Gifts', weight: 6, lo: 100, hi: 2460 },
  { name: 'Other', weight: 12, lo: 30, hi: 775 },
];
const WEIGHT_TOTAL = 100;

/** Payees per discretionary category (test data, the assistant's call; doc 23 names none). `Other` has none. */
const PAYEES: Readonly<Record<string, readonly string[]>> = {
  'Food & Groceries': ['Fresh Mart', 'Corner Kirana', 'Daily Needs', 'Milk Booth'],
  'Eating Out': ['Udupi Cafe', 'Chai Point', 'Biryani House', 'Food Delivery'],
  Transport: ['Auto Rickshaw', 'Metro Card', 'Cab Ride', 'Petrol Pump'],
  Shopping: ['Online Store', 'City Mall', 'Weekly Market'],
  Entertainment: ['Cinema', 'Concert Hall'],
  Health: ['Pharmacy', 'City Clinic'],
  'Family & Gifts': ['Gift Shop'],
  Other: [],
};

function daysIn(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

type Slot =
  | { day: number; seq: number; type: 'fixed'; make: () => Draft | null }
  | { day: number; seq: number; type: 'spend'; category: string; rupees: number; payerRoll: number }
  | { day: number; seq: number; type: 'back'; roll: number };

type Draft = Omit<GeneratedTransaction, 'ref' | 'date'>;

export function buildD02(seed: string = DATASET_SEED): DatasetSpec {
  const r = rngFromSeed(`${seed}:D-02`);
  // A separate stream: the payee draws never shift the main stream.
  const payeeRng = rngFromSeed(`${seed}:D-02:payees`);
  const payeeFor = (category: string): { payee?: string } => {
    const list = PAYEES[category] ?? [];
    const named = payeeRng() < 0.75;
    const pick = list[Math.floor(payeeRng() * list.length)];
    return named && pick !== undefined ? { payee: pick } : {};
  };
  const accounts: GeneratedAccount[] = [
    { name: BANK, subtype: 'bank', opening: paise(12000000), dueDay: null, openedOn: OPENED },
    { name: CASH, subtype: 'cash', opening: paise(300000), dueDay: null, openedOn: OPENED },
    { name: UPI, subtype: 'upi_wallet', opening: paise(200000), dueDay: null, openedOn: OPENED },
    // doc 23 requirement 6: one card, due day 20.
    { name: CARD, subtype: 'card', opening: paise(0), dueDay: 20, openedOn: OPENED },
  ];

  // Running integer balances the spend rule needs (Cash and UPI must not go below 0; the card tracks what is owed).
  let cash = 300000;
  let upi = 200000;
  let cardOwed = 0;

  const transactions: GeneratedTransaction[] = [];
  const parents = new Map<string, number>(); // ref of a Shopping or Eating Out `out` row -> paise not yet refunded

  for (let index = 0; index < 14; index++) {
    const year = 2025 + Math.floor((6 + index) / 12);
    const month = ((6 + index) % 12) + 1;
    const monthKey = `${year}-${pad(month)}`;
    const partial = monthKey === '2026-08';
    const lastDay = partial ? ANCHOR_DAY : daysIn(year, month);
    const date = (day: number) => `${monthKey}-${pad(day)}`;
    const slots: Slot[] = [];
    let seq = 0;
    const fixed = (day: number, make: () => Draft | null) => {
      if (day <= lastDay) slots.push({ day, seq: seq++, type: 'fixed', make });
    };

    const rupees = (lo: number, hi: number) => paise(uniformInt(r, lo, hi) * 100);
    const billsAmount = rupees(1800, 2600);
    const cashTopUp1 = rupees(2000, 5000);
    const cashTopUp2 = rupees(2000, 5000);
    // Sized so the wallet carries about a quarter of discretionary spend (doc 23) and can always pay the Rs 599 bill.
    const upiTopUp1 = rupees(3000, 6000);
    const upiTopUp2 = rupees(3000, 6000);

    fixed(1, () => ({ kind: 'in', amount: paise(9500000), from: null, to: BANK, category: 'Salary', backOfRef: null, payee: 'Employer' }));
    fixed(3, () => ({ kind: 'out', amount: paise(2200000), from: BANK, to: null, category: 'Home & Rent', backOfRef: null, payee: 'Landlord' }));
    fixed(5, () => {
      upi += upiTopUp1;
      return { kind: 'move', amount: upiTopUp1, from: BANK, to: UPI, category: null, backOfRef: null };
    });
    fixed(7, () => {
      cash += cashTopUp1;
      return { kind: 'move', amount: cashTopUp1, from: BANK, to: CASH, category: null, backOfRef: null };
    });
    fixed(10, () => ({ kind: 'out', amount: billsAmount, from: BANK, to: null, category: 'Bills & Utilities', backOfRef: null, payee: 'Electricity Board' }));
    fixed(12, () => {
      const amount = 59900;
      // The wallet must cover its own fixed bill; if it cannot, the generator is wrong, not the data.
      if (upi < amount) throw new Error('D-02 generator: the UPI wallet cannot cover its fixed bill');
      upi -= amount;
      return { kind: 'out', amount: paise(amount), from: UPI, to: null, category: 'Bills & Utilities', backOfRef: null, payee: 'Broadband' };
    });
    fixed(15, () => {
      cardOwed += 64900;
      return { kind: 'out', amount: paise(64900), from: CARD, to: null, category: 'Subscriptions', backOfRef: null, payee: 'Video Streaming' };
    });
    fixed(18, () => {
      upi += upiTopUp2;
      return { kind: 'move', amount: upiTopUp2, from: BANK, to: UPI, category: null, backOfRef: null };
    });
    fixed(20, () => {
      // The full amount owed on the card at that point; nothing is written when nothing is owed.
      if (cardOwed <= 0) return null;
      const amount = cardOwed;
      cardOwed = 0;
      return { kind: 'move', amount: paise(amount), from: BANK, to: CARD, category: null, backOfRef: null };
    });
    fixed(21, () => {
      cash += cashTopUp2;
      return { kind: 'move', amount: cashTopUp2, from: BANK, to: CASH, category: null, backOfRef: null };
    });

    const backs = uniformInt(r, 0, 2);
    const target = partial ? Math.floor((ROWS_PER_MONTH * ANCHOR_DAY) / 31 + 0.5) : ROWS_PER_MONTH;
    const spends = target - slots.length - backs;
    for (let i = 0; i < spends; i++) {
      let pick = Math.floor(r() * WEIGHT_TOTAL);
      let cat = DISCRETIONARY[0];
      for (const c of DISCRETIONARY) {
        if (pick < c.weight) {
          cat = c;
          break;
        }
        pick -= c.weight;
      }
      const rupeeAmount = cat.lo + Math.floor((cat.hi - cat.lo) * r() * r());
      slots.push({
        day: uniformInt(r, 1, lastDay),
        seq: seq++,
        type: 'spend',
        category: cat.name,
        rupees: rupeeAmount,
        payerRoll: r(),
      });
    }
    // A back lands on or after the first Shopping or Eating Out row of the month, so a parent always exists.
    const parentDays = slots.flatMap((sl) =>
      sl.type === 'spend' && (sl.category === 'Shopping' || sl.category === 'Eating Out') ? [sl.day] : [],
    );
    if (backs > 0 && parentDays.length === 0) throw new Error('D-02 generator: no Shopping or Eating Out row to refund');
    const firstParentDay = Math.min(...parentDays);
    for (let i = 0; i < backs; i++) {
      slots.push({ day: uniformInt(r, firstParentDay, lastDay), seq: seq++, type: 'back', roll: r() });
    }

    slots.sort((a, b) => a.day - b.day || a.seq - b.seq);

    let n = 0;
    const push = (day: number, draft: Draft) => {
      n += 1;
      transactions.push({ ref: `${monthKey}#${n}`, date: date(day), ...draft });
    };

    for (const slot of slots) {
      if (slot.type === 'fixed') {
        const draft = slot.make();
        if (draft !== null) push(slot.day, draft);
      } else if (slot.type === 'spend') {
        const amount = slot.rupees * 100;
        let payer = slot.payerRoll < 0.4 ? CARD : slot.payerRoll < 0.65 ? UPI : slot.payerRoll < 0.85 ? CASH : BANK;
        // A spend that would take Cash or UPI wallet below 0 moves to the card.
        if (payer === CASH && amount > cash) payer = CARD;
        if (payer === UPI && amount > upi) payer = CARD;
        if (payer === CASH) cash -= amount;
        if (payer === UPI) upi -= amount;
        if (payer === CARD) cardOwed += amount;
        push(slot.day, { kind: 'out', amount: paise(amount), from: payer, to: null, category: slot.category, backOfRef: null, ...payeeFor(slot.category) });
        if (slot.category === 'Shopping' || slot.category === 'Eating Out') parents.set(`${monthKey}#${n}`, amount);
      } else {
        // A back against an earlier Shopping or Eating Out `out` of this month, at most its unrefunded remainder.
        const open = [...parents.entries()].filter(([ref, left]) => ref.startsWith(monthKey) && left >= 100);
        if (open.length === 0) throw new Error('D-02 generator: a back has no parent to refund');
        const [parentRef, left] = open[Math.floor(slot.roll * open.length)];
        const parent = transactions.find((t) => t.ref === parentRef)!;
        const amount = (1 + Math.floor(r() * Math.floor(left / 100))) * 100;
        parents.set(parentRef, left - amount);
        // The money returns to the account the parent was paid from.
        if (parent.from === CASH) cash += amount;
        if (parent.from === UPI) upi += amount;
        if (parent.from === CARD) cardOwed -= amount;
        push(slot.day, { kind: 'back', amount: paise(amount), from: null, to: parent.from, category: null, backOfRef: parentRef });
      }
    }
  }

  return {
    id: 'D-02',
    idSeed: `${seed}:D-02:ids`,
    accounts,
    transactions,
    manifest: buildManifest('D-02', accounts, transactions),
  };
}
