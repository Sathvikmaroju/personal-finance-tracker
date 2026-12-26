/**
 * D-09 Refund-heavy month (doc 23): D-02 with July 2026 rebuilt, so July has Rs 38,000 of spending against Rs 42,000
 * of money back and Spent is -4,000.
 *
 * D-02 spends about Rs 58,000 a month, so July's `out` and `back` rows are dropped (the fixed bills too) and July's
 * purchases are drawn again from a second PRNG stream (`:d09`). D-02 itself is not touched. July keeps D-02's income
 * and moves, so the card ends the month in credit.
 *
 * Money back is at most what is left on its purchase (INV-11): Rs 6,000 hangs on the largest unrefunded Shopping rows
 * of April to June and goes into Bank (D-23); Rs 36,000 returns July purchases to the account that paid.
 *
 * Only `+ - * /`, Math.floor and the seeded PRNG are used, so output is identical on every engine.
 */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import { buildD02 } from './d02';
import { buildManifest, uniformInt, type DatasetSpec, type GeneratedTransaction } from './dataset';
import { rngFromSeed } from './prng';

const MONTH = '2026-07';
const MONTH_START = `${MONTH}-01`;
const SPENDING = 3800000;
const MONEY_BACK = 4200000;
const MONEY_BACK_ON_EARLIER = 600000;
const EARLIER_FROM = '2026-04-01';
/** Purchases fall on these days at the latest, so every refund has room after its purchase. */
const LAST_PURCHASE_DAY = 25;

const CATEGORIES = ['Shopping', 'Food & Groceries', 'Eating Out', 'Health', 'Entertainment', 'Transport'];
/** Never Cash or the wallet, so dropping D-02's July spending can only raise their balances. */
const PAYERS = ['Card', 'Bank'];

const day = (n: number) => `${MONTH}-${n < 10 ? '0' : ''}${n}`;

export function buildD09(seed: string = DATASET_SEED): DatasetSpec {
  const base = buildD02(seed);
  const r = rngFromSeed(`${seed}:d09`);

  const dropped = new Set(
    base.transactions.filter((t) => t.date.startsWith(MONTH) && t.kind === 'out').map((t) => t.ref),
  );
  const kept = base.transactions.filter(
    (t) => !(t.date.startsWith(MONTH) && (t.kind === 'out' || t.kind === 'back')) && !dropped.has(t.backOfRef ?? ''),
  );

  let n = 0;
  const row = (date: string, rest: Omit<GeneratedTransaction, 'ref' | 'date' | 'category' | 'backOfRef'> & Partial<GeneratedTransaction>): GeneratedTransaction => {
    n += 1;
    return { ref: `${MONTH}#d09-${n}`, date, category: null, backOfRef: null, ...rest };
  };
  const back = (date: string, parent: GeneratedTransaction, amount: number, to: string) =>
    row(date, { kind: 'back', amount: paise(amount), from: null, to, backOfRef: parent.ref });

  // Purchases of Rs 300 to 2,900 while more than Rs 3,000 is left; the last one takes the rest.
  const purchases: GeneratedTransaction[] = [];
  let left = SPENDING;
  while (left > 0) {
    const amount = left > 300000 ? uniformInt(r, 300, 2900) * 100 : left;
    left -= amount;
    purchases.push(
      row(day(uniformInt(r, 1, LAST_PURCHASE_DAY)), {
        kind: 'out',
        amount: paise(amount),
        from: PAYERS[uniformInt(r, 0, PAYERS.length - 1)],
        to: null,
        category: CATEGORIES[uniformInt(r, 0, CATEGORIES.length - 1)],
      }),
    );
  }

  const added = [...purchases];
  const dayFrom = (first: number) => day(uniformInt(r, first, 31));

  const refunded = new Map<string, number>();
  for (const t of kept) if (t.kind === 'back') refunded.set(t.backOfRef!, (refunded.get(t.backOfRef!) ?? 0) + t.amount);
  const earlier = kept
    .filter((t) => t.kind === 'out' && t.category === 'Shopping' && t.date >= EARLIER_FROM && t.date < MONTH_START)
    .map((parent) => ({ parent, open: parent.amount - (refunded.get(parent.ref) ?? 0) }))
    .sort((a, b) => b.open - a.open || (a.parent.ref < b.parent.ref ? -1 : 1));
  let onEarlier = MONEY_BACK_ON_EARLIER;
  for (const { parent, open } of earlier) {
    if (onEarlier === 0) break;
    const amount = Math.min(open, onEarlier);
    onEarlier -= amount;
    added.push(back(dayFrom(1), parent, amount, 'Bank'));
  }

  let onJuly = MONEY_BACK - MONEY_BACK_ON_EARLIER;
  for (const parent of purchases) {
    if (onJuly === 0) break;
    const amount = Math.min(parent.amount, onJuly);
    onJuly -= amount;
    added.push(back(dayFrom(Number(parent.date.slice(8))), parent, amount, parent.from!));
  }
  if (onEarlier !== 0 || onJuly !== 0) throw new Error('D-09 generator: not enough purchases to refund');

  // Sorting is stable: on one day D-02's rows come first, then purchases, then money back.
  const transactions = [...kept, ...added].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    id: 'D-09',
    idSeed: `${seed}:D-09:ids`,
    accounts: base.accounts,
    transactions,
    manifest: buildManifest('D-09', base.accounts, transactions),
  };
}
