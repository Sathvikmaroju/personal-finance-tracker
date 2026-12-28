/** @jest-environment node */
/**
 * Bill-state reads, characterization (Phase 5 Task 28b, T1; docs/build/tasks/P5-T28b-design.md). The literals were
 * computed by the unbounded reads, before any production change. Bounded reads must give the same results, so a
 * literal changes only when the app's results change on purpose.
 *
 * Re-pinned 2026-12-28 (Phase 7 T03): default categories have fixed ids, so every later seeded id moved. Only the hashes
 * changed: the hashed results are equal with ids masked, and every count and paise total beside them is as before.
 *
 * Datasets: D-02B (its move-to-card dates match through the card test); D-02B after two user writes, so it has stored
 * rows from BD-75 and a skipped date; D-14 at 1,000 rows with the seven bills, second card and limits of the plan read
 * gate. Each entry pins a SHA-256 of every full result (`stableJson`), with the per-bill status counts and the money
 * totals in paise beside them so a reader can see what is pinned.
 *
 * `readBillStateUnbounded` (testfixtures) is the oracle for the later steps: here it must equal `readBillState`.
 */
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import type { CommitmentId, TransactionId } from '../../domain/entities';
import { addDays } from '../../domain/listing';
import { paise } from '../../domain/money';
import type { PlanExplainId } from '../../domain/reports';
import type { Result } from '../../domain/result';
import type { IsoDate } from '../../domain/time';
import { readBillStateUnbounded } from '../../testfixtures/billStateReference';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { loadD14 } from '../../testfixtures/d14';
import { addD14Bills } from '../../testfixtures/d14bills';
import { buildD02Bills } from '../../testfixtures/d02bills';
import { sha256Hex, stableJson } from '../../testfixtures/hash';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { BILL_DAYS_AHEAD, readBillState } from '../billState';
import { createServices, type AppServices } from '../createServices';

jest.setTimeout(120000);

const PANELS: readonly PlanExplainId[] = ['promised', 'leftToSpend', 'monthlyLoad', 'setAside'];

/** `today` and the month start day. */
type When = readonly [today: IsoDate, monthStartDay: number];
const EVERY_WHEN: readonly When[] = [
  ['2026-08-16', 1],
  ['2026-08-19', 1],
  ['2026-08-20', 1],
  ['2026-08-31', 1],
  ['2026-08-16', 5],
];
const labelOf = ([today, monthStartDay]: When) => `today ${today}, month start day ${monthStartDay}`;

interface Snapshot {
  /** From `readBillState` to 400 days ahead. `paid` adds what the matched payments paid. */
  bills: Record<string, string>;
  money: Record<string, number | null>;
  /** Spent per limit that is on, and the sum of the typical months offered to the other categories. */
  limits: Record<string, number>;
  billFor: Record<string, string>;
  digests: Record<string, string>;
}

interface Data {
  db: SqlDatabase;
  services: AppServices;
  clock: ReturnType<typeof testClock>;
}

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

const digest = (value: unknown) => sha256Hex(stableJson(value));

async function moveTo(data: Data, [today, monthStartDay]: When): Promise<void> {
  data.clock.set(`${today}T12:00:00+05:30`);
  // No setter in the app (G-60).
  await data.db.run('UPDATE preferences SET month_start_day = ?', [monthStartDay]);
}

/** The transactions `billFor` is asked about, picked from the rows and not from any matching result. */
async function subjects({ db, services }: Data): Promise<Record<string, TransactionId | null>> {
  const ledger = (await transactionRepository(db).listAll()).sort((a, b) =>
    a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1,
  );
  const bills = await commitmentRepository(db).list();
  const rent = bills.find((b) => b.name === 'Rent')!;
  const accounts = await services.accounts.listUser(false);
  const card = accounts.find((a) => a.name === 'Card')!;
  const eatingOut = (await services.categories.list()).find((c) => c.name === 'Eating Out')!;
  const stored = (await commitmentRepository(db).stored())
    .filter((s) => s.status === 'matched' && s.matchedAt === null)
    .sort((a, b) => (a.dueDate === b.dueDate ? (a.commitmentId < b.commitmentId ? -1 : 1) : a.dueDate < b.dueDate ? -1 : 1));
  return {
    out: ledger.filter((t) => t.kind === 'out' && t.payeeId === rent.payeeId).at(-1)!.id,
    cardMove: ledger.filter((t) => t.kind === 'move' && t.toAccountId === card.id).at(-1)!.id,
    bd75Stored: stored[0]?.transactionId ?? null,
    unrelated: ledger.filter((t) => t.kind === 'out' && t.categoryId === eatingOut.id).at(-1)!.id,
  };
}

