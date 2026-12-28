/**
 * Dataset spec types and the manifest builder (doc 23 requirement 3).
 *
 * The manifest is the oracle: it uses plain integer sums over the generated rows and never
 * calls `balanceOf` or a service. This is the sanctioned exception to "no arithmetic outside
 * domain/" (phase-1 plan, Global Constraints).
 *
 * The report figures (M-04 to M-11) are summed here again, without `domain/metrics`, so the report tests have an
 * external oracle. Typical is not published: M-17 is not built (EX-10).
 */
import type { AccountSubtype, TransactionKind } from '../domain/entities';
import { paise, type Money } from '../domain/money';
import type { Cadence } from '../domain/planning';
import type { IsoDate } from '../domain/time';

export interface GeneratedAccount {
  name: string;
  subtype: AccountSubtype;
  /** What the user enters: the balance for an asset, the amount owed for a card. */
  opening: Money;
  dueDay: number | null;
  openedOn: IsoDate;
}

export type DatasetId = 'D-01' | 'D-02' | 'D-05' | 'D-06' | 'D-08' | 'D-09' | 'D-10' | 'D-12' | 'D-02B';

/** The name a `move` uses for the Outside account. */
export const OUTSIDE = '@outside';

/** The system category for card fees and interest (BD-55). */
export const INTEREST_CATEGORY = 'Interest & charges';

/**
 * The spending categories whose must-pay flag is on by default (BD-20, the spec's category list). Written out here and
 * not read from `domain/defaultCategories`, so the manifest stays independent of the app.
 */
const MUST_PAY_CATEGORIES: ReadonlySet<string> = new Set([
  'Food & Groceries',
  'Home & Rent',
  'Bills & Utilities',
  'Health',
  'EMI & Loans',
  INTEREST_CATEGORY,
]);

/** Accounts and categories are named, not identified: IDs come from the seeded generator at load time. */
export interface GeneratedTransaction {
  ref: string;
  /** A `check` is a balance check on `from`; it writes a `correction` only when the figures differ. */
  kind: 'out' | 'in' | 'move' | 'back' | 'check';
  /** 0 for a `check`: the service works out the correction's size. */
  amount: Money;
  date: IsoDate;
  from: string | null;
  to: string | null;
  category: string | null;
  backOfRef: string | null;
  /** The payee name as typed, when the row has one (phase-2 Task 15). The manifest does not use it. */
  payee?: string;
  /** `check` only: the balance the user reports, signed like the app balance (an owed amount is negative). */
  reported?: Money;
  /** `move` to or from `OUTSIDE` only. */
  outsideLabel?: string;
}

/** A bill to create at the dataset start (Phase 5 Task 15). Accounts, the category and the payee are named. */
export interface GeneratedCommitment {
  name: string;
  kind: 'out' | 'move';
  expected: Money;
  cadence: Cadence;
  /** The first due date: the bill's anchor. */
  nextDue: IsoDate;
  /** `out` only. */
  category: string | null;
  /** "Paid to", `out` only. */
  payee?: string;
  /** "Paid from". */
  from: string | null;
  /** "Moves to", `move` only. */
  to: string | null;
}

/** A spending limit to set at the dataset start. */
export interface GeneratedLimit {
  category: string;
  amount: Money;
}

/** One unpaid date inside Promised, its bill by name. */
export interface ManifestPromisedItem {
  kind: 'bill' | 'move';
  name: string;
  dueDate: IsoDate;
  status: 'upcoming' | 'overdue';
  amount: Money;
}

