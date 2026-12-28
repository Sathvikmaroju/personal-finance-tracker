/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import type { AccountId, CommitmentId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { countingExecutor } from '../../testfixtures/countingExecutor';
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

describe('AccountService.update: an archived account is read-only except Private (S-12, BD-48)', () => {
  test('any other field change on an archived account is account_archived and writes nothing', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    unwrap(await s.accounts.archive(cash));
    const before = await version();
    for (const patch of [{ name: 'Wallet' }, { subtype: 'bank' as const }, { countsAsAvailable: false }, { openingBalance: paise(500) }]) {
      expect(await edit(cash, patch)).toMatchObject({ ok: false, error: { rule: 'account_archived' } });
    }
    expect(await edit(cash, { name: 'Wallet', isPrivate: true })).toMatchObject({ ok: false, error: { rule: 'account_archived' } });
    expect(await stored(cash)).toMatchObject({ name: 'Cash', isPrivate: false });
    expect(await version()).toBe(before);
    unwrap(await s.accounts.unarchive(cash));
    unwrap(await edit(cash, { name: 'Wallet' }));
    expect((await stored(cash)).name).toBe('Wallet');
  });

  test('BD-48: a Private-only change on an archived account succeeds and is read back by ID', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    unwrap(await s.accounts.archive(cash));
    stamp = '2026-08-17T09:00:00+05:30';
    unwrap(await edit(cash, { isPrivate: true }));
    expect(await stored(cash)).toMatchObject({ isPrivate: true, isArchived: true, name: 'Cash', updatedAt: '2026-08-17T09:00:00+05:30' });
    unwrap(await edit(cash, { isPrivate: false, name: 'Cash' }));
    expect((await stored(cash)).isPrivate).toBe(false);
  });

  test('a Private change on an archived account does not fail because an active account took its name', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    unwrap(await s.accounts.archive(cash));
    await newAccount('cash', 'cash', 0);
    unwrap(await edit(cash, { isPrivate: true }));
    expect((await stored(cash)).isPrivate).toBe(true);
  });
});

const move = async (from: AccountId, to: AccountId, amount: number) =>
  unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(amount), date: '2026-08-16', accountId: from, destinationAccountId: to }));
