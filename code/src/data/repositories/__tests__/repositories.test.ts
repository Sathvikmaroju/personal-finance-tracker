/** @jest-environment node */
/// <reference types="node" />
import type { Account, BalanceCheck, Category, Transaction } from '../../../domain/entities';
import { MoneyIntegrityError, paise } from '../../../domain/money';
import type { Clock, IdGenerator } from '../../../domain/time';
import { countingExecutor } from '../../../testfixtures/countingExecutor';
import { initializeDatabase } from '../../bootstrap';
import { openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../sqlite/sqlDatabase';
import { accountRepository, accountSnapshot, mapAccountRow } from '../accountRepository';
import { balanceCheckRepository, balanceCheckSnapshot } from '../balanceCheckRepository';
import { categoryRepository } from '../categoryRepository';
import { diagnosticsRepository } from '../diagnosticsRepository';
import { metaRepository } from '../metaRepository';
import { RowDecodeError } from '../rowDecodeError';
import { preferencesRepository, withBufferPaise } from '../preferencesRepository';
import { mapTransactionRow, transactionRepository } from '../transactionRepository';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const account = (over: Partial<Account> & Pick<Account, 'id' | 'name'>): Account => ({
  icon: 'wallet',
  class: 'asset',
  subtype: 'bank',
  countsAsAvailable: true,
  dueDay: null,
  isSystem: false,
  isArchived: false,
  isPrivate: false,
  sortOrder: 1,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const BANK = idFor(101);
const CASH = idFor(102);
const CARD = idFor(103);
const OLD = idFor(104);
const bank = account({ id: BANK, name: 'Bank', sortOrder: 2 });
const cash = account({ id: CASH, name: 'Cash', subtype: 'cash', sortOrder: 1, isPrivate: true });
const card = account({
  id: CARD,
  name: 'Card',
  class: 'owed',
  subtype: 'card',
  countsAsAvailable: false,
  dueDay: 20,
  sortOrder: 3,
});
const archived = account({ id: OLD, name: 'Old', isArchived: true, sortOrder: 4 });

const tx = (over: Partial<Transaction> & Pick<Transaction, 'id' | 'kind' | 'amount'>): Transaction => ({
  date: '2026-08-16',
  time: null,
  fromAccountId: null,
  toAccountId: null,
  categoryId: null,
  payeeId: null,
  note: null,
  essential: null,
  repeating: null,
  backOfId: null,
  commitmentId: null,
  groupId: null,
  outsideLabel: null,
  excludeFromTypical: false,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const txRow = (over: Record<string, unknown> = {}) => ({
  id: 't',
  kind: 'out',
  amount_paise: 300000,
  date: '2026-08-16',
  time: null,
  from_account_id: BANK,
  to_account_id: null,
  category_id: 'c',
  payee_id: null,
  note: null,
  essential: 1,
  repeating: 0,
  back_of_id: null,
  commitment_id: null,
  group_id: null,
  outside_label: null,
  exclude_from_typical: 0,
  created_at: AT,
  updated_at: AT,
  ...over,
});

let db: SqlDatabase;
let food: Category;
let salary: Category;
let spend3000: Transaction;

async function freshDb(): Promise<SqlDatabase> {
  const d = openNodeSqliteDatabase(':memory:');
  const r = await initializeDatabase(d, { clock, newId: counterIds() });
  expect(r.ok).toBe(true);
  return d;
}

beforeEach(async () => {
  db = await freshDb();
  const cats = await categoryRepository(db).list();
  food = cats.find((c) => c.name === 'Food & Groceries')!;
  salary = cats.find((c) => c.kind === 'in')!;
  spend3000 = tx({
    id: idFor(201),
    kind: 'out',
    amount: paise(300000),
    time: '13:45',
    fromAccountId: BANK,
    categoryId: food.id,
    note: 'weekly shop',
    essential: true,
    repeating: false,
  });
  for (const a of [bank, cash, card, archived]) await accountRepository(db).insert(a);
});

afterEach(async () => {
  await db.close();
});

describe('accountRepository', () => {
  test('accountSnapshot equals the stored row read by SELECT * (all 13 columns; review item 2)', async () => {
    for (const a of [bank, cash, card, archived]) {
      const row = await db.get<Record<string, unknown>>('SELECT * FROM accounts WHERE id = ?', [a.id]);
      expect(Object.keys(row!)).toHaveLength(13);
      expect(accountSnapshot(a)).toEqual({ ...row });
    }
  });

  test('round-trips every field, including booleans and nulls', async () => {
    const repo = accountRepository(db);
    expect(await repo.getById(BANK)).toEqual(bank);
    expect(await repo.getById(CASH)).toEqual(cash); // isPrivate true
    expect(await repo.getById(CARD)).toEqual(card); // dueDay 20, owed, countsAsAvailable false
    expect(await repo.getById(OLD)).toEqual(archived); // isArchived true
    expect(await repo.getById(idFor(999))).toBeNull();
  });

  test('stores booleans as 0 and 1', async () => {
    expect(
      await db.get('SELECT is_private, is_archived, counts_as_available, due_day FROM accounts WHERE id = ?', [CASH]),
    ).toEqual({ is_private: 1, is_archived: 0, counts_as_available: 1, due_day: null });
  });

  test('listAll returns system rows too, ordered by id', async () => {
    const ids = (await accountRepository(db).listAll()).map((a) => a.id);
    expect(ids).toEqual([...ids].sort());
    expect(ids).toEqual(expect.arrayContaining(['starting_balance', 'outside', BANK, CASH, CARD, OLD]));
    expect(ids).toHaveLength(6);
  });

  test('listActiveUser hides system and archived accounts and orders by sort_order', async () => {
    expect((await accountRepository(db).listActiveUser()).map((a) => a.id)).toEqual([CASH, BANK, CARD]);
  });

  test('activeNames lists non-archived names, as the unique index sees them', async () => {
    const names = await accountRepository(db).activeNames();
    expect([...names].sort()).toEqual(['Bank', 'Card', 'Cash', 'Somewhere else (not tracked)', 'StartingBalance']);
    expect(names).not.toContain('Old');
  });

  test('nextSortOrder is one past the highest user sort_order, and 1 when there are none', async () => {
    expect(await accountRepository(db).nextSortOrder()).toBe(5);
    const empty = await freshDb();
    expect(await accountRepository(empty).nextSortOrder()).toBe(1);
    await empty.close();
  });

  test('a stored value that is not a boolean 0/1 fails loudly in the mapper', () => {
    const row = {
      id: 'x',
      name: 'X',
      icon: 'wallet',
      class: 'asset',
      subtype: 'bank',
      counts_as_available: 2,
      due_day: null,
      is_system: 0,
      is_archived: 0,
      is_private: 0,
      sort_order: 1,
      created_at: AT,
      updated_at: AT,
    };
    expect(() => mapAccountRow(row as never)).toThrow();
  });
});

describe('categoryRepository', () => {
  const custom: Category = {
    id: idFor(301),
    name: 'Pets',
    icon: 'paw',
    kind: 'out',
    essentialDefault: true,
    repeatingDefault: true,
    isSystem: false,
    sortOrder: 40,
    createdAt: AT,
    updatedAt: AT,
  };

  test('round-trips a category exactly', async () => {
    await categoryRepository(db).insert(custom);
    expect(await categoryRepository(db).getById(custom.id)).toEqual(custom);
    expect(await categoryRepository(db).getById('nope')).toBeNull();
  });

  test('maps a system category', async () => {
    expect(await categoryRepository(db).getById('interest')).toEqual({
      id: 'interest',
      name: 'Interest & charges',
      icon: 'interest',
      kind: 'out',
      essentialDefault: true,
      repeatingDefault: true,
      isSystem: true,
      sortOrder: 0,
      createdAt: AT,
      updatedAt: AT,
    });
  });

  test('list filters by kind and by includeSystem; the default hides system rows', async () => {
    const repo = categoryRepository(db);
    const all = await repo.list();
    expect(all.some((c) => c.isSystem)).toBe(false);
    expect(all).toHaveLength(14);
    const withSystem = await repo.list({ includeSystem: true });
    expect(withSystem.map((c) => c.id)).toEqual(expect.arrayContaining(['interest', 'not_recorded']));
    expect(withSystem).toHaveLength(16);
    const incomeOnly = await repo.list({ kind: 'in' });
    expect(incomeOnly.length).toBeGreaterThan(0);
    expect(incomeOnly.every((c) => c.kind === 'in')).toBe(true);
    const outSystem = await repo.list({ kind: 'out', includeSystem: true });
    expect(outSystem.every((c) => c.kind === 'out')).toBe(true);
    expect(outSystem.map((c) => c.id)).toContain('interest');
  });

  test('list is ordered by sort_order, then id', async () => {
    const list = await categoryRepository(db).list({ includeSystem: true });
    const keys = list.map((c) => [c.sortOrder, c.id] as const);
    const sorted = [...keys].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
    expect(keys).toEqual(sorted);
  });
});

describe('transactionRepository', () => {
  test('round-trips an out transaction exactly (T-02 values)', async () => {
    await transactionRepository(db).insert(spend3000);
    expect(await transactionRepository(db).getById(spend3000.id)).toEqual(spend3000);
    expect(await transactionRepository(db).getById('nope')).toBeNull();
  });

  test('stores essential/repeating as 0/1 and the amount as an INTEGER', async () => {
    await transactionRepository(db).insert(spend3000);
    expect(
      await db.get(
        'SELECT essential, repeating, typeof(amount_paise) AS t, from_account_id, to_account_id FROM transactions',
      ),
    ).toEqual({ essential: 1, repeating: 0, t: 'integer', from_account_id: BANK, to_account_id: null });
  });

  test('round-trips in, move, back, start and flagged rows with their nulls', async () => {
    const repo = transactionRepository(db);
    const salaryTx = tx({ id: idFor(202), kind: 'in', amount: paise(5000000), toAccountId: BANK, categoryId: salary.id });
    const move = tx({
      id: idFor(203),
      kind: 'move',
      amount: paise(500000),
      fromAccountId: BANK,
      toAccountId: CASH,
      groupId: 'g1',
      excludeFromTypical: true,
    });
    const start = tx({
      id: idFor(204),
      kind: 'start',
      amount: paise(10000000),
      fromAccountId: 'starting_balance',
      toAccountId: BANK,
    });
    await repo.insert(spend3000);
    const back = tx({ id: idFor(205), kind: 'back', amount: paise(50000), toAccountId: BANK, backOfId: spend3000.id });
    const flagged = tx({
      id: idFor(206),
      kind: 'out',
      amount: paise(1),
      fromAccountId: CASH,
      categoryId: food.id,
      essential: false,
      repeating: true,
    });
    const rows = [salaryTx, move, start, back, flagged];
    for (const t of rows) await repo.insert(t);
    for (const t of rows) expect(await repo.getById(t.id)).toEqual(t);
  });

  test('round-trips an outside label', async () => {
    const t = tx({
      id: idFor(207),
      kind: 'move',
      amount: paise(777),
      fromAccountId: BANK,
      toAccountId: 'outside',
      outsideLabel: 'Rent',
    });
    await transactionRepository(db).insert(t);
    expect(await transactionRepository(db).getById(t.id)).toEqual(t);
  });

  test('update rewrites every column of the row with that ID and reports 1 change (phase-2 Task 7)', async () => {
    const repo = transactionRepository(db);
    await repo.insert(spend3000);
    const other = tx({ id: idFor(209), kind: 'in', amount: paise(100), toAccountId: CASH, categoryId: salary.id });
    await repo.insert(other);
    const edited: Transaction = {
      ...spend3000,
      kind: 'move',
      amount: paise(123456),
      date: '2026-08-15',
      time: null,
      fromAccountId: CASH,
      toAccountId: BANK,
      categoryId: null,
      note: null,
      essential: null,
      repeating: null,
      groupId: 'g2',
      excludeFromTypical: true,
      updatedAt: '2026-08-16T13:00:00+05:30',
    };
    const before = (await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
    await repo.update(edited);
    expect((await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n - before).toBe(1);
    expect(await repo.getById(spend3000.id)).toEqual(edited);
    expect(await repo.getById(other.id)).toEqual(other);
  });

  test('update of a missing ID changes nothing', async () => {
    const before = (await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
    await transactionRepository(db).update(spend3000);
    expect((await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n - before).toBe(0);
    expect(await transactionRepository(db).listAll()).toEqual([]);
  });

  test('deleteById removes only that row', async () => {
    const repo = transactionRepository(db);
    const other = tx({ id: idFor(209), kind: 'in', amount: paise(100), toAccountId: CASH, categoryId: salary.id });
    await repo.insert(spend3000);
    await repo.insert(other);
    await repo.deleteById(spend3000.id);
    expect(await repo.getById(spend3000.id)).toBeNull();
    expect(await repo.listAll()).toEqual([other]);
  });

  test('deleteById of a parent that still has a back fails on the foreign key (back_of_id is ON DELETE RESTRICT)', async () => {
    const repo = transactionRepository(db);
    await repo.insert(spend3000);
    await repo.insert(tx({ id: idFor(210), kind: 'back', amount: paise(100), toAccountId: BANK, backOfId: spend3000.id }));
    await expect(repo.deleteById(spend3000.id)).rejects.toThrow(/FOREIGN KEY constraint failed/);
    expect(await repo.getById(spend3000.id)).toEqual(spend3000);
  });

  describe('queries', () => {
    const move = tx({ id: idFor(203), kind: 'move', amount: paise(500000), fromAccountId: BANK, toAccountId: CASH });
    const cashSpend = tx({
      id: idFor(206),
      kind: 'out',
      amount: paise(2000),
      fromAccountId: CASH,
      categoryId: '',
      essential: false,
      repeating: false,
    });
    const cardStart = tx({
      id: idFor(204),
      kind: 'start',
      amount: paise(1840000),
      fromAccountId: CARD,
      toAccountId: 'starting_balance',
    });
    const back = tx({ id: idFor(205), kind: 'back', amount: paise(50000), toAccountId: BANK, backOfId: idFor(201) });
    const back2 = tx({ id: idFor(208), kind: 'back', amount: paise(1000), toAccountId: BANK, backOfId: idFor(201) });

    beforeEach(async () => {
      const repo = transactionRepository(db);
      const spend = { ...cashSpend, categoryId: food.id };
      // Insert out of ID order on purpose.
      for (const t of [spend3000, back2, spend, move, cardStart, back]) await repo.insert(t);
    });

    test('listAll is ordered by id', async () => {
      expect((await transactionRepository(db).listAll()).map((t) => t.id)).toEqual(
        [spend3000, move, cardStart, back, cashSpend, back2].map((t) => t.id).sort(),
      );
    });

    test('listTouching returns rows that touch any given account, once each, ordered by id', async () => {
      const repo = transactionRepository(db);
      expect((await repo.listTouching([CASH])).map((t) => t.id)).toEqual([move.id, cashSpend.id]);
      expect((await repo.listTouching([BANK, CASH])).map((t) => t.id)).toEqual(
        [spend3000, move, back, cashSpend, back2].map((t) => t.id).sort(),
      );
      expect((await repo.listTouching([CARD])).map((t) => t.id)).toEqual([cardStart.id]);
      expect(await repo.listTouching([])).toEqual([]);
      expect(await repo.listTouching([idFor(999)])).toEqual([]);
    });

    test('listBacksOf returns only the back rows of that parent', async () => {
      const repo = transactionRepository(db);
      expect((await repo.listBacksOf(spend3000.id)).map((t) => t.id)).toEqual([back.id, back2.id]);
      expect(await repo.listBacksOf(cashSpend.id)).toEqual([]);
    });

    test('accountIdsWithStart returns the real account of each start row, never starting_balance', async () => {
      const startBank = tx({
        id: idFor(209),
        kind: 'start',
        amount: paise(10000000),
        fromAccountId: 'starting_balance',
        toAccountId: BANK,
      });
      await transactionRepository(db).insert(startBank);
      expect(await transactionRepository(db).accountIdsWithStart()).toEqual(new Set([CARD, BANK]));
    });
  });

  test('accountIdsWithStart is empty when no start rows exist', async () => {
    expect(await transactionRepository(db).accountIdsWithStart()).toEqual(new Set());
  });

  describe('Review Focus 5: a stored non-integer amount fails loudly and is never rounded', () => {
    test('a REAL amount_paise read back through getById, listAll or listTouching throws MoneyIntegrityError', async () => {
      const repo = transactionRepository(db);
      await repo.insert(spend3000);
      // The schema CHECK (typeof(amount_paise) = 'integer') is the first line of defence.
      await expect(db.run('UPDATE transactions SET amount_paise = 1.5 WHERE id = ?', [spend3000.id])).rejects.toThrow(
        /ck_tx_amount_paise_int/,
      );
      // Out of band: bypass CHECKs, as a corrupt file or a rogue writer would.
      await db.exec('PRAGMA ignore_check_constraints = ON');
      await db.run('UPDATE transactions SET amount_paise = 1.5 WHERE id = ?', [spend3000.id]);
      await db.exec('PRAGMA ignore_check_constraints = OFF');
      expect(await db.get('SELECT typeof(amount_paise) AS t FROM transactions WHERE id = ?', [spend3000.id])).toEqual({
        t: 'real',
      });
      await expect(repo.getById(spend3000.id)).rejects.toThrow(MoneyIntegrityError);
      await expect(repo.listAll()).rejects.toThrow(MoneyIntegrityError);
      await expect(repo.listTouching([BANK])).rejects.toThrow(MoneyIntegrityError);
      // The writer's lean INV-01 read (Task 4) decodes every amount through Money too.
      await expect(repo.balanceInputs([BANK])).rejects.toThrow(MoneyIntegrityError);
    });

    test('the row mapper rejects REAL, NaN, Infinity, string and null amounts and never rounds', () => {
      expect(mapTransactionRow(txRow({ amount_paise: 300000 }) as never).amount).toBe(300000);
      for (const bad of [1.5, 300000.0000001, Number.NaN, Infinity, 1e21, '300000', null, undefined]) {
        expect(() => mapTransactionRow(txRow({ amount_paise: bad }) as never)).toThrow();
      }
      expect(() => mapTransactionRow(txRow({ amount_paise: 1.5 }) as never)).toThrow(MoneyIntegrityError);
      expect(() => mapTransactionRow(txRow({ amount_paise: 1e21 }) as never)).toThrow(MoneyIntegrityError);
    });

    test('a stored non-0/1 flag fails loudly instead of becoming true', () => {
      expect(() => mapTransactionRow(txRow({ essential: 7 }) as never)).toThrow();
    });

    test('a stored kind outside the TransactionKind set fails loudly, naming the column and never the value', async () => {
      expect(() => mapTransactionRow(txRow({ kind: 'bogus-secret' }) as never)).toThrow(
        /^Stored value in transactions\.kind is not a known transaction kind$/,
      );
      const repo = transactionRepository(db);
      await repo.insert(spend3000);
      await db.exec('PRAGMA ignore_check_constraints = ON');
      await db.run("UPDATE transactions SET kind = 'bogus-secret' WHERE id = ?", [spend3000.id]);
      await db.exec('PRAGMA ignore_check_constraints = OFF');
      await expect(repo.getById(spend3000.id)).rejects.toThrow(/transactions\.kind/);
      await expect(repo.listAll()).rejects.toThrow(/transactions\.kind/);
      await expect(repo.getById(spend3000.id)).rejects.not.toThrow(/bogus-secret/);
    });
  });
});

describe('balanceCheckRepository', () => {
  const check = (n: number, over: Partial<BalanceCheck> = {}): BalanceCheck => ({
    id: idFor(n),
    accountId: BANK,
    checkedAt: AT,
    userReported: paise(50000),
    appBalance: paise(50000),
    difference: paise(0),
    outcome: 'ignored',
    resultingTransactionId: null,
    undoneAt: null,
    ...over,
  });
  /** An overdrawn account: every amount negative, and a link to a stored row. */
  const corrected = (): BalanceCheck =>
    check(301, {
      userReported: paise(-800),
      appBalance: paise(-500),
      difference: paise(-300),
      outcome: 'corrected',
      resultingTransactionId: spend3000.id,
    });

  beforeEach(async () => {
    await transactionRepository(db).insert(spend3000);
  });

  test('round-trips every field, signed amounts and nulls included', async () => {
    const repo = balanceCheckRepository(db);
    await repo.insert(corrected());
    await repo.insert(check(302, { accountId: CASH }));
    expect(await repo.getById(idFor(301))).toEqual(corrected());
    expect(await repo.getById(idFor(302))).toEqual(check(302, { accountId: CASH }));
    expect(await repo.getById(idFor(999))).toBeNull();
    expect(await repo.listAll()).toEqual([corrected(), check(302, { accountId: CASH })]);
    expect(await repo.findByResultingTransaction(spend3000.id)).toEqual(corrected());
    expect(await repo.findByResultingTransaction(idFor(999))).toBeNull();
  });

  test('update rewrites every column but the id, of that row only', async () => {
    const repo = balanceCheckRepository(db);
    await repo.insert(corrected());
    await repo.insert(check(302));
    const after = check(301, {
      accountId: CASH,
      checkedAt: '2026-08-17T09:00:00+05:30',
      userReported: paise(1),
      appBalance: paise(2),
      difference: paise(-1),
      resultingTransactionId: null,
      undoneAt: '2026-08-17T09:01:00+05:30',
    });
    await repo.update(after);
    expect(await repo.getById(after.id)).toEqual(after);
    expect(await repo.getById(idFor(302))).toEqual(check(302));
  });

  test('deleteById removes only that row', async () => {
    const repo = balanceCheckRepository(db);
    await repo.insert(check(301));
    await repo.insert(check(302));
    await repo.deleteById(idFor(301));
    expect(await repo.listAll()).toEqual([check(302)]);
  });

  test('findByResultingTransactions returns the check of each given transaction, and nothing for the rest', async () => {
    const repo = balanceCheckRepository(db);
    const other = tx({ id: idFor(202), kind: 'out', amount: paise(1), fromAccountId: BANK, categoryId: food.id, essential: false, repeating: false });
    await transactionRepository(db).insert(other);
    const second = check(303, { outcome: 'corrected', resultingTransactionId: other.id });
    for (const c of [corrected(), second, check(302)]) await repo.insert(c);
    const found = await repo.findByResultingTransactions([spend3000.id, idFor(999), other.id]);
    expect([...found].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual([corrected(), second]);
    expect(await repo.findByResultingTransactions([idFor(999)])).toEqual([]);
  });

  test('findByResultingTransactions reads 500 ids per statement and none for no ids', async () => {
    const counted = countingExecutor(db);
    const repo = balanceCheckRepository(counted.executor);
    expect(await repo.findByResultingTransactions([])).toEqual([]);
    expect(counted.reads).toEqual([]);
    await repo.insert(corrected());
    const ids = [...Array.from({ length: 1000 }, (_, i) => idFor(5000 + i)), spend3000.id];
    expect(await repo.findByResultingTransactions(ids)).toEqual([corrected()]);
    expect(counted.reads.map((r) => r.params.length)).toEqual([500, 500, 1]);
  });

  test('two checks in the same second: the later inserted one is the latest, whatever the IDs', async () => {
    const repo = balanceCheckRepository(db);
    await repo.insert(check(399));
    await repo.insert(check(301));
    expect(await repo.latestForAccount(BANK)).toEqual(check(301));
    expect(await repo.latestPerAccount()).toEqual([check(301)]);
    expect(await repo.listForAccount(BANK)).toEqual([check(301), check(399)]);
  });

  test('latestPerAccount returns one check per account, by checked_at before insertion order, in one read', async () => {
    const counted = countingExecutor(db);
    const repo = balanceCheckRepository(counted.executor);
    const newerBank = check(301, { checkedAt: '2026-08-16T12:00:01+05:30' });
    const cashCheck = check(303, { accountId: CASH, checkedAt: '2026-08-01T09:00:00+05:30' });
    for (const c of [newerBank, check(302), cashCheck]) await repo.insert(c);
    counted.reset();
    expect(await repo.latestPerAccount()).toEqual([newerBank, cashCheck]);
    expect(counted.reads).toHaveLength(1);
    expect(await repo.latestForAccount(BANK)).toEqual(newerBank);
    expect(await repo.latestForAccount(CARD)).toBeNull();
    expect(await repo.listForAccount(CARD)).toEqual([]);
  });

  test('the latest reads are answered from idx_bc_account_time', async () => {
    const counted = countingExecutor(db);
    const repo = balanceCheckRepository(counted.executor);
    await repo.latestForAccount(BANK);
    await repo.latestPerAccount();
    expect(counted.reads).toHaveLength(2);
    for (const read of counted.reads) {
      const plan = await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${read.sql}`, read.params);
      expect(plan.map((p) => p.detail).join(' | ')).toContain('idx_bc_account_time');
    }
  });

  test('balanceCheckSnapshot equals the stored row read by SELECT * (all 9 columns)', async () => {
    for (const c of [corrected(), check(302, { undoneAt: AT })]) {
      await balanceCheckRepository(db).insert(c);
      const row = await db.get<Record<string, unknown>>('SELECT * FROM balance_checks WHERE id = ?', [c.id]);
      expect(Object.keys(row!)).toHaveLength(9);
      expect(balanceCheckSnapshot(c)).toEqual({ ...row });
    }
  });

  test('a stored amount that is not an integer throws MoneyIntegrityError', async () => {
    const repo = balanceCheckRepository(db);
    await repo.insert(check(301));
    await db.exec('PRAGMA ignore_check_constraints = ON');
    for (const column of ['user_reported_paise', 'app_balance_paise', 'difference_paise']) {
      await db.run(`UPDATE balance_checks SET ${column} = 1.5 WHERE id = ?`, [idFor(301)]);
      await expect(repo.getById(idFor(301))).rejects.toThrow(MoneyIntegrityError);
      await db.run(`UPDATE balance_checks SET ${column} = 0 WHERE id = ?`, [idFor(301)]);
    }
  });

  test('a stored outcome outside the two values throws RowDecodeError that names the column, not the value', async () => {
    const repo = balanceCheckRepository(db);
    await repo.insert(check(301));
    await db.exec('PRAGMA ignore_check_constraints = ON');
    await db.run("UPDATE balance_checks SET outcome = 'bogus-secret' WHERE id = ?", [idFor(301)]);
    await expect(repo.listAll()).rejects.toThrow(RowDecodeError);
    await expect(repo.listAll()).rejects.toThrow(/^Stored value in balance_checks\.outcome is not a known outcome$/);
  });
});

describe('metaRepository', () => {
  test('reads schema_version and canonical_version after bootstrap', async () => {
    expect(await metaRepository(db).schemaVersion()).toBe(1);
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
  });

  test('bumpCanonicalVersion increments by one and returns the new value', async () => {
    expect(await metaRepository(db).bumpCanonicalVersion()).toBe(1);
    expect(await metaRepository(db).canonicalVersion()).toBe(1);
    expect(await metaRepository(db).bumpCanonicalVersion()).toBe(2);
    expect(await metaRepository(db).canonicalVersion()).toBe(2);
  });
});

describe('diagnosticsRepository', () => {
  test('log stores IDs and codes only, in the documented columns', async () => {
    await diagnosticsRepository(db).log({
      loggedAt: AT,
      event: 'invariant_failure',
      rule: 'INV-01',
      tableName: 'accounts',
      recordId: BANK,
      durationMs: null,
    });
    await diagnosticsRepository(db).log({
      loggedAt: AT,
      event: 'timing',
      rule: 'startup_check',
      tableName: null,
      recordId: null,
      durationMs: 42,
    });
    expect(
      await db.all('SELECT logged_at, event, rule, table_name, record_id, duration_ms FROM diagnostics_log ORDER BY id'),
    ).toEqual([
      { logged_at: AT, event: 'invariant_failure', rule: 'INV-01', table_name: 'accounts', record_id: BANK, duration_ms: null },
      { logged_at: AT, event: 'timing', rule: 'startup_check', table_name: null, record_id: null, duration_ms: 42 },
    ]);
  });

  test('the table has no column that could hold an amount, a payee or a note', async () => {
    const cols = (await db.all<{ name: string }>(`SELECT name FROM pragma_table_info('diagnostics_log')`)).map(
      (c) => c.name,
    );
    expect(cols).toEqual(['id', 'logged_at', 'event', 'rule', 'table_name', 'record_id', 'duration_ms']);
  });
});

describe('repositories run on a transaction executor', () => {
  test('an insert inside db.transaction is rolled back with the transaction', async () => {
    await expect(
      db.transaction(async (ex) => {
        await transactionRepository(ex).insert(spend3000);
        await metaRepository(ex).bumpCanonicalVersion();
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await transactionRepository(db).getById(spend3000.id)).toBeNull();
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
  });
});

describe('preferencesRepository (BD-34)', () => {
  test('reads the defaults of a fresh database', async () => {
    expect(await preferencesRepository(db).get()).toEqual({
      hideAll: false,
      theme: 'light',
      palette: 'sage',
      monthStartDay: 1,
      yearStartMonth: 1,
      showNotes: true,
      decimals: 2,
      onboardingDone: false,
      bufferPaise: 0,
      lastBackupAt: null,
    });
  });

  test('reads the stored buffer as Money', async () => {
    await db.run('UPDATE preferences SET buffer_paise = 200000 WHERE id = 1');
    expect((await preferencesRepository(db).get()).bufferPaise).toBe(200000);
  });

  test('reads the stored last backup time (PL7-23)', async () => {
    await db.run(`UPDATE preferences SET last_backup_at = '2026-12-28T09:30:00+05:30' WHERE id = 1`);
    expect((await preferencesRepository(db).get()).lastBackupAt).toBe('2026-12-28T09:30:00+05:30');
  });

  test('setBufferPaise writes the buffer and reads back', async () => {
    const repo = preferencesRepository(db);
    await repo.setBufferPaise(paise(500000));
    expect((await repo.get()).bufferPaise).toBe(500000);
    await repo.setBufferPaise(paise(0));
    expect((await repo.get()).bufferPaise).toBe(0);
  });

  test('withBufferPaise is the stored row with the buffer set', () => {
    expect(withBufferPaise({ id: 1, hide_all: 0, buffer_paise: 0 }, paise(100000))).toEqual({ id: 1, hide_all: 0, buffer_paise: 100000 });
  });

  test('setHideAll and setOnboardingDone write one row each and read back', async () => {
    const repo = preferencesRepository(db);
    await repo.setHideAll(true);
    await repo.setOnboardingDone();
    expect(await repo.get()).toMatchObject({ hideAll: true, onboardingDone: true });
    await repo.setHideAll(false);
    expect(await repo.get()).toMatchObject({ hideAll: false, onboardingDone: true });
  });

  test('a stored hide_all of 2 throws RowDecodeError that names the column, not the value', async () => {
    await db.exec('PRAGMA ignore_check_constraints = ON');
    await db.run('UPDATE preferences SET hide_all = 2 WHERE id = 1');
    await db.exec('PRAGMA ignore_check_constraints = OFF');
    const read = preferencesRepository(db).get();
    await expect(read).rejects.toThrow(RowDecodeError);
    await expect(read).rejects.toThrow(/preferences\.hide_all/);
  });

  test('a stored onboarding_done of 2 throws RowDecodeError', async () => {
    await db.exec('PRAGMA ignore_check_constraints = ON');
    await db.run('UPDATE preferences SET onboarding_done = 2 WHERE id = 1');
    await db.exec('PRAGMA ignore_check_constraints = OFF');
    await expect(preferencesRepository(db).get()).rejects.toThrow(/preferences\.onboarding_done/);
  });
});
