/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import type { AccountId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { createServices, type AppServices } from '../createServices';

/** AccountService.update and the starting-balance edit (phase-2 Task 14; T-96, T-103, FX-17, EX-08). */

let stamp = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => stamp };

function counterIds(): IdGenerator {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let db: SqlDatabase;
let s: AppServices;

beforeEach(async () => {
  stamp = '2026-08-16T12:00:00+05:30';
  db = openNodeSqliteDatabase(':memory:');
  s = unwrap(await createServices({ db, clock, newId: counterIds() }));
});
afterEach(async () => {
  await db.close();
});

const newAccount = async (name: string, subtype: 'cash' | 'bank' | 'savings', amountInPaise: number): Promise<AccountId> =>
  unwrap(await s.accounts.create({ name, subtype, openingBalance: paise(amountInPaise) }));
const newCard = async (name: string, owed: number, dueDay = 20): Promise<AccountId> =>
  unwrap(await s.accounts.create({ name, subtype: 'card', openingBalance: paise(owed), dueDay }));
const stored = async (id: AccountId) => (await accountRepository(db).getById(id))!;
/** The update an editor sends: the `updatedAt` it read. */
const edit = async (id: AccountId, patch: Omit<Parameters<AppServices['accounts']['update']>[1], 'expectedUpdatedAt'>) =>
  s.accounts.update(id, { expectedUpdatedAt: (await stored(id)).updatedAt, ...patch });
const startRows = async (id: AccountId) => (await transactionRepository(db).listTouching([id])).filter((t) => t.kind === 'start');
const version = () => metaRepository(db).canonicalVersion();
const spend = async (accountId: AccountId, amount: number) => {
  const cat = (await s.categories.list()).find((c) => c.kind === 'out' && !c.isSystem)!;
  return unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(amount), date: '2026-08-16', accountId, categoryId: cat.id }));
};

