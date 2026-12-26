/** @jest-environment node */
/// <reference types="node" />
/**
 * A correction's edit and delete keep its balance check in step (Phase 3 T10): EX-05, T-84, doc 04 §5, D-22.
 * Also wires BD-03's parent date rule into `edit`. Corrections are made through `balanceChecks.submit`.
 */
import { canonicalDump } from '../../data/dump';
import { balanceCheckRepository } from '../../data/repositories/balanceCheckRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../../data/startupChecks';
import { checkBalanceCheckLinks } from '../../domain/balanceCheck';
import type { AccountId, Transaction, TransactionId } from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { createServices, type AppServices } from '../createServices';
import type { BalanceCheckResult } from '../balanceCheckService';
import type { EditTransactionCommand } from '../transactionService';

const TODAY = '2026-08-16';
let second = 0;
const clock: Clock = {
  today: () => TODAY,
  nowTime: () => '12:00',
  // Every call moves one second on, so two writes never share a timestamp.
  nowTimestamp: () => `${TODAY}T12:${String(Math.floor(second / 60) % 60).padStart(2, '0')}:${String(second++ % 60).padStart(2, '0')}+05:30`,
};
function counterIds(): IdGenerator {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}
function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}
const rs = (rupees: number): Money => paise(rupees * 100);

let db: SqlDatabase;
let s: AppServices;
let cash: AccountId;
let bank: AccountId;
let card: AccountId;

beforeEach(async () => {
  second = 0;
  db = openNodeSqliteDatabase(':memory:');
  s = unwrap(await createServices({ db, clock, newId: counterIds() }));
  cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: rs(2150) }));
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rs(10000) }));
  card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: rs(3000), dueDay: 5 }));
});
afterEach(async () => {
  await db.close();
});

const balance = async (id: AccountId) => unwrap(await s.accounts.balance(id));
const version = () => metaRepository(db).canonicalVersion();
const diagnosticsRows = async () => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM diagnostics_log'))!.n;
const stored = (id: TransactionId) => transactionRepository(db).getById(id);
const checkOf = (checkId: string) => balanceCheckRepository(db).getById(checkId);

/** Every check links correctly and the startup checks pass (INV-01, EX-05). */
async function consistent() {
  const all = await balanceCheckRepository(db).listAll();
  const txById = new Map<string, Transaction>();
  for (const c of all) {
    if (c.resultingTransactionId !== null) {
      const t = await stored(c.resultingTransactionId);
      if (t !== null) txById.set(t.id, t);
    }
  }
  expect(checkBalanceCheckLinks(all, txById)).toEqual([]);
  expect((await runStartupChecks(db, { clock })).failures).toEqual([]); // flag-only failures too
}

/** A check with a gap, so it writes a correction. */
async function fix(account: AccountId, reported: Money): Promise<BalanceCheckResult & { createdTransactionId: TransactionId }> {
  const r = unwrap(await s.balanceChecks.submit(account, reported, await balance(account)));
  await consistent();
  return { ...r, createdTransactionId: r.createdTransactionId! };
}

async function edit(id: TransactionId, cmd: Omit<EditTransactionCommand, 'expectedUpdatedAt'>) {
  return s.transactions.edit(id, { ...cmd, expectedUpdatedAt: (await stored(id))!.updatedAt });
}

