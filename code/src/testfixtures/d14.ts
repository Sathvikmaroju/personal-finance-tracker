/**
 * D-14 performance datasets (doc 23), at a stated number of transactions (phase-2 Task 41).
 *
 * Same accounts, categories, payees and monthly shape as D-02 (14 months, 2025-07 to 2026-08-16; the same fixed monthly
 * rows; discretionary spends with the same category weights, ranges and payer split), scaled by density: the 11 fixed
 * rows a month stay, and the discretionary rows grow until the total is exactly `size`. No `back` rows (D-02 has 0-2 a
 * month; a back needs its parent in the same month, and the gate measures the save of an `out`).
 *
 * The rows are written in one transaction with the repositories, not one writer call each: 10,000 writer calls would
 * each re-read their account's rows. The ledger is then checked with `runStartupChecks` (INV-01 to INV-17 at rest), and
 * the load throws if it is not clean. Opening balances are large so Cash and the UPI wallet never go below 0 at density.
 *
 * Test-only. Only `+ - * /`, Math.floor and the seeded PRNG are used, so the output is the same on every engine.
 */
import type { AccountId, CategoryId, Transaction, TransactionId } from '../domain/entities';
import { paise, type Money } from '../domain/money';
import type { Payee } from '../domain/payees';
import { normalizePayeeName } from '../domain/payees';
import type { IsoDate, IsoTimestamp } from '../domain/time';
import { createServices } from '../application/createServices';
import { payeeRepository } from '../data/repositories/payeeRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../data/startupChecks';
import { ANCHOR_TIMESTAMP, DATASET_SEED, testClock } from './clock';
import { uniformInt } from './dataset';
import { seededIdGenerator } from './ids';
import { rngFromSeed } from './prng';

const OPENED = '2025-07-01';
const ANCHOR_DAY = 16;
const MONTHS = 14;
/** Full months count 1; 2026-08 counts its 16 days of 31. */
const PARTIAL_WEIGHT = ANCHOR_DAY / 31;
const TOTAL_WEIGHT = MONTHS - 1 + PARTIAL_WEIGHT;

export const D14_ACCOUNTS = ['Bank', 'Cash', 'UPI wallet', 'Card'] as const;
type AccountName = (typeof D14_ACCOUNTS)[number];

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

export interface LoadedD14 {
  db: SqlDatabase;
  accountIds: Record<AccountName, AccountId>;
  categoryIds: Record<string, CategoryId>;
  /** Rows other than the `start` rows the account creates; equals the `size` asked for. */
  transactionCount: number;
}

interface Draft {
  kind: 'out' | 'in' | 'move';
  amount: number;
  from: AccountName | null;
  to: AccountName | null;
  category: string | null;
  payee?: string;
}

