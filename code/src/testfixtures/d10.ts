/**
 * D-10 Multi-account complexity (doc 23; T-17, T-28 to T-30, T-85).
 *
 * Nine accounts (3 banks, cash, 2 UPI wallets, savings, 2 cards due on days 5 and 12), the six months 2026-02 to
 * 2026-07 (the assistant's call), moves between accounts, card to card, and to and from Outside under three labels:
 * "Mutual fund" (net put in), "Savings elsewhere" (all taken out again) and "Gold scheme" (more out than in).
 *
 * A card-to-card move is a balance transfer (EX-09): from the card that takes on the debt to the card that owes, at
 * most what the latter owes. Cards are never paid beyond what is owed and there are no refunds, so no card goes into
 * credit and total owed (M-03) does not change on a transfer.
 *
 * `withoutMoves` generates every row first and then drops the moves, so the other rows are identical. Only `+ - * /`,
 * Math.floor and the seeded PRNG are used.
 */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import { buildManifest, OUTSIDE, uniformInt, type DatasetSpec, type GeneratedAccount, type GeneratedTransaction } from './dataset';
import { rngFromSeed } from './prng';

const OPENED = '2026-02-01';
const MONTHS = [2, 3, 4, 5, 6, 7];
const SPENDS_PER_MONTH = 60;

const MAIN = 'Salary bank';
const JOINT = 'Joint bank';
const OLD = 'Old bank';
const CASH = 'Cash';
const UPI_A = 'UPI wallet A';
const UPI_B = 'UPI wallet B';
const SAVINGS = 'Savings';
const CARD_A = 'Card A';
const CARD_B = 'Card B';

/** Category, then the Rs range. */
const SPEND: readonly [string, number, number][] = [
  ['Food & Groceries', 40, 1200],
  ['Eating Out', 80, 1500],
  ['Transport', 30, 600],
  ['Shopping', 150, 3500],
  ['Health', 100, 1900],
  ['Other', 30, 800],
];