describe('editing a correction (EX-05, T-84)', () => {
  test('amount 250 -> 400 on a from-side correction: the difference follows in the same write', async () => {
    const r = await fix(cash, rs(1900));
    const before = await checkOf(r.checkId);
    const v = await version();

    unwrap(await edit(r.createdTransactionId, { amount: rs(400) }));

    expect(await checkOf(r.checkId)).toEqual({ ...before, difference: -40000 });
    expect(await version()).toBe(v + 1);
    expect(await balance(cash)).toBe(rs(1750));
    await consistent();
  });

  test('a superseded check still follows its correction: the link is not limited to the latest check', async () => {
    const first = await fix(cash, rs(1900));
    await fix(cash, rs(1800));
    const before = await checkOf(first.checkId);
    unwrap(await edit(first.createdTransactionId, { amount: rs(300) }));
    expect(await checkOf(first.checkId)).toEqual({ ...before, difference: -30000 });
    await consistent();
  });

  test('an owed-less correction keeps its positive sign', async () => {
    const r = await fix(card, rs(-2600));

    unwrap(await edit(r.createdTransactionId, { amount: rs(100) }));

    expect(await checkOf(r.checkId)).toMatchObject({ difference: 10000, outcome: 'corrected', resultingTransactionId: r.createdTransactionId });
    await consistent();
  });

  test('a note, date and time edit leaves the check unchanged', async () => {
    const r = await fix(cash, rs(1900));
    const before = await checkOf(r.checkId);

    unwrap(await edit(r.createdTransactionId, { note: 'Tea', date: '2026-08-15', time: '09:30' }));

    expect(await stored(r.createdTransactionId)).toMatchObject({ note: 'Tea', date: '2026-08-15', time: '09:30' });
    expect(await checkOf(r.checkId)).toEqual(before);
    await consistent();
  });

  test('an account change is refused as shape and writes nothing (MT-3)', async () => {
    const r = await fix(cash, rs(1900));
    const dump = await canonicalDump(db);

    expect(await edit(r.createdTransactionId, { amount: rs(400), fromAccountId: bank })).toMatchObject({ ok: false, error: { rule: 'shape' } });

    expect(await canonicalDump(db)).toBe(dump);
    await consistent();
  });

  test('Undo of the edit restores the old difference', async () => {
    const r = await fix(cash, rs(1900));
    const before = await checkOf(r.checkId);
    unwrap(await edit(r.createdTransactionId, { amount: rs(400) }));

    unwrap(await s.undo.apply());

    expect(await checkOf(r.checkId)).toEqual(before);
    expect(await stored(r.createdTransactionId)).toMatchObject({ amount: 25000 });
    expect(await balance(cash)).toBe(rs(1900));
    await consistent();
  });
});

describe('deleting a correction (doc 04 §5)', () => {
  const remove = async (id: TransactionId) => s.transactions.delete(id, false, (await stored(id))!.updatedAt);

  test('the check becomes ignored with no transaction, as a declared change', async () => {
    const r = await fix(cash, rs(1900));
    const before = await checkOf(r.checkId);
    const v = await version();

    unwrap(await remove(r.createdTransactionId));

    expect(await stored(r.createdTransactionId)).toBeNull();
    expect(await checkOf(r.checkId)).toEqual({ ...before, outcome: 'ignored', resultingTransactionId: null, undoneAt: null });
    expect(await version()).toBe(v + 1);
    expect(await diagnosticsRows()).toBe(0);
    expect(await balance(cash)).toBe(rs(2150));
    expect((await s.balanceChecks.lastChecks()).get(cash)).toMatchObject({ state: 'notFixed', canUndo: false });
    await consistent();
  });

  test('Undo of the delete brings back the correction and the check names it again', async () => {
    const r = await fix(cash, rs(1900));
    const before = await checkOf(r.checkId);
    const correction = await stored(r.createdTransactionId);
    unwrap(await remove(r.createdTransactionId));

    unwrap(await s.undo.apply());

    expect(await stored(r.createdTransactionId)).toEqual(correction);
    expect(await checkOf(r.checkId)).toEqual(before);
    expect(await diagnosticsRows()).toBe(0);
    expect(await balance(cash)).toBe(rs(1900));
    await consistent();
  });
});

describe('moving a purchase that has money back (BD-03)', () => {
  test('a parent dated after its back is parent_after_back; the back’s own day passes', async () => {
    const category = (await s.categories.list({ kind: 'out' }))[0]!.id;
    const parent = unwrap(await s.transactions.record({ chip: 'Spent', amount: rs(300), date: '2026-08-10', accountId: bank, categoryId: category }));
    unwrap(await s.transactions.recordMoneyBack(parent, rs(100), '2026-08-12', bank));
    const dump = await canonicalDump(db);

    expect(await edit(parent, { date: '2026-08-13' })).toMatchObject({ ok: false, error: { rule: 'parent_after_back' } });

    expect(await canonicalDump(db)).toBe(dump);
    expect(await diagnosticsRows()).toBe(0);
    await consistent();

    unwrap(await edit(parent, { date: '2026-08-12' }));
    await consistent();
  });
});