const pad = (n: number): string => (n < 10 ? `0${n}` : `${n}`);
function daysIn(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function unwrap<T>(r: { ok: true; value: T } | { ok: false; error: { rule: string } }, what: string): T {
  if (!r.ok) throw new Error(`D-14: ${what} failed with rule "${r.error.rule}"`);
  return r.value;
}

/** The rows of the dataset in date order: a date and a draft each. Pure: same `size` and seed, same rows. */
function generate(size: number, seed: string): { date: IsoDate; draft: Draft }[] {
  const r = rngFromSeed(`${seed}:D-14:${size}`);
  const payeeRng = rngFromSeed(`${seed}:D-14:${size}:payees`);
  const out: { date: IsoDate; draft: Draft }[] = [];
  let cardOwed = 0;
  let placed = 0;

  for (let index = 0; index < MONTHS; index += 1) {
    const year = 2025 + Math.floor((6 + index) / 12);
    const month = ((6 + index) % 12) + 1;
    const monthKey = `${year}-${pad(month)}`;
    const partial = index === MONTHS - 1;
    const lastDay = partial ? ANCHOR_DAY : daysIn(year, month);
    const target = partial ? size - placed : Math.floor((size * 1) / TOTAL_WEIGHT);

    type Slot = { day: number; seq: number; make: () => Draft };
    const slots: Slot[] = [];
    let seq = 0;
    const fixed = (day: number, make: () => Draft) => {
      if (day <= lastDay) slots.push({ day, seq: seq++, make });
    };
    const rupees = (lo: number, hi: number) => uniformInt(r, lo, hi) * 100;
    const bills = rupees(1800, 2600);
    const cash1 = rupees(2000, 5000);
    const cash2 = rupees(2000, 5000);
    const upi1 = rupees(3000, 6000);
    const upi2 = rupees(3000, 6000);

    fixed(1, () => ({ kind: 'in', amount: 9500000, from: null, to: 'Bank', category: 'Salary', payee: 'Employer' }));
    fixed(3, () => ({ kind: 'out', amount: 2200000, from: 'Bank', to: null, category: 'Home & Rent', payee: 'Landlord' }));
    fixed(5, () => ({ kind: 'move', amount: upi1, from: 'Bank', to: 'UPI wallet', category: null }));
    fixed(7, () => ({ kind: 'move', amount: cash1, from: 'Bank', to: 'Cash', category: null }));
    fixed(10, () => ({ kind: 'out', amount: bills, from: 'Bank', to: null, category: 'Bills & Utilities', payee: 'Electricity Board' }));
    fixed(12, () => ({ kind: 'out', amount: 59900, from: 'UPI wallet', to: null, category: 'Bills & Utilities', payee: 'Broadband' }));
    fixed(15, () => {
      cardOwed += 64900;
      return { kind: 'out', amount: 64900, from: 'Card', to: null, category: 'Subscriptions', payee: 'Video Streaming' };
    });
    fixed(18, () => ({ kind: 'move', amount: upi2, from: 'Bank', to: 'UPI wallet', category: null }));
    fixed(20, () => {
      const amount = cardOwed;
      cardOwed = 0;
      return { kind: 'move', amount, from: 'Bank', to: 'Card', category: null };
    });
    fixed(21, () => ({ kind: 'move', amount: cash2, from: 'Bank', to: 'Cash', category: null }));

    const spends = target - slots.length;
    for (let i = 0; i < spends; i += 1) {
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
      const roll = r();
      const payer: AccountName = roll < 0.4 ? 'Card' : roll < 0.65 ? 'UPI wallet' : roll < 0.85 ? 'Cash' : 'Bank';
      const list = PAYEES[cat.name] ?? [];
      const named = payeeRng() < 0.75;
      const pickPayee = list[Math.floor(payeeRng() * list.length)];
      const day = uniformInt(r, 1, lastDay);
      slots.push({
        day,
        seq: seq++,
        make: () => {
          if (payer === 'Card') cardOwed += amount;
          return { kind: 'out', amount, from: payer, to: null, category: cat.name, ...(named && pickPayee !== undefined ? { payee: pickPayee } : {}) };
        },
      });
    }

    slots.sort((a, b) => a.day - b.day || a.seq - b.seq);
    for (const s of slots) {
      out.push({ date: `${monthKey}-${pad(s.day)}`, draft: s.make() });
    }
    placed += slots.length;
  }
  return out;
}

/**
 * Opens an in-memory database, creates the four accounts, bulk-loads `size` transactions and checks the ledger.
 * The caller owns the returned `db` and closes it.
 */
export async function loadD14(size: number, seed: string = DATASET_SEED): Promise<LoadedD14> {
  const db = openNodeSqliteDatabase(':memory:');
  const clock = testClock(ANCHOR_TIMESTAMP);
  const newId = seededIdGenerator(`${seed}:D-14:${size}:ids`);
  const services = unwrap(await createServices({ db, clock, newId }), 'createServices');

  const openings: Record<AccountName, { subtype: 'bank' | 'cash' | 'upi_wallet' | 'card'; opening: Money; dueDay?: number }> = {
    Bank: { subtype: 'bank', opening: paise(10000000000) },
    Cash: { subtype: 'cash', opening: paise(2000000000) },
    'UPI wallet': { subtype: 'upi_wallet', opening: paise(2000000000) },
    Card: { subtype: 'card', opening: paise(0), dueDay: 20 },
  };
  const accountIds = {} as Record<AccountName, AccountId>;
  clock.set(`${OPENED}T12:00:00+05:30`);
  for (const name of D14_ACCOUNTS) {
    const o = openings[name];
    accountIds[name] = unwrap(
      await services.accounts.create({ name, subtype: o.subtype, openingBalance: o.opening, ...(o.dueDay === undefined ? {} : { dueDay: o.dueDay }) }),
      'account create',
    );
  }
  clock.set(ANCHOR_TIMESTAMP);

  const categoryIds: Record<string, CategoryId> = {};
  for (const c of await services.categories.list()) categoryIds[c.name] = c.id;
  const categoryId = (name: string | null): CategoryId | null => {
    if (name === null) return null;
    const id = categoryIds[name];
    if (id === undefined) throw new Error(`D-14: category "${name}" does not exist`);
    return id;
  };

  const rows = generate(size, seed);
  if (rows.length !== size) throw new Error(`D-14: generated ${rows.length} rows, wanted ${size}`);

  // One payee row per distinct name, with its use count and first and last day.
  const stamp = (d: IsoDate): IsoTimestamp => `${d}T12:00:00+05:30`;
  const payeeStats = new Map<string, { id: string; count: number; first: IsoDate; last: IsoDate }>();
  for (const { date, draft } of rows) {
    if (draft.payee === undefined) continue;
    const s = payeeStats.get(draft.payee);
    if (s === undefined) payeeStats.set(draft.payee, { id: newId(), count: 1, first: date, last: date });
    else {
      s.count += 1;
      s.last = date;
    }
  }

  await db.transaction(async (tx) => {
    for (const [name, s] of payeeStats) {
      const payee: Payee = {
        id: s.id as Payee['id'],
        name,
        normalizedName: normalizePayeeName(name),
        usualCategoryId: null,
        timesUsed: s.count,
        firstSeen: stamp(s.first),
        lastSeen: stamp(s.last),
      };
      await payeeRepository(tx).insert(payee);
    }
    const repo = transactionRepository(tx);
    for (const { date, draft } of rows) {
      const at = stamp(date);
      const row: Transaction = {
        id: newId() as TransactionId,
        kind: draft.kind,
        amount: paise(draft.amount),
        date,
        time: null,
        fromAccountId: draft.from === null ? null : accountIds[draft.from],
        toAccountId: draft.to === null ? null : accountIds[draft.to],
        categoryId: categoryId(draft.category),
        payeeId: draft.payee === undefined ? null : (payeeStats.get(draft.payee)!.id as Transaction['payeeId']),
        note: null,
        essential: draft.kind === 'out' ? false : null,
        repeating: draft.kind === 'out' ? false : null,
        backOfId: null,
        commitmentId: null,
        groupId: null,
        outsideLabel: null,
        excludeFromTypical: false,
        createdAt: at,
        updatedAt: at,
      };
      await repo.insert(row);
    }
  });

  const report = await runStartupChecks(db, { clock });
  // Any failure, flag-only ones included: a fixture must load clean.
  if (report.failures.length > 0) {
    await db.close();
    throw new Error(`D-14: the loaded ledger fails ${report.failures.map((f) => f.check).join(',')}`);
  }
  return { db, accountIds, categoryIds, transactionCount: size };
}
