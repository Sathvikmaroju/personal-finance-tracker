/**
 * D-02B: D-02 with four bills and two limits (doc 23 D-02 "4 commitments" and requirement 4; Phase 5 Task 15). The
 * rows are D-02's own; only the bills, the limits and their part of the manifest are added.
 *
 * The bills follow D-02's fixed rows (phase 5 plan, PL5-4 and PL5-29). The utility amount varies from Rs 1,800 to
 * Rs 2,600, so a band of 20 % around Rs 2,100 is missed in some months. The card payment is everything the card owes,
 * so it often differs from the move bill's Rs 13,000 by more than 20 %, and only the card test matches it.
 *
 * The manifest is an oracle: plain integer code over the generated rows, with no import from `domain/commitments` or
 * `domain/metrics`.
 *
 * Not modelled: an unpaid card-paid date (BD-76) and an unpaid move to the card from an earlier period (PL5-29). The
 * default seed has neither, and `d02bills.test.ts` fails if a change to the data brings one in.
 */
import { paise, type Money } from '../domain/money';
import type { IsoDate } from '../domain/time';
import { ANCHOR_DATE, DATASET_SEED } from './clock';
import { buildD02 } from './d02';
import type {
  DatasetSpec,
  GeneratedCommitment,
  GeneratedLimit,
  GeneratedTransaction,
  Manifest,
  ManifestPromisedItem,
} from './dataset';

const BANK = 'Bank';
const CARD = 'Card';

const spending = (
  name: string,
  rupees: number,
  nextDue: IsoDate,
  category: string,
  payee: string,
  from: string,
): GeneratedCommitment => ({
  name,
  kind: 'out',
  expected: paise(rupees * 100),
  cadence: 'monthly',
  nextDue,
  category,
  payee,
  from,
  to: null,
});

/** Anchored in the first D-02 month, on the day of the fixed row each one follows. */
const BILLS: readonly GeneratedCommitment[] = [
  spending('Rent', 22000, '2025-07-03', 'Home & Rent', 'Landlord', BANK),
  spending('Electricity', 2100, '2025-07-10', 'Bills & Utilities', 'Electricity Board', BANK),
  spending('Video streaming', 649, '2025-07-15', 'Subscriptions', 'Video Streaming', CARD),
  {
    name: 'Card payment',
    kind: 'move',
    expected: paise(1300000),
    cadence: 'monthly',
    nextDue: '2025-07-20',
    category: null,
    from: BANK,
    to: CARD,
  },
];

const LIMITS: readonly GeneratedLimit[] = [
  { category: 'Eating Out', amount: paise(600000) },
  { category: 'Shopping', amount: paise(1000000) },
];

/** doc 07 §7, P1-12a, written out so the oracle does not read the app's constants. */
const WINDOW_DAYS = 7;
const CARD_EARLY_DAYS = 5;
const TOLERANCE_PCT = 20;
/** The last day of the anchor's period: the month starts on day 1. */
const HORIZON: IsoDate = '2026-08-31';

/** Whole days since 1970. */
const dayNumber = (date: IsoDate) =>
  Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8))) / 86400000;

interface Due {
  bill: GeneratedCommitment;
  month: string;
  date: IsoDate;
  payment: GeneratedTransaction | null;
}

/** The free payment for one date within 20 % of `target`: nearest day, then nearest amount, then the earlier row. */
function pick(
  rows: readonly GeneratedTransaction[],
  taken: ReadonlySet<string>,
  date: IsoDate,
  target: number,
  earlyDays: number,
  eligible: (t: GeneratedTransaction) => boolean,
): GeneratedTransaction | null {
  const due = dayNumber(date);
  let best: { t: GeneratedTransaction; days: number; off: number } | null = null;
  for (const t of rows) {
    const after = dayNumber(t.date) - due;
    if (after < -earlyDays || after > WINDOW_DAYS || taken.has(t.ref) || !eligible(t)) continue;
    const off = Math.abs(t.amount - target);
    if (off * 100 > TOLERANCE_PCT * target) continue;
    const days = Math.abs(after);
    // Rows come in date order, so a full tie keeps the earlier one.
    if (best === null || days < best.days || (days === best.days && off < best.off)) best = { t, days, off };
  }
  return best === null ? null : best.t;
}

