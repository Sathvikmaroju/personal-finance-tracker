/**
 * D-05 Irregular income (freelancer), 18 months (doc 23): 2025-02 to 2026-07, Bank and Cash.
 *
 * Reading of doc 23 D-05 (the assistant's call, test data only):
 * - "Rs 0-Rs 2,40,000" is the income of a month, split into 1-3 payments into Bank (`Other Income`);
 * - the two months with no income are 2025-09 and 2026-03;
 * - a month's income is skewed (Rs 15,000 plus up to Rs 2,25,000 * u1 * u2), which keeps the CV above 0.5;
 * - "steady spending": rent and two bills from Bank, two cash top-ups and 40 small spends a month, Cash first.
 *
 * Only `+ - * /`, Math.floor and the seeded PRNG are used, so output is identical on every engine.
 */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import { buildManifest, uniformInt, type DatasetSpec, type GeneratedAccount, type GeneratedTransaction } from './dataset';
import { rngFromSeed } from './prng';

const OPENED = '2025-02-01';
const MONTH_COUNT = 18;
const SPENDS_PER_MONTH = 40;
/** Month indexes (0 = 2025-02) with no income. */
const ZERO_INCOME_MONTHS: ReadonlySet<number> = new Set([7, 13]);

const BANK = 'Bank';
const CASH = 'Cash';

const DISCRETIONARY: readonly { name: string; lo: number; hi: number }[] = [
  { name: 'Food & Groceries', lo: 100, hi: 1200 },
  { name: 'Eating Out', lo: 80, hi: 900 },
  { name: 'Transport', lo: 40, hi: 600 },
  { name: 'Shopping', lo: 150, hi: 1500 },
  { name: 'Health', lo: 100, hi: 900 },
  { name: 'Other', lo: 50, hi: 600 },
];

const pad = (n: number): string => (n < 10 ? `0${n}` : `${n}`);

type Draft = Omit<GeneratedTransaction, 'ref' | 'date'> & { day: number };

export function buildD05(seed: string = DATASET_SEED): DatasetSpec {
  const r = rngFromSeed(`${seed}:D-05`);
  const accounts: GeneratedAccount[] = [
    { name: BANK, subtype: 'bank', opening: paise(30000000), dueDay: null, openedOn: OPENED },
    { name: CASH, subtype: 'cash', opening: paise(500000), dueDay: null, openedOn: OPENED },
  ];
  const rupees = (lo: number, hi: number) => paise(uniformInt(r, lo, hi) * 100);
  const move = (day: number, amount: number): Draft => ({
    day, kind: 'move', amount: paise(amount), from: BANK, to: CASH, category: null, backOfRef: null,
  });
  const out = (day: number, amount: number, from: string, category: string, payee?: string): Draft => ({
    day, kind: 'out', amount: paise(amount), from, to: null, category, backOfRef: null,
    ...(payee === undefined ? {} : { payee }),
  });

  let cash = 500000;
  const transactions: GeneratedTransaction[] = [];

  for (let index = 0; index < MONTH_COUNT; index++) {
    const year = 2025 + Math.floor((1 + index) / 12);
    const monthKey = `${year}-${pad(((1 + index) % 12) + 1)}`;

    const drafts: Draft[] = [
      out(3, 1800000, BANK, 'Home & Rent', 'Landlord'),
      out(10, rupees(1500, 2200), BANK, 'Bills & Utilities', 'Electricity Board'),
      out(12, 99900, BANK, 'Bills & Utilities', 'Broadband'),
      move(1, rupees(5000, 7000)),
      move(15, rupees(5000, 7000)),
    ];

    if (!ZERO_INCOME_MONTHS.has(index)) {
      const total = 15000 + Math.floor(225000 * r() * r());
      const count = uniformInt(r, 1, 3);
      const share = Math.floor(total / count);
      for (let i = 0; i < count; i++) {
        const amount = i === count - 1 ? total - share * (count - 1) : share;
        drafts.push({
          day: uniformInt(r, 1, 28), kind: 'in', amount: paise(amount * 100), from: null, to: BANK,
          category: 'Other Income', backOfRef: null, payee: `Client ${'ABC'[uniformInt(r, 0, 2)]}`,
        });
      }
    }

    // The payer is decided later, in date order, from what Cash holds then.
    for (let i = 0; i < SPENDS_PER_MONTH; i++) {
      const cat = DISCRETIONARY[uniformInt(r, 0, DISCRETIONARY.length - 1)];
      const amount = (cat.lo + Math.floor((cat.hi - cat.lo) * r() * r())) * 100;
      drafts.push(out(uniformInt(r, 1, 28), amount, CASH, cat.name));
    }

    // A stable sort: on one day the top-up, written first, stays before the spends.
    drafts.sort((a, b) => a.day - b.day);
    drafts.forEach(({ day, ...draft }, i) => {
      if (draft.kind === 'move') cash += draft.amount;
      if (draft.kind === 'out' && draft.from === CASH) {
        if (draft.amount > cash) draft.from = BANK;
        else cash -= draft.amount;
      }
      transactions.push({ ref: `${monthKey}#${i + 1}`, date: `${monthKey}-${pad(day)}`, ...draft });
    });
  }

  return {
    id: 'D-05',
    idSeed: `${seed}:D-05:ids`,
    accounts,
    transactions,
    manifest: buildManifest('D-05', accounts, transactions),
  };
}