export function buildD10(opts: { withoutMoves?: boolean; seed?: string } = {}): DatasetSpec {
  const seed = opts.seed ?? DATASET_SEED;
  const r = rngFromSeed(`${seed}:D-10`);
  const account = (name: string, subtype: GeneratedAccount['subtype'], rupees: number, dueDay: number | null = null) => ({
    name,
    subtype,
    opening: paise(rupees * 100),
    dueDay,
    openedOn: OPENED,
  });
  const accounts: GeneratedAccount[] = [
    account(MAIN, 'bank', 120000),
    account(JOINT, 'bank', 40000),
    account(OLD, 'bank', 15000),
    account(CASH, 'cash', 5000),
    account(UPI_A, 'upi_wallet', 3000),
    account(UPI_B, 'upi_wallet', 2000),
    account(SAVINGS, 'savings', 50000),
    // doc 23 requirement 6: several cards take days 5, 12, 20 in order.
    account(CARD_A, 'card', 0, 5),
    account(CARD_B, 'card', 0, 12),
  ];

  const balance: Record<string, number> = {};
  for (const a of accounts) balance[a.name] = a.opening;
  const transactions: GeneratedTransaction[] = [];

  MONTHS.forEach((month, index) => {
    const monthKey = `2026-0${month}`;
    const slots: { day: number; seq: number; run: () => void }[] = [];
    let n = 0;
    const at = (day: number, run: () => void) => slots.push({ day, seq: slots.length, run });
    const push = (day: number, row: Omit<GeneratedTransaction, 'ref' | 'date'>) => {
      n += 1;
      if (row.from !== null && row.from !== OUTSIDE) balance[row.from] -= row.amount;
      if (row.to !== null && row.to !== OUTSIDE) balance[row.to] += row.amount;
      transactions.push({ ref: `${monthKey}#${n}`, date: `${monthKey}-${day < 10 ? '0' : ''}${day}`, ...row });
    };
    const move = (day: number, from: string, to: string, p: number, outsideLabel?: string) =>
      push(day, {
        kind: 'move',
        amount: paise(p),
        from,
        to,
        category: null,
        backOfRef: null,
        ...(outsideLabel === undefined ? {} : { outsideLabel }),
      });
    const out = (day: number, from: string, p: number, category: string) =>
      push(day, { kind: 'out', amount: paise(p), from, to: null, category, backOfRef: null });
    const some = (lo: number, hi: number) => uniformInt(r, lo, hi) * 100;

    at(1, () => push(1, { kind: 'in', amount: paise(15000000), from: null, to: MAIN, category: 'Salary', backOfRef: null }));
    at(2, () => move(2, MAIN, JOINT, some(30000, 36000)));
    at(2, () => move(2, MAIN, SAVINGS, 1000000));
    at(3, () => out(3, JOINT, 2500000, 'Home & Rent'));
    at(3, () => move(3, MAIN, OLD, some(5000, 8000)));
    for (const day of [3, 17]) {
      at(day, () => move(day, MAIN, CASH, some(4000, 7000)));
      at(day, () => move(day, MAIN, UPI_A, some(4000, 6000)));
      at(day, () => move(day, MAIN, UPI_B, some(2000, 4000)));
    }
    at(4, () => move(4, MAIN, OUTSIDE, 1000000, 'Mutual fund'));
    // Put in for four months, then all of it taken out again.
    if (index < 4) at(6, () => move(6, MAIN, OUTSIDE, 500000, 'Savings elsewhere'));
    if (index === 4) at(6, () => move(6, OUTSIDE, SAVINGS, 2000000, 'Savings elsewhere'));
    // Rs 6,000 in, Rs 8,500 out.
    if (index === 1 || index === 2) at(8, () => move(8, OLD, OUTSIDE, 300000, 'Gold scheme'));
    if (index === 5) at(8, () => move(8, OUTSIDE, OLD, 850000, 'Gold scheme'));
    at(10, () => out(10, OLD, some(1800, 2600), 'Bills & Utilities'));
    for (const [day, card] of [[5, CARD_A], [12, CARD_B]] as const) {
      at(day, () => {
        if (balance[card] < 0) move(day, MAIN, card, -balance[card]);
      });
    }
    // Balance transfers, one each way: `taker` takes on part of what `owing` owes.
    for (const [day, taker, owing] of [[20, CARD_A, CARD_B], [26, CARD_B, CARD_A]] as const) {
      at(day, () => {
        const owed = -balance[owing];
        const roll = r();
        if (owed >= 100) move(day, taker, owing, (1 + Math.floor(roll * Math.floor(owed / 100))) * 100);
      });
    }

    for (let i = 0; i < SPENDS_PER_MONTH; i++) {
      const [category, lo, hi] = SPEND[Math.floor(r() * SPEND.length)];
      const p = (lo + Math.floor((hi - lo) * r() * r())) * 100;
      const day = uniformInt(r, 1, 28);
      const roll = r();
      at(day, () => {
        const card = roll < 0.2 ? CARD_A : CARD_B;
        let payer = roll < 0.4 ? card : roll < 0.55 ? UPI_A : roll < 0.65 ? UPI_B : roll < 0.8 ? CASH : roll < 0.9 ? MAIN : JOINT;
        // Cash and the wallets never go below 0: a spend they cannot cover goes on a card.
        if ((payer === CASH || payer === UPI_A || payer === UPI_B) && p > balance[payer]) payer = CARD_B;
        out(day, payer, p, category);
      });
    }

    slots.sort((a, b) => a.day - b.day || a.seq - b.seq).forEach((s) => s.run());
  });

  // Filtered after generation, so the rows that stay are the same draws.
  const rows = opts.withoutMoves === true ? transactions.filter((t) => t.kind !== 'move') : transactions;
  return {
    id: 'D-10',
    idSeed: `${seed}:D-10:ids`,
    accounts,
    transactions: rows,
    manifest: buildManifest('D-10', accounts, rows),
  };
}