export interface Manifest {
  datasetId: DatasetId;
  /**
   * Ledger rows from the generated rows (a `check` counts as its correction, a matched one as nothing). The `start` rows
   * the services write for opening balances are counted in `kindCounts.start` but not here.
   */
  transactionCount: number;
  kindCounts: Record<TransactionKind, number>;
  /** Signed ledger balance per account name (a card that owes money is negative). */
  balancesByAccount: Record<string, Money>;
  /** 'YYYY-MM' to the sum of `out` and money-out corrections, minus the sum of `back`. */
  spentByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the sum of `in` and corrections into an asset. A card that owes less counts nowhere (D-18a). */
  receivedByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the money-out corrections alone. */
  notRecordedByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the `out` rows outside `Interest & charges` (doc 23 D-06: purchases). */
  purchasesByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the `out` rows in `Interest & charges`: fees and interest. */
  chargesByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the `back` rows. */
  refundsByMonth: Record<string, Money>;
  // The records below have one entry for every month that is in spentByMonth or receivedByMonth.
  /** 'YYYY-MM' to received minus spent. */
  keptByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the two parts of Kept %; the reader divides. */
  keptPctPartsByMonth: Record<string, { received: Money; kept: Money }>;
  /** 'YYYY-MM' to category name to the net `out` minus `back`; a `back` counts under its purchase's category. */
  spentByCategoryByMonth: Record<string, Record<string, Money>>;
  /** 'YYYY-MM' to the category nets whose category is must-pay by default. Corrections are in neither figure. */
  mustPayByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the other category nets. */
  flexibleByMonth: Record<string, Money>;
  /** 'YYYY-MM' to the three largest category nets over the sum of all of them; `null` when that sum is 0 or less. */
  topThreeByMonth: Record<string, { topThree: Money; denominator: Money } | null>;
  // Only a dataset with bills and limits has the three below; all are as of the anchor date.
  /** Bill name to 'YYYY-MM' to the `ref` of the row that pays that month's date, or `null`. */
  billMatches?: Record<string, Record<string, string | null>>;
  /** Limited category name to its typical month; `null` below three months with spending. */
  typicalByCategory?: Record<string, Money | null>;
  /** Promised, its items in due date order. */
  promised?: { total: Money; items: ManifestPromisedItem[] };
}

export interface DatasetSpec {
  id: DatasetId;
  /** Seed of the ID stream, so the loader reproduces every ID including `app_meta.install_id`. */
  idSeed: string;
  accounts: GeneratedAccount[];
  transactions: GeneratedTransaction[];
  commitments?: GeneratedCommitment[];
  limits?: GeneratedLimit[];
  manifest: Manifest;
}

/** Integer in [lo, hi], both included. */
export function uniformInt(r: () => number, lo: number, hi: number): number {
  return lo + Math.floor(r() * (hi - lo + 1));
}

