/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { createWriter } from '../../data/writer';
import type { AccountId, Category, Transaction } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { createServices, type AppServices } from '../createServices';
import { createSystemClock } from '../systemClock';
import type { RecordTransactionCommand } from '../transactionService';

const AT = '2026-08-16T12:00:00+05:30';
const fixedClock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };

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

async function open(clock: Clock): Promise<AppServices> {
  db = openNodeSqliteDatabase(':memory:');
  return unwrap(await createServices({ db, clock, newId: counterIds() }));
}

beforeEach(async () => {
  s = await open(fixedClock);
});
afterEach(async () => {
  await db.close();
});

const category = async (name: string): Promise<Category> => {
  const found = (await s.categories.list()).find((c) => c.name === name);
  if (!found) throw new Error(`no category ${name}`);
  return found;
};
const newAccount = async (name: string, subtype: 'cash' | 'bank', amountInPaise: number): Promise<AccountId> =>
  unwrap(await s.accounts.create({ name, subtype, openingBalance: paise(amountInPaise) }));
const storedRows = () => transactionRepository(db).listAll();
const version = () => metaRepository(db).canonicalVersion();

describe('record: Spent, Received, Moved', () => {
  test('doc 28 done-when: a transaction can be written and read back (T-02)', async () => {
    const bank = await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) });
    const food = (await s.categories.list({ kind: 'out' })).find((c) => c.name === 'Food & Groceries')!;
    const id = await s.transactions.record({
      chip: 'Spent',
      amount: paise(300000),
      date: '2026-08-16',
      accountId: unwrap(bank),
      categoryId: food.id,
    });
    expect(await s.transactions.get(unwrap(id))).toMatchObject({
      ok: true,
      value: {
        kind: 'out',
        amount: 300000,
        fromAccountId: unwrap(bank),
        toAccountId: null,
        categoryId: food.id,
        essential: true,
        repeating: false,
      },
    });
    expect(await s.accounts.balance(unwrap(bank))).toEqual({ ok: true, value: 9700000 });
  });

  test('T-01: Spent from Cash leaves the rest, and stamps the row from the clock', async () => {
    const cash = await newAccount('Cash', 'cash', 500000);
    const food = await category('Food & Groceries');
    const id = unwrap(
      await s.transactions.record({
        chip: 'Spent',
        amount: paise(300000),
        date: '2026-08-16',
        time: '09:15',
        accountId: cash,
        categoryId: food.id,
        note: 'lunch',
      }),
    );
    expect(unwrap(await s.accounts.balance(cash))).toBe(200000);
    expect(unwrap(await s.transactions.get(id))).toMatchObject({
      id,
      time: '09:15',
      note: 'lunch',
      payeeId: null,
      backOfId: null,
      outsideLabel: null,
      excludeFromTypical: false,
      createdAt: AT,
      updatedAt: AT,
    });
  });

  test('a missing essential or repeating takes the category default; a given one wins (doc 03 §4)', async () => {
    const cash = await newAccount('Cash', 'cash', 500000);
    const bills = await category('Bills & Utilities'); // essential and repeating
    const eating = await category('Eating Out'); // neither
    const base = { chip: 'Spent', amount: paise(100), date: '2026-08-16', accountId: cash } as const;
    const a = unwrap(await s.transactions.record({ ...base, categoryId: bills.id }));
    const b = unwrap(await s.transactions.record({ ...base, categoryId: eating.id }));
    const c = unwrap(await s.transactions.record({ ...base, categoryId: bills.id, essential: false, repeating: false }));
    expect(unwrap(await s.transactions.get(a))).toMatchObject({ essential: true, repeating: true });
    expect(unwrap(await s.transactions.get(b))).toMatchObject({ essential: false, repeating: false });
    expect(unwrap(await s.transactions.get(c))).toMatchObject({ essential: false, repeating: false });
  });

  test('T-22: Received writes an in row to the account, with null flags', async () => {
    const bank = await newAccount('Bank', 'bank', 0);
    const salary = await category('Salary');
    const id = unwrap(
      await s.transactions.record({
        chip: 'Received',
        amount: paise(200000),
        date: '2026-08-16',
        accountId: bank,
        categoryId: salary.id,
        essential: true, // ignored: flags exist only for spending (INV-12)
      }),
    );
    expect(unwrap(await s.transactions.get(id))).toMatchObject({
      kind: 'in',
      amount: 200000,
      fromAccountId: null,
      toAccountId: bank,
      categoryId: salary.id,
      essential: null,
      repeating: null,
    });
    expect(unwrap(await s.accounts.balance(bank))).toBe(200000);
  });

  test('T-19: Moved ₹5,000 Bank to Cash; no category, no flags (T-77)', async () => {
    const bank = await newAccount('Bank', 'bank', 10000000);
    const cash = await newAccount('Cash', 'cash', 0);
    const food = await category('Food & Groceries');
    const id = unwrap(
      await s.transactions.record({
        chip: 'Moved',
        amount: paise(500000),
        date: '2026-08-16',
        accountId: bank,
        destinationAccountId: cash,
        categoryId: food.id, // a move carries no category
        repeating: true, // and no flags
      }),
    );
    expect(unwrap(await s.transactions.get(id))).toMatchObject({
      kind: 'move',
      amount: 500000,
      fromAccountId: bank,
      toAccountId: cash,
      categoryId: null,
      essential: null,
      repeating: null,
    });
    expect(unwrap(await s.accounts.balance(bank))).toBe(9500000);
    expect(unwrap(await s.accounts.balance(cash))).toBe(500000);
  });

  test('Moved to the Outside account takes an outside label', async () => {
    const cash = await newAccount('Cash', 'cash', 100000);
    const id = unwrap(
      await s.transactions.record({
        chip: 'Moved',
        amount: paise(5000),
        date: '2026-08-16',
        accountId: cash,
        destinationAccountId: 'outside',
        outsideLabel: 'Neighbour',
      }),
    );
    expect(unwrap(await s.transactions.get(id))).toMatchObject({ toAccountId: 'outside', outsideLabel: 'Neighbour' });
  });

  test('a double tap (two record calls, not awaited) commits both', async () => {
    const cash = await newAccount('Cash', 'cash', 100000);
    const food = await category('Food & Groceries');
    const cmd = { chip: 'Spent', amount: paise(1000), date: '2026-08-16', accountId: cash, categoryId: food.id } as const;
    const [a, b] = await Promise.all([s.transactions.record(cmd), s.transactions.record(cmd)]);
    expect(a.ok && b.ok).toBe(true);
    expect(unwrap(await s.accounts.balance(cash))).toBe(98000);
  });

  test('get of an unknown id is a not_found result', async () => {
    expect(await s.transactions.get('nope')).toMatchObject({ ok: false, error: { rule: 'not_found' } });
  });
});

