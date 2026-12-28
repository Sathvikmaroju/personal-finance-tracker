/** @jest-environment node */
/// <reference types="node" />
/**
 * BalanceCheckService (Phase 3 T07): engineering doc 22 T-60 to T-63 and T-66 to T-68; doc 04 §10, INV-16, D-18a,
 * BD-58 (both undo paths), BD-59 (a match is stored as an `ignored` row with no transaction).
 */
import { canonicalDump } from '../../data/dump';
import { balanceCheckRepository } from '../../data/repositories/balanceCheckRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../../data/startupChecks';
import { checkBalanceCheckLinks } from '../../domain/balanceCheck';
import { SYSTEM_IDS, type AccountId, type Transaction } from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { createServices, type AppServices } from '../createServices';

let today = '2026-08-16';
let second = 0;
const clock: Clock = {
  today: () => today,
  nowTime: () => '12:00',
  // Every call moves one second on, so two writes never share a timestamp unless a test wants them to.
  nowTimestamp: () => `${today}T12:${String(Math.floor(second / 60) % 60).padStart(2, '0')}:${String(second++ % 60).padStart(2, '0')}+05:30`,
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
  today = '2026-08-16';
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
const checks = () => balanceCheckRepository(db).listAll();
const summary = () => s.transactionQuery.summary({ period: 'all' });

/** Every check links correctly and the startup checks pass (INV-01, EX-05). */
async function consistent() {
  const all = await checks();
  const txById = new Map<string, Transaction>();
  for (const c of all) {
    if (c.resultingTransactionId !== null) {
      const t = await transactionRepository(db).getById(c.resultingTransactionId);
      if (t !== null) txById.set(t.id, t);
    }
  }
  expect(checkBalanceCheckLinks(all, txById)).toEqual([]);
  expect((await runStartupChecks(db, { clock })).ok).toBe(true);
}

async function submit(account: AccountId, reported: Money) {
  return s.balanceChecks.submit(account, reported, await balance(account));
}

describe('submit: direction comes from the account class (INV-16, doc 22 Group D)', () => {
  test('T-60: Cash shows 2,150, counted 1,900 -> 250 of missed spending on the from side', async () => {
    const r = unwrap(await submit(cash, rs(1900)));
    expect(r).toMatchObject({ difference: -25000, direction: 'missedSpending' });
    const t = unwrap(await s.transactions.get(r.createdTransactionId!));
    expect(t).toMatchObject({ kind: 'correction', categoryId: SYSTEM_IDS.notRecorded, fromAccountId: cash, toAccountId: null, amount: 25000, note: null, date: today, time: '12:00' });
    expect(await balanceCheckRepository(db).getById(r.checkId)).toMatchObject({ accountId: cash, userReported: 190000, appBalance: 215000, difference: -25000, outcome: 'corrected', resultingTransactionId: t.id, undoneAt: null });
    expect(await balance(cash)).toBe(rs(1900));
    expect((await summary()).spent).toBe(25000);
    await consistent();
  });

  test('T-61: Bank shows 10,000, actual 10,300 -> 300 of missed income on the to side', async () => {
    const r = unwrap(await submit(bank, rs(10300)));
    expect(r).toMatchObject({ difference: 30000, direction: 'missedIncome' });
    expect(unwrap(await s.transactions.get(r.createdTransactionId!))).toMatchObject({ toAccountId: bank, fromAccountId: null, amount: 30000 });
    expect(await balance(bank)).toBe(rs(10300));
    expect((await summary()).received).toBe(30000);
    await consistent();
  });

  test('T-62: card owes 3,000, statement says 3,400 -> 400 of missed spending', async () => {
    const r = unwrap(await submit(card, rs(-3400)));
    expect(r).toMatchObject({ difference: -40000, direction: 'missedSpending' });
    expect(unwrap(await s.transactions.get(r.createdTransactionId!))).toMatchObject({ fromAccountId: card, amount: 40000 });
    expect(await balance(card)).toBe(rs(-3400));
    expect((await summary()).spent).toBe(40000);
    await consistent();
  });

  test('T-63: card owes 3,000, statement says 2,600 -> owes less; counted in neither Spent nor Received (D-18a)', async () => {
    const r = unwrap(await submit(card, rs(-2600)));
    expect(r).toMatchObject({ difference: 40000, direction: 'owedLess' });
    expect(unwrap(await s.transactions.get(r.createdTransactionId!))).toMatchObject({ toAccountId: card, amount: 40000 });
    expect(await balance(card)).toBe(rs(-2600));
    expect(await summary()).toMatchObject({ spent: 0, received: 0 });
    await consistent();
  });

  test('a match stores one ignored check with no transaction and offers no undo (BD-59, prototype 3005)', async () => {
    unwrap(await s.transactions.record({ chip: 'Spent', amount: rs(10), date: today, accountId: bank, categoryId: (await s.categories.list())[0]!.id }));
    expect(s.undo.current()).toEqual({ label: 'record' }); // an earlier undo that a match must leave alone
    const before = (await transactionRepository(db).listTouching([cash])).length;
    const r = unwrap(await submit(cash, rs(2150)));
    expect(r).toMatchObject({ difference: 0, direction: 'matched', createdTransactionId: null });
    expect((await transactionRepository(db).listTouching([cash])).length).toBe(before);
    const stored = await balanceCheckRepository(db).latestForAccount(cash);
    expect(stored).toMatchObject({ outcome: 'ignored', resultingTransactionId: null, difference: 0 });
    expect((await s.balanceChecks.lastChecks()).get(cash)).toMatchObject({ state: 'matched', canUndo: false });
    expect(s.undo.current()).toEqual({ label: 'record' });
    await consistent();
  });

  test('a stale app figure is stale_write: nothing written, no diagnostics row (PL-4)', async () => {
    const seen = await balance(cash);
    unwrap(await s.transactions.record({ chip: 'Spent', amount: rs(50), date: today, accountId: cash, categoryId: (await s.categories.list())[0]!.id }));
    const dump = await canonicalDump(db);
    expect(await s.balanceChecks.submit(cash, rs(1000), seen)).toMatchObject({ ok: false, error: { rule: 'stale_write' } });
    expect(await canonicalDump(db)).toBe(dump);
    expect(await diagnosticsRows()).toBe(0);
  });

  test('Outside is system_account; an archived account is account_archived', async () => {
    expect(await s.balanceChecks.submit(SYSTEM_IDS.outside, rs(0), rs(0))).toMatchObject({ ok: false, error: { rule: 'system_account' } });
    const empty = unwrap(await s.accounts.create({ name: 'Old', subtype: 'cash', openingBalance: rs(0) }));
    unwrap(await s.accounts.archive(empty));
    expect(await s.balanceChecks.submit(empty, rs(0), rs(0))).toMatchObject({ ok: false, error: { rule: 'account_archived' } });
    expect(await s.balanceChecks.prepare(empty)).toMatchObject({ ok: false, error: { rule: 'account_archived' } });
    expect(await s.balanceChecks.prepare('nope')).toMatchObject({ ok: false, error: { rule: 'not_found' } });
  });
});

describe('both undo paths restore the same state (T-66, BD-58)', () => {
  async function expectUndone(checkId: string, correctionId: string) {
    expect(await transactionRepository(db).getById(correctionId)).toBeNull();
    const c = await balanceCheckRepository(db).getById(checkId);
    expect(c).toMatchObject({ outcome: 'ignored', resultingTransactionId: null });
    expect(c!.undoneAt).not.toBeNull();
    expect(await balance(cash)).toBe(rs(2150));
    expect((await s.balanceChecks.lastChecks()).get(cash)).toMatchObject({ state: 'notFixed', canUndo: false });
    await consistent();
  }

  test('the toast Undo (undo slot)', async () => {
    const r = unwrap(await submit(cash, rs(1900)));
    expect(s.undo.current()).toEqual({ label: 'balanceCheck' });
    unwrap(await s.undo.apply());
    await expectUndone(r.checkId, r.createdTransactionId!);
  });

  test('"Undo this fix" the next day, after other writes', async () => {
    const r = unwrap(await submit(cash, rs(1900)));
    today = '2026-08-17';
    unwrap(await s.transactions.record({ chip: 'Spent', amount: rs(10), date: today, accountId: bank, categoryId: (await s.categories.list())[0]!.id }));
    expect((await s.balanceChecks.lastChecks()).get(cash)).toMatchObject({ state: 'fixed', canUndo: true });
    unwrap(await s.balanceChecks.undo(r.checkId));
    await expectUndone(r.checkId, r.createdTransactionId!);
  });

  test('an undo action whose version moved is stale_write', async () => {
    const r = unwrap(await submit(cash, rs(1900)));
    const v = await version();
    unwrap(await s.transactions.record({ chip: 'Spent', amount: rs(10), date: today, accountId: bank, categoryId: (await s.categories.list())[0]!.id }));
    const dump = await canonicalDump(db);
    expect(await s.balanceChecks.undo(r.checkId, { expectedVersion: v })).toMatchObject({ ok: false, error: { rule: 'stale_write' } });
    expect(await canonicalDump(db)).toBe(dump);
  });

  test('the toast Undo after another write is stale_write through the undo slot, and changes nothing (Review Focus 2)', async () => {
    await submit(cash, rs(1900));
    unwrap(await submit(bank, rs(10000))); // a match: a write that registers no undo, so the fix stays in the slot
    expect(s.undo.current()).toEqual({ label: 'balanceCheck' });
    const dump = await canonicalDump(db);
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'stale_write' } });
    expect(await canonicalDump(db)).toBe(dump);
  });

  test('a fix on an account archived since is account_archived, and the account keeps its zero balance (EX-01, BD-48)', async () => {
    const r = unwrap(await submit(cash, rs(0)));
    unwrap(await s.accounts.archive(cash));
    const dump = await canonicalDump(db);
    expect(await s.balanceChecks.undo(r.checkId)).toMatchObject({ ok: false, error: { rule: 'account_archived' } });
    expect(await s.undo.apply()).toMatchObject({ ok: false });
    expect(await canonicalDump(db)).toBe(dump);
    expect(await balance(cash)).toBe(rs(0));
  });

  test('a newer check supersedes the fix even for the toast Undo: check_superseded comes before stale_write', async () => {
    await submit(cash, rs(1900));
    unwrap(await submit(cash, rs(1900))); // a match on the same account: newer, registers nothing
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'check_superseded' } });
  });

  test('a newer check on the account supersedes the fix: check_superseded', async () => {
    const first = unwrap(await submit(cash, rs(1900)));
    unwrap(await submit(cash, rs(1900))); // matches now
    expect(await s.balanceChecks.undo(first.checkId)).toMatchObject({ ok: false, error: { rule: 'check_superseded' } });
    expect(await balance(cash)).toBe(rs(1900));
  });

  test('undo of a match, or a second undo, is undo_empty; an unknown check is not_found', async () => {
    const m = unwrap(await submit(cash, rs(2150)));
    expect(await s.balanceChecks.undo(m.checkId)).toMatchObject({ ok: false, error: { rule: 'undo_empty' } });
    const r = unwrap(await submit(bank, rs(9000)));
    unwrap(await s.balanceChecks.undo(r.checkId));
    expect(await s.balanceChecks.undo(r.checkId)).toMatchObject({ ok: false, error: { rule: 'undo_empty' } });
    expect(await s.balanceChecks.undo('nope')).toMatchObject({ ok: false, error: { rule: 'not_found' } });
  });

  test('two checks in the same second: the later one is the latest (rowid tie-break)', async () => {
    const frozen = clock.nowTimestamp;
    clock.nowTimestamp = () => `${today}T12:00:00+05:30`;
    try {
      const first = unwrap(await submit(cash, rs(1900)));
      const later = unwrap(await submit(cash, rs(1800)));
      expect((await s.balanceChecks.lastChecks()).get(cash)).toMatchObject({ checkId: later.checkId });
      expect(await s.balanceChecks.undo(first.checkId)).toMatchObject({ ok: false, error: { rule: 'check_superseded' } });
    } finally {
      clock.nowTimestamp = frozen;
    }
  });
});

