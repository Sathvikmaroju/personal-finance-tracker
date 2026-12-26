/**
 * D-08 Cash-heavy user, 12 months (doc 23): Bank and Cash, 2025-08 to 2026-07.
 *
 * A salary on day 1, rent and a bill from Bank, an ATM withdrawal every 7 days from 2025-08-01, and discretionary
 * `out` rows, of which Cash pays about 60 % of each month's entered spending. On the last day of each month Cash is
 * checked and found Rs 200 to Rs 1,400 short, so each check writes a `Not recorded` correction. Bank is checked every
 * third month and matches. Amounts, payer rule and row counts are test data (the assistant's call; doc 23 names none).
 *
 * Only `+ - * /`, Math.floor and the seeded PRNG are used, so output is identical on every engine.
 */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import { buildManifest, uniformInt, type DatasetSpec, type GeneratedAccount, type GeneratedTransaction } from './dataset';
import { rngFromSeed } from './prng';

const OPENED = '2025-08-01';
const SPENDS_PER_MONTH = 75;
const ATM_EVERY_DAYS = 7;
const CASH_SHARE_PERCENT = 60;
/** Cash left after a week's spending, in paise. Above the largest drift, so Cash never goes below 0. */
const CASH_BUFFER = 200000;
/** A withdrawal is a multiple of Rs 500, and at least one. */
const ATM_STEP = 50000;

const BANK = 'Bank';
const CASH = 'Cash';
const OPENING_BANK = 4000000;
const OPENING_CASH = 200000;

/** Discretionary categories: weight (of 100), then the Rs range. Amount = lo + (hi - lo) * u1 * u2 (right-skewed). */
const DISCRETIONARY: readonly { name: string; weight: number; lo: number; hi: number }[] = [
  { name: 'Food & Groceries', weight: 32, lo: 40, hi: 1185 },
  { name: 'Eating Out', weight: 16, lo: 80, hi: 1460 },
  { name: 'Transport', weight: 18, lo: 30, hi: 590 },
  { name: 'Shopping', weight: 10, lo: 150, hi: 3460 },
  { name: 'Entertainment', weight: 6, lo: 100, hi: 1460 },
  { name: 'Health', weight: 6, lo: 100, hi: 1910 },
  { name: 'Other', weight: 12, lo: 30, hi: 775 },
];