async function snapshotOf(data: Data, when: When): Promise<Snapshot> {
  await moveTo(data, when);
  const { db, services, clock } = data;
  const [today, monthStartDay] = when;

  const state = await readBillState(db, { clock, monthStartDay }, { to: addDays(today, BILL_DAYS_AHEAD) });
  const names = new Map<CommitmentId, string>(state.commitments.map((c) => [c.id, c.name]));
  const bills: Record<string, string> = {};
  for (const bill of state.commitments) {
    const own = state.occurrences.filter((o) => o.commitmentId === bill.id);
    const count = (of: (o: (typeof own)[number]) => boolean) => own.filter(of).length;
    bills[bill.name] = [
      `matched ${count((o) => o.status === 'matched' && o.transactionId !== null)}`,
      `settled ${count((o) => o.status === 'matched' && o.transactionId === null)}`,
      `skipped ${count((o) => o.status === 'skipped')}`,
      `open ${count((o) => o.status === 'upcoming' || o.status === 'dueNow')}`,
      `overdue ${count((o) => o.status === 'overdue')}`,
      `stored ${count((o) => o.stored)}`,
      `paid ${own.reduce((sum, o) => sum + (o.paidAmount ?? 0), 0)}`,
    ].join(', ');
  }

  const digests: Record<string, string> = {
    state: digest({ commitments: state.commitments, stored: state.stored, occurrences: state.occurrences }),
  };
  const plan = await services.plan.plan();
  digests.plan = digest(plan);
  for (const id of PANELS) digests[`panel ${id}`] = digest(await services.plan.panel(id));
  const list = await services.commitments.list();
  digests.list = digest(list);
  for (const { commitment } of list) digests[`detail ${commitment.name}`] = digest(await services.commitments.detail(commitment.id));
  const overview = await services.limits.overview();
  digests.limits = digest(overview);

  const billFor: Record<string, string> = {};
  for (const [what, id] of Object.entries(await subjects(data))) {
    if (id === null) {
      billFor[what] = 'no such row';
      continue;
    }
    const found = await services.commitments.billFor(id);
    billFor[what] = found === null ? 'no bill' : `${found.name} ${found.dueDate} ${found.manual ? 'manual' : 'automatic'}`;
    digests[`billFor ${what}`] = digest(found);
  }

  const categories = new Map((await services.categories.list()).map((c) => [c.id, c.name]));
  return {
    bills,
    money: {
      available: plan.summary.available,
      promised: plan.promised.value,
      promisedItems: plan.promisedItems.length,
      leftToSpend: plan.leftToSpend.value,
      monthlyLoad: plan.bills.monthlyLoad,
      setAside: plan.setAside.total,
      overdue: plan.overdue.reduce((sum, o) => sum + o.expected, 0),
    },
    limits: {
      ...Object.fromEntries(overview.rows.map((r) => [categories.get(r.categoryId)!, r.spent])),
      typicalOfTheOthers: overview.withoutLimit.reduce((sum, c) => sum + (c.typical ?? 0), 0),
    },
    billFor,
    digests,
  };
}

/** The oracle and the reader on one database state. Candidates are compared by id: their order carries no meaning. */
async function expectReferenceEqual(data: Data, when: When): Promise<void> {
  await moveTo(data, when);
  const deps = { clock: data.clock, monthStartDay: when[1] };
  const opts = { to: addDays(when[0], BILL_DAYS_AHEAD) };
  const actual = await readBillState(data.db, deps, opts);
  const reference = await readBillStateUnbounded(data.db, deps, opts);
  expect(reference.commitments).toEqual(actual.commitments);
  expect(reference.stored).toEqual(actual.stored);
  expect(reference.occurrences).toEqual(actual.occurrences);
  // The bounded reads (T4) return fewer candidates on purpose: each is a row of the reference, unchanged and once, and
  // every payment a resolved date names is among them.
  const referenceById = new Map(reference.candidates.map((t) => [t.id, t]));
  const ids = actual.candidates.map((t) => t.id);
  expect(actual.candidates).toEqual(ids.map((id) => referenceById.get(id)));
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(expect.arrayContaining(actual.occurrences.flatMap((o) => (o.transactionId === null ? [] : [o.transactionId]))));
  expect(actual.occurrences.length).toBeGreaterThan(0);
  expect(actual.candidates.length).toBeGreaterThan(0);
}

async function openDataset(db: SqlDatabase, seed: string): Promise<Data> {
  const clock = testClock(ANCHOR_TIMESTAMP);
  const services = unwrap(await createServices({ db, clock, newId: seededIdGenerator(seed) }));
  return { db, services, clock };
}

const DATASETS: readonly { name: string; whens: readonly When[]; open: () => Promise<Data> }[] = [
  {
    name: 'D-02B',
    whens: EVERY_WHEN,
    open: async () => openDataset((await loadDataset(buildD02Bills())).db, 'bill-reads-d02b'),
  },
  {
    name: 'D-02B with BD-75 rows and a skip',
    whens: [EVERY_WHEN[0]!],
    open: async () => {
      const loaded = await loadDataset(buildD02Bills());
      const data = await openDataset(loaded.db, 'bill-reads-d02b-writes');
      const { categories, commitments } = data.services;
      // A new bill stores the other bills' matches that it could take away (BD-75).
      const groceries = unwrap(
        await commitments.create({
          name: 'Groceries',
          kind: 'out',
          categoryId: (await categories.list()).find((c) => c.name === 'Food & Groceries')!.id,
          expected: paise(60000),
          cadence: 'monthly',
          nextDue: '2026-08-20',
          accountId: loaded.accountIds.Bank!,
        }),
      );
      unwrap(await commitments.skip(groceries, '2026-08-20'));
      return data;
    },
  },
  {
    name: 'D-14 at 1,000 rows with seven bills',
    whens: EVERY_WHEN,
    open: async () => {
      const d14 = await loadD14(1000);
      const data = await openDataset(d14.db, 'bill-reads-d14');
      await addD14Bills(d14, data.services, data.clock);
      return data;
    },
  },
];