export function buildManifest(
  id: DatasetId,
  accounts: readonly GeneratedAccount[],
  transactions: readonly GeneratedTransaction[],
): Manifest {
  const kindCounts: Record<TransactionKind, number> = { out: 0, in: 0, move: 0, back: 0, correction: 0, start: 0 };
  const balances = new Map<string, number>();
  // An asset opens at the entered balance; a card opens owing the entered amount, which is a negative balance.
  for (const a of accounts) balances.set(a.name, a.subtype === 'card' ? 0 - a.opening : a.opening);
  const spent = new Map<string, number>();
  const received = new Map<string, number>();
  const notRecorded = new Map<string, number>();
  const purchases = new Map<string, number>();
  const charges = new Map<string, number>();
  const refunds = new Map<string, number>();
  const byCategory = new Map<string, Map<string, number>>();
  const categoryByRef = new Map<string, string>();
  const addToCategory = (month: string, category: string, amount: number) => {
    const nets = byCategory.get(month) ?? new Map<string, number>();
    byCategory.set(month, nets.set(category, (nets.get(category) ?? 0) + amount));
  };
  const add = (m: Map<string, number>, key: string, amount: number) => m.set(key, (m.get(key) ?? 0) + amount);
  const cards = new Set(accounts.filter((a) => a.subtype === 'card').map((a) => a.name));
  let transactionCount = 0;
  // AccountService.create writes one `start` row per account with a non-zero opening balance (EX-08).
  for (const a of accounts) if (a.opening !== 0) kindCounts.start += 1;

  for (const t of transactions) {
    const month = t.date.slice(0, 7);
    if (t.kind === 'check') {
      const difference = t.reported! - balances.get(t.from!)!;
      if (difference === 0) continue;
      balances.set(t.from!, t.reported!);
      kindCounts.correction += 1;
      transactionCount += 1;
      if (difference < 0) {
        add(spent, month, -difference);
        add(notRecorded, month, -difference);
      } else if (!cards.has(t.from!)) add(received, month, difference);
      continue;
    }
    kindCounts[t.kind] += 1;
    transactionCount += 1;
    if (t.to !== null) balances.set(t.to, (balances.get(t.to) ?? 0) + t.amount);
    if (t.from !== null) balances.set(t.from, (balances.get(t.from) ?? 0) - t.amount);
    if (t.kind === 'out') {
      add(spent, month, t.amount);
      add(t.category === INTEREST_CATEGORY ? charges : purchases, month, t.amount);
      categoryByRef.set(t.ref, t.category!);
      addToCategory(month, t.category!, t.amount);
    }
    if (t.kind === 'back') {
      add(spent, month, -t.amount);
      add(refunds, month, t.amount);
      addToCategory(month, categoryByRef.get(t.backOfRef!)!, -t.amount);
    }
    if (t.kind === 'in') add(received, month, t.amount);
  }
  balances.delete(OUTSIDE);

  const toRecord = (m: Map<string, number>): Record<string, Money> => {
    const out: Record<string, Money> = {};
    for (const key of [...m.keys()].sort()) out[key] = paise(m.get(key)!);
    return out;
  };
  const keptByMonth: Manifest['keptByMonth'] = {};
  const keptPctPartsByMonth: Manifest['keptPctPartsByMonth'] = {};
  const spentByCategoryByMonth: Manifest['spentByCategoryByMonth'] = {};
  const mustPayByMonth: Manifest['mustPayByMonth'] = {};
  const flexibleByMonth: Manifest['flexibleByMonth'] = {};
  const topThreeByMonth: Manifest['topThreeByMonth'] = {};
  for (const month of [...new Set([...spent.keys(), ...received.keys()])].sort()) {
    const got = received.get(month) ?? 0;
    const kept = got - (spent.get(month) ?? 0);
    keptByMonth[month] = paise(kept);
    keptPctPartsByMonth[month] = { received: paise(got), kept: paise(kept) };

    const nets = byCategory.get(month) ?? new Map<string, number>();
    spentByCategoryByMonth[month] = toRecord(nets);
    let mustPay = 0;
    let flexible = 0;
    for (const [category, net] of nets) {
      if (MUST_PAY_CATEGORIES.has(category)) mustPay += net;
      else flexible += net;
    }
    mustPayByMonth[month] = paise(mustPay);
    flexibleByMonth[month] = paise(flexible);

    const denominator = mustPay + flexible;
    const topThree = [...nets.values()]
      .sort((a, b) => b - a)
      .slice(0, 3)
      .reduce((sum, net) => sum + net, 0);
    topThreeByMonth[month] = denominator > 0 ? { topThree: paise(topThree), denominator: paise(denominator) } : null;
  }

  return {
    datasetId: id,
    transactionCount,
    kindCounts,
    balancesByAccount: toRecord(balances),
    spentByMonth: toRecord(spent),
    receivedByMonth: toRecord(received),
    notRecordedByMonth: toRecord(notRecorded),
    purchasesByMonth: toRecord(purchases),
    chargesByMonth: toRecord(charges),
    refundsByMonth: toRecord(refunds),
    keptByMonth,
    keptPctPartsByMonth,
    spentByCategoryByMonth,
    mustPayByMonth,
    flexibleByMonth,
    topThreeByMonth,
  };
}