const received = async (accountId: AccountId, amount: number) => {
  const cat = (await s.categories.list()).find((c) => c.kind === 'in' && !c.isSystem)!;
  return s.transactions.record({ chip: 'Received', amount: paise(amount), date: '2026-08-16', accountId, categoryId: cat.id });
};
const spendResult = async (accountId: AccountId, amount: number) => {
  const cat = (await s.categories.list()).find((c) => c.kind === 'out' && !c.isSystem)!;
  return s.transactions.record({ chip: 'Spent', amount: paise(amount), date: '2026-08-16', accountId, categoryId: cat.id });
};
const rowCount = async (table: 'transactions' | 'accounts' | 'balance_checks' | 'diagnostics_log') => (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

describe('AccountService.archive and unarchive (EX-01, T-98)', () => {
  test('a zero balance archives: the account leaves the active list and updatedAt moves', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    stamp = '2026-08-17T09:00:00+05:30';
    expect(unwrap(await s.accounts.archive(cash))).toEqual({ kind: 'archived' });
    expect(await stored(cash)).toMatchObject({ isArchived: true, updatedAt: '2026-08-17T09:00:00+05:30' });
    expect((await s.accounts.listActive()).map((a) => a.id)).not.toContain(cash);
  });

  test('T-81, EX-01: a non-zero balance returns requiresBalanceMove with the exact remainder and writes nothing', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    await spend(bank, 1234);
    const before = await version();
    expect(unwrap(await s.accounts.archive(bank))).toEqual({ kind: 'requiresBalanceMove', remaining: 98766 });
    expect((await stored(bank)).isArchived).toBe(false);
    expect(await version()).toBe(before);
    expect(await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM diagnostics_log')).toEqual({ n: 0 });
  });

  test('an overdrawn asset and an owed account with a balance also require a move; remaining is the signed balance', async () => {
    const bank = await newAccount('Bank', 'bank', -5000);
    const card = await newCard('Card', 30000);
    expect(unwrap(await s.accounts.archive(bank))).toEqual({ kind: 'requiresBalanceMove', remaining: -5000 });
    expect(unwrap(await s.accounts.archive(card))).toEqual({ kind: 'requiresBalanceMove', remaining: -30000 });
  });

  test('after the balance is moved away, archive succeeds and history stays', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    const cash = await newAccount('Cash', 'cash', 0);
    await move(bank, cash, 100000);
    expect(unwrap(await s.accounts.archive(bank))).toEqual({ kind: 'archived' });
    expect((await transactionRepository(db).listTouching([bank])).length).toBe(2);
    expect(unwrap(await s.accounts.balance(bank))).toBe(0);
  });

  test('archive of an already archived account is a no-write success', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    unwrap(await s.accounts.archive(cash));
    const before = await version();
    expect(unwrap(await s.accounts.archive(cash))).toEqual({ kind: 'archived' });
    expect(await version()).toBe(before);
  });

  test('a system account cannot be archived or unarchived; an unknown ID is not_found', async () => {
    expect(await s.accounts.archive('outside')).toMatchObject({ ok: false, error: { rule: 'system_account' } });
    expect(await s.accounts.unarchive('starting_balance')).toMatchObject({ ok: false, error: { rule: 'system_account' } });
    expect(await s.accounts.archive('nope')).toMatchObject({ ok: false, error: { rule: 'not_found' } });
    expect(await s.accounts.unarchive('nope')).toMatchObject({ ok: false, error: { rule: 'not_found' } });
  });

  test('T-98: recording into an archived account is archive_account_selected; after unarchive it works', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    unwrap(await s.accounts.archive(cash));
    expect(await received(cash, 5000)).toMatchObject({ ok: false, error: { rule: 'archive_account_selected' } });
    unwrap(await s.accounts.unarchive(cash));
    unwrap(await received(cash, 5000));
    expect(unwrap(await s.accounts.balance(cash))).toBe(5000);
    expect((await s.accounts.listActive()).map((a) => a.id)).toContain(cash);
  });

  test('unarchive when an active account took the name is name_taken, not a storage failure', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    unwrap(await s.accounts.archive(cash));
    await newAccount('cash', 'cash', 0);
    expect(await s.accounts.unarchive(cash)).toMatchObject({ ok: false, error: { rule: 'name_taken' } });
    expect((await stored(cash)).isArchived).toBe(true);
  });

  test('unarchive of an account that is not archived is a no-write success', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    const before = await version();
    unwrap(await s.accounts.unarchive(cash));
    expect(await version()).toBe(before);
  });

  test('an archive racing a record into the same account (not awaited) never archives a non-zero balance', async () => {
    // Queue order decides the outcome; both orders must end consistent.
    const first = await newAccount('Race A', 'cash', 0);
    const [archiveA, recordA] = await Promise.all([s.accounts.archive(first), received(first, 5000)]);
    expect(unwrap(archiveA)).toEqual({ kind: 'archived' });
    expect(recordA).toMatchObject({ ok: false, error: { rule: 'archive_account_selected' } });
    expect(unwrap(await s.accounts.balance(first))).toBe(0);

    const second = await newAccount('Race B', 'cash', 0);
    const cat = (await s.categories.list()).find((c) => c.kind === 'in' && !c.isSystem)!; // read first, so the record is queued first
    const record = s.transactions.record({ chip: 'Received', amount: paise(5000), date: '2026-08-16', accountId: second, categoryId: cat.id });
    const [recordB, archiveB] = await Promise.all([record, s.accounts.archive(second)]);
    unwrap(recordB);
    expect(unwrap(archiveB)).toEqual({ kind: 'requiresBalanceMove', remaining: 5000 });
    expect((await stored(second)).isArchived).toBe(false);
  });
});