describe('record: validation failures come back as err Results and store nothing', () => {
  let cash: AccountId;
  let bank: AccountId;
  let food: Category;
  let salary: Category;
  let rowsBefore: number;
  let versionBefore: number;

  beforeEach(async () => {
    cash = await newAccount('Cash', 'cash', 500000);
    bank = await newAccount('Bank', 'bank', 500000);
    food = await category('Food & Groceries');
    salary = await category('Salary');
    rowsBefore = (await storedRows()).length;
    versionBefore = await version();
  });

  const nothingStored = async () => {
    expect((await storedRows()).length).toBe(rowsBefore);
    expect(await version()).toBe(versionBefore);
  };
  const spent = (over: Partial<RecordTransactionCommand>): RecordTransactionCommand => ({
    chip: 'Spent',
    amount: paise(100),
    date: '2026-08-16',
    accountId: cash,
    categoryId: food.id,
    ...over,
  });

  test('T-78: self transfer, with the prototype copy', async () => {
    const r = await s.transactions.record({ chip: 'Moved', amount: paise(100), date: '2026-08-16', accountId: bank, destinationAccountId: bank });
    expect(r).toMatchObject({ ok: false, error: { rule: 'self_transfer', message: 'Pick two different accounts' } });
    await nothingStored();
  });

  test.each([
    ['zero amount', { amount: paise(0) }, 'amount_positive'],
    ['negative amount', { amount: paise(-5) }, 'amount_positive'],
    ['a day after today (D-21)', { date: '2026-08-17' }, 'date_in_future'],
    ['today, a minute after now (D-21)', { time: '12:01' }, 'date_in_future'],
    ['a date that does not exist', { date: '2026-02-30' }, 'date_invalid'],
    ['an hour that does not exist', { time: '24:00' }, 'time_invalid'],
    ['an unknown account', { accountId: 'ghost' }, 'not_found'],
    ['an unknown category', { categoryId: 'ghost' }, 'not_found'],
    ['a note over 200 characters', { note: 'x'.repeat(201) }, 'note_length'],
    ['an outside label with no Outside account', { outsideLabel: 'Shop' }, 'outside_label'],
    ['the Starting balance account', { accountId: 'starting_balance' }, 'system_account'],
  ] as [string, Partial<RecordTransactionCommand>, string][])('Spent with %s', async (_name, over, rule) => {
    expect(await s.transactions.record(spent(over))).toMatchObject({ ok: false, error: { rule } });
    await nothingStored();
  });

  test('Spent on an income category is rejected', async () => {
    expect(await s.transactions.record(spent({ categoryId: salary.id }))).toMatchObject({ ok: false, error: { rule: 'category_kind' } });
    await nothingStored();
  });

  test('Received on a spending category is rejected', async () => {
    expect(await s.transactions.record({ chip: 'Received', amount: paise(100), date: '2026-08-16', accountId: cash, categoryId: food.id })).toMatchObject({
      ok: false,
      error: { rule: 'category_kind' },
    });
    await nothingStored();
  });

  test('Spent with no category asks for one', async () => {
    expect(await s.transactions.record(spent({ categoryId: undefined }))).toMatchObject({
      ok: false,
      error: { rule: 'category_required', message: 'Choose a category' },
    });
    await nothingStored();
  });

  test('Moved with no destination asks for an account', async () => {
    expect(await s.transactions.record({ chip: 'Moved', amount: paise(100), date: '2026-08-16', accountId: cash })).toMatchObject({
      ok: false,
      error: { rule: 'account_required' },
    });
    await nothingStored();
  });

  test('the error never carries the amount or the note (doc 20 §3)', async () => {
    const r = await s.transactions.record(spent({ amount: paise(123456789), date: '2027-01-01', note: 'secret-note' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(JSON.stringify(r.error)).not.toMatch(/123456789|secret-note/);
  });
});

describe('AccountService.create (doc 26 §2, EX-08)', () => {
  test('T-15: card owed ₹18,400, due day 20 writes account to starting_balance, balance -1840000', async () => {
    const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 }));
    expect(await s.accounts.balance(card)).toEqual({ ok: true, value: -1840000 });
    const rows = await transactionRepository(db).listTouching([card]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'start',
      amount: 1840000,
      date: '2026-08-16',
      fromAccountId: card,
      toAccountId: 'starting_balance',
      categoryId: null,
      essential: null,
      repeating: null,
      createdAt: AT,
    });
    expect(await accountRepository(db).getById(card)).toMatchObject({
      class: 'owed',
      subtype: 'card',
      dueDay: 20,
      countsAsAvailable: false,
      isSystem: false,
      isArchived: false,
    });
  });

  test('a non-negative asset opening runs starting_balance to the account', async () => {
    const bank = await newAccount('Bank', 'bank', 10000000);
    const rows = await transactionRepository(db).listTouching([bank]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'start', fromAccountId: 'starting_balance', toAccountId: bank, amount: 10000000 });
    expect(unwrap(await s.accounts.balance(bank))).toBe(10000000);
  });

  test('an overdrawn asset opening runs account to starting_balance with the absolute amount', async () => {
    const bank = await newAccount('Bank', 'bank', -250000);
    const rows = await transactionRepository(db).listTouching([bank]);
    expect(rows[0]).toMatchObject({ kind: 'start', fromAccountId: bank, toAccountId: 'starting_balance', amount: 250000 });
    expect(unwrap(await s.accounts.balance(bank))).toBe(-250000);
  });

  test('zero opening writes no start row (EX-08) but still counts as one write', async () => {
    const before = await version();
    const cash = await newAccount('Cash', 'cash', 0);
    expect(await transactionRepository(db).listTouching([cash])).toEqual([]);
    expect(await storedRows()).toEqual([]);
    expect(unwrap(await s.accounts.balance(cash))).toBe(0);
    expect(await version()).toBe(before + 1);
  });

  test('a card without a due day is rejected and nothing is stored (FX-17)', async () => {
    expect(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(1840000) })).toMatchObject({
      ok: false,
      error: { rule: 'due_day_required' },
    });
    expect(await s.accounts.listActive()).toEqual([]);
    expect(await storedRows()).toEqual([]);
    expect(await version()).toBe(0);
  });

  test('a card due day outside 1-31 is rejected', async () => {
    expect(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(0), dueDay: 32 })).toMatchObject({
      ok: false,
      error: { rule: 'due_day_range' },
    });
  });

  test('an amount owed below zero is a start_shape result, not a throw', async () => {
    expect(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(-1), dueDay: 5 })).toMatchObject({
      ok: false,
      error: { rule: 'start_shape' },
    });
    expect(await s.accounts.listActive()).toEqual([]);
  });

  test('loan account is rejected (D-03c) and nothing is stored', async () => {
    expect(await s.accounts.create({ name: 'Home loan', subtype: 'loan', openingBalance: paise(0) })).toMatchObject({
      ok: false,
      error: { rule: 'loan_deferred' },
    });
    expect(await s.accounts.listActive()).toEqual([]);
    expect(await version()).toBe(0);
  });

  test('T-96: duplicate active name is rejected, case-insensitively and after trimming', async () => {
    await newAccount('Bank', 'bank', 0);
    expect(await s.accounts.create({ name: ' bank ', subtype: 'bank', openingBalance: paise(0) })).toMatchObject({
      ok: false,
      error: { rule: 'name_taken' },
    });
    expect(await s.accounts.listActive()).toHaveLength(1);
  });

  test('two simultaneous creates of the same name: one succeeds, the other is name_taken, one account is stored', async () => {
    const make = () => s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(1000) });
    const results = await Promise.all([make(), make()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const failed = results.find((r) => !r.ok);
    expect(failed).toMatchObject({ ok: false, error: { type: 'ValidationError', field: 'name', rule: 'name_taken' } });
    expect(await s.accounts.listActive()).toHaveLength(1);
    expect(await storedRows()).toHaveLength(1);
  });

  test('two simultaneous creates with different names get distinct sort orders', async () => {
    const results = await Promise.all([
      s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }),
      s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(0) }),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const orders = (await s.accounts.listActive()).map((a) => a.sortOrder);
    expect(orders).toHaveLength(2);
    expect(new Set(orders).size).toBe(2);
  });

  test('an empty name and a 41-character name are rejected', async () => {
    for (const name of ['  ', 'x'.repeat(41)]) {
      expect(await s.accounts.create({ name, subtype: 'cash', openingBalance: paise(0) })).toMatchObject({
        ok: false,
        error: { rule: 'name_length' },
      });
    }
  });

  test('T-103: counts_as_available is forced false for an owed account; a due day is dropped for an asset', async () => {
    const card = unwrap(
      await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(0), dueDay: 1, countsAsAvailable: true }),
    );
    const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(0), dueDay: 9 }));
    expect((await accountRepository(db).getById(card))!.countsAsAvailable).toBe(false);
    expect(await accountRepository(db).getById(bank)).toMatchObject({ dueDay: null, countsAsAvailable: true });
  });

  test('BD-23: a new Savings account does not count as available by default; the user can switch it on', async () => {
    const savings = unwrap(await s.accounts.create({ name: 'Savings', subtype: 'savings', openingBalance: paise(0) }));
    expect((await accountRepository(db).getById(savings))!.countsAsAvailable).toBe(false);
    const fd = unwrap(
      await s.accounts.create({ name: 'FD', subtype: 'savings', openingBalance: paise(0), countsAsAvailable: true }),
    );
    expect((await accountRepository(db).getById(fd))!.countsAsAvailable).toBe(true);
    const cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(0) }));
    expect((await accountRepository(db).getById(cash))!.countsAsAvailable).toBe(true);
  });

  test('listActive returns user accounts in creation order; balance of an unknown id is not_found', async () => {
    await newAccount('Cash', 'cash', 0);
    await newAccount('Bank', 'bank', 0);
    expect((await s.accounts.listActive()).map((a) => a.name)).toEqual(['Cash', 'Bank']);
    expect(await s.accounts.balance('ghost')).toMatchObject({ ok: false, error: { rule: 'not_found' } });
  });
});

