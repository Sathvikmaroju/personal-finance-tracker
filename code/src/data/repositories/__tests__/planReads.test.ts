/** @jest-environment node */
/**
 * The lean reads of bills and limits (Phase 5 Task 9; PL4-9, PL5-1, PL5-19, M7). Rows only: no aggregate in SQL.
 */
import { createServices } from '../../../application/createServices';
import { balancesFromInputs } from '../../../domain/balance';
import { cardAmountDueFor, cardOwedAt } from '../../../domain/commitments/cardDues';
import { matchWindows, resolveOccurrences, type BillWindows, type MatchKey } from '../../../domain/commitments/matching';
import { previousDueDate } from '../../../domain/commitments/schedule';
import { SYSTEM_IDS, type Account, type AccountId, type CommitmentId, type Transaction, type TransactionId } from '../../../domain/entities';
import { addDays } from '../../../domain/listing';
import { paise } from '../../../domain/money';
import type { Clock, IdGenerator } from '../../../domain/time';
import { readBillStateUnbounded } from '../../../testfixtures/billStateReference';
import { ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { countingExecutor, type CountedRead } from '../../../testfixtures/countingExecutor';
import { loadD14 } from '../../../testfixtures/d14';
import { addD14Bills } from '../../../testfixtures/d14bills';
import { seededIdGenerator } from '../../../testfixtures/ids';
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

/** The plan of every statement: each key kind through its own index, and no statement scans the table. */
async function expectKeyIndexes(on: SqlDatabase, reads: readonly CountedRead[], indexes: readonly string[]): Promise<void> {
  const details: string[] = [];
  for (const read of reads) {
    const plan = await on.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${read.sql}`, read.params);
    const detail = plan.map((p) => p.detail).join(' | ');
    expect(detail).not.toMatch(/SCAN|idx_tx_date|idx_tx_kind_date/);
    details.push(detail);
  }
  for (const index of indexes) expect(details.join(' | ')).toContain(index);
}

describe('billWindowCandidates', () => {
  const window = (start: string, end: string) => ({ start, end });
  const august = window('2026-08-01', '2026-08-31');
  const bill = (key: MatchKey, over: Partial<BillWindows> = {}): BillWindows => ({
    commitmentId: idFor(500) as CommitmentId,
    key,
    windows: [august],
    band: { min: paise(90000), max: paise(110000) },
    ...over,
  });
  const byPayee = (over: Partial<BillWindows> = {}) => bill({ kind: 'payee', payeeId: LANDLORD }, over);
  const byCategory = (over: Partial<BillWindows> = {}) => bill({ kind: 'category', categoryId: home }, over);
  const intoCard = (over: Partial<BillWindows> = {}) => bill({ kind: 'moveTo', toAccountId: CARD }, over);
  const read = (...bills: BillWindows[]) => transactionRepository(db).billWindowCandidates({ bills });

  test('each key kind: out rows by payee, out rows by category, moves into the account from any account', async () => {
    const paid = out(1, { payeeId: LANDLORD });
    const spent = out(2, { categoryId: home, payeeId: SHOP });
    const into = move(3, BANK, CARD);
    const fromArchived = move(4, OLD, CARD);
    await store(
      paid,
      spent,
      into,
      fromArchived, // the read hides no account, as billCandidates hides none
      out(5, { payeeId: SHOP }), // neither key
      move(6, CARD, BANK), // out of the account
      move(7, BANK, CASH),
      tx(8, { kind: 'back', toAccountId: BANK, backOfId: paid.id }),
      tx(9, { kind: 'correction', toAccountId: CARD }),
      tx(10, { kind: 'in', toAccountId: CARD, categoryId: home }),
    );
    expect(ids(await read(byPayee()))).toEqual([paid.id]);
    expect(ids(await read(byCategory()))).toEqual([spent.id]);
    expect(ids(await read(intoCard()))).toEqual(ids([into, fromArchived]));
    const all = await read(byPayee(), byCategory(), intoCard());
    expect(ids(all)).toEqual(ids([paid, spent, into, fromArchived]));
    expect(all.find((r) => r.id === spent.id)).toEqual({
      id: spent.id,
      kind: 'out',
      date: '2026-08-10',
      amount: paise(100000),
      payeeId: SHOP,
      categoryId: home,
      fromAccountId: BANK,
      toAccountId: null,
    });
  });

  test('a payee or category key never takes a move, and a move key never takes an out row', async () => {
    const into = move(1, BANK, CARD, { payeeId: LANDLORD });
    const spent = out(2, { payeeId: LANDLORD, categoryId: home, fromAccountId: CARD });
    await store(into, spent);
    expect(ids(await read(byPayee()))).toEqual([spent.id]);
    expect(ids(await read(byCategory()))).toEqual([spent.id]);
    expect(ids(await read(intoCard()))).toEqual([into.id]);
  });

  test('both ends of the band are included, for that bill only', async () => {
    const at = (n: number, amount: number) => out(n, { payeeId: LANDLORD, amount: paise(amount) });
    const rows = [at(1, 89999), at(2, 90000), at(3, 110000), at(4, 110001)];
    const other = out(5, { payeeId: SHOP, categoryId: home, amount: paise(500) });
    await store(...rows, other);
    expect(ids(await read(byPayee()))).toEqual(ids([rows[1]!, rows[2]!]));
    const found = await read(byPayee(), byCategory({ band: { min: paise(500), max: paise(500) } }));
    expect(ids(found)).toEqual(ids([rows[1]!, rows[2]!, other]));
  });

  test('both ends of every window are included, and the days between windows are not', async () => {
    const dates = ['2026-06-30', '2026-07-01', '2026-07-15', '2026-07-16', '2026-07-31', '2026-08-01', '2026-08-15', '2026-08-16'];
    const rows = dates.map((date, n) => out(n + 1, { payeeId: LANDLORD, date }));
    await store(...rows);
    const found = await read(byPayee({ windows: [window('2026-07-01', '2026-07-15'), window('2026-08-01', '2026-08-15')] }));
    expect(ids(found)).toEqual(ids([rows[1]!, rows[2]!, rows[5]!, rows[6]!]));
  });

  test('a row that several windows and several bills admit comes back once', async () => {
    const paid = out(1, { payeeId: LANDLORD, categoryId: home });
    await store(paid);
    const overlapping = [window('2026-08-01', '2026-08-12'), window('2026-08-08', '2026-08-20')];
    const found = await read(byPayee({ windows: overlapping }), byCategory({ windows: overlapping }));
    expect(ids(found)).toEqual([paid.id]);
  });

  test('a card-test bill has no amount condition', async () => {
    const small = move(1, BANK, CARD, { amount: paise(1) });
    const large = move(2, BANK, CARD, { amount: paise(900000000) });
    await store(small, large, move(3, BANK, CARD, { date: '2026-09-01' }));
    const counted = countingExecutor(db);
    const found = await transactionRepository(counted.executor).billWindowCandidates({ bills: [intoCard({ band: null })] });
    expect(ids(found)).toEqual(ids([small, large]));
    expect(counted.reads[0]!.sql).not.toContain('amount_paise BETWEEN');
  });

  test('no bills, or a bill with no window, read nothing', async () => {
    await store(out(1, { payeeId: LANDLORD }));
    const counted = countingExecutor(db);
    const repo = transactionRepository(counted.executor);
    expect(await repo.billWindowCandidates({ bills: [] })).toEqual([]);
    expect(await repo.billWindowCandidates({ bills: [byPayee({ windows: [] })] })).toEqual([]);
    expect(counted.reads).toEqual([]);
  });

  test('more than 400 bound values split into statements, and the rows are the same, each once', async () => {
    // 250 two-day windows with one day between them: 500 date values for each bill, so one bill alone must split.
    const windows = Array.from({ length: 250 }, (_, n) => window(addDays('2024-01-01', 3 * n), addDays('2024-01-01', 3 * n + 1)));
    const admitted: Transaction[] = [];
    const rows: Transaction[] = [];
    let n = 0;
    for (const w of [0, 1, 99, 100, 196, 197, 198, 199, 248, 249]) {
      // An admitted out row has the payee and the category, so two bills, in different statements, both admit it.
      const paid = out(++n, { payeeId: LANDLORD, categoryId: home, date: windows[w]!.end });
      const into = move(++n, BANK, CARD, { date: windows[w]!.start });
      admitted.push(paid, into);
      rows.push(paid, into, out(++n, { payeeId: LANDLORD, categoryId: home, date: addDays(windows[w]!.end, 1) }));
    }
    await store(...rows);
    const counted = countingExecutor(db);
    const found = await transactionRepository(counted.executor).billWindowCandidates({
      bills: [byPayee({ windows }), byCategory({ windows }), intoCard({ windows, band: null })],
    });
    expect(ids(found)).toEqual(ids(admitted));
    expect(counted.reads.length).toBeGreaterThan(3);
    for (const r of counted.reads) expect(r.params.length).toBeLessThanOrEqual(400);
    await expectKeyIndexes(db, counted.reads, ['idx_tx_payee', 'idx_tx_category_date', 'idx_tx_to_account_date']);
  });

  test('each key kind alone is read through its own index', async () => {
    const cases = [
      [byPayee(), 'idx_tx_payee'],
      [byCategory(), 'idx_tx_category_date'],
      [intoCard(), 'idx_tx_to_account_date'],
      [intoCard({ band: null }), 'idx_tx_to_account_date'],
    ] as const;
    for (const [one, index] of cases) {
      const counted = countingExecutor(db);
      await transactionRepository(counted.executor).billWindowCandidates({ bills: [one] });
      expect(counted.reads).toHaveLength(1);
      await expectKeyIndexes(db, counted.reads, [index]);
    }
  });
});

describe('billWindowCandidates on D-14 at 1,000 rows with the seven bills', () => {
  jest.setTimeout(120000);

  test('fewer rows than billCandidates, all of them among its rows, and the same occurrences', async () => {
    const d14 = await loadD14(1000);
    const clock = testClock(ANCHOR_TIMESTAMP);
    const services = await createServices({ db: d14.db, clock, newId: seededIdGenerator('window-reads') });
    if (!services.ok) throw new Error(services.error.rule);
    await addD14Bills(d14, services.value, clock);

    const today = clock.today();
    const monthStartDay = 1;
    const to = addDays(today, 400);
    const oracle = await readBillStateUnbounded(d14.db, { clock, monthStartDay }, { to });
    const { commitments, stored } = oracle;
    const accountsById = new Map((await accountRepository(d14.db).listAll()).map((a) => [a.id, a]));
    const counted = countingExecutor(d14.db);
    const repo = transactionRepository(counted.executor);

    // The read the app makes today (application/billState.ts).
    const active = commitments.filter((c) => c.isActive);
    const from = addDays(active.map((c) => c.anchor).sort()[0]!, -7);
    const spending = active.filter((c) => c.kind === 'out');
    const moveTargets = active.flatMap((c) => (c.kind === 'move' && c.toAccountId !== null ? [c.toAccountId] : []));
    const unbounded = await repo.billCandidates({
      start: from,
      end: addDays(to, 7),
      payeeIds: spending.flatMap((c) => (c.payeeId === null ? [] : [c.payeeId])),
      categoryIds: spending.flatMap((c) => (c.payeeId === null && c.categoryId !== null ? [c.categoryId] : [])),
      toAccountIds: moveTargets,
    });

    const windows = matchWindows({ commitments, stored, accountsById, today, monthStartDay, to });
    counted.reset();
    const windowed = await repo.billWindowCandidates(windows);
    await expectKeyIndexes(d14.db, counted.reads, ['idx_tx_payee', 'idx_tx_category_date', 'idx_tx_to_account_date']);

    const byId = new Map(unbounded.map((r) => [r.id, r]));
    expect(windowed).toEqual(windowed.map((r) => byId.get(r.id)));
    expect(new Set(windowed.map((r) => r.id)).size).toBe(windowed.length);
    expect(windowed.length).toBeGreaterThan(0);
    expect(windowed.length).toBeLessThan(unbounded.length / 2);

    const held = await repo.byIds(stored.flatMap((s) => (s.transactionId === null ? [] : [s.transactionId])));
    const candidates = [...new Map([...windowed, ...held].map((t) => [t.id, t])).values()];
    const cards: AccountId[] = moveTargets.filter((id) => accountsById.get(id)?.subtype === 'card');
    expect(cards.length).toBeGreaterThan(0);
    const owedAt = cardOwedAt(
      cards,
      balancesFromInputs(cards, await repo.balanceInputs(cards)),
      await repo.rowsAfter(cards, from),
    );
    const occurrences = resolveOccurrences({
      commitments,
      stored,
      candidates,
      accountsById,
      cardAmountDueAt: (cardId, dueDate, cardPaid) =>
        cardAmountDueFor({ cardId, dueDate, previousDue: previousDueDate(dueDate), owedAt, payments: candidates, cardPaid }),
      today,
      monthStartDay,
      to,
    });
    expect(occurrences).toEqual(oracle.occurrences);
    await d14.db.close();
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