function daysIn(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

type Draft = Omit<GeneratedTransaction, 'ref' | 'date' | 'amount'> & { amount: number };

/** `atm` and `check` rows get their figures on the second pass, from the balances at that point. */
type Slot = { month: string; day: number } & (
  | { type: 'row'; draft: Draft }
  | { type: 'atm' }
  | { type: 'check'; account: typeof BANK | typeof CASH; drift: number }
);

export function buildD08(seed: string = DATASET_SEED): DatasetSpec {
  const r = rngFromSeed(`${seed}:D-08`);
  const accounts: GeneratedAccount[] = [
    { name: BANK, subtype: 'bank', opening: paise(OPENING_BANK), dueDay: null, openedOn: OPENED },
    { name: CASH, subtype: 'cash', opening: paise(OPENING_CASH), dueDay: null, openedOn: OPENED },
  ];

  const slots: Slot[] = [];
  let nextAtm = 1; // day of the month being built; may run past its end into the next
  for (let index = 0; index < 12; index++) {
    const year = 2025 + Math.floor((7 + index) / 12);
    const month = ((7 + index) % 12) + 1;
    const monthKey = `${year}-${pad(month)}`;
    const lastDay = daysIn(year, month);
    const monthSlots: Slot[] = [];
    const row = (day: number, draft: Draft) => monthSlots.push({ month: monthKey, day, type: 'row', draft });
    const out = (day: number, from: string, category: string, amount: number) =>
      row(day, { kind: 'out', amount, from, to: null, category, backOfRef: null });

    // Order within a day: salary, withdrawal, fixed bills, other spending, checks.
    row(1, { kind: 'in', amount: 6000000, from: null, to: BANK, category: 'Salary', backOfRef: null, payee: 'Employer' });
    for (; nextAtm <= lastDay; nextAtm += ATM_EVERY_DAYS) monthSlots.push({ month: monthKey, day: nextAtm, type: 'atm' });
    nextAtm -= lastDay;

    const rent = 1000000;
    const bill = uniformInt(r, 1800, 2600) * 100;
    out(3, BANK, 'Home & Rent', rent);
    out(10, BANK, 'Bills & Utilities', bill);

    const spends: { day: number; category: string; amount: number }[] = [];
    for (let i = 0; i < SPENDS_PER_MONTH; i++) {
      let pick = Math.floor(r() * 100);
      let cat = DISCRETIONARY[0];
      for (const c of DISCRETIONARY) {
        if (pick < c.weight) {
          cat = c;
          break;
        }
        pick -= c.weight;
      }
      const amount = (cat.lo + Math.floor((cat.hi - cat.lo) * r() * r())) * 100;
      spends.push({ day: uniformInt(r, 1, lastDay), category: cat.name, amount });
    }
    spends.sort((a, b) => a.day - b.day);

    // Cash pays 60 % of the month's spending; rent and the bill are Bank, so all of Cash's share is discretionary.
    const discretionary = spends.reduce((sum, s) => sum + s.amount, 0);
    const cashTarget = Math.floor(((rent + bill + discretionary) * CASH_SHARE_PERCENT) / 100);
    let seen = 0;
    let inCash = 0;
    for (const s of spends) {
      seen += s.amount;
      // Cash pays while it is behind its share of what has been spent so far (integer cross-multiplication).
      const fromCash = inCash * discretionary < cashTarget * seen;
      if (fromCash) inCash += s.amount;
      out(s.day, fromCash ? CASH : BANK, s.category, s.amount);
    }

    // Drift: Rs 200 to Rs 1,400 missing from Cash. Bank matches, every third month.
    monthSlots.push({ month: monthKey, day: lastDay, type: 'check', account: CASH, drift: 0 - uniformInt(r, 200, 1400) * 100 });
    if (index % 3 === 2) monthSlots.push({ month: monthKey, day: lastDay, type: 'check', account: BANK, drift: 0 });

    monthSlots.sort((a, b) => a.day - b.day); // stable: equal days keep the order above
    slots.push(...monthSlots);
  }

  const balances: Record<string, number> = { [BANK]: OPENING_BANK, [CASH]: OPENING_CASH };
  /** Cash spending between the withdrawal at `at` and the next one. */
  const cashSpendAfter = (at: number): number => {
    let sum = 0;
    for (let i = at + 1; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.type === 'atm') break;
      if (slot.type === 'row' && slot.draft.from === CASH) sum += slot.draft.amount;
    }
    return sum;
  };

  const transactions: GeneratedTransaction[] = [];
  let month = '';
  let n = 0;
  slots.forEach((slot, at) => {
    if (slot.month !== month) {
      month = slot.month;
      n = 0;
    }
    let draft: Draft;
    if (slot.type === 'row') draft = slot.draft;
    else if (slot.type === 'atm') {
      const need = cashSpendAfter(at) + CASH_BUFFER - balances[CASH];
      const amount = Math.max(1, Math.floor((need + ATM_STEP - 1) / ATM_STEP)) * ATM_STEP;
      draft = { kind: 'move', amount, from: BANK, to: CASH, category: null, backOfRef: null };
    } else {
      const reported = paise(balances[slot.account] + slot.drift);
      balances[slot.account] = reported;
      draft = { kind: 'check', amount: 0, from: slot.account, to: null, category: null, backOfRef: null, reported };
    }
    if (draft.kind !== 'check') {
      if (draft.from !== null) balances[draft.from] -= draft.amount;
      if (draft.to !== null) balances[draft.to] += draft.amount;
    }
    // A generator that overdraws an account is wrong, not the data.
    if (balances[BANK] < 0 || balances[CASH] < 0) throw new Error('D-08 generator: an account went below zero');
    n += 1;
    transactions.push({ ...draft, ref: `${slot.month}#${n}`, date: `${slot.month}-${pad(slot.day)}`, amount: paise(draft.amount) });
  });

  return {
    id: 'D-08',
    idSeed: `${seed}:D-08:ids`,
    accounts,
    transactions,
    manifest: buildManifest('D-08', accounts, transactions),
  };
}
