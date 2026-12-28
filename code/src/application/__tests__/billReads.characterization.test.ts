/** @jest-environment node */
/**
 * Bill-state reads, characterization (Phase 5 Task 28b, T1; docs/build/tasks/P5-T28b-design.md). The literals were
 * computed by the unbounded reads, before any production change. Bounded reads must give the same results, so a
 * literal changes only when the app's results change on purpose.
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
        state: 'd43884cd69c8ef3e7674242fd968cda9bc0706dab970f3ef1a4ea0b4f32f00d7',
        plan: '9617f55d5d9460ea7d247f1c4aad2fb189044e4ed6205a43331ac68689e622a7',
        'panel promised': '0be3a3358df7014918377bdcf8b0e1d92082943d8b08569fc3af51f3908ced9e',
        'panel leftToSpend': '85c9b38abb2e704fbafd2ffc78112062c8d808dcac278e84c2da428371beb6f0',
        'panel monthlyLoad': '2afb6429bf680bfffe61ed57d5bc5c9661af753a63d2b5a2e0a3437a9e6cf6af',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: 'dc5db5e5257f3cf19873de1b89db95438fea1a97436d1a69cc85ac73a003325f',
        'detail Card payment': '61d6d2b3e4f8d8d4538b5563fc842950470c1f5b829c1c9b1d61113b7f4cb88d',
        'detail Electricity': 'd9015eeb4ace028673771fd970157c741a622029da13746079e4df74b7c19968',
        'detail Rent': '2477e90354e4b9ef0950de566bf8407db799b68e6206f4332e2b8f9289f5f41c',
        'detail Video streaming': '1dc582e82e7ea37d51ce4809b4792d79b253a93653f6ad293e225496d28f43e1',
        limits: 'f40fd0158587a6b3514c0566b13d5d327cc0ce2d1a0e393588cd10a76a00603d',
        'billFor out': 'a8091d2f98705ab69d7f1f70dc84380d1e111f8a49bd5d281f47e37932f644ba',
        'billFor cardMove': 'c27bdf8cf827914ba5ca6fedb8f49a1a3bebcc495e6022f84fc473dc7a4c1e84',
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
        state: 'd43884cd69c8ef3e7674242fd968cda9bc0706dab970f3ef1a4ea0b4f32f00d7',
        plan: '77b379dedab7cfa70fbd3e946b4c41d3b045cb0f272aa33f09bef02d7e56a119',
        'panel promised': '0be3a3358df7014918377bdcf8b0e1d92082943d8b08569fc3af51f3908ced9e',
        'panel leftToSpend': '85c9b38abb2e704fbafd2ffc78112062c8d808dcac278e84c2da428371beb6f0',
        'panel monthlyLoad': '2afb6429bf680bfffe61ed57d5bc5c9661af753a63d2b5a2e0a3437a9e6cf6af',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: 'dc5db5e5257f3cf19873de1b89db95438fea1a97436d1a69cc85ac73a003325f',
        'detail Card payment': '61d6d2b3e4f8d8d4538b5563fc842950470c1f5b829c1c9b1d61113b7f4cb88d',
        'detail Electricity': 'd9015eeb4ace028673771fd970157c741a622029da13746079e4df74b7c19968',
        'detail Rent': '2477e90354e4b9ef0950de566bf8407db799b68e6206f4332e2b8f9289f5f41c',
        'detail Video streaming': '1dc582e82e7ea37d51ce4809b4792d79b253a93653f6ad293e225496d28f43e1',
        limits: 'a58492c6ddb40b8d27f0226ab2d2d30787d4f51f293b2c4ec782b55cab8df511',
        'billFor out': 'a8091d2f98705ab69d7f1f70dc84380d1e111f8a49bd5d281f47e37932f644ba',
        'billFor cardMove': 'c27bdf8cf827914ba5ca6fedb8f49a1a3bebcc495e6022f84fc473dc7a4c1e84',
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
        state: 'd43884cd69c8ef3e7674242fd968cda9bc0706dab970f3ef1a4ea0b4f32f00d7',
        plan: '9af5d4aa71190cffc613e6c74575b733afc8a01317c0a2791c88e8ab2371deaf',
        'panel promised': '0be3a3358df7014918377bdcf8b0e1d92082943d8b08569fc3af51f3908ced9e',
        'panel leftToSpend': '85c9b38abb2e704fbafd2ffc78112062c8d808dcac278e84c2da428371beb6f0',
        'panel monthlyLoad': '2afb6429bf680bfffe61ed57d5bc5c9661af753a63d2b5a2e0a3437a9e6cf6af',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: 'dc5db5e5257f3cf19873de1b89db95438fea1a97436d1a69cc85ac73a003325f',
        'detail Card payment': '61d6d2b3e4f8d8d4538b5563fc842950470c1f5b829c1c9b1d61113b7f4cb88d',
        'detail Electricity': 'd9015eeb4ace028673771fd970157c741a622029da13746079e4df74b7c19968',
        'detail Rent': '2477e90354e4b9ef0950de566bf8407db799b68e6206f4332e2b8f9289f5f41c',
        'detail Video streaming': '1dc582e82e7ea37d51ce4809b4792d79b253a93653f6ad293e225496d28f43e1',
        limits: 'b12572cd33c40eb94b1adfeb558f86183e7bcc9989410900139805f0351f900f',
        'billFor out': 'a8091d2f98705ab69d7f1f70dc84380d1e111f8a49bd5d281f47e37932f644ba',
        'billFor cardMove': 'c27bdf8cf827914ba5ca6fedb8f49a1a3bebcc495e6022f84fc473dc7a4c1e84',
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
        state: 'dd43cd1ef5a6c81e9e52fcf9b4e43d732f3ad06ac35690a2681eeb20e7e7ef19',
        plan: '3003d3c37ec2a8e6e35dab969810cfadede907ce61047e4eec720ae3411c79d6',
        'panel promised': '48949910a5186241cacb4dd7efdbbee5da620bb1873f8f07d3ca5e3a6ceda778',
        'panel leftToSpend': 'cdce8419a70a41db329137eaed7ce4584b9cd10fc59e2a9da8608204ce660b0b',
        'panel monthlyLoad': '2afb6429bf680bfffe61ed57d5bc5c9661af753a63d2b5a2e0a3437a9e6cf6af',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: '036b71fc08134e9402803e54552fdc6c69f94b46c5312c3edce4ed38d98be7ba',
        'detail Card payment': '816f1435060afe9403f33fe25ae5c67bce71fd3807a319cfddf8451b9dbc6e4a',
        'detail Electricity': 'd9015eeb4ace028673771fd970157c741a622029da13746079e4df74b7c19968',
        'detail Rent': 'd5aebe3b506b24148beb70ed865000ab02c8a817b49271be20e45359037e53ae',
        'detail Video streaming': '1dc582e82e7ea37d51ce4809b4792d79b253a93653f6ad293e225496d28f43e1',
        limits: '5280392796ed6e2f0f26932fe394ef481347f2b1c8d8c0ed6f196650cca63fca',
        'billFor out': 'a8091d2f98705ab69d7f1f70dc84380d1e111f8a49bd5d281f47e37932f644ba',
        'billFor cardMove': 'c27bdf8cf827914ba5ca6fedb8f49a1a3bebcc495e6022f84fc473dc7a4c1e84',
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
        state: 'd43884cd69c8ef3e7674242fd968cda9bc0706dab970f3ef1a4ea0b4f32f00d7',
        plan: 'ae5b1482401cad8b4347ea8514039701d38708fd44193f7b1bc2f4bf08d5d388',
        'panel promised': 'a62a95fcdbf348bf750e01d44a611494bf3950d38e92042285bd984fc5903eb6',
        'panel leftToSpend': 'ac190084934e9ced26de2d05c050a329be270dc27d9eb4f10916dbfcca29fadf',
        'panel monthlyLoad': '554fb3e0409c063a1f39ba3c0ec995f688a6b981820231c37e60be46485e85ad',
        'panel setAside': '9451b0a14d71596452785746003ed0ec60232ba6a9799683cbcf61e17b45d0b0',
        list: 'dd263760ed753613bc2de6ec464e7582f0e53eed34f3be8f15b5bdbf05e66936',
        'detail Card payment': '61d6d2b3e4f8d8d4538b5563fc842950470c1f5b829c1c9b1d61113b7f4cb88d',
        'detail Electricity': 'd9015eeb4ace028673771fd970157c741a622029da13746079e4df74b7c19968',
        'detail Rent': 'd2eb8dff64f9fc6ff2b974ce64e46e515536f61f1ea4433ddd45d79155e2fd35',
        'detail Video streaming': '1dc582e82e7ea37d51ce4809b4792d79b253a93653f6ad293e225496d28f43e1',
        limits: '9b22211e0c491339342ff39654a3ff1bcb1ec227ac27ffe425ec4d495367f8b8',
        'billFor out': 'a8091d2f98705ab69d7f1f70dc84380d1e111f8a49bd5d281f47e37932f644ba',
        'billFor cardMove': 'c27bdf8cf827914ba5ca6fedb8f49a1a3bebcc495e6022f84fc473dc7a4c1e84',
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
        state: '2f529abb2e8c8876c2bef346c2b79a16337533d36f718bc3dd2816dbc3bd2f13',
        plan: 'dcf9d2a50fb90311bcde105fd8ea6ee98d330545ddfc538c30f81b428777b30a',
        'panel promised': '0be3a3358df7014918377bdcf8b0e1d92082943d8b08569fc3af51f3908ced9e',
        'panel leftToSpend': '85c9b38abb2e704fbafd2ffc78112062c8d808dcac278e84c2da428371beb6f0',
        'panel monthlyLoad': 'ce7ecce47e5dc401b014aa8093678aa9fecddf5eeed4972bed25d9ff19db9b5d',
        'panel setAside': '4d751f374d620b466c423115b5832dd44cd7dc93d7b32741ec81ba05388e1778',
        list: 'c3280bc5036d2df95c35342cfd98e6e17e0fb69c94b9d92621dd042d3165403e',
        'detail Card payment': 'cde3a48afb7cc849b27ac31aabd9a3fc6fa8ff1aa749e5fc7a619aa60c953644',
        'detail Electricity': 'd9015eeb4ace028673771fd970157c741a622029da13746079e4df74b7c19968',
        'detail Groceries': 'b7cc5d2353eac302c4a974b8161cc0d9a6509c28e9bc65b7dbaf61a9911a5565',
        'detail Rent': '2477e90354e4b9ef0950de566bf8407db799b68e6206f4332e2b8f9289f5f41c',
        'detail Video streaming': '1dc582e82e7ea37d51ce4809b4792d79b253a93653f6ad293e225496d28f43e1',
        limits: 'f40fd0158587a6b3514c0566b13d5d327cc0ce2d1a0e393588cd10a76a00603d',
        'billFor out': 'a8091d2f98705ab69d7f1f70dc84380d1e111f8a49bd5d281f47e37932f644ba',
        'billFor cardMove': 'c27bdf8cf827914ba5ca6fedb8f49a1a3bebcc495e6022f84fc473dc7a4c1e84',
        'billFor bd75Stored': '06e2d03b7735697e6372f691d1470e7c534d0b9adf53db1e88a3b29baa597af8',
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
        state: '577792b065819c83c255078d891399e5fdbdf72ea248a32be4a26d95162eef8a',
        plan: '9104f8d9f229d0f3da2d8971aa83e8f7c9d268a1a13cedeb9d69fb03c35d1cf0',
        'panel promised': '4c2510f463f1871ceea1bc1749c3bce7db840a38a437ac75225c1abab451ac4a',
        'panel leftToSpend': '84a901c29eff27e6d2891bed181fe4c874f607a70b793f838897388cb08baef1',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: '45160f987877e6cce384a1f2d00780c26110cde271627e29294870af7ab01d2b',
        'detail Broadband': '00d0deb41ea6d7c0e2ebcc6b2324163c285a2aeec3cd4f71f6a6106b2618b3cf',
        'detail Card payment': 'bd62a8baf2aab4f7290fc89d1443fc87f5a55e1d896c0875e680d4dc66f19c6b',
        'detail Electricity': '5124d4e4e4deece672d2f571b74113c0e248569f2555a8906a76f99c12aec1a2',
        'detail Groceries': 'e33b833592cbdca99308d021cdbc9476fb03fda64c946d1fcec05dcc8b50579c',
        'detail Insurance': 'b3c24c0506736821a6f788efba059ba281dc3a48895300b034fce827b7fcdbc0',
        'detail Rent': '224c5d4a000020ae5c503ac09dc0026ca3bb0c9684573fb8678d36102e259361',
        'detail Video streaming': '1cb32e8d5ffe71fb9c2eb6cc27b4a5e27ac20ce58bb2fc42915e17dcd5e009c0',
        limits: 'b2f5fec2e394da6f8994bdb36c423b6923cecc169cb48b39876c85737b376818',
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
        state: '577792b065819c83c255078d891399e5fdbdf72ea248a32be4a26d95162eef8a',
        plan: 'cece727d3c2b2c2e00c6f1f8324743476a153467bc7e0c534284bd04c931ad36',
        'panel promised': '4c2510f463f1871ceea1bc1749c3bce7db840a38a437ac75225c1abab451ac4a',
        'panel leftToSpend': '84a901c29eff27e6d2891bed181fe4c874f607a70b793f838897388cb08baef1',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: '45160f987877e6cce384a1f2d00780c26110cde271627e29294870af7ab01d2b',
        'detail Broadband': '00d0deb41ea6d7c0e2ebcc6b2324163c285a2aeec3cd4f71f6a6106b2618b3cf',
        'detail Card payment': 'bd62a8baf2aab4f7290fc89d1443fc87f5a55e1d896c0875e680d4dc66f19c6b',
        'detail Electricity': '5124d4e4e4deece672d2f571b74113c0e248569f2555a8906a76f99c12aec1a2',
        'detail Groceries': 'e33b833592cbdca99308d021cdbc9476fb03fda64c946d1fcec05dcc8b50579c',
        'detail Insurance': 'b3c24c0506736821a6f788efba059ba281dc3a48895300b034fce827b7fcdbc0',
        'detail Rent': '224c5d4a000020ae5c503ac09dc0026ca3bb0c9684573fb8678d36102e259361',
        'detail Video streaming': '1cb32e8d5ffe71fb9c2eb6cc27b4a5e27ac20ce58bb2fc42915e17dcd5e009c0',
        limits: 'f7a3d03e7f5162d6eb433e6a160c93d07311f21d2ecfa467f98a4134cf5dda05',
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
        state: '577792b065819c83c255078d891399e5fdbdf72ea248a32be4a26d95162eef8a',
        plan: 'c78cd00c12e203d2fa6aeb1b11132c042eb1503aa9706f7955c458fe87e55a18',
        'panel promised': '4c2510f463f1871ceea1bc1749c3bce7db840a38a437ac75225c1abab451ac4a',
        'panel leftToSpend': '84a901c29eff27e6d2891bed181fe4c874f607a70b793f838897388cb08baef1',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: '45160f987877e6cce384a1f2d00780c26110cde271627e29294870af7ab01d2b',
        'detail Broadband': '00d0deb41ea6d7c0e2ebcc6b2324163c285a2aeec3cd4f71f6a6106b2618b3cf',
        'detail Card payment': 'bd62a8baf2aab4f7290fc89d1443fc87f5a55e1d896c0875e680d4dc66f19c6b',
        'detail Electricity': '5124d4e4e4deece672d2f571b74113c0e248569f2555a8906a76f99c12aec1a2',
        'detail Groceries': 'e33b833592cbdca99308d021cdbc9476fb03fda64c946d1fcec05dcc8b50579c',
        'detail Insurance': 'b3c24c0506736821a6f788efba059ba281dc3a48895300b034fce827b7fcdbc0',
        'detail Rent': '224c5d4a000020ae5c503ac09dc0026ca3bb0c9684573fb8678d36102e259361',
        'detail Video streaming': '1cb32e8d5ffe71fb9c2eb6cc27b4a5e27ac20ce58bb2fc42915e17dcd5e009c0',
        limits: 'ffe59819f742bc7977acc7471c9a7d4a91d44e9aa11763cfb9f39680cb1b2bc3',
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
        state: 'c491e878c67f6331756ab9a78910cfa39d4e584cddd9068d6ad72f0bf9736e9f',
        plan: '2fb898000f8b8ad453dcd3236b8992e26414c3951b28f60c4bd32cc4a76e12f0',
        'panel promised': '506f897a939efbd0964a0f351b6af6a42adfbd74c740762fb8c88f8a4a645fb6',
        'panel leftToSpend': 'c72e54828f446cb3d7a602942c00589092146112cbd3bbd002bff3a770814f29',
        'panel monthlyLoad': '272ed3a83b5d6fde4008705476db668ebd164d9b2b34f471c003a034156fd346',
        'panel setAside': '1518fe58d28c4ec9be923664e6615e90a89c3e75a92318a586f22e8fbdf0a163',
        list: '7799ccac8bf2ad78ebc532b0d33f1386cc5798fcd1b68e19067eb438c89949ca',
        'detail Broadband': '00d0deb41ea6d7c0e2ebcc6b2324163c285a2aeec3cd4f71f6a6106b2618b3cf',
        'detail Card payment': '8e4b89668e695f23a688470106f076a6d828a91fb729bde6c769daecc30e089a',
        'detail Electricity': '5124d4e4e4deece672d2f571b74113c0e248569f2555a8906a76f99c12aec1a2',
        'detail Groceries': 'e33b833592cbdca99308d021cdbc9476fb03fda64c946d1fcec05dcc8b50579c',
        'detail Insurance': 'b3c24c0506736821a6f788efba059ba281dc3a48895300b034fce827b7fcdbc0',
        'detail Rent': '0665415965145e6a1b2084cb12838411347794e3f83b8a265c89fe02c5e841ce',
        'detail Video streaming': '1cb32e8d5ffe71fb9c2eb6cc27b4a5e27ac20ce58bb2fc42915e17dcd5e009c0',
        limits: '8dbc7f896fa757736c65d012925deef155ea3c8f7225f284cb29c7d93087016f',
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
        state: '577792b065819c83c255078d891399e5fdbdf72ea248a32be4a26d95162eef8a',
        plan: '7364a834e8795cc399a79b9f41c5c03d73a23eb00242b947779f0235de0ed045',
        'panel promised': 'c66ba8836583772549f63cc4e6ede572dda9fa6452d7ac2c648ddce4963e5af2',
        'panel leftToSpend': 'dc6f12d503a7d2d8675175a41e6df20c28dc8cafb437cbc51f04b98f8dc0c21a',
        'panel monthlyLoad': '841d4d359782b4ef2d3e4de1097c1423396c668478b95452542c9d4d232c63de',
        'panel setAside': 'f1c0fb498cdf02087606be8ad4dc977f024f574ee747b1e50bfbd38efcc85fd1',
        list: 'a4a47fb6cf74e78920635a4b3503a99e2f5728c6f90fe10356e8dfda2f28252b',
        'detail Broadband': '00d0deb41ea6d7c0e2ebcc6b2324163c285a2aeec3cd4f71f6a6106b2618b3cf',
        'detail Card payment': 'bd62a8baf2aab4f7290fc89d1443fc87f5a55e1d896c0875e680d4dc66f19c6b',
        'detail Electricity': '5124d4e4e4deece672d2f571b74113c0e248569f2555a8906a76f99c12aec1a2',
        'detail Groceries': 'e33b833592cbdca99308d021cdbc9476fb03fda64c946d1fcec05dcc8b50579c',
        'detail Insurance': 'b3c24c0506736821a6f788efba059ba281dc3a48895300b034fce827b7fcdbc0',
        'detail Rent': '86c37750b226779f3682ffd9c359ef0f05f91b79273d1538ef89315f0478fe88',
        'detail Video streaming': '1cb32e8d5ffe71fb9c2eb6cc27b4a5e27ac20ce58bb2fc42915e17dcd5e009c0',
        limits: 'e4729fb7c469e855d3f0ee0a89469701027b5ced5e6883713b6f0a8a26a67dc5',
        'billFor out': '91d5d2e83b9cf92f190748d6a56511b1c74357d584fa01f0ee7bc6b223eae399',
        'billFor cardMove': 'd034b9f8aa155d49a3a0ffadfa859ec115d27ecb1ef2bbb54e804e4fe9ef0b0c',
        'billFor bd75Stored': 'f6f0e24be7df206839383791509a4c11cb2e283cf8c5acf2982757b4db4b2d1a',
        'billFor unrelated': '74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b',
      },
    },
  },
};
