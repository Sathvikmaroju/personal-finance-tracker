/**
 * "Somewhere else" (Outside) per label (EX-06, doc 30 P1-34, prototype `outsideLabels`, line 1858).
 * There is no total across labels, and a label that nets to zero or less carries no amount. Pure domain code.
 */
import { SYSTEM_IDS, type Transaction } from './entities';
import { ZERO_MONEY, addMoney, compareMoney, subtractMoney, type Money } from './money';

const UNTITLED = 'Untitled';

export interface OutsideLabelSummary {
  /** Grouping key: see `outsideLabelKey`. */
  key: string;
  /** The newest row's spelling, trimmed with inner spaces collapsed, or "Untitled" when that row has no label. */
  label: string;
  /** Money in minus money out, or null when that is zero or less. */
  putIn: Money | null;
  withdrawn: boolean;
  /** Newest first. */
  rows: Transaction[];
}

const tidy = (label: string | null): string => (label ?? '').trim().replace(/\s+/g, ' ') || UNTITLED;

/** Trimmed, case-folded, inner spaces collapsed. No label groups with "Untitled", as in the prototype. */
export function outsideLabelKey(label: string | null): string {
  return tidy(label).toLowerCase();
}

const desc = (a: string, b: string): number => (a === b ? 0 : a > b ? -1 : 1);

const newestFirst = (a: Transaction, b: Transaction): number =>
  desc(a.date, b.date) || desc(a.time ?? '', b.time ?? '') || desc(a.createdAt, b.createdAt) || desc(a.id, b.id);

/** Sorted by the amount put in, largest first; withdrawn labels last. */
export function outsideLabelSummaries(rows: readonly Transaction[]): OutsideLabelSummary[] {
  const outsideMoves = rows.filter(
    (r) => r.kind === 'move' && (r.fromAccountId === SYSTEM_IDS.outside || r.toAccountId === SYSTEM_IDS.outside),
  );
  const byKey = new Map<string, Transaction[]>();
  for (const row of outsideMoves.sort(newestFirst)) {
    const key = outsideLabelKey(row.outsideLabel);
    const group = byKey.get(key);
    if (group) group.push(row);
    else byKey.set(key, [row]);
  }

  const summaries = [...byKey].map(([key, group]): OutsideLabelSummary => {
    let net = ZERO_MONEY;
    for (const r of group) net = r.toAccountId === SYSTEM_IDS.outside ? addMoney(net, r.amount) : subtractMoney(net, r.amount);
    const withdrawn = compareMoney(net, ZERO_MONEY) <= 0;
    return { key, label: tidy(group[0].outsideLabel), putIn: withdrawn ? null : net, withdrawn, rows: group };
  });

  // A withdrawn label has no amount, so it sorts as zero: below every positive one. Ties go by key.
  return summaries.sort((a, b) => compareMoney(b.putIn ?? ZERO_MONEY, a.putIn ?? ZERO_MONEY) || (a.key < b.key ? -1 : 1));
}
