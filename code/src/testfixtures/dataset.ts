/**
 * Dataset spec types and the manifest builder (doc 23 requirement 3).
 *
 * The manifest is the oracle: it uses plain integer sums over the generated rows and never
 * calls `balanceOf` or a service. This is the sanctioned exception to "no arithmetic outside
 * domain/" (phase-1 plan, Global Constraints).
 */
import type { AccountSubtype, TransactionKind } from '../domain/entities';
import { paise, type Money } from '../domain/money';
import type { IsoDate } from '../domain/time';

export interface GeneratedAccount {
  name: string;
  subtype: AccountSubtype;
  /** What the user enters: the balance for an asset, the amount owed for a card. */
  opening: Money;
  dueDay: number | null;
  openedOn: IsoDate;
}

/** Accounts and categories are named, not identified: IDs come from the seeded generator at load time. */
export interface GeneratedTransaction {
  ref: string;
  kind: 'out' | 'in' | 'move' | 'back';
  amount: Money;
  date: IsoDate;
  from: string | null;
  to: string | null;
  category: string | null;
  backOfRef: string | null;
  /** The payee name as typed, when the row has one (phase-2 Task 15). The manifest does not use it. */
  payee?: string;
}

export interface Manifest {
  datasetId: 'D-01' | 'D-02';
  /** Generated rows only: the `start` rows the services write for opening balances are counted in `kindCounts.start` but not here. */
  transactionCount: number;
  kindCounts: Record<TransactionKind, number>;
  /** Signed ledger balance per account name (a card that owes money is negative). */
  balancesByAccount: Record<string, Money>;
  /** 'YYYY-MM' to the sum of `out` minus the sum of `back`. */
  spentByMonth: Record<string, Money>;
}

export interface DatasetSpec {
  id: 'D-01' | 'D-02';
  /** Seed of the ID stream, so the loader reproduces every ID including `app_meta.install_id`. */
  idSeed: string;
  accounts: GeneratedAccount[];
  transactions: GeneratedTransaction[];
  manifest: Manifest;
}

/** Integer in [lo, hi], both included. */
export function uniformInt(r: () => number, lo: number, hi: number): number {
  return lo + Math.floor(r() * (hi - lo + 1));
}

export function buildManifest(
  id: 'D-01' | 'D-02',
  accounts: readonly GeneratedAccount[],
  transactions: readonly GeneratedTransaction[],
): Manifest {
  const kindCounts: Record<TransactionKind, number> = { out: 0, in: 0, move: 0, back: 0, correction: 0, start: 0 };
  const balances = new Map<string, number>();
  // An asset opens at the entered balance; a card opens owing the entered amount, which is a negative balance.
  for (const a of accounts) balances.set(a.name, a.subtype === 'card' ? 0 - a.opening : a.opening);
  const spent = new Map<string, number>();
  // AccountService.create writes one `start` row per account with a non-zero opening balance (EX-08).
  for (const a of accounts) if (a.opening !== 0) kindCounts.start += 1;

  for (const t of transactions) {
    kindCounts[t.kind] += 1;
    if (t.to !== null) balances.set(t.to, (balances.get(t.to) ?? 0) + t.amount);
    if (t.from !== null) balances.set(t.from, (balances.get(t.from) ?? 0) - t.amount);
    const month = t.date.slice(0, 7);
    if (t.kind === 'out') spent.set(month, (spent.get(month) ?? 0) + t.amount);
    if (t.kind === 'back') spent.set(month, (spent.get(month) ?? 0) - t.amount);
  }

  const toRecord = (m: Map<string, number>): Record<string, Money> => {
    const out: Record<string, Money> = {};
    for (const key of [...m.keys()].sort()) out[key] = paise(m.get(key)!);
    return out;
  };
  return {
    datasetId: id,
    transactionCount: transactions.length,
    kindCounts,
    balancesByAccount: toRecord(balances),
    spentByMonth: toRecord(spent),
  };
}
