/** @jest-environment node */
/**
 * The lean reads of bills and limits (Phase 5 Task 9; PL4-9, PL5-1, PL5-19, M7). Rows only: no aggregate in SQL.
 */
import { SYSTEM_IDS, type Account, type Transaction, type TransactionId } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import type { Clock, IdGenerator } from '../../../domain/time';
import { countingExecutor } from '../../../testfixtures/countingExecutor';
import { initializeDatabase } from '../../bootstrap';
import { openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../sqlite/sqlDatabase';
import { accountRepository } from '../accountRepository';
import { categoryRepository } from '../categoryRepository';
import { payeeRepository } from '../payeeRepository';
import { transactionRepository } from '../transactionRepository';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const account = (n: number, over: Partial<Account> = {}): Account => ({
  id: idFor(n),
  name: `Account ${n}`,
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
const LANDLORD = idFor(110);
const SHOP = idFor(111);

const tx = (n: number, over: Partial<Transaction> & Pick<Transaction, 'kind'>): Transaction => ({
  id: idFor(1000 + n),
  amount: paise(100000),
  date: '2026-08-10',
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

let db: SqlDatabase;
let home: string;
let food: string;

const out = (n: number, over: Partial<Transaction> = {}): Transaction =>
  tx(n, { kind: 'out', fromAccountId: BANK, categoryId: food, essential: true, repeating: false, ...over });
const move = (n: number, from: string, to: string, over: Partial<Transaction> = {}): Transaction =>
  tx(n, { kind: 'move', fromAccountId: from, toAccountId: to, ...over });

async function store(...rows: Transaction[]): Promise<void> {
  for (const t of rows) await transactionRepository(db).insert(t);
}

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  expect((await initializeDatabase(db, { clock, newId: counterIds() })).ok).toBe(true);
  for (const a of [
    account(101),
    account(102, { subtype: 'cash' }),
    account(103, { class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 }),
    account(104, { isArchived: true }),
  ]) {
    await accountRepository(db).insert(a);
  }
  for (const [id, name] of [[LANDLORD, 'Landlord'], [SHOP, 'Shop']] as const) {
    await payeeRepository(db).insert({ id, name, normalizedName: name.toLowerCase(), usualCategoryId: null, firstSeen: AT, lastSeen: AT, timesUsed: 1 });
  }
  const categories = await categoryRepository(db).list();
  home = categories.find((c) => c.name === 'Home & Rent')!.id;
  food = categories.find((c) => c.name === 'Food & Groceries')!.id;
});
afterEach(() => db.close());

const range = { start: '2026-07-01', end: '2026-09-30' };
const ids = (rows: readonly { id: TransactionId }[]) => rows.map((r) => r.id).sort();

describe('billCandidates', () => {
  const keys = () => ({ ...range, payeeIds: [LANDLORD], categoryIds: [home], toAccountIds: [CARD] });

  test('out rows by payee or by category, and moves into a target; never a back, a correction or a move out', async () => {
    const byPayee = out(1, { payeeId: LANDLORD });
    const byCategory = out(2, { categoryId: home, payeeId: SHOP, amount: paise(2200000), date: '2026-09-30' });
    const into = move(3, BANK, CARD, { date: '2026-07-01' });
    await store(
      byPayee,
      byCategory,
      into,
      out(4, { payeeId: SHOP }), // neither key
      move(5, CARD, BANK), // out of the target
      move(6, BANK, CASH), // not a target
      tx(7, { kind: 'back', toAccountId: BANK, backOfId: byPayee.id }),
      tx(8, { kind: 'correction', fromAccountId: BANK }),
      tx(9, { kind: 'correction', toAccountId: CARD }),
      tx(10, { kind: 'in', toAccountId: CARD, categoryId: home }),
      out(11, { payeeId: LANDLORD, date: '2026-06-30' }), // before the range
      out(12, { payeeId: LANDLORD, date: '2026-10-01' }), // after it
    );
    const found = await transactionRepository(db).billCandidates(keys());
    expect(ids(found)).toEqual(ids([byPayee, byCategory, into]));
    expect(found.find((r) => r.id === byCategory.id)).toEqual({
      id: byCategory.id,
      kind: 'out',
      date: '2026-09-30',
      amount: paise(2200000),
      payeeId: SHOP,
      categoryId: home,
      fromAccountId: BANK,
      toAccountId: null,
    });
  });

  test('each key list alone, and empty lists match nothing', async () => {
    const byPayee = out(1, { payeeId: LANDLORD });
    const byCategory = out(2, { categoryId: home });
    const into = move(3, BANK, CARD);
    await store(byPayee, byCategory, into);
    const read = (over: object) =>
      transactionRepository(db).billCandidates({ ...range, payeeIds: [], categoryIds: [], toAccountIds: [], ...over });
    expect(ids(await read({ payeeIds: [LANDLORD] }))).toEqual([byPayee.id]);
    expect(ids(await read({ categoryIds: [home] }))).toEqual([byCategory.id]);
    expect(ids(await read({ toAccountIds: [CARD] }))).toEqual([into.id]);
    const counted = countingExecutor(db);
    expect(await transactionRepository(counted.executor).billCandidates({ ...range, payeeIds: [], categoryIds: [], toAccountIds: [] })).toEqual([]);
    expect(counted.reads).toEqual([]);
  });

  test('1,200 rows are read in 3 statements over idx_tx_date, every row once', async () => {
    await db.transaction(async (t) => {
      const repo = transactionRepository(t);
      for (let n = 1; n <= 1200; n += 1) await repo.insert(out(n, { payeeId: LANDLORD, date: `2026-08-${String((n % 3) + 1).padStart(2, '0')}` }));
    });
    const counted = countingExecutor(db);
    const found = await transactionRepository(counted.executor).billCandidates(keys());
    expect(new Set(found.map((r) => r.id)).size).toBe(1200);
    expect(found).toHaveLength(1200);
    expect(counted.reads).toHaveLength(3);
    for (const read of counted.reads) {
      const plan = await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${read.sql}`, read.params);
      const detail = plan.map((p) => p.detail).join(' | ');
      expect(detail).toContain('idx_tx_date');
      expect(detail).not.toContain('TEMP B-TREE');
    }
  });
});

describe('byIds', () => {
  test('the held transactions whatever their date, 500 ids per statement, none for no ids', async () => {
    const rows: Transaction[] = [];
    await db.transaction(async (t) => {
      for (let n = 1; n <= 1200; n += 1) {
        rows.push(out(n, { date: n === 1 ? '2020-01-01' : '2026-08-10' }));
        await transactionRepository(t).insert(rows[n - 1]!);
      }
    });
    const counted = countingExecutor(db);
    const repo = transactionRepository(counted.executor);
    const found = await repo.byIds([...rows.map((r) => r.id), idFor(9999) as TransactionId]);
    expect(ids(found)).toEqual(ids(rows));
    expect(counted.reads).toHaveLength(3);
    counted.reset();
    expect(await repo.byIds([])).toEqual([]);
    expect(counted.reads).toEqual([]);
  });
});

describe('rowsAfter', () => {
  test('the dated balance inputs of rows after the date that touch the accounts, on either side', async () => {
    await store(
      out(1, { fromAccountId: CARD, date: '2026-08-10' }), // on the date: not after it
      out(2, { fromAccountId: CARD, date: '2026-08-11', amount: paise(200) }),
      move(3, BANK, CARD, { date: '2026-08-12', amount: paise(300) }),
      move(4, BANK, CASH, { date: '2026-08-12' }),
    );
    const found = await transactionRepository(db).rowsAfter([CARD], '2026-08-10');
    expect([...found].sort((a, b) => a.date.localeCompare(b.date))).toEqual([
      { date: '2026-08-11', amount: paise(200), fromAccountId: CARD, toAccountId: null },
      { date: '2026-08-12', amount: paise(300), fromAccountId: BANK, toAccountId: CARD },
    ]);
    expect(await transactionRepository(db).rowsAfter([], '2026-08-10')).toEqual([]);
  });

  test('skips start rows on either side: an opening balance was owed or held before any date', async () => {
    await store(
      tx(1, { kind: 'start', fromAccountId: CARD, toAccountId: SYSTEM_IDS.startingBalance, date: '2026-08-16' }),
      tx(2, { kind: 'start', fromAccountId: SYSTEM_IDS.startingBalance, toAccountId: BANK, date: '2026-08-16' }),
      out(3, { fromAccountId: CARD, date: '2026-08-12', amount: paise(200) }),
    );
    expect(await transactionRepository(db).rowsAfter([CARD, BANK], '2026-08-01')).toEqual([
      { date: '2026-08-12', amount: paise(200), fromAccountId: CARD, toAccountId: null },
    ]);
  });
});

describe('typicalRows', () => {
  test('out and back rows, a back under its purchase’s category and exclude_from_typical', async () => {
    const bought = out(1, { categoryId: home, amount: paise(500000), date: '2026-07-20' });
    const excluded = out(2, { excludeFromTypical: true });
    const back = tx(3, { kind: 'back', toAccountId: BANK, backOfId: bought.id, amount: paise(100000), date: '2026-08-02' });
    // The flag belongs to the purchase (doc 04 §1 and §4): money back follows it, as it follows the category.
    const excludedBack = tx(8, { kind: 'back', toAccountId: BANK, backOfId: excluded.id, amount: paise(20000), date: '2026-08-12' });
    await store(
      bought,
      excluded,
      back,
      excludedBack,
      tx(4, { kind: 'in', toAccountId: BANK, categoryId: home }),
      move(5, BANK, CASH),
      tx(6, { kind: 'correction', fromAccountId: BANK }),
      out(7, { date: '2026-06-30' }),
    );
    const found = await transactionRepository(db).typicalRows('2026-07-01', '2026-08-31', []);
    expect([...found].sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: bought.id, kind: 'out', date: '2026-07-20', amount: paise(500000), categoryId: home, excludeFromTypical: false, backOfId: null },
      { id: excluded.id, kind: 'out', date: '2026-08-10', amount: paise(100000), categoryId: food, excludeFromTypical: true, backOfId: null },
      { id: back.id, kind: 'back', date: '2026-08-02', amount: paise(100000), categoryId: home, excludeFromTypical: false, backOfId: bought.id },
      { id: excludedBack.id, kind: 'back', date: '2026-08-12', amount: paise(20000), categoryId: food, excludeFromTypical: true, backOfId: excluded.id },
    ]);
  });

  test('rows that touch only hidden accounts are left out, as in reportRows (PL4-9)', async () => {
    const shown = out(1);
    await store(shown, out(2, { fromAccountId: OLD }));
    expect(ids(await transactionRepository(db).typicalRows('2026-08-01', '2026-08-31', [OLD]))).toEqual([shown.id]);
    expect(await transactionRepository(db).typicalRows('2026-08-01', '2026-08-31', [])).toHaveLength(2);
  });
});
