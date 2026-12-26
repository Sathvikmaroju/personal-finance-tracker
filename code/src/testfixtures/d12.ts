/**
 * D-12 Gap then catch-up (doc 23): D-02 with a three-week gap, then 40 backdated entries added on one day.
 *
 * Reading of doc 23 D-12 (the assistant's call, test data only):
 * - the gap is 2026-06-20 to 2026-07-10, both included: `base` holds no entry there, fixed rows too, and no money
 *   back on a purchase made there (it would have no parent);
 * - `backdated` is 40 rows: 30 inside the gap (D-02's missed Cash and wallet top-ups and new `out` rows), then 5 `out`
 *   rows each in April and May 2026 (earlier closed months). The caller writes them on the anchor day through the
 *   services, in a new session (plan Spec conflict 14);
 * - the `out` rows are paid from Bank or Card, and a later `base` spend that Cash or the wallet cannot cover without
 *   the top-ups is paid from Bank, so no asset account goes below zero.
 *
 * `base.manifest` covers `base` only. `base` accounts and the other rows are D-02's; D-02 itself is not touched.
 * Only `+ - * /`, Math.floor and the seeded PRNG are used, so output is identical on every engine.
 */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import { buildD02 } from './d02';
import { buildManifest, uniformInt, type DatasetSpec, type GeneratedTransaction } from './dataset';
import { rngFromSeed } from './prng';

const GAP_START = '2026-06-20';
const GAP_END = '2026-07-10';
/** June 20-30 is 11 days, then July 1-10. */
const GAP_DAYS = 21;
const IN_GAP = 30;
const BACKDATED = 40;
const EARLIER_MONTHS = ['2026-04', '2026-05'];

const CATEGORIES = ['Food & Groceries', 'Eating Out', 'Transport', 'Shopping', 'Health'];
const BANK = 'Bank';
const PAYERS = ['Card', BANK];
const WALLETS = ['Cash', 'UPI wallet'];

const pad = (n: number): string => (n < 10 ? `0${n}` : `${n}`);
const gapDate = (offset: number): string => (offset < 11 ? `2026-06-${20 + offset}` : `2026-07-${pad(offset - 10)}`);

export function buildD12(seed: string = DATASET_SEED): { base: DatasetSpec; backdated: GeneratedTransaction[] } {
  const d02 = buildD02(seed);
  const r = rngFromSeed(`${seed}:D-12`);

  const inGap = (date: string) => date >= GAP_START && date <= GAP_END;
  const dropped = new Set(d02.transactions.filter((t) => inGap(t.date)).map((t) => t.ref));
  const kept = d02.transactions.filter((t) => !dropped.has(t.ref) && !dropped.has(t.backOfRef ?? ''));
  // Without the gap's top-ups a later Cash or wallet spend may not be covered: it is paid from Bank instead, and so
  // is its money back.
  const balances = new Map<string, number>(d02.accounts.map((a) => [a.name, a.opening]));
  const viaBank = new Set<string>();
  const transactions = kept.map((t) => {
    let row = t;
    const wallet = t.from !== null && WALLETS.includes(t.from);
    if (t.kind === 'out' && wallet && t.amount > balances.get(t.from!)!) {
      viaBank.add(t.ref);
      row = { ...t, from: BANK };
    }
    if (t.kind === 'back' && viaBank.has(t.backOfRef!)) row = { ...t, to: BANK };
    if (row.from !== null) balances.set(row.from, balances.get(row.from)! - row.amount);
    if (row.to !== null) balances.set(row.to, balances.get(row.to)! + row.amount);
    return row;
  });
  // The catch-up types in the missed top-ups too.
  const topUps = d02.transactions.filter((t) => inGap(t.date) && t.kind === 'move' && t.to !== null && WALLETS.includes(t.to));

  const drafts: GeneratedTransaction[] = topUps.map((t, i) => ({ ...t, ref: `d12#${i + 1}` }));
  for (let i = drafts.length; i < BACKDATED; i++) {
    const date =
      i < IN_GAP
        ? gapDate(uniformInt(r, 0, GAP_DAYS - 1))
        : `${EARLIER_MONTHS[i % EARLIER_MONTHS.length]}-${pad(uniformInt(r, 1, 30))}`;
    drafts.push({
      ref: `d12#${i + 1}`,
      kind: 'out',
      amount: paise(uniformInt(r, 50, 900) * 100),
      date,
      from: PAYERS[uniformInt(r, 0, PAYERS.length - 1)],
      to: null,
      category: CATEGORIES[uniformInt(r, 0, CATEGORIES.length - 1)],
      backOfRef: null,
    });
  }

  return {
    base: {
      id: 'D-12',
      idSeed: `${seed}:D-12:ids`,
      accounts: d02.accounts,
      transactions,
      manifest: buildManifest('D-12', d02.accounts, transactions),
    },
    // The catch-up is typed oldest first; the sort is stable.
    backdated: drafts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
  };
}