describe('Writer.run(prepare): reads a write depends on happen inside its slot (P1-SR finding 1)', () => {
  test('two creates with one name, not awaited: one account and one name_taken', async () => {
    const [a, b] = await Promise.all([
      s.accounts.create({ name: 'Wallet', subtype: 'cash', openingBalance: paise(0) }),
      s.accounts.create({ name: 'wallet', subtype: 'cash', openingBalance: paise(0) }),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    const failed = a.ok ? b : a;
    expect(!failed.ok && failed.error.rule).toBe('name_taken');
    expect(await s.accounts.listActive()).toHaveLength(1);
  });

  test('record into an account created by the write queued just before it succeeds', async () => {
    const salary = await category('Salary');
    // A create draws two IDs (the account, then its start row, drawn even when no start row is written),
    // so the next create's account gets the ID two after this one.
    const probe = await newAccount('Cash', 'cash', 0);
    const nextId = `00000000-0000-4000-8000-${String(Number(probe.slice(-12)) + 2).padStart(12, '0')}`;
    // Not awaited: an outside-the-slot read of the accounts would not find nextId and return not_found.
    const created = s.accounts.create({ name: 'Wallet', subtype: 'cash', openingBalance: paise(0) });
    const recorded = s.transactions.record({
      chip: 'Received',
      amount: paise(5000),
      date: '2026-08-16',
      accountId: nextId,
      categoryId: salary.id,
    });
    expect(await created).toEqual({ ok: true, value: nextId });
    expect(await recorded).toMatchObject({ ok: true });
    expect(unwrap(await s.accounts.balance(nextId))).toBe(5000);
  });
});

describe('CategoryService.list', () => {
  test('filters by kind and hides system categories unless asked', async () => {
    const outs = await s.categories.list({ kind: 'out' });
    expect(outs.every((c) => c.kind === 'out' && !c.isSystem)).toBe(true);
    expect(outs.map((c) => c.name)).toContain('Food & Groceries');
    expect(outs.map((c) => c.name)).not.toContain('Salary');
    const all = await s.categories.list({ includeSystem: true });
    expect(all.map((c) => c.id)).toEqual(expect.arrayContaining(['interest', 'not_recorded']));
    expect((await s.categories.list()).some((c) => c.isSystem)).toBe(false);
  });
});

describe('Review Focus 2: "today" is the device local date', () => {
  test('an entry at 00:20 IST on the 16th is accepted with the system clock, and refused on a UTC-date clock', async () => {
    await db.close();
    // 2026-08-15T19:00:00Z is 2026-08-16 00:30 in IST (+05:30): the UTC date is still the 15th.
    const instant = new Date('2026-08-15T19:00:00Z');
    instant.getTimezoneOffset = () => -330;
    s = await open(createSystemClock(() => instant));
    const entry = async () => {
      const cash = await newAccount('Cash', 'cash', 100000);
      const food = await category('Food & Groceries');
      return s.transactions.record({ chip: 'Spent', amount: paise(100), date: '2026-08-16', time: '00:20', accountId: cash, categoryId: food.id });
    };
    expect((await entry()).ok).toBe(true);

    const utcClock: Clock = { today: () => '2026-08-15', nowTime: () => '19:00', nowTimestamp: () => '2026-08-15T19:00:00+00:00' };
    await db.close();
    s = await open(utcClock);
    expect(await entry()).toMatchObject({ ok: false, error: { rule: 'date_in_future' } });
  });
});

describe('record with payees (phase-2 Task 15, FX-44, G-33)', () => {
  let cash: AccountId;
  let food: Category;
  let eating: Category;
  beforeEach(async () => {
    cash = await newAccount('Cash', 'cash', 500000);
    food = await category('Food & Groceries');
    eating = await category('Eating Out');
  });
  const spentAt = (payeeName: string | undefined, categoryId = food.id): RecordTransactionCommand => ({
    chip: 'Spent',
    amount: paise(1000),
    date: '2026-08-16',
    accountId: cash,
    categoryId,
    ...(payeeName === undefined ? {} : { payeeName }),
  });
  const payees = () =>
    db.all<{ id: string; name: string; times_used: number; usual_category_id: string | null }>('SELECT * FROM payees ORDER BY name');

  test('a new payee is created with times_used 1, first_seen = last_seen = now, usual category = this category', async () => {
    const id = unwrap(await s.transactions.record(spentAt('Fresh Mart')));
    const [p] = await db.all<Record<string, unknown>>('SELECT * FROM payees');
    expect(p).toMatchObject({
      name: 'Fresh Mart',
      normalized_name: 'fresh mart',
      times_used: 1,
      first_seen: AT,
      last_seen: AT,
      usual_category_id: food.id,
    });
    expect(unwrap(await s.transactions.get(id)).payeeId).toBe(p.id);
  });

  test('FX-44: "fresh mart" when "Fresh Mart" exists resolves to the one payee, times_used 2', async () => {
    unwrap(await s.transactions.record(spentAt('Fresh Mart')));
    const second = unwrap(await s.transactions.record(spentAt('  fresh   mart!')));
    const rows = await payees();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Fresh Mart', times_used: 2 });
    expect(unwrap(await s.transactions.get(second)).payeeId).toBe(rows[0].id);
  });

  test('G-33: usual_category_id follows the last category used', async () => {
    unwrap(await s.transactions.record(spentAt('Fresh Mart', food.id)));
    unwrap(await s.transactions.record(spentAt('Fresh Mart', eating.id)));
    expect((await payees())[0]).toMatchObject({ usual_category_id: eating.id, times_used: 2 });
  });

  test('a Moved entry with a payee keeps the usual category of an existing payee', async () => {
    const bank = await newAccount('Bank', 'bank', 500000);
    unwrap(await s.transactions.record(spentAt('Ravi')));
    unwrap(
      await s.transactions.record({ chip: 'Moved', amount: paise(100), date: '2026-08-16', accountId: cash, destinationAccountId: bank, payeeName: 'Ravi' }),
    );
    expect((await payees())[0]).toMatchObject({ usual_category_id: food.id, times_used: 2 });
  });

  test('a failed record leaves no payee row and no version bump', async () => {
    const before = await version();
    expect(await s.transactions.record({ ...spentAt('Fresh Mart'), date: '2026-08-17' })).toMatchObject({
      ok: false,
      error: { rule: 'date_in_future' },
    });
    expect(await payees()).toEqual([]);
    expect(await version()).toBe(before);
  });

  test('a failed record leaves an existing payee unchanged', async () => {
    unwrap(await s.transactions.record(spentAt('Fresh Mart')));
    const before = await db.all('SELECT * FROM payees');
    expect((await s.transactions.record({ ...spentAt('fresh mart', eating.id), amount: paise(0) })).ok).toBe(false);
    expect(await db.all('SELECT * FROM payees')).toEqual(before);
  });

  test('a payee name over 60 characters is payee_name_length; a blank one records no payee', async () => {
    expect(await s.transactions.record(spentAt('x'.repeat(61)))).toMatchObject({ ok: false, error: { rule: 'payee_name_length' } });
    const id = unwrap(await s.transactions.record(spentAt('   ')));
    expect(unwrap(await s.transactions.get(id)).payeeId).toBeNull();
    expect(await payees()).toEqual([]);
  });

  test('two records of one new payee, not awaited, give one payee row with times_used 2', async () => {
    const [a, b] = await Promise.all([s.transactions.record(spentAt('Fresh Mart')), s.transactions.record(spentAt('FRESH MART'))]);
    expect(a.ok && b.ok).toBe(true);
    expect(await payees()).toEqual([expect.objectContaining({ times_used: 2 })]);
  });
});

/** Every payee's times_used equals the number of rows that name it. */
async function payeeUsesConsistent(): Promise<void> {
  const mismatched = await db.all(
    'SELECT p.id FROM payees p WHERE p.times_used <> (SELECT COUNT(*) FROM transactions t WHERE t.payee_id = p.id)',
  );
  expect(mismatched).toEqual([]);
}

describe('edit, delete and duplicate (phase-2 Task 15, doc 26 §1, D-22)', () => {
  const LATER = '2026-08-16T12:30:00+05:30';
  let cash: AccountId;
  let bank: AccountId;
  let food: Category;
  let eating: Category;
  let salary: Category;
  beforeEach(async () => {
    cash = await newAccount('Cash', 'cash', 500000);
    bank = await newAccount('Bank', 'bank', 1000000);
    food = await category('Food & Groceries');
    eating = await category('Eating Out');
    salary = await category('Salary');
  });

  /** Re-creates the services on the same database with a later clock, so a write stamps a new updated_at and last_seen. */
  const later = async () => {
    const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:30', nowTimestamp: () => LATER };
    let n = 1000;
    s = unwrap(await createServices({ db, clock, newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` }));
  };
  const spend = async (amount: number, payeeName?: string, categoryId = food.id, accountId = cash): Promise<Transaction> => {
    const id = unwrap(
      await s.transactions.record({
        chip: 'Spent',
        amount: paise(amount),
        date: '2026-08-16',
        accountId,
        categoryId,
        ...(payeeName === undefined ? {} : { payeeName }),
      }),
    );
    return unwrap(await s.transactions.get(id));
  };
  const payee = async (name: string) => (await payeeRepository(db).findByNormalized(name.toLowerCase()))!;
  /** A `back` row written through the Writer directly, to set up exact rows (the service path is `recordMoneyBack`). */
  let backCount = 0;
  const backOf = async (parent: Transaction, amount: number, payeeId: string | null = null): Promise<Transaction> => {
    const row: Transaction = {
      ...parent,
      id: `00000000-0000-4000-9000-${String(++backCount).padStart(12, '0')}`,
      kind: 'back',
      amount: paise(amount),
      fromAccountId: null,
      toAccountId: parent.fromAccountId,
      categoryId: null,
      payeeId,
      essential: null,
      repeating: null,
      backOfId: parent.id,
    };
    const w = createWriter(db, { clock: fixedClock });
    unwrap(
      await w.write({ touchedAccountIds: [row.toAccountId!], insertedTransactions: [row] }, (ex) => transactionRepository(ex).insert(row)),
    );
    return row;
  };

  describe('payee on edit', () => {
    test('unchanged payee and an amount edit: times_used and last_seen unchanged, no payee write', async () => {
      const t = await spend(1000, 'Fresh Mart');
      const before = await payee('Fresh Mart');
      await later();
      unwrap(await s.transactions.edit(t.id, { amount: paise(2000), expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Fresh Mart')).toEqual(before);
      expect(unwrap(await s.transactions.get(t.id))).toMatchObject({ amount: 2000, payeeId: before.id, updatedAt: LATER });
      expect(unwrap(await s.accounts.balance(cash))).toBe(498000);
    });

    test('the same payee typed differently is the same payee: no payee write', async () => {
      const t = await spend(1000, 'Fresh Mart');
      const before = await payee('Fresh Mart');
      await later();
      unwrap(await s.transactions.edit(t.id, { payeeName: 'FRESH mart', note: 'x', expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Fresh Mart')).toEqual(before);
    });

    test('unchanged payee with a new category: usual_category_id changes, times_used and last_seen unchanged', async () => {
      const t = await spend(1000, 'Fresh Mart');
      const before = await payee('Fresh Mart');
      await later();
      unwrap(await s.transactions.edit(t.id, { categoryId: eating.id, expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Fresh Mart')).toEqual({ ...before, usualCategoryId: eating.id });
    });

    test('payee changed A to a new B: A loses 1; B is created with 1 use, last_seen now and the usual category', async () => {
      const t = await spend(1000, 'Shop A');
      await spend(500, 'Shop A');
      const a = await payee('Shop A');
      await later();
      unwrap(await s.transactions.edit(t.id, { payeeName: 'Shop B', expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Shop A')).toEqual({ ...a, timesUsed: 1 });
      expect(await payee('Shop B')).toMatchObject({ timesUsed: 1, firstSeen: LATER, lastSeen: LATER, usualCategoryId: food.id });
      expect(unwrap(await s.transactions.get(t.id)).payeeId).toBe((await payee('Shop B')).id);
      await payeeUsesConsistent();
    });

    test('payee changed A to an existing B: B gains 1, last_seen and usual category follow the edited row', async () => {
      const t = await spend(1000, 'Shop A');
      await spend(500, 'Shop B', eating.id);
      const a = await payee('Shop A');
      const b = await payee('Shop B');
      await later();
      unwrap(await s.transactions.edit(t.id, { payeeName: 'shop b', expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Shop A')).toEqual({ ...a, timesUsed: 0 });
      expect(await payee('Shop B')).toEqual({ ...b, timesUsed: 2, lastSeen: LATER, usualCategoryId: food.id });
      await payeeUsesConsistent();
    });

    test('payee removed: A loses 1; the row has no payee', async () => {
      const t = await spend(1000, 'Shop A');
      const a = await payee('Shop A');
      await later();
      unwrap(await s.transactions.edit(t.id, { payeeName: null, expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Shop A')).toEqual({ ...a, timesUsed: 0 });
      expect(unwrap(await s.transactions.get(t.id)).payeeId).toBeNull();
    });

    test('a payee added to a row that had none is upserted as in record', async () => {
      const t = await spend(1000);
      await later();
      unwrap(await s.transactions.edit(t.id, { payeeName: 'Shop A', expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Shop A')).toMatchObject({ timesUsed: 1, lastSeen: LATER, usualCategoryId: food.id });
    });

    test('times_used never falls below 0', async () => {
      const t = await spend(1000, 'Shop A');
      const a = await payee('Shop A');
      await payeeRepository(db).update({ ...a, timesUsed: 0 }); // a drifted counter
      await later();
      unwrap(await s.transactions.edit(t.id, { payeeName: null, expectedUpdatedAt: t.updatedAt }));
      expect(await payee('Shop A')).toMatchObject({ timesUsed: 0 });
    });

    test('an edit that fails validation changes no payee', async () => {
      const t = await spend(1000, 'Shop A');
      const before = await db.all('SELECT * FROM payees');
      expect((await s.transactions.edit(t.id, { payeeName: 'Shop B', date: '2026-08-17', expectedUpdatedAt: t.updatedAt })).ok).toBe(false);
      expect(await db.all('SELECT * FROM payees')).toEqual(before);
    });
  });

  describe('edit rules', () => {
    test('T-77: Spent edited to Moved nulls the category and flags; then to Received nulls the source account', async () => {
      const t = await spend(1000);
      await later();
      unwrap(await s.transactions.edit(t.id, { kind: 'move', toAccountId: bank, expectedUpdatedAt: t.updatedAt }));
      const moved = unwrap(await s.transactions.get(t.id));
      expect(moved).toMatchObject({ kind: 'move', fromAccountId: cash, toAccountId: bank, categoryId: null, essential: null, repeating: null });
      unwrap(await s.transactions.edit(t.id, { kind: 'in', categoryId: salary.id, expectedUpdatedAt: moved.updatedAt }));
      expect(unwrap(await s.transactions.get(t.id))).toMatchObject({
        kind: 'in',
        fromAccountId: null,
        toAccountId: bank,
        categoryId: salary.id,
        essential: null,
        repeating: null,
      });
      expect(unwrap(await s.accounts.balance(cash))).toBe(500000);
      expect(unwrap(await s.accounts.balance(bank))).toBe(1001000);
    });

    test('T-78: a Moved edited to the same account on both sides is self_transfer and stores nothing', async () => {
      const id = unwrap(
        await s.transactions.record({ chip: 'Moved', amount: paise(100), date: '2026-08-16', accountId: cash, destinationAccountId: bank }),
      );
      const t = unwrap(await s.transactions.get(id));
      const v = await version();
      expect(await s.transactions.edit(id, { toAccountId: cash, expectedUpdatedAt: t.updatedAt })).toMatchObject({
        ok: false,
        error: { rule: 'self_transfer' },
      });
      expect(unwrap(await s.transactions.get(id))).toEqual(t);
      expect(await version()).toBe(v);
    });

    test('an edit that changes the account moves both balances (INV-01 holds)', async () => {
      const t = await spend(1000);
      unwrap(await s.transactions.edit(t.id, { fromAccountId: bank, expectedUpdatedAt: t.updatedAt }));
      expect(unwrap(await s.accounts.balance(cash))).toBe(500000);
      expect(unwrap(await s.accounts.balance(bank))).toBe(999000);
    });

    test('FX-50: an old row on an archived account stays editable; choosing an archived account is refused', async () => {
      const t = await spend(1000);
      const other = await spend(100, undefined, food.id, bank);
      const stored = (await accountRepository(db).getById(cash))!;
      await accountRepository(db).update({ ...stored, isArchived: true });
      unwrap(await s.transactions.edit(t.id, { amount: paise(1500), expectedUpdatedAt: t.updatedAt }));
      expect(await s.transactions.edit(other.id, { fromAccountId: cash, expectedUpdatedAt: other.updatedAt })).toMatchObject({
        ok: false,
        error: { rule: 'archive_account_selected' },
      });
    });

    test('a stale expectedUpdatedAt is stale_write, stores nothing and writes no diagnostics row', async () => {
      const t = await spend(1000, 'Shop A');
      await later();
      unwrap(await s.transactions.edit(t.id, { note: 'first', expectedUpdatedAt: t.updatedAt }));
      const v = await version();
      expect(await s.transactions.edit(t.id, { amount: paise(5), payeeName: 'Shop B', expectedUpdatedAt: t.updatedAt })).toMatchObject({
        ok: false,
        error: { type: 'ConstraintViolation', rule: 'stale_write' },
      });
      expect(unwrap(await s.transactions.get(t.id))).toMatchObject({ amount: 1000, note: 'first' });
      expect(await version()).toBe(v);
      expect(await db.all('SELECT * FROM diagnostics_log')).toEqual([]);
      expect(await payeeRepository(db).findByNormalized('shop b')).toBeNull();
    });

    test('edit of an unknown id is not_found', async () => {
      expect(await s.transactions.edit('ghost', { amount: paise(5), expectedUpdatedAt: AT })).toMatchObject({
        ok: false,
        error: { rule: 'not_found' },
      });
    });

    test('edit of a start row is start_row and changes nothing (doc 04 §6: only through the account, EX-08)', async () => {
      const [start] = await transactionRepository(db).listTouching([cash]);
      expect(start.kind).toBe('start');
      const v = await version();
      expect(await s.transactions.edit(start.id, { amount: paise(1), expectedUpdatedAt: start.updatedAt })).toMatchObject({
        ok: false,
        error: { type: 'ConstraintViolation', rule: 'start_row' },
      });
      expect(await transactionRepository(db).getById(start.id)).toEqual(start);
      expect(await version()).toBe(v);
    });

    test('a row whose payee row is missing (drift) is not_found on edit and delete, and nothing changes', async () => {
      const t = await spend(1000, 'Shop A');
      await db.run('PRAGMA foreign_keys = OFF');
      await db.run('DELETE FROM payees');
      await db.run('PRAGMA foreign_keys = ON');
      const v = await version();
      expect(await s.transactions.edit(t.id, { payeeName: null, expectedUpdatedAt: t.updatedAt })).toMatchObject({
        ok: false,
        error: { type: 'NotFound', entity: 'payee', id: t.payeeId },
      });
      expect(await s.transactions.delete(t.id, false)).toMatchObject({ ok: false, error: { type: 'NotFound', entity: 'payee' } });
      expect(await s.transactions.duplicate(t.id)).toMatchObject({ ok: false, error: { type: 'NotFound', entity: 'payee' } });
      expect(await transactionRepository(db).getById(t.id)).toEqual(t);
      expect(await version()).toBe(v);
    });

    test('two backs of one amount get distinct ids', async () => {
      const parent = await spend(1000);
      const a = await backOf(parent, 100);
      const b = await backOf(parent, 100);
      expect(a.id).not.toBe(b.id);
    });

    test('edit of a parent below its refunds is below_refunded; equal passes; the back link survives (D-22)', async () => {
      const parent = await spend(1000);
      await backOf(parent, 400);
      expect(await s.transactions.edit(parent.id, { amount: paise(399), expectedUpdatedAt: parent.updatedAt })).toMatchObject({
        ok: false,
        error: { rule: 'below_refunded' },
      });
      unwrap(await s.transactions.edit(parent.id, { amount: paise(400), expectedUpdatedAt: parent.updatedAt }));
      expect((await transactionRepository(db).listBacksOf(parent.id)).map((b) => b.backOfId)).toEqual([parent.id]);
    });

    test('a back row can be edited up to its parent, keeps its link, and cannot pass the parent', async () => {
      const parent = await spend(1000);
      const back = await backOf(parent, 400);
      unwrap(await s.transactions.edit(back.id, { amount: paise(1000), expectedUpdatedAt: back.updatedAt }));
      const edited = unwrap(await s.transactions.get(back.id));
      expect(edited).toMatchObject({ amount: 1000, backOfId: parent.id });
      expect(await s.transactions.edit(back.id, { amount: paise(1001), expectedUpdatedAt: edited.updatedAt })).toMatchObject({
        ok: false,
        error: { rule: 'back_exceeds_parent' },
      });
    });
  });

  describe('delete', () => {
    test('a plain row is deleted, its balance restores and its payee loses one use', async () => {
      const t = await spend(1000, 'Shop A');
      await spend(10, 'Shop A');
      expect(unwrap(await s.transactions.delete(t.id, false))).toEqual({ deletedIds: [t.id], linkedDeleted: 0 });
      expect(await transactionRepository(db).getById(t.id)).toBeNull();
      expect(unwrap(await s.accounts.balance(cash))).toBe(499990);
      expect(await payee('Shop A')).toMatchObject({ timesUsed: 1 });
      await payeeUsesConsistent();
    });

    test('a parent with a back is ReferenceInUse count 1 unconfirmed; confirmed, both go and balances restore', async () => {
      const parent = await spend(1000, 'Shop A');
      const back = await backOf(parent, 400);
      const v = await version();
      expect(await s.transactions.delete(parent.id, false)).toMatchObject({
        ok: false,
        error: { type: 'ReferenceInUse', entity: 'transaction', count: 1 },
      });
      expect(await version()).toBe(v);
      expect(await transactionRepository(db).getById(back.id)).not.toBeNull();
      const out = unwrap(await s.transactions.delete(parent.id, true));
      expect(new Set(out.deletedIds)).toEqual(new Set([parent.id, back.id]));
      expect(out.linkedDeleted).toBe(1);
      expect(await transactionRepository(db).getById(parent.id)).toBeNull();
      expect(await transactionRepository(db).getById(back.id)).toBeNull();
      expect(unwrap(await s.accounts.balance(cash))).toBe(500000);
      expect(await payee('Shop A')).toMatchObject({ timesUsed: 0 });
    });

    test('a cascaded back with the same payee: the payee loses one use per deleted row, in one payee write', async () => {
      const parent = await spend(1000, 'Shop A');
      await spend(10, 'Shop A');
      const a = await payee('Shop A');
      // The back is written directly, so its use is counted by hand: 3 rows now name Shop A.
      await backOf(parent, 400, a.id);
      await payeeRepository(db).update({ ...a, timesUsed: 3 });
      await payeeUsesConsistent();
      unwrap(await s.transactions.delete(parent.id, true));
      expect(await payee('Shop A')).toMatchObject({ timesUsed: 1 });
      await payeeUsesConsistent();
    });

    test('D-22 group members: ReferenceInUse unconfirmed; confirmed, every member goes and balances restore', async () => {
      const a = await spend(1000, 'Shop A');
      const b = await spend(300, undefined, food.id, bank);
      const c = await spend(50); // not in the group
      await db.run('UPDATE transactions SET group_id = ? WHERE id IN (?, ?)', ['group-1', a.id, b.id]);
      const v = await version();
      expect(await s.transactions.delete(b.id, false)).toMatchObject({
        ok: false,
        error: { type: 'ReferenceInUse', entity: 'transaction', count: 1 },
      });
      expect(await version()).toBe(v);
      expect(await transactionRepository(db).getById(a.id)).not.toBeNull();
      const out = unwrap(await s.transactions.delete(b.id, true));
      expect(out).toEqual({ deletedIds: [b.id, a.id], linkedDeleted: 1 });
      expect(await transactionRepository(db).getById(a.id)).toBeNull();
      expect(await transactionRepository(db).getById(b.id)).toBeNull();
      expect(await transactionRepository(db).getById(c.id)).not.toBeNull();
      expect(unwrap(await s.accounts.balance(cash))).toBe(499950);
      expect(unwrap(await s.accounts.balance(bank))).toBe(1000000);
      expect(await payee('Shop A')).toMatchObject({ timesUsed: 0 });
    });

    test('a back alone is deleted without confirmation', async () => {
      const parent = await spend(1000);
      const back = await backOf(parent, 400);
      expect(unwrap(await s.transactions.delete(back.id, false))).toEqual({ deletedIds: [back.id], linkedDeleted: 0 });
      expect(await transactionRepository(db).getById(parent.id)).not.toBeNull();
    });

    test('a start row is start_row and stays', async () => {
      const [start] = await transactionRepository(db).listTouching([cash]);
      expect(start.kind).toBe('start');
      expect(await s.transactions.delete(start.id, true)).toMatchObject({
        ok: false,
        error: { type: 'ConstraintViolation', rule: 'start_row', message: 'A starting balance goes only with its account' },
      });
      expect(await transactionRepository(db).getById(start.id)).toEqual(start);
    });

    test('a stale expectedUpdatedAt is stale_write; an unknown id is not_found', async () => {
      const t = await spend(1000);
      expect(await s.transactions.delete(t.id, false, '2026-01-01T00:00:00+05:30')).toMatchObject({
        ok: false,
        error: { rule: 'stale_write' },
      });
      expect(await transactionRepository(db).getById(t.id)).not.toBeNull();
      expect(await s.transactions.delete('ghost', false)).toMatchObject({ ok: false, error: { rule: 'not_found' } });
    });
  });

  describe('duplicate', () => {
    test('FX-09: the copy is dated today at now, has no links, and its payee gains one use', async () => {
      const parent = await spend(1000, 'Shop A');
      await later();
      const copyId = unwrap(await s.transactions.duplicate(parent.id));
      expect(copyId).not.toBe(parent.id);
      expect(unwrap(await s.transactions.get(copyId))).toMatchObject({
        kind: 'out',
        amount: 1000,
        date: '2026-08-16',
        time: '12:30',
        fromAccountId: cash,
        categoryId: food.id,
        payeeId: parent.payeeId,
        backOfId: null,
        groupId: null,
        commitmentId: null,
        createdAt: LATER,
        updatedAt: LATER,
      });
      expect(await payee('Shop A')).toMatchObject({ timesUsed: 2, lastSeen: LATER });
      expect(unwrap(await s.accounts.balance(cash))).toBe(498000);
      await payeeUsesConsistent();
    });

    test('a back or start row cannot be copied', async () => {
      const parent = await spend(1000);
      const back = await backOf(parent, 400);
      expect(await s.transactions.duplicate(back.id)).toMatchObject({ ok: false, error: { rule: 'duplicate_not_allowed' } });
      const [start] = await transactionRepository(db).listTouching([bank]);
      expect(await s.transactions.duplicate(start.id)).toMatchObject({ ok: false, error: { rule: 'duplicate_not_allowed' } });
    });
  });

  test('every write path keeps times_used equal to the rows that name the payee', async () => {
    const a = await spend(1000, 'Shop A');
    const b = await spend(500, 'Shop B');
    unwrap(await s.transactions.edit(a.id, { payeeName: 'Shop B', expectedUpdatedAt: a.updatedAt }));
    unwrap(await s.transactions.duplicate(b.id));
    unwrap(await s.transactions.delete(b.id, false));
    await payeeUsesConsistent();
  });
});

describe('createServices wiring (Phase 5 T14)', () => {
  it('exposes the bill service on the same database: a bill created there is listed and promised', async () => {
    await newAccount('Bank', 'bank', 10_000_000);
    const rent = await category('Home & Rent');
    const id = unwrap(
      await s.commitments.create({
        name: 'Rent', kind: 'out', categoryId: rent.id, expected: paise(1_500_000), cadence: 'monthly', nextDue: '2026-08-25',
      }),
    );
    expect((await s.commitments.list()).map((b) => b.commitment.id)).toEqual([id]);
    expect((await s.plan.home()).promised.value).toBe(1_500_000);
  });
});