describe('AccountService.delete (T-97, doc 26 §2)', () => {
  test('T-97: an account with any entry besides start is ReferenceInUse and nothing changes', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    await spend(bank, 100);
    const before = await version();
    expect(await s.accounts.delete(bank)).toMatchObject({ ok: false, error: { type: 'ReferenceInUse', rule: 'reference_in_use' } });
    expect(await accountRepository(db).getById(bank)).not.toBeNull();
    expect(await version()).toBe(before);
  });

  test('a Moved entry on the destination side blocks the delete', async () => {
    const bank = await newAccount('Bank', 'bank', 1000);
    const cash = await newAccount('Cash', 'cash', 0);
    await move(bank, cash, 100);
    expect(await s.accounts.delete(cash)).toMatchObject({ ok: false, error: { rule: 'reference_in_use' } });
  });

  test('an account with only its start row: the start row and the account go in one write', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    const before = await version();
    const accountsBefore = await rowCount('accounts');
    const txBefore = await rowCount('transactions');
    unwrap(await s.accounts.delete(bank));
    expect(await accountRepository(db).getById(bank)).toBeNull();
    expect(await rowCount('accounts')).toBe(accountsBefore - 1);
    expect(await rowCount('transactions')).toBe(txBefore - 1);
    expect(await version()).toBe(before + 1);
  });

  test('an account with a zero opening balance (no rows) deletes; an archived one deletes too', async () => {
    const cash = await newAccount('Cash', 'cash', 0);
    unwrap(await s.accounts.delete(cash));
    const old = await newAccount('Old', 'bank', 0);
    unwrap(await s.accounts.archive(old));
    unwrap(await s.accounts.delete(old));
    expect(await accountRepository(db).getById(old)).toBeNull();
  });

  test('an owed account with only its start row deletes', async () => {
    const card = await newCard('Card', 30000);
    unwrap(await s.accounts.delete(card));
    expect(await accountRepository(db).getById(card)).toBeNull();
  });

  /** A matched check writes no transaction, so only the check row itself names the account. Stored as SQL. */
  const matchedCheck = async (checkId: string, accountId: AccountId, balanceInPaise: number): Promise<void> => {
    await db.run(
      `INSERT INTO balance_checks (id, account_id, checked_at, user_reported_paise, app_balance_paise, difference_paise, outcome)
       VALUES (?, ?, ?, ?, ?, 0, 'ignored')`,
      [checkId, accountId, stamp, balanceInPaise, balanceInPaise],
    );
  };

  test('an account with a start row and stored checks: the checks, the start row and the account go in one write', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    const cash = await newAccount('Cash', 'cash', 500);
    await matchedCheck('check-1', bank, 100000);
    await matchedCheck('check-2', bank, 100000);
    await matchedCheck('check-3', cash, 500);
    const before = await version();
    const txBefore = await rowCount('transactions');
    expect(await s.accounts.delete(bank)).toEqual({ ok: true, value: undefined });
    expect(await accountRepository(db).getById(bank)).toBeNull();
    expect(await db.all('SELECT id FROM balance_checks')).toEqual([{ id: 'check-3' }]);
    expect(await rowCount('transactions')).toBe(txBefore - 1);
    expect(await rowCount('diagnostics_log')).toBe(0);
    expect(await version()).toBe(before + 1);
  });

  test('a refused delete (reference_in_use) keeps the checks', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    await matchedCheck('check-1', bank, 100000);
    await spend(bank, 100);
    expect(await s.accounts.delete(bank)).toMatchObject({ ok: false, error: { rule: 'reference_in_use' } });
    expect(await rowCount('balance_checks')).toBe(1);
  });

  test('a system account is system_account; an unknown ID is not_found', async () => {
    expect(await s.accounts.delete('outside')).toMatchObject({ ok: false, error: { rule: 'system_account' } });
    expect(await s.accounts.delete('starting_balance')).toMatchObject({ ok: false, error: { rule: 'system_account' } });
    expect(await s.accounts.delete('nope')).toMatchObject({ ok: false, error: { rule: 'not_found' } });
  });

  test('a delete racing a record (not awaited) leaves no row pointing at a missing account', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    const [deleted, recorded] = await Promise.all([s.accounts.delete(bank), spendResult(bank, 100)]);
    if (deleted.ok) expect(recorded.ok).toBe(false);
    else expect(deleted.error.rule).toBe('reference_in_use');
    const orphans = await db.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM transactions WHERE from_account_id NOT IN (SELECT id FROM accounts) OR to_account_id NOT IN (SELECT id FROM accounts)',
    );
    expect(orphans).toEqual({ n: 0 });
  });
});

