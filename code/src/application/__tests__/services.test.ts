/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import type { AccountId, Category } from '../../domain/entities';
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
