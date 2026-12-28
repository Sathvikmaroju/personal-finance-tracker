/** @jest-environment node */
/// <reference types="node" />
/**
 * The drill property of the planning figures (Phase 5 Task 31; PL5-14, PL5-15, PL5-30, D-20, BD-76): over D-02B, D-06
 * and D-10, each with constructed bills and limits, at five "today" dates (period start, day 3, day 16, the last day
 * and the day after a card due), every planning figure is the exact sum of the rows behind it.
 *
 * Each date loads only the rows dated up to it, so the database is the one that day would have. Sums here are plain
 * integer sums; Money available, the spend of a limited category and a bill's amount come from the generated rows and
 * the bills below, never from the code under test. So does the list of dates still to pay (`openDates`), which proves
 * that no due bill or move is missing from Promised.
 */
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { OUTSIDE, buildManifest, type DatasetSpec, type GeneratedCommitment, type GeneratedLimit } from '../../testfixtures/dataset';
import { testClock } from '../../testfixtures/clock';
import { buildD02Bills } from '../../testfixtures/d02bills';
import { buildD06 } from '../../testfixtures/d06';
import { buildD10 } from '../../testfixtures/d10';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import type { CommitmentId } from '../../domain/entities';
import { addDays } from '../../domain/listing';
import { paise, type Money } from '../../domain/money';
import type { LimitRow } from '../../domain/planning';
import { readBillState } from '../billState';

jest.setTimeout(300000);

const rs = (rupees: number): Money => paise(rupees * 100);
const BUFFER = 200_000;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

const bill = (
  name: string,
  rupees: number,
  nextDue: string,
  category: string,
  from: string,
  over: Partial<GeneratedCommitment> = {},
): GeneratedCommitment => ({ name, kind: 'out', expected: rs(rupees), cadence: 'monthly', nextDue, category, from, to: null, ...over });
const move = (name: string, rupees: number, nextDue: string, from: string, to: string): GeneratedCommitment => ({
  name,
  kind: 'move',
  expected: rs(rupees),
  cadence: 'monthly',
  nextDue,
  category: null,
  from,
  to,
});
const limit = (category: string, rupees: number): GeneratedLimit => ({ category, amount: rs(rupees) });

interface Case {
  name: string;
  spec: DatasetSpec;
  /** Period start, day 3, day 16, the last day and the day after a card due. */
  dates: readonly string[];
  /** Turned off on day 16. */
  turnOff: string;
}

const d02 = buildD02Bills();
const d06 = buildD06();
const d10 = buildD10();

const CASES: readonly Case[] = [
  {
    name: 'D-02B',
    spec: {
      ...d02,
      commitments: [
        ...d02.commitments!,
        bill('Insurance', 12000, '2025-09-05', 'Health', 'Bank', { cadence: 'annual', payee: 'Insurer' }),
        bill('Cloud', 500, '2025-07-18', 'Entertainment', 'Card', { payee: 'Cloud Co' }),
        bill('Sundries', 700, '2025-07-25', 'Other', 'Cash'),
      ],
      limits: [...d02.limits!, limit('Food & Groceries', 8000), limit('Transport', 3000)],
    },
    dates: ['2026-08-01', '2026-08-03', '2026-08-16', '2026-08-31', '2026-08-21'],
    turnOff: 'Sundries',
  },
  {
    name: 'D-06',
    spec: {
      ...d06,
      commitments: [
        bill('Rent', 15000, '2025-08-03', 'Home & Rent', 'Bank', { payee: 'Landlord' }),
        bill('Cinema', 900, '2025-08-08', 'Entertainment', 'Card A', { payee: 'Cinema' }),
        bill('Streaming', 499, '2025-08-02', 'Subscriptions', 'Card B', { payee: 'Streaming Plus' }),
        bill('Insurance', 12000, '2025-12-15', 'Health', 'Bank', { cadence: 'annual', payee: 'Insurer' }),
        bill('Groceries', 1200, '2025-08-10', 'Food & Groceries', 'Bank'),
        move('Card B payment', 10000, '2025-08-12', 'Bank', 'Card B'),
      ],
      limits: [limit('Eating Out', 12000), limit('Shopping', 20000), limit('Transport', 5000)],
    },
    dates: ['2026-07-01', '2026-07-03', '2026-07-16', '2026-07-31', '2026-07-06'],
    turnOff: 'Groceries',
  },
  {
    name: 'D-10',
    spec: {
      ...d10,
      commitments: [
        move('Savings', 10000, '2026-02-02', 'Salary bank', 'Savings'),
        move('Mutual fund', 10000, '2026-02-04', 'Salary bank', OUTSIDE),
        bill('Rent', 25000, '2026-02-03', 'Home & Rent', 'Joint bank'),
        bill('Utilities', 2200, '2026-02-10', 'Bills & Utilities', 'Old bank'),
        bill('Club', 1500, '2026-02-15', 'Entertainment', 'Card A', { cadence: 'quarterly', payee: 'Club' }),
        bill('Car insurance', 9000, '2026-03-20', 'Transport', 'Salary bank', { cadence: 'annual', payee: 'Insurer' }),
      ],
      limits: [limit('Food & Groceries', 15000), limit('Shopping', 30000), limit('Eating Out', 5000)],
    },
    dates: ['2026-07-01', '2026-07-03', '2026-07-16', '2026-07-31', '2026-07-06'],
    turnOff: 'Utilities',
  },
];