describe('AccountService.listWithBalances and summary (M-02, M-03)', () => {
  test('lists user accounts by display order with exact balances; archived only when asked; no system rows', async () => {
    const cash = await newAccount('Cash', 'cash', 5000);
    const bank = await newAccount('Bank', 'bank', 100000);
    await spend(bank, 1234);
    const old = await newAccount('Old', 'bank', 0);
    unwrap(await s.accounts.archive(old));
    const active = await s.accounts.listWithBalances(false);
    expect(active.map((r) => [r.account.id, r.balance])).toEqual([[cash, 5000], [bank, 98766]]);
    const every = await s.accounts.listWithBalances(true);
    expect(every.map((r) => r.account.id)).toEqual([cash, bank, old]);
    expect(every.some((r) => r.account.isSystem)).toBe(false);
  });

  test('summary.available equals the sum of the listed available balances; a private account counts; savings is off by default', async () => {
    await newAccount('Cash', 'cash', 5000);
    const bank = await newAccount('Bank', 'bank', 100000);
    await spend(bank, 1234);
    unwrap(await s.accounts.create({ name: 'Secret', subtype: 'bank', openingBalance: paise(70000), isPrivate: true }));
    await newAccount('Rainy day', 'savings', 900000);
    const listed = await s.accounts.listWithBalances(false);
    const expected = listed.filter((r) => r.account.countsAsAvailable).reduce((sum, r) => sum + r.balance, 0);
    expect(expected).toBe(5000 + 98766 + 70000);
    const sum = await s.accounts.summary();
    expect(sum.available).toBe(expected);
    expect(sum.whatYouHave).toBe(expected + 900000);
  });

  test('summary reports owed and in-credit separately; archived owed accounts are left out', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    const card = await newCard('Card', 30000);
    const other = await newCard('Other card', 20000);
    await move(bank, other, 25000);
    expect(await s.accounts.summary()).toEqual({ available: 75000, owed: 30000, inCredit: 5000, whatYouHave: 75000 });
    await move(bank, card, 30000);
    unwrap(await s.accounts.archive(card));
    expect(await s.accounts.summary()).toMatchObject({ owed: 0, inCredit: 5000 });
  });

  test('with no accounts every total is zero', async () => {
    expect(await s.accounts.summary()).toEqual({ available: 0, owed: 0, inCredit: 0, whatYouHave: 0 });
  });
});

describe('AccountService.listUser and summary(listed): no transaction rows read for a list without balances', () => {
  test('listUser lists the same accounts in the same order as listWithBalances, and reads the accounts table only', async () => {
    await newAccount('Cash', 'cash', 5000);
    const bank = await newAccount('Bank', 'bank', 100000);
    await spend(bank, 1234);
    const old = await newAccount('Old', 'bank', 0);
    unwrap(await s.accounts.archive(old));
    for (const includeArchived of [false, true]) {
      expect(await s.accounts.listUser(includeArchived)).toEqual((await s.accounts.listWithBalances(includeArchived)).map((r) => r.account));
    }
    const counted = countingExecutor(db);
    const own = unwrap(await createServices({ db: counted.executor, clock, newId: counterIds() }));
    counted.reset();
    expect(await own.accounts.listUser(true)).toHaveLength(3);
    expect(counted.reads.map((r) => r.sql.includes('FROM transactions'))).toEqual([false]);
  });

  test('summary(listed) returns the same totals as summary() and reads no rows', async () => {
    const bank = await newAccount('Bank', 'bank', 100000);
    await newAccount('Rainy day', 'savings', 900000);
    const card = await newCard('Card', 30000);
    const other = await newCard('Other card', 20000);
    await move(bank, other, 25000);
    await move(bank, card, 30000);
    unwrap(await s.accounts.archive(card));
    const listed = await s.accounts.listWithBalances(false);
    const counted = countingExecutor(db);
    const own = unwrap(await createServices({ db: counted.executor, clock, newId: counterIds() }));
    counted.reset();
    expect(await own.accounts.summary(listed)).toEqual(await s.accounts.summary());
    expect(counted.reads).toEqual([]);
  });
});