/** What the card owes at the end of the day numbered `day`; D-02's card opens at zero. */
function owedAt(rows: readonly GeneratedTransaction[], day: number): number {
  let owed = 0;
  for (const t of rows) {
    if (dayNumber(t.date) > day) continue;
    if (t.from === CARD) owed += t.amount;
    if (t.to === CARD) owed -= t.amount;
  }
  return owed;
}

const moveIntoCard = (t: GeneratedTransaction) => t.kind === 'move' && t.to === CARD;

/** Every bill's date in every month, matched: payee bills first, then the move bill by the card test. */
function matchDues(rows: readonly GeneratedTransaction[], months: readonly string[]): Due[] {
  const dues: Due[] = months.flatMap((month) =>
    BILLS.map((bill) => ({ bill, month, date: `${month}-${bill.nextDue.slice(8)}`, payment: null })),
  );
  const inDateOrder = [...dues].sort((a, b) => a.date.localeCompare(b.date));
  const taken = new Set<string>();
  const take = (due: Due, payment: GeneratedTransaction | null) => {
    due.payment = payment;
    if (payment !== null) taken.add(payment.ref);
  };

  for (const due of inDateOrder) {
    if (due.bill.kind !== 'out') continue;
    const paysIt = (t: GeneratedTransaction) => t.kind === 'out' && t.payee === due.bill.payee;
    take(due, pick(rows, taken, due.date, due.bill.expected, WINDOW_DAYS, paysIt));
  }
  for (const due of inDateOrder) {
    if (due.bill.kind !== 'move') continue;
    const d = dayNumber(due.date);
    // P5-12: owed at D - 1, with the early payments added back.
    let amountDue = owedAt(rows, d - 1);
    for (const t of rows) {
      const on = dayNumber(t.date);
      if (moveIntoCard(t) && on >= d - CARD_EARLY_DAYS && on < d) amountDue += t.amount;
    }
    take(due, pick(rows, taken, due.date, amountDue, CARD_EARLY_DAYS, moveIntoCard));
  }
  return dues;
}

/** Every unpaid date up to the end of the anchor's month. The move bill stands for the card's due. */
function promisedOf(dues: readonly Due[]): { total: Money; items: ManifestPromisedItem[] } {
  const items = dues
    .filter((d) => d.payment === null && d.date <= HORIZON)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(
      (d): ManifestPromisedItem => ({
        kind: d.bill.kind === 'move' ? 'move' : 'bill',
        name: d.bill.name,
        dueDate: d.date,
        status: d.date < ANCHOR_DATE ? 'overdue' : 'upcoming',
        amount: d.bill.expected,
      }),
    );
  return { total: paise(items.reduce((sum, i) => sum + i.amount, 0)), items };
}

/**
 * PL5-19 at the anchor: the median over the last 6 complete months of the months with spending, at least 3 of them; an
 * even count takes the mean of the two middles, half up. Every D-02 month qualifies and no bill here is non-monthly.
 */
function typicalOf(manifest: Manifest, category: string): Money | null {
  const anchorMonth = ANCHOR_DATE.slice(0, 7);
  const complete = Object.keys(manifest.spentByCategoryByMonth)
    .filter((m) => m < anchorMonth)
    .sort()
    .slice(-6);
  const spent = complete
    .map((m) => manifest.spentByCategoryByMonth[m]![category] ?? 0)
    .filter((amount) => amount > 0)
    .sort((a, b) => a - b);
  if (spent.length < 3) return null;
  const half = Math.floor(spent.length / 2);
  if (spent.length % 2 === 1) return paise(spent[half]!);
  return paise(Math.floor((spent[half - 1]! + spent[half]! + 1) / 2));
}

export function buildD02Bills(seed: string = DATASET_SEED): DatasetSpec {
  const base = buildD02(seed);
  const months = [...new Set(base.transactions.map((t) => t.date.slice(0, 7)))].sort();
  const dues = matchDues(base.transactions, months);
  return {
    ...base,
    id: 'D-02B',
    commitments: [...BILLS],
    limits: [...LIMITS],
    manifest: {
      ...base.manifest,
      datasetId: 'D-02B',
      billMatches: Object.fromEntries(
        BILLS.map((bill) => [
          bill.name,
          Object.fromEntries(dues.filter((d) => d.bill === bill).map((d) => [d.month, d.payment?.ref ?? null])),
        ]),
      ),
      typicalByCategory: Object.fromEntries(LIMITS.map((l) => [l.category, typicalOf(base.manifest, l.category)])),
      promised: promisedOf(dues),
    },
  };
}