describe('AccountService.update: fields and rules', () => {
  test('a rename, subtype and private change are stored, and updatedAt moves', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    stamp = '2026-08-17T09:00:00+05:30';
    unwrap(await edit(bank, { name: ' Main bank ', subtype: 'savings', isPrivate: true, countsAsAvailable: false }));
    expect(await stored(bank)).toMatchObject({
      name: 'Main bank',
      subtype: 'savings',
      isPrivate: true,
      countsAsAvailable: false,
      class: 'asset',
      createdAt: '2026-08-16T12:00:00+05:30',
      updatedAt: '2026-08-17T09:00:00+05:30',
    });
  });

  test('T-96: a duplicate active name is name_taken, case-insensitive, and changes nothing', async () => {
    await newAccount('Cash', 'cash', 0);
    const bank = await newAccount('Bank', 'bank', 0);
    const before = await version();
    expect(await edit(bank, { name: 'cASH' })).toMatchObject({ ok: false, error: { rule: 'name_taken' } });
    expect((await stored(bank)).name).toBe('Bank');
    expect(await version()).toBe(before);
  });

  test('T-96: an account can be renamed to its own name in another case', async () => {
    const bank = await newAccount('Bank', 'bank', 0);
    unwrap(await edit(bank, { name: 'BANK' }));
    expect((await stored(bank)).name).toBe('BANK');
  });

  test('two simultaneous renames to one name: one succeeds and one is name_taken', async () => {
    const a = await newAccount('A', 'cash', 0);
    const b = await newAccount('B', 'cash', 0);
    const [ua, ub] = [(await stored(a)).updatedAt, (await stored(b)).updatedAt];
    const results = await Promise.all([
      s.accounts.update(a, { expectedUpdatedAt: ua, name: 'Same' }),
      s.accounts.update(b, { expectedUpdatedAt: ub, name: 'Same' }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: { rule: 'name_taken' } });
  });

  test('T-103: an owed account keeps countsAsAvailable false', async () => {
    const card = await newCard('Card', 0);
    unwrap(await edit(card, { countsAsAvailable: true, name: 'Card 2' }));
    expect(await stored(card)).toMatchObject({ name: 'Card 2', countsAsAvailable: false });
  });

  test('FX-17: a card keeps a due day from 1 to 31', async () => {
    const card = await newCard('Card', 0, 20);
    expect(await edit(card, { dueDay: 32 })).toMatchObject({ ok: false, error: { rule: 'due_day_range' } });
    expect(await edit(card, { dueDay: null })).toMatchObject({ ok: false, error: { rule: 'due_day_required' } });
    unwrap(await edit(card, { dueDay: 31 }));
    expect((await stored(card)).dueDay).toBe(31);
    unwrap(await edit(card, { name: 'Card renamed' }));
    expect((await stored(card)).dueDay).toBe(31);
  });

  test('class_change: bank to card and card to bank are refused; nothing changes', async () => {
    const bank = await newAccount('Bank', 'bank', 5000);
    const card = await newCard('Card', 5000);
    const before = await version();
    expect(await edit(bank, { subtype: 'card', dueDay: 5 })).toMatchObject({ ok: false, error: { rule: 'class_change' } });
    expect(await edit(card, { subtype: 'bank' })).toMatchObject({ ok: false, error: { rule: 'class_change' } });
    expect(await stored(bank)).toMatchObject({ subtype: 'bank', class: 'asset' });
    expect(await version()).toBe(before);
  });

  test('a system account is system_account; an unknown id is not_found', async () => {
    expect(await s.accounts.update('starting_balance', { expectedUpdatedAt: stamp, name: 'X' })).toMatchObject({
      ok: false,
      error: { rule: 'system_account' },
    });
    expect(await s.accounts.update('ghost', { expectedUpdatedAt: stamp, name: 'X' })).toMatchObject({
      ok: false,
      error: { rule: 'not_found' },
    });
  });

  test('a stale expectedUpdatedAt is stale_write: nothing changes and no diagnostics row is logged', async () => {
    const bank = await newAccount('Bank', 'bank', 0);
    const opened = (await stored(bank)).updatedAt;
    stamp = '2026-08-17T09:00:00+05:30';
    unwrap(await s.accounts.update(bank, { expectedUpdatedAt: opened, name: 'First' }));
    const before = await version();
    expect(await s.accounts.update(bank, { expectedUpdatedAt: opened, name: 'Second' })).toMatchObject({
      ok: false,
      error: { rule: 'stale_write' },
    });
    expect((await stored(bank)).name).toBe('First');
    expect(await version()).toBe(before);
    expect(await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM diagnostics_log')).toEqual({ n: 0 });
  });

  test('private switch round-trip: on, off, and the account is as it was apart from updatedAt', async () => {
    const bank = await newAccount('Bank', 'bank', 2500);
    const original = await stored(bank);
    stamp = '2026-08-17T09:00:00+05:30';
    unwrap(await edit(bank, { isPrivate: true }));
    expect((await stored(bank)).isPrivate).toBe(true);
    stamp = '2026-08-18T09:00:00+05:30';
    unwrap(await edit(bank, { isPrivate: false }));
    expect(await stored(bank)).toEqual({ ...original, updatedAt: '2026-08-18T09:00:00+05:30' });
    expect(unwrap(await s.accounts.balance(bank))).toBe(2500);
  });

  test('every successful update bumps canonical_version by one', async () => {
    const bank = await newAccount('Bank', 'bank', 0);
    const before = await version();
    unwrap(await edit(bank, { name: 'Bank 2' }));
    expect(await version()).toBe(before + 1);
  });
});

describe('AccountService.update: starting-balance edit (EX-08, doc 04 §6)', () => {
  test('non-zero to another non-zero amount updates the start row; the balance follows (INV-01)', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    const [row] = await startRows(bank);
    stamp = '2026-08-17T09:00:00+05:30';
    unwrap(await edit(bank, { openingBalance: paise(250000) }));
    const rows = await startRows(bank);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: row.id,
      amount: 250000,
      fromAccountId: 'starting_balance',
      toAccountId: bank,
      date: row.date,
      createdAt: row.createdAt,
      updatedAt: stamp,
    });
    expect(unwrap(await s.accounts.balance(bank))).toBe(250000);
    expect(unwrap(await s.accounts.balance('starting_balance'))).toBe(-250000);
  });

  test('a sign change swaps the direction (overdrawn asset)', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    unwrap(await edit(bank, { openingBalance: paise(-40000) }));
    const [row] = await startRows(bank);
    expect(row).toMatchObject({ amount: 40000, fromAccountId: bank, toAccountId: 'starting_balance' });
    expect(unwrap(await s.accounts.balance(bank))).toBe(-40000);
    unwrap(await edit(bank, { openingBalance: paise(70000) }));
    expect((await startRows(bank))[0]).toMatchObject({ amount: 70000, fromAccountId: 'starting_balance', toAccountId: bank });
    expect(unwrap(await s.accounts.balance(bank))).toBe(70000);
  });

  test('an owed account edits the amount owed: the balance is negative by that amount', async () => {
    const card = await newCard('Card', 1840000);
    unwrap(await edit(card, { openingBalance: paise(900000) }));
    expect((await startRows(card))[0]).toMatchObject({ amount: 900000, fromAccountId: card, toAccountId: 'starting_balance' });
    expect(unwrap(await s.accounts.balance(card))).toBe(-900000);
    expect(await edit(card, { openingBalance: paise(-1) })).toMatchObject({ ok: false, error: { rule: 'start_shape' } });
  });

  test('an edit to 0 deletes the start row', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    unwrap(await edit(bank, { openingBalance: paise(0) }));
    expect(await startRows(bank)).toEqual([]);
    expect(await transactionRepository(db).listAll()).toEqual([]);
    expect(unwrap(await s.accounts.balance(bank))).toBe(0);
    expect(unwrap(await s.accounts.balance('starting_balance'))).toBe(0);
  });

  test('an edit from 0 creates the start row, dated today', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    expect(await startRows(cash)).toEqual([]);
    unwrap(await edit(cash, { openingBalance: paise(30000) }));
    const rows = await startRows(cash);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'start', amount: 30000, date: '2026-08-16', fromAccountId: 'starting_balance', toAccountId: cash });
    expect(unwrap(await s.accounts.balance(cash))).toBe(30000);
  });

  test('an owed account edited from 0 creates the start row account to starting_balance', async () => {
    const card = await newCard('Card', 0);
    unwrap(await edit(card, { openingBalance: paise(5000) }));
    expect((await startRows(card))[0]).toMatchObject({ amount: 5000, fromAccountId: card, toAccountId: 'starting_balance' });
  });

  test('start_locked: once one other entry exists the amount cannot change, and nothing is written', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    await spend(bank, 1000);
    const before = await version();
    const rowsBefore = await transactionRepository(db).listAll();
    expect(await edit(bank, { openingBalance: paise(5) })).toMatchObject({ ok: false, error: { rule: 'start_locked' } });
    expect(await edit(bank, { openingBalance: paise(0), name: 'Renamed' })).toMatchObject({ ok: false, error: { rule: 'start_locked' } });
    expect(await transactionRepository(db).listAll()).toEqual(rowsBefore);
    expect((await stored(bank)).name).toBe('Bank');
    expect(await version()).toBe(before);
  });

  test('start_locked: a zero-start account with one entry cannot gain a start row either', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    await spend(cash, 100);
    expect(await edit(cash, { openingBalance: paise(500) })).toMatchObject({ ok: false, error: { rule: 'start_locked' } });
  });

  test('after other entries exist, the same opening balance is no change and other fields still save', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    await spend(bank, 1000);
    unwrap(await edit(bank, { openingBalance: paise(100000), name: 'Renamed' }));
    expect((await stored(bank)).name).toBe('Renamed');
    expect(unwrap(await s.accounts.balance(bank))).toBe(99000);
  });

  test('a rename that fails leaves the start row untouched (all or nothing)', async () => {
    await newAccount('Cash', 'cash', 0);
    const bank = await newAccount('Bank', 'bank', 100000);
    expect(await edit(bank, { name: 'cash', openingBalance: paise(7) })).toMatchObject({ ok: false, error: { rule: 'name_taken' } });
    expect((await startRows(bank))[0].amount).toBe(100000);
  });

  test('the start edit and the account change commit together (one canonical_version step)', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    const before = await version();
    unwrap(await edit(bank, { name: 'Bank 2', openingBalance: paise(1) }));
    expect(await version()).toBe(before + 1);
    expect((await stored(bank)).name).toBe('Bank 2');
    expect((await startRows(bank))[0].amount).toBe(1);
  });
});