describe('accounts a regular bill uses (PL5-21, P5-11)', () => {
  const RENT = '00000000-0000-4000-8000-000000000901' as CommitmentId;
  const MOVE = '00000000-0000-4000-8000-000000000902' as CommitmentId;
  /** A bill inserted past the services: paid from an account, or moving money into one. */
  const addBill = async (id: CommitmentId, over: { accountId?: AccountId; toAccountId?: AccountId; isActive?: boolean; name?: string }) => {
    const home = (await s.categories.list()).find((c) => c.name === 'Home & Rent')!.id;
    const move = over.toAccountId !== undefined;
    await commitmentRepository(db).insert({
      id,
      name: over.name ?? 'Rent',
      kind: move ? 'move' : 'out',
      payeeId: null,
      categoryId: move ? null : home,
      accountId: over.accountId ?? null,
      toAccountId: over.toAccountId ?? null,
      expected: paise(2000000),
      cadence: 'monthly',
      anchor: '2026-08-20',
      isActive: over.isActive ?? true,
      createdAt: stamp,
      updatedAt: stamp,
    });
  };

  test.each([
    ['moves money into it', 'toAccountId', true],
    ['is paid from it', 'accountId', true],
    ['is turned off', 'accountId', false],
  ] as const)('delete is refused when a bill %s', async (_case, side, isActive) => {
    const id = await newAccount('Bank', 'bank', 0);
    await addBill(RENT, { [side]: id, isActive });
    const at = await version();
    expect(await s.accounts.delete(id)).toMatchObject({ ok: false, error: { rule: 'account_has_bills' } });
    expect(await version()).toBe(at);
    expect(await accountRepository(db).getById(id)).not.toBeNull();
  });

  test('archive is refused while an active bill uses it, naming the first such bill', async () => {
    const id = await newAccount('Bank', 'bank', 0);
    await addBill(MOVE, { toAccountId: id, name: 'Sip' });
    await addBill(RENT, { accountId: id });
    const at = await version();
    expect(await s.accounts.archive(id)).toMatchObject({
      ok: false,
      error: {
        rule: 'account_has_active_bills',
        message: 'This account pays a regular bill. Move or turn off the bill first.',
        commitmentId: RENT,
      },
    });
    expect(await version()).toBe(at);
    expect((await stored(id)).isArchived).toBe(false);
  });

  test('the bill is named before the balance has to be moved', async () => {
    const id = await newAccount('Bank', 'bank', 100000);
    await addBill(RENT, { accountId: id });
    expect(await s.accounts.archive(id)).toMatchObject({ ok: false, error: { rule: 'account_has_active_bills' } });
  });

  test('only turned-off bills: archive is allowed', async () => {
    const id = await newAccount('Bank', 'bank', 0);
    await addBill(RENT, { accountId: id, isActive: false });
    expect(unwrap(await s.accounts.archive(id))).toEqual({ kind: 'archived' });
  });
});

describe('AccountService: the cap on an opening balance (Phase 7 T02, OQ7-2)', () => {
  const CAP = 99_999_999_999_999; // ₹9,99,99,99,99,999.99

  test('create takes the cap, signed, and owed; one paisa more is refused and writes nothing', async () => {
    await newAccount('At the cap', 'bank', CAP);
    await newAccount('Overdrawn at the cap', 'bank', -CAP);
    await newCard('Card at the cap', CAP);
    const before = await version();
    for (const [subtype, amount] of [['bank', CAP + 1], ['bank', -CAP - 1], ['card', CAP + 1]] as const) {
      const refused = await s.accounts.create({ name: 'Too large', subtype, openingBalance: paise(amount), dueDay: 20 });
      expect(refused).toMatchObject({ ok: false, error: { rule: 'amount_too_large' } });
    }
    expect(await version()).toBe(before);
  });

  test('update takes the cap and refuses one paisa more', async () => {
    const bank = await newAccount('Bank', 'bank', 100);
    unwrap(await edit(bank, { openingBalance: paise(CAP) }));
    expect(await edit(bank, { openingBalance: paise(CAP + 1) })).toMatchObject({ ok: false, error: { rule: 'amount_too_large' } });
    expect((await startRows(bank))[0]).toMatchObject({ amount: CAP });
  });
});