/** What the run compared, and which shapes it met, so that an empty run cannot pass. */
let figures = 0;
const seen = { bill: 0, move: 0, card: 0, skipped: 0, linked: 0, matched: 0, limitRows: 0, dates: 0 };

function same(actual: unknown, expected: unknown): void {
  expect(actual).toEqual(expected);
  figures += 1;
}

afterAll(() => {
  process.stdout.write(`planDrills: ${figures} figures checked; ${JSON.stringify(seen)}\n`);
});

async function load(c: Case, today: string) {
  const rows = c.spec.transactions.filter((t) => t.date <= today);
  const spec: DatasetSpec = { ...c.spec, transactions: rows, manifest: buildManifest(c.spec.id, c.spec.accounts, rows) };
  const loaded = await loadDataset(spec);
  (loaded.services.clock as ReturnType<typeof testClock>).set(`${today}T12:00:00+05:30`);
  return { spec, loaded };
}

const dayNumber = (date: string) =>
  Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8))) / 86400000;
const MONTHS_APART = { monthly: 1, quarterly: 3, annual: 12 } as const;

/** `date` moved by whole months; every bill day is 28 or less, so no day is ever clamped. */
function addMonths(date: string, months: number): string {
  const n = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + months;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-${date.slice(8)}`;
}

/** What the test itself did to the loaded data, by bill name and row ref. */
interface Actions {
  skipped: string[];
  linked: { key: string; ref: string }[];
  off: string | null;
}

/**
 * The bill and move dates still to pay up to the end of today's month, as `name|date`, worked out from the generated
 * rows, the bills and the test's own actions alone (PL5-4, PL5-5, PL5-29, P5-9, D-20): payee bills and moves take
 * their payments first, then category bills, then a move to a card by what the card owes. A date of a card-paid bill
 * or of a turned-off bill is never one of them.
 */
function openDates(spec: DatasetSpec, today: string, { skipped, linked, off }: Actions): string[] {
  const bills = spec.commitments!;
  const rows = spec.transactions;
  const cards = new Set(spec.accounts.filter((a) => a.subtype === 'card').map((a) => a.name));
  const periodStart = `${today.slice(0, 7)}-01`;
  const periodEnd = addDays(addMonths(periodStart, 1), -1);
  const dues = bills
    .flatMap((b) => {
      const dates: { bill: GeneratedCommitment; key: string; date: string }[] = [];
      for (let k = 0; ; k += 1) {
        const date = addMonths(b.nextDue, k * MONTHS_APART[b.cadence]);
        if (date > periodEnd) return dates;
        dates.push({ bill: b, key: `${b.name}|${date}`, date });
      }
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const closed = new Set([...skipped, ...linked.map((l) => l.key)]);
  const taken = new Set(linked.map((l) => l.ref));
  const named = new Set(bills.flatMap((b) => (b.payee === undefined ? [] : [b.payee])));

  /** The free row for one date within 20 %: nearest day, then nearest amount, then the earlier row. */
  const take = (date: string, target: number, early: number, fits: (t: (typeof rows)[number]) => boolean): boolean => {
    let best: { ref: string; days: number; off: number } | null = null;
    for (const t of rows) {
      const after = dayNumber(t.date) - dayNumber(date);
      if (after < -early || after > 7 || taken.has(t.ref) || !fits(t)) continue;
      const difference = Math.abs(t.amount - target);
      if (difference * 100 > 20 * target) continue;
      const days = Math.abs(after);
      if (best === null || days < best.days || (days === best.days && difference < best.off)) {
        best = { ref: t.ref, days, off: difference };
      }
    }
    if (best !== null) taken.add(best.ref);
    return best !== null;
  };

  const toCard = (b: GeneratedCommitment) => b.kind === 'move' && cards.has(b.to!);
  const byCategory = (b: GeneratedCommitment) => b.kind === 'out' && b.payee === undefined;
  for (const pass of [(b: GeneratedCommitment) => !byCategory(b) && !toCard(b), byCategory]) {
    for (const { bill: b, key, date } of dues) {
      if (!pass(b) || closed.has(key)) continue;
      const fits = (t: (typeof rows)[number]) => {
        if (b.kind === 'move') return t.kind === 'move' && t.to === b.to;
        if (t.kind !== 'out') return false;
        if (b.payee !== undefined) return t.payee === b.payee;
        return t.category === b.category && (t.payee === undefined || !named.has(t.payee));
      };
      if (take(date, b.expected, 7, fits)) closed.add(key);
    }
  }
  for (const { bill: b, key, date } of dues) {
    if (!toCard(b) || closed.has(key)) continue;
    const card = b.to!;
    const into = (t: (typeof rows)[number]) => t.kind === 'move' && t.to === card;
    // What the card owed at the end of the day before, the early payments added back, and its unpaid card-paid bills.
    let owed = spec.accounts.find((a) => a.name === card)!.opening as number;
    for (const t of rows) {
      const before = dayNumber(date) - dayNumber(t.date);
      if (before >= 1 && t.from === card) owed += t.amount;
      if (before >= 1 && t.to === card) owed -= t.amount;
      if (into(t) && before >= 1 && before <= 5) owed += t.amount;
    }
    const previous = addMonths(date, -1);
    for (const other of dues) {
      if (other.bill.from === card && other.bill.kind === 'out' && other.date > previous && other.date <= date && !closed.has(other.key)) {
        owed += other.bill.expected;
      }
    }
    // Settled: an earlier month's due is carried by the card's balance, and nothing owed is nothing to pay.
    if (take(date, owed, 5, into) || date < periodStart || owed <= 0) closed.add(key);
  }

  return dues
    .filter((d) => !closed.has(d.key) && d.bill.name !== off && !(d.bill.kind === 'out' && cards.has(d.bill.from!)))
    .map((d) => d.key);
}

/** The user's part: a buffer, one skip, one manual link and, on day 16, one bill turned off. */
async function act(c: Case, today: string, { services, commitmentIds, transactionIds }: LoadedDataset): Promise<Actions> {
  expect((await services.preferences.setBuffer(paise(BUFFER))).ok).toBe(true);
  const off = today === c.dates[2] ? c.turnOff : null;
  if (off !== null) expect((await services.commitments.setActive(commitmentIds[off]!, false)).ok).toBe(true);
  const refOf = new Map(Object.entries(transactionIds).map(([ref, id]) => [id, ref]));
  const skipped: string[] = [];
  const linked: Actions['linked'] = [];
  for (const { commitment, overdue } of await services.commitments.list()) {
    const oldest = overdue[0];
    if (oldest === undefined) continue;
    if (skipped.length === 0) {
      expect((await services.commitments.skip(commitment.id, oldest.dueDate)).ok).toBe(true);
      skipped.push(`${commitment.name}|${oldest.dueDate}`);
    } else if (linked.length === 0) {
      const [candidate] = await services.commitments.linkCandidates(commitment.id, oldest.dueDate);
      if (candidate === undefined) continue;
      expect((await services.commitments.link(commitment.id, oldest.dueDate, candidate.id)).ok).toBe(true);
      linked.push({ key: `${commitment.name}|${oldest.dueDate}`, ref: refOf.get(candidate.id)! });
    }
  }
  seen.skipped += skipped.length;
  seen.linked += linked.length;
  return { skipped, linked, off };
}

const byCategory = (rows: readonly LimitRow[]) => [...rows].sort((a, b) => a.categoryId.localeCompare(b.categoryId));

async function checkDate(c: Case, today: string): Promise<void> {
  const { spec, loaded } = await load(c, today);
  const { services, db, commitmentIds } = loaded;
  const actions = await act(c, today, loaded);
  seen.dates += 1;

  const billOf = new Map<CommitmentId, GeneratedCommitment>(spec.commitments!.map((b) => [commitmentIds[b.name]!, b]));
  const cards = new Set(spec.accounts.filter((a) => a.subtype === 'card').map((a) => a.name));
  // Savings does not count as available unless the user says so.
  const available = sum(
    spec.accounts.filter((a) => a.subtype !== 'card' && a.subtype !== 'savings').map((a) => spec.manifest.balancesByAccount[a.name] ?? 0),
  );

  const report = await services.plan.plan();
  const home = await services.plan.home();
  const items = report.promisedItems;
  const promised = report.promised.value!;

  // Completeness: every date still to pay is an item, and there is no other bill or move item.
  same(
    items.flatMap((i) => (i.kind === 'card' ? [] : [`${billOf.get(i.commitmentId)!.name}|${i.dueDate}`])).sort(),
    openDates(spec, today, actions).sort(),
  );

  // Promised is its items, on Plan, on Home and in its own panel.
  same(sum(items.map((i) => i.amount)), promised);
  same(home.promised.value, promised);
  const promisedPanel = await services.plan.panel('promised');
  same(sum(promisedPanel.lines.map((l) => l.amount!)), promised);
  same(
    promisedPanel.lines.map((l) => l.amount),
    items.map((i) => i.amount),
  );

  // Left to spend: available − promised − buffer = left, line by line.
  const sheet = await services.plan.panel('leftToSpend');
  const of = (...refs: string[]) => sum(sheet.lines.filter((l) => refs.includes(l.ref!)).map((l) => l.amount!));
  same(of('available'), available);
  same(of('buffer'), BUFFER);
  same(of('bills', 'bill', 'move', 'card'), promised);
  same(of('left'), available - promised - BUFFER);
  same(report.leftToSpend.value, of('left'));
  same(home.leftToSpend.value, of('left'));
  same(
    sheet.lines.find((l) => l.ref === 'bills')!.count,
    items.filter((i) => i.kind === 'bill').length,
  );

  // No paid or skipped date is an item, and no card-paid bill is one.
  const state = await readBillState(db, { clock: services.clock, monthStartDay: 1 }, { to: addDays(today, 400) });
  const closed = new Set(
    state.occurrences.filter((o) => o.status === 'matched' || o.status === 'skipped').map((o) => `${o.commitmentId}|${o.dueDate}`),
  );
  for (const id of billOf.keys()) {
    for (const o of (await services.commitments.detail(id))!.matched) {
      closed.add(`${id}|${o.dueDate}`);
      seen.matched += 1;
    }
  }
  const storedRows = await commitmentRepository(db).stored();
  for (const row of storedRows) if (row.status !== 'upcoming') expect(closed.has(`${row.commitmentId}|${row.dueDate}`)).toBe(true);
  for (const key of actions.skipped) {
    const [name, due] = key.split('|');
    expect(closed.has(`${commitmentIds[name!]}|${due}`)).toBe(true);
  }
  for (const item of items) {
    seen[item.kind] += 1;
    if (item.kind === 'card') continue;
    const made = billOf.get(item.commitmentId)!;
    same(closed.has(`${item.commitmentId}|${item.dueDate}`), false);
    same(made.kind === 'out' && cards.has(made.from!), false);
    same(item.amount, made.expected);
    same(item.kind, made.kind === 'move' ? 'move' : 'bill');
  }

  // Every limit: its spent is the drill total and the generated rows' own sum; the four surfaces agree.
  const overview = (await services.limits.overview()).rows;
  const limitsReport = (await services.reports.limits('this')).rows;
  same(overview.length, spec.limits!.length);
  same(byCategory(report.limits), byCategory(overview));
  same(byCategory(limitsReport), byCategory(overview));
  const categories = await services.categories.list({ includeSystem: true });
  const month = today.slice(0, 7);
  for (const row of overview) {
    seen.limitRows += 1;
    const name = categories.find((x) => x.id === row.categoryId)!.name;
    const spent = spec.manifest.spentByCategoryByMonth[month]?.[name] ?? 0;
    const drill = await services.reports.drillTotal({ range: report.period, scope: 'spent', categoryIds: [row.categoryId] });
    same(row.spent, spent);
    same(drill.value, row.spent);
    same((await services.reports.category('this', row.categoryId))!.limit, row);
  }
  await db.close();
}

describe.each(CASES)('$name', (c) => {
  test.each([...c.dates])('the figures of %s are the sums of their rows', async (today) => {
    await checkDate(c, today);
  });
});

test('the run met every shape it claims to check', () => {
  expect(seen.dates).toBe(15);
  for (const shape of ['bill', 'move', 'card', 'skipped', 'linked', 'matched', 'limitRows'] as const) {
    expect(seen[shape]).toBeGreaterThan(0);
  }
});