describe('prepare and the prompt rule (T-67, T-68)', () => {
  test('T-67: prepare reads the figure and the last check and writes nothing', async () => {
    const dump = await canonicalDump(db);
    expect(unwrap(await s.balanceChecks.prepare(card))).toEqual({ accountId: card, accountClass: 'owed', appBalance: rs(-3000), last: null });
    expect(await canonicalDump(db)).toBe(dump);
  });

  test('T-68: no prompt on the day of a check or of a prompt; the next day it may prompt', async () => {
    expect(await s.balanceChecks.mayPrompt(cash, null)).toBe(true);
    expect(await s.balanceChecks.mayPrompt(cash, today)).toBe(false);
    unwrap(await submit(cash, rs(2150)));
    expect(await s.balanceChecks.mayPrompt(cash, null)).toBe(false);
    today = '2026-08-17';
    expect(await s.balanceChecks.mayPrompt(cash, '2026-08-16')).toBe(true);
  });

  test('T-68: a user-started check is never limited: two submits in one day both succeed', async () => {
    unwrap(await submit(cash, rs(2000)));
    unwrap(await submit(cash, rs(1900)));
    expect(await checks()).toHaveLength(2);
    await consistent();
  });
});

describe('the cap on a checked balance (Phase 7 T02, OQ7-2)', () => {
  const CAP = 99_999_999_999_999; // ₹9,99,99,99,99,999.99

  test('the cap is taken and one paisa more is refused, writing nothing', async () => {
    const before = await version();
    for (const [id, app, reported] of [[bank, 1_000_000, CAP + 1], [card, -300_000, -CAP - 1]] as const) {
      const refused = await s.balanceChecks.submit(id, paise(reported), paise(app));
      expect(refused).toMatchObject({ ok: false, error: { field: 'reportedBalance', rule: 'amount_too_large' } });
    }
    expect(await version()).toBe(before);
    unwrap(await s.balanceChecks.submit(bank, paise(CAP), paise(1_000_000)));
    expect(await balance(bank)).toBe(CAP);
    await consistent();
  });

  test('a fix larger than the cap is stored when both balances are within it', async () => {
    const overdrawn = unwrap(await s.accounts.create({ name: 'Overdrawn', subtype: 'bank', openingBalance: paise(-500) }));
    unwrap(await s.balanceChecks.submit(overdrawn, paise(CAP), paise(-500)));
    expect(await balance(overdrawn)).toBe(CAP);
  });
});