describe.each(DATASETS)('$name', ({ name, whens, open }) => {
  let data: Data;
  beforeAll(async () => {
    data = await open();
  });
  afterAll(async () => {
    await data.db.close();
  });

  test.each(whens.map((when) => [labelOf(when), when] as const))('results are unchanged: %s', async (label, when) => {
    expect(await snapshotOf(data, when)).toEqual(PINNED[name]?.[label]);
  });

  test.each(whens.map((when) => [labelOf(when), when] as const))(
    'the unbounded reference equals readBillState: %s',
    async (_label, when) => {
      await expectReferenceEqual(data, when);
    },
  );
});

const PINNED: Record<string, Record<string, Snapshot>> = {
  'D-02B': {
    'today 2026-08-16, month start day 1': {
      bills: {
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 0, paid 17245900',
        Electricity: 'matched 12, settled 0, skipped 0, open 13, overdue 2, stored 0, paid 2658400',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 66578900,
        promised: 1720000,
        promisedItems: 3,
        leftToSpend: 64858900,
        monthlyLoad: 3774900,
        setAside: 0,
        overdue: 420000,
      },
      limits: {
        Shopping: 93000,
        'Eating Out': 220900,
        typicalOfTheOthers: 1825550,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'no such row',
        unrelated: 'no bill',
      },
      digests: {
        state: '4d780d7807be191a68b133add92f61741413d5ee2fb18ccc4f04584a5f02ae9e',
        plan: 'f80b9feb5e62c3ee05c1a2a1d972d526c817d08116dc4dda986c727853e9a218',
        'panel promised': '1d7cc498e0d941b78d78cbaef44de34961fc05f18f7d7060890847ae91864691',
        'panel leftToSpend': '229baf7710264e5e60a757a55846e7d8fd9b791678b8f9d05080d0e849dfdcec',
        'panel monthlyLoad': '887b9d5e2ccabf85ed093ffd867476e6bc2762d7b3d86b225df88bfe7aaab125',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: '642e16c15bccff4d7b32e64397d03c65965e35b2291f14584da64583072e15cf',
        'detail Card payment': '272860cc33bcdfb9d6d13547a0814ab53830285bfbbf8fdfb6f414bb59f6f773',
        'detail Electricity': '005d5ef6159d318825baac57fc1182870a3205d16e4bb32f77356b14aa48685d',
        'detail Rent': '37d4cf758e2759187054b5da204326d90b7a5dfa2a7bb296ec290b352094274b',
        'detail Video streaming': 'cdb40bcc1a41493a2f1d4fab37f90f507c797dc76bc1b7cfd57231f4ada3f89d',
        limits: '55ee2683a967bcf141f8b9de8cf73e317987e5fafd4de427bc770703fc7fb6b7',
        'billFor out': '729b067e5bac93ca6e7cda9cd9e86389dcee47997d972f6636ba82e9b6e6c654',
        'billFor cardMove': '5fc39c2d50041b8badcd281091398ed65b6e1e904b59e5037c68ea10ed5d402c',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-19, month start day 1': {
      bills: {
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 0, paid 17245900',
        Electricity: 'matched 12, settled 0, skipped 0, open 13, overdue 2, stored 0, paid 2658400',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 66578900,
        promised: 1720000,
        promisedItems: 3,
        leftToSpend: 64858900,
        monthlyLoad: 3774900,
        setAside: 0,
        overdue: 420000,
      },
      limits: {
        Shopping: 93000,
        'Eating Out': 220900,
        typicalOfTheOthers: 1825550,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'no such row',
        unrelated: 'no bill',
      },
      digests: {
        state: '4d780d7807be191a68b133add92f61741413d5ee2fb18ccc4f04584a5f02ae9e',
        plan: '7f012b80d4bb77921aec4af4eb62f4ee9603eeabdeb1833ed301a03f8b8f4c3a',
        'panel promised': '1d7cc498e0d941b78d78cbaef44de34961fc05f18f7d7060890847ae91864691',
        'panel leftToSpend': '229baf7710264e5e60a757a55846e7d8fd9b791678b8f9d05080d0e849dfdcec',
        'panel monthlyLoad': '887b9d5e2ccabf85ed093ffd867476e6bc2762d7b3d86b225df88bfe7aaab125',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: '642e16c15bccff4d7b32e64397d03c65965e35b2291f14584da64583072e15cf',
        'detail Card payment': '272860cc33bcdfb9d6d13547a0814ab53830285bfbbf8fdfb6f414bb59f6f773',
        'detail Electricity': '005d5ef6159d318825baac57fc1182870a3205d16e4bb32f77356b14aa48685d',
        'detail Rent': '37d4cf758e2759187054b5da204326d90b7a5dfa2a7bb296ec290b352094274b',
        'detail Video streaming': 'cdb40bcc1a41493a2f1d4fab37f90f507c797dc76bc1b7cfd57231f4ada3f89d',
        limits: '06adff4368553d69b47e13a7dc470cd4655e1cbf05e2ad68501cc7f6f00eb9f5',
        'billFor out': '729b067e5bac93ca6e7cda9cd9e86389dcee47997d972f6636ba82e9b6e6c654',
        'billFor cardMove': '5fc39c2d50041b8badcd281091398ed65b6e1e904b59e5037c68ea10ed5d402c',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-20, month start day 1': {
      bills: {
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 0, paid 17245900',
        Electricity: 'matched 12, settled 0, skipped 0, open 13, overdue 2, stored 0, paid 2658400',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 66578900,
        promised: 1720000,
        promisedItems: 3,
        leftToSpend: 64858900,
        monthlyLoad: 3774900,
        setAside: 0,
        overdue: 420000,
      },
      limits: {
        Shopping: 93000,
        'Eating Out': 220900,
        typicalOfTheOthers: 1825550,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'no such row',
        unrelated: 'no bill',
      },
      digests: {
        state: '4d780d7807be191a68b133add92f61741413d5ee2fb18ccc4f04584a5f02ae9e',
        plan: 'c1daec7ddbea48471f332daed012d266b13a1011f119a5d1daa9a9ddc90569e8',
        'panel promised': '1d7cc498e0d941b78d78cbaef44de34961fc05f18f7d7060890847ae91864691',
        'panel leftToSpend': '229baf7710264e5e60a757a55846e7d8fd9b791678b8f9d05080d0e849dfdcec',
        'panel monthlyLoad': '887b9d5e2ccabf85ed093ffd867476e6bc2762d7b3d86b225df88bfe7aaab125',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: '642e16c15bccff4d7b32e64397d03c65965e35b2291f14584da64583072e15cf',
        'detail Card payment': '272860cc33bcdfb9d6d13547a0814ab53830285bfbbf8fdfb6f414bb59f6f773',
        'detail Electricity': '005d5ef6159d318825baac57fc1182870a3205d16e4bb32f77356b14aa48685d',
        'detail Rent': '37d4cf758e2759187054b5da204326d90b7a5dfa2a7bb296ec290b352094274b',
        'detail Video streaming': 'cdb40bcc1a41493a2f1d4fab37f90f507c797dc76bc1b7cfd57231f4ada3f89d',
        limits: '42b31e8f4cb643a65fcc1637f889b0b59739751abe82a5b8ea8d340c6214c13b',
        'billFor out': '729b067e5bac93ca6e7cda9cd9e86389dcee47997d972f6636ba82e9b6e6c654',
        'billFor cardMove': '5fc39c2d50041b8badcd281091398ed65b6e1e904b59e5037c68ea10ed5d402c',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-31, month start day 1': {
      bills: {
        'Card payment': 'matched 13, settled 0, skipped 0, open 13, overdue 1, stored 0, paid 17245900',
        Electricity: 'matched 12, settled 0, skipped 0, open 13, overdue 2, stored 0, paid 2658400',
        Rent: 'matched 14, settled 0, skipped 0, open 14, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 66578900,
        promised: 1720000,
        promisedItems: 3,
        leftToSpend: 64858900,
        monthlyLoad: 3774900,
        setAside: 0,
        overdue: 1720000,
      },
      limits: {
        Shopping: 93000,
        'Eating Out': 220900,
        typicalOfTheOthers: 1825550,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'no such row',
        unrelated: 'no bill',
      },
      digests: {
        state: '60fe644d8ff1159ed6e789ec49fc4167d627be9ffb0107d81b65443f690a766a',
        plan: '73bca9bdf9c0cf17c7515f973cb333183a02bfa672d539e5841bea8bb0a239b3',
        'panel promised': 'dfd38214529cfd8b61f1d052ca39bbcc63514b70ec89e502b2033c6c95803f36',
        'panel leftToSpend': 'cd7403722ff61ffbdb27e953575c9d87a5990a599bd4ec40d29700040a28e8c3',
        'panel monthlyLoad': '887b9d5e2ccabf85ed093ffd867476e6bc2762d7b3d86b225df88bfe7aaab125',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: '40452a86031e62f8f1a92fad2a7f95c90fe9585a4c6c8521679b4d73b4309b8f',
        'detail Card payment': 'dd43b4b311fb10717580a640691455c04e3c85ac25da0e0de05cf85e201fb410',
        'detail Electricity': '005d5ef6159d318825baac57fc1182870a3205d16e4bb32f77356b14aa48685d',
        'detail Rent': '9a06b80459c75f2d8f14d96b346cc8960c68964e0052bc08f31c60d8cb01caa2',
        'detail Video streaming': 'cdb40bcc1a41493a2f1d4fab37f90f507c797dc76bc1b7cfd57231f4ada3f89d',
        limits: '938a9d3578836010acace96ff735511595c4d19bf1d22a0c6d884b6219f75d1e',
        'billFor out': '729b067e5bac93ca6e7cda9cd9e86389dcee47997d972f6636ba82e9b6e6c654',
        'billFor cardMove': '5fc39c2d50041b8badcd281091398ed65b6e1e904b59e5037c68ea10ed5d402c',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-16, month start day 5': {
      bills: {
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 0, paid 17245900',
        Electricity: 'matched 12, settled 0, skipped 0, open 13, overdue 2, stored 0, paid 2658400',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 66578900,
        promised: 3920000,
        promisedItems: 4,
        leftToSpend: 62658900,
        monthlyLoad: 3774900,
        setAside: 0,
        overdue: 420000,
      },
      limits: {
        Shopping: 63900,
        'Eating Out': 190600,
        typicalOfTheOthers: 1804050,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'no such row',
        unrelated: 'no bill',
      },
      digests: {
        state: '4d780d7807be191a68b133add92f61741413d5ee2fb18ccc4f04584a5f02ae9e',
        plan: '6c8c0e989521896f79c566f57108ed8b654dee48e0b78b280355e2b5cf429851',
        'panel promised': '908393d25b5ad77a78ce7ebf933660ed9dbbe52cc2b0282d854818182812f79e',
        'panel leftToSpend': '6aa2b2783ca4caf7e4e787be426d53bde517137bc331e0bfe223cabbb3bd09cb',
        'panel monthlyLoad': '7b1db42072b832f4dc258c3d42709d0b90ac691eda7c712a8af75a9fdd9ea30e',
        'panel setAside': '9451b0a14d71596452785746003ed0ec60232ba6a9799683cbcf61e17b45d0b0',
        list: '25a009d2e2a0e1191380253b671c805229d96aeb5c2fba9b83a4d606f748976d',
        'detail Card payment': '272860cc33bcdfb9d6d13547a0814ab53830285bfbbf8fdfb6f414bb59f6f773',
        'detail Electricity': '005d5ef6159d318825baac57fc1182870a3205d16e4bb32f77356b14aa48685d',
        'detail Rent': '1538f54ec0388b9eb9e72a7f70a86721996334a2e5d87b724cb09c92ad822336',
        'detail Video streaming': 'cdb40bcc1a41493a2f1d4fab37f90f507c797dc76bc1b7cfd57231f4ada3f89d',
        limits: 'f0709ad53c1946666eaed8b77a4d957c4b571a329c46acf7fdc9d533d8dfc6d7',
        'billFor out': '729b067e5bac93ca6e7cda9cd9e86389dcee47997d972f6636ba82e9b6e6c654',
        'billFor cardMove': '5fc39c2d50041b8badcd281091398ed65b6e1e904b59e5037c68ea10ed5d402c',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
  },
  'D-02B with BD-75 rows and a skip': {
    'today 2026-08-16, month start day 1': {
      bills: {
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 13, paid 17245900',
        Electricity: 'matched 12, settled 0, skipped 0, open 13, overdue 2, stored 0, paid 2658400',
        Groceries: 'matched 0, settled 0, skipped 1, open 13, overdue 0, stored 1, paid 0',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 66578900,
        promised: 1720000,
        promisedItems: 3,
        leftToSpend: 64858900,
        monthlyLoad: 3834900,
        setAside: 0,
        overdue: 420000,
      },
      limits: {
        Shopping: 93000,
        'Eating Out': 220900,
        typicalOfTheOthers: 1825550,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'Card payment 2025-07-20 automatic',
        unrelated: 'no bill',
      },
      digests: {
        state: 'f52b3ab40304c3344a17b47ed155e8ff5a4a689f9c86b41d3b2ea843871bf71c',
        plan: '9837f9b6caa1b78e37eb74ec780471d79cc891bf9c5cb3fbd7812669e6928858',
        'panel promised': '1d7cc498e0d941b78d78cbaef44de34961fc05f18f7d7060890847ae91864691',
        'panel leftToSpend': '229baf7710264e5e60a757a55846e7d8fd9b791678b8f9d05080d0e849dfdcec',
        'panel monthlyLoad': 'dc5abbd7ae75c12c2ffcf657ed99a6d4e724a6c8712ae77fe547cbe246647815',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: '5e0e7c915b9ece63f586b903ffd8a63d611688a380edc81a51dc481ec03390af',
        'detail Card payment': '5ce7a5d68babf804494c590be6ae31f171c33040211bb7ddaff228e6bc5b1c31',
        'detail Electricity': '005d5ef6159d318825baac57fc1182870a3205d16e4bb32f77356b14aa48685d',
        'detail Groceries': 'a1dce5c93554fb92a9a66ce327c0c88c85543ccd566602b8fd452036dff949c6',
        'detail Rent': '37d4cf758e2759187054b5da204326d90b7a5dfa2a7bb296ec290b352094274b',
        'detail Video streaming': 'cdb40bcc1a41493a2f1d4fab37f90f507c797dc76bc1b7cfd57231f4ada3f89d',
        limits: '55ee2683a967bcf141f8b9de8cf73e317987e5fafd4de427bc770703fc7fb6b7',
        'billFor out': '729b067e5bac93ca6e7cda9cd9e86389dcee47997d972f6636ba82e9b6e6c654',
        'billFor cardMove': '5fc39c2d50041b8badcd281091398ed65b6e1e904b59e5037c68ea10ed5d402c',
        'billFor bd75Stored': '42d63ea7d23ef057ace144d6001118d98ccbef4365bbe992152dd5e3228795fb',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
  },
  'D-14 at 1,000 rows with seven bills': {
    'today 2026-08-16, month start day 1': {
      bills: {
        Broadband: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 13, paid 838600',
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 13, paid 13040700',
        Electricity: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 3147700',
        Groceries: 'matched 10, settled 0, skipped 0, open 13, overdue 4, stored 0, paid 580600',
        Insurance: 'matched 0, settled 0, skipped 0, open 1, overdue 2, stored 0, paid 0',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 14062673600,
        promised: 1930000,
        promisedItems: 8,
        leftToSpend: 14060743600,
        monthlyLoad: 3914800,
        setAside: 11000,
        overdue: 480000,
      },
      limits: {
        Transport: 81600,
        'Eating Out': 476100,
        'Food & Groceries': 459200,
        typicalOfTheOthers: 1393250,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'Broadband 2025-07-12 automatic',
        unrelated: 'no bill',
      },
      digests: {
        state: '98ee487ee609b1aed83628ce284ab6d77b2857d4acff5a147af68552c002c6c5',
        plan: '6eced3432b6e920b80bd034cad87d447eb39aa8ee3c8ee25594d2fdf68a496b2',
        'panel promised': '4c2510f463f1871ceea1bc1749c3bce7db840a38a437ac75225c1abab451ac4a',
        'panel leftToSpend': '84a901c29eff27e6d2891bed181fe4c874f607a70b793f838897388cb08baef1',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: 'd6524ca7f4e48debb0efcd43d3547f470ea69486cf0546b84e99a061ef6334de',
        'detail Broadband': '570476574c502a516fc827f5dccf18fc38d6048cf90b2d8d68625b6dd65ecf61',
        'detail Card payment': '87903f659505c13389dca5620bbd7db2e2e2cb444c27eae8a11d6467308e6f26',
        'detail Electricity': 'd0cffcb51f8416f5596a8e17d06cfa2d87ec999e8b90cefb1ab51c6d743762ff',
        'detail Groceries': 'a6a267cd2cf3000598d27b4fa246f7af6fa13985dad0ed7914080e9e039b1110',
        'detail Insurance': '6f3c29a338a0ae6e6b3dbf0bcda2bc061417ef8e4a66962dae0faeaf4e6cbbe1',
        'detail Rent': 'c4299fb051ccf4ddde0c12f5ce177ed58c85dfad5828b8ab5489fe1b39c62c41',
        'detail Video streaming': 'd13b007131a4622ca91d7cae2a4b14fa6aa3afad6c8b37c9d3724844866e8718',
        limits: 'ef1dee7ba2e07d983a9326fce9b46f8491e11a96dfcdcc1b47239bb27baf1901',
        'billFor out': '91d5d2e83b9cf92f190748d6a56511b1c74357d584fa01f0ee7bc6b223eae399',
        'billFor cardMove': 'd034b9f8aa155d49a3a0ffadfa859ec115d27ecb1ef2bbb54e804e4fe9ef0b0c',
        'billFor bd75Stored': 'f6f0e24be7df206839383791509a4c11cb2e283cf8c5acf2982757b4db4b2d1a',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-19, month start day 1': {
      bills: {
        Broadband: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 13, paid 838600',
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 13, paid 13040700',
        Electricity: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 3147700',
        Groceries: 'matched 10, settled 0, skipped 0, open 13, overdue 4, stored 0, paid 580600',
        Insurance: 'matched 0, settled 0, skipped 0, open 1, overdue 2, stored 0, paid 0',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 14062673600,
        promised: 1930000,
        promisedItems: 8,
        leftToSpend: 14060743600,
        monthlyLoad: 3914800,
        setAside: 11000,
        overdue: 480000,
      },
      limits: {
        Transport: 81600,
        'Eating Out': 476100,
        'Food & Groceries': 459200,
        typicalOfTheOthers: 1393250,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'Broadband 2025-07-12 automatic',
        unrelated: 'no bill',
      },
      digests: {
        state: '98ee487ee609b1aed83628ce284ab6d77b2857d4acff5a147af68552c002c6c5',
        plan: 'da2938b4c5497252e3028fcab19e0b5208f848ec8a4d2a9ad031b2986bd2a1fc',
        'panel promised': '4c2510f463f1871ceea1bc1749c3bce7db840a38a437ac75225c1abab451ac4a',
        'panel leftToSpend': '84a901c29eff27e6d2891bed181fe4c874f607a70b793f838897388cb08baef1',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: 'd6524ca7f4e48debb0efcd43d3547f470ea69486cf0546b84e99a061ef6334de',
        'detail Broadband': '570476574c502a516fc827f5dccf18fc38d6048cf90b2d8d68625b6dd65ecf61',
        'detail Card payment': '87903f659505c13389dca5620bbd7db2e2e2cb444c27eae8a11d6467308e6f26',
        'detail Electricity': 'd0cffcb51f8416f5596a8e17d06cfa2d87ec999e8b90cefb1ab51c6d743762ff',
        'detail Groceries': 'a6a267cd2cf3000598d27b4fa246f7af6fa13985dad0ed7914080e9e039b1110',
        'detail Insurance': '6f3c29a338a0ae6e6b3dbf0bcda2bc061417ef8e4a66962dae0faeaf4e6cbbe1',
        'detail Rent': 'c4299fb051ccf4ddde0c12f5ce177ed58c85dfad5828b8ab5489fe1b39c62c41',
        'detail Video streaming': 'd13b007131a4622ca91d7cae2a4b14fa6aa3afad6c8b37c9d3724844866e8718',
        limits: '3d5b92f0c2979562f82b663a4d798868743ad66321139f1a51d19de563fc2dc3',
        'billFor out': '91d5d2e83b9cf92f190748d6a56511b1c74357d584fa01f0ee7bc6b223eae399',
        'billFor cardMove': 'd034b9f8aa155d49a3a0ffadfa859ec115d27ecb1ef2bbb54e804e4fe9ef0b0c',
        'billFor bd75Stored': 'f6f0e24be7df206839383791509a4c11cb2e283cf8c5acf2982757b4db4b2d1a',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-20, month start day 1': {
      bills: {
        Broadband: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 13, paid 838600',
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 13, paid 13040700',
        Electricity: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 3147700',
        Groceries: 'matched 10, settled 0, skipped 0, open 13, overdue 4, stored 0, paid 580600',
        Insurance: 'matched 0, settled 0, skipped 0, open 1, overdue 2, stored 0, paid 0',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 14062673600,
        promised: 1930000,
        promisedItems: 8,
        leftToSpend: 14060743600,
        monthlyLoad: 3914800,
        setAside: 11000,
        overdue: 480000,
      },
      limits: {
        Transport: 81600,
        'Eating Out': 476100,
        'Food & Groceries': 459200,
        typicalOfTheOthers: 1393250,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'Broadband 2025-07-12 automatic',
        unrelated: 'no bill',
      },
      digests: {
        state: '98ee487ee609b1aed83628ce284ab6d77b2857d4acff5a147af68552c002c6c5',
        plan: '2827581967fb67c94bfdc5fc9ab2133c76a1e23d1d9f06c0ec30c7c2e5e53990',
        'panel promised': '4c2510f463f1871ceea1bc1749c3bce7db840a38a437ac75225c1abab451ac4a',
        'panel leftToSpend': '84a901c29eff27e6d2891bed181fe4c874f607a70b793f838897388cb08baef1',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: 'd6524ca7f4e48debb0efcd43d3547f470ea69486cf0546b84e99a061ef6334de',
        'detail Broadband': '570476574c502a516fc827f5dccf18fc38d6048cf90b2d8d68625b6dd65ecf61',
        'detail Card payment': '87903f659505c13389dca5620bbd7db2e2e2cb444c27eae8a11d6467308e6f26',
        'detail Electricity': 'd0cffcb51f8416f5596a8e17d06cfa2d87ec999e8b90cefb1ab51c6d743762ff',
        'detail Groceries': 'a6a267cd2cf3000598d27b4fa246f7af6fa13985dad0ed7914080e9e039b1110',
        'detail Insurance': '6f3c29a338a0ae6e6b3dbf0bcda2bc061417ef8e4a66962dae0faeaf4e6cbbe1',
        'detail Rent': 'c4299fb051ccf4ddde0c12f5ce177ed58c85dfad5828b8ab5489fe1b39c62c41',
        'detail Video streaming': 'd13b007131a4622ca91d7cae2a4b14fa6aa3afad6c8b37c9d3724844866e8718',
        limits: '622b6e5f3e1fa05a8da275df856dd222080b6a1916049bd0ddd148f8f8c614af',
        'billFor out': '91d5d2e83b9cf92f190748d6a56511b1c74357d584fa01f0ee7bc6b223eae399',
        'billFor cardMove': 'd034b9f8aa155d49a3a0ffadfa859ec115d27ecb1ef2bbb54e804e4fe9ef0b0c',
        'billFor bd75Stored': 'f6f0e24be7df206839383791509a4c11cb2e283cf8c5acf2982757b4db4b2d1a',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-31, month start day 1': {
      bills: {
        Broadband: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 13, paid 838600',
        'Card payment': 'matched 13, settled 0, skipped 0, open 13, overdue 1, stored 13, paid 13040700',
        Electricity: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 3147700',
        Groceries: 'matched 10, settled 0, skipped 0, open 13, overdue 4, stored 0, paid 580600',
        Insurance: 'matched 0, settled 0, skipped 0, open 1, overdue 2, stored 0, paid 0',
        Rent: 'matched 14, settled 0, skipped 0, open 14, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 14062673600,
        promised: 1930000,
        promisedItems: 8,
        leftToSpend: 14060743600,
        monthlyLoad: 3914800,
        setAside: 11000,
        overdue: 1780000,
      },
      limits: {
        Transport: 81600,
        'Eating Out': 476100,
        'Food & Groceries': 459200,
        typicalOfTheOthers: 1393250,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'Broadband 2025-07-12 automatic',
        unrelated: 'no bill',
      },
      digests: {
        state: '65d6ba1cf738f5a8120c7a15e2ac41b7b384552d8fda824f9c34d4ea11b6274b',
        plan: '246e5c07a1a6eb346e7b2eb9f61dc07e697530bc23af0e6d18bdaf8ac3ffbc45',
        'panel promised': '506f897a939efbd0964a0f351b6af6a42adfbd74c740762fb8c88f8a4a645fb6',
        'panel leftToSpend': 'c72e54828f446cb3d7a602942c00589092146112cbd3bbd002bff3a770814f29',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: 'c908d196d551b1cbacaf22b17372417da5e21ed0eff3e84edc051cd94cb81e63',
        'detail Broadband': '570476574c502a516fc827f5dccf18fc38d6048cf90b2d8d68625b6dd65ecf61',
        'detail Card payment': 'c4d2775f3b3f21170a1183eadedb3d5c91834a5f33fc1e01a9bae40bc8fe979c',
        'detail Electricity': 'd0cffcb51f8416f5596a8e17d06cfa2d87ec999e8b90cefb1ab51c6d743762ff',
        'detail Groceries': 'a6a267cd2cf3000598d27b4fa246f7af6fa13985dad0ed7914080e9e039b1110',
        'detail Insurance': '6f3c29a338a0ae6e6b3dbf0bcda2bc061417ef8e4a66962dae0faeaf4e6cbbe1',
        'detail Rent': '45fc44f49c0f51e8256957e594973daddd8e79a5eadb119a09d3dd7527b1b203',
        'detail Video streaming': 'd13b007131a4622ca91d7cae2a4b14fa6aa3afad6c8b37c9d3724844866e8718',
        limits: '31b718453a471d1148e34c194aaccd5cd99bae981f89a22b32739cf720754916',
        'billFor out': '91d5d2e83b9cf92f190748d6a56511b1c74357d584fa01f0ee7bc6b223eae399',
        'billFor cardMove': 'd034b9f8aa155d49a3a0ffadfa859ec115d27ecb1ef2bbb54e804e4fe9ef0b0c',
        'billFor bd75Stored': 'f6f0e24be7df206839383791509a4c11cb2e283cf8c5acf2982757b4db4b2d1a',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
    'today 2026-08-16, month start day 5': {
      bills: {
        Broadband: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 13, paid 838600',
        'Card payment': 'matched 13, settled 0, skipped 0, open 14, overdue 0, stored 13, paid 13040700',
        Electricity: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 3147700',
        Groceries: 'matched 10, settled 0, skipped 0, open 13, overdue 4, stored 0, paid 580600',
        Insurance: 'matched 0, settled 0, skipped 0, open 1, overdue 2, stored 0, paid 0',
        Rent: 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 30800000',
        'Video streaming': 'matched 14, settled 0, skipped 0, open 13, overdue 0, stored 0, paid 908600',
      },
      money: {
        available: 14062673600,
        promised: 4130000,
        promisedItems: 9,
        leftToSpend: 14058543600,
        monthlyLoad: 3914800,
        setAside: 11000,
        overdue: 480000,
      },
      limits: {
        Transport: 44000,
        'Eating Out': 367700,
        'Food & Groceries': 383600,
        typicalOfTheOthers: 1498000,
      },
      billFor: {
        out: 'Rent 2026-08-03 automatic',
        cardMove: 'Card payment 2026-07-20 automatic',
        bd75Stored: 'Broadband 2025-07-12 automatic',
        unrelated: 'no bill',
      },
      digests: {
        state: '98ee487ee609b1aed83628ce284ab6d77b2857d4acff5a147af68552c002c6c5',
        plan: '28d7e2bdd20bf522dbff868d1268c460ee4bebfd76c10ac283de92d790fcd1b0',
        'panel promised': 'c66ba8836583772549f63cc4e6ede572dda9fa6452d7ac2c648ddce4963e5af2',
        'panel leftToSpend': 'dc6f12d503a7d2d8675175a41e6df20c28dc8cafb437cbc51f04b98f8dc0c21a',
        'panel monthlyLoad': '841d4d359782b4ef2d3e4de1097c1423396c668478b95452542c9d4d232c63de',
        'panel setAside': 'f1c0fb498cdf02087606be8ad4dc977f024f574ee747b1e50bfbd38efcc85fd1',
        list: 'c3bc393ac1a07a3c2ae5e5715fe55023248ba02b85980070e1ef1727575ecf9b',
        'detail Broadband': '570476574c502a516fc827f5dccf18fc38d6048cf90b2d8d68625b6dd65ecf61',
        'detail Card payment': '87903f659505c13389dca5620bbd7db2e2e2cb444c27eae8a11d6467308e6f26',
        'detail Electricity': 'd0cffcb51f8416f5596a8e17d06cfa2d87ec999e8b90cefb1ab51c6d743762ff',
        'detail Groceries': 'a6a267cd2cf3000598d27b4fa246f7af6fa13985dad0ed7914080e9e039b1110',
        'detail Insurance': '6f3c29a338a0ae6e6b3dbf0bcda2bc061417ef8e4a66962dae0faeaf4e6cbbe1',
        'detail Rent': '9bfc97be707769acfe8819599cec476da93cfa2492c669da4d3ed05489a7af10',
        'detail Video streaming': 'd13b007131a4622ca91d7cae2a4b14fa6aa3afad6c8b37c9d3724844866e8718',
        limits: '9ca28a79edddf8be6f343d62b23e447446f9d829279f858cdd5a777c17cdb4a0',
        'billFor out': '91d5d2e83b9cf92f190748d6a56511b1c74357d584fa01f0ee7bc6b223eae399',
        'billFor cardMove': 'd034b9f8aa155d49a3a0ffadfa859ec115d27ecb1ef2bbb54e804e4fe9ef0b0c',
        'billFor bd75Stored': 'f6f0e24be7df206839383791509a4c11cb2e283cf8c5acf2982757b4db4b2d1a',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
  },
};
