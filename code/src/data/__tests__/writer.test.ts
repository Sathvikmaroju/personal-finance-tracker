/** @jest-environment node */
/// <reference types="node" />
import type { Account, Transaction } from '../../domain/entities';
import { constraintViolation, notFound } from '../../domain/errors';
import { paise, type Money } from '../../domain/money';
import { err, ok } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { countingExecutor, type Counted } from '../../testfixtures/countingExecutor';
import { buildD02 } from '../../testfixtures/d02';
import { loadDataset } from '../../testfixtures/load';
import { initializeDatabase } from '../bootstrap';
import { accountRepository } from '../repositories/accountRepository';
import { categoryRepository } from '../repositories/categoryRepository';
import { metaRepository } from '../repositories/metaRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';
import type { SqlDatabase, SqlExecutor } from '../sqlite/sqlDatabase';
import { createWriter, type WritePlan, type Writer } from '../writer';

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

const BANK = idFor(101);
const CASH = idFor(102);

let db: SqlDatabase;
let writer: Writer;
let foodId: string;

const spend = (n: number, amount: number): Transaction =>
  tx({
    id: idFor(200 + n),
    kind: 'out',
    amount: paise(amount),
    fromAccountId: BANK,
    categoryId: foodId,
    essential: true,
    repeating: false,
  });
const backOf = (n: number, parent: Transaction, amount: number): Transaction =>
  tx({ id: idFor(300 + n), kind: 'back', amount: paise(amount), toAccountId: CASH, backOfId: parent.id });

const planFor = (t: Transaction): WritePlan => ({
  touchedAccountIds: [t.fromAccountId, t.toAccountId].filter((id): id is string => id !== null),
  insertedTransactions: [t],
});
const insert = (t: Transaction) => (ex: SqlExecutor) => transactionRepository(ex).insert(t);
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  const boot = await initializeDatabase(db, { clock, newId: counterIds() });
  expect(boot.ok).toBe(true);
  foodId = (await categoryRepository(db).list()).find((c) => c.kind === 'out')!.id;
  await accountRepository(db).insert(account({ id: BANK, name: 'Bank', sortOrder: 2 }));
  await accountRepository(db).insert(account({ id: CASH, name: 'Cash', subtype: 'cash', sortOrder: 1 }));
  writer = createWriter(db, { clock });
});

afterEach(async () => {
  await db.close();
});

describe('Writer.write', () => {
  test('a valid write commits, asserts the touched accounts and bumps canonical_version by exactly 1', async () => {
    const spend3000 = spend(1, 300000);
    const r = await writer.write(planFor(spend3000), insert(spend3000));
    expect(r).toEqual({ ok: true, value: { value: undefined, assertedAccountIds: [BANK], canonicalVersion: 1 } });
    expect(await transactionRepository(db).getById(spend3000.id)).toEqual(spend3000);
    expect(await metaRepository(db).canonicalVersion()).toBe(1);
    expect(await db.all('SELECT * FROM diagnostics_log')).toEqual([]);
  });

  test('returns the value that fn produced', async () => {
    const t = spend(1, 100);
    const r = await writer.write(planFor(t), async (ex) => {
      await transactionRepository(ex).insert(t);
      return 'made';
    });
    expect(r.ok && r.value.value).toBe('made');
  });

  test('Review Focus 3: two writes fired together both commit, in call order, with no nested-transaction error', async () => {
    const order: string[] = [];
    const t1 = spend(1, 100000);
    const t2 = spend(2, 50000);
    const run = (t: Transaction) =>
      writer.write(planFor(t), async (ex) => {
        order.push(`start ${t.id}`);
        await tick();
        await transactionRepository(ex).insert(t);
        order.push(`end ${t.id}`);
      });
    const [a, b] = await Promise.all([run(t1), run(t2)]);
    expect(a.ok && b.ok).toBe(true);
    expect([a.ok && a.value.canonicalVersion, b.ok && b.value.canonicalVersion]).toEqual([1, 2]);
    expect(order).toEqual([`start ${t1.id}`, `end ${t1.id}`, `start ${t2.id}`, `end ${t2.id}`]);
    expect(await metaRepository(db).canonicalVersion()).toBe(2);
    expect((await transactionRepository(db).listAll()).map((t) => t.id).sort()).toEqual([t1.id, t2.id]);
  });

  test('T-86 fault injection / Review Focus 4: a row that differs from the plan rolls back and logs IDs only', async () => {
    const declared = spend(1, 300000);
    const actual = { ...declared, amount: paise(310000) }; // what the faulty path writes
    const r = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [declared] }, insert(actual));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-01', recordIds: [BANK] });
    expect(await transactionRepository(db).getById(declared.id)).toBeNull();
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
    expect(await db.all('SELECT event, rule, table_name, record_id, logged_at, duration_ms FROM diagnostics_log')).toEqual([
      { event: 'invariant_failure', rule: 'INV-01', table_name: 'accounts', record_id: BANK, logged_at: AT, duration_ms: null },
    ]);
  });

  test('a back that pushes the backs past the parent (INV-06) rolls back, with the parent on another account', async () => {
    const parent = spend(1, 300000); // on BANK
    expect((await writer.write(planFor(parent), insert(parent))).ok).toBe(true);
    const first = backOf(1, parent, 200000); // to CASH
    expect((await writer.write(planFor(first), insert(first))).ok).toBe(true);
    const second = backOf(2, parent, 150000); // 350000 in total, more than the parent
    const r = await writer.write(planFor(second), insert(second));
    expect(r.ok === false && r.error).toMatchObject({
      type: 'InvariantViolation',
      invariant: 'INV-06',
      recordIds: [parent.id, first.id, second.id],
    });
    expect(await transactionRepository(db).getById(second.id)).toBeNull();
    expect(await metaRepository(db).canonicalVersion()).toBe(2);
    expect(await db.all('SELECT rule, table_name, record_id FROM diagnostics_log')).toEqual([
      { rule: 'INV-06', table_name: 'transactions', record_id: parent.id },
    ]);
  });

  test('a failure leaves no amount, payee or note in the error or in diagnostics_log', async () => {
    const declared = { ...spend(1, 300000), note: 'secret-note' };
    const actual = { ...declared, amount: paise(310000) };
    const r = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [declared] }, insert(actual));
    expect(r.ok).toBe(false);
    const text = JSON.stringify(r) + JSON.stringify(await db.all('SELECT * FROM diagnostics_log'));
    expect(text).not.toMatch(/300000|310000|secret-note/);
  });

  test('a CHECK failure inside fn returns StorageError, rolls back, and logs nothing', async () => {
    // kind "in" with essential = true breaks ck_tx_essential.
    const badFlags: Transaction = { ...spend(1, 100), kind: 'in', fromAccountId: null, toAccountId: BANK };
    const r = await writer.write(planFor(badFlags), insert(badFlags));
    expect(r.ok === false && r.error).toMatchObject({ type: 'StorageError', rule: 'write_failed' });
    expect(await transactionRepository(db).getById(badFlags.id)).toBeNull();
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
    expect(await db.all('SELECT * FROM diagnostics_log')).toEqual([]);
  });

  test('a StorageError cause carries no row value', async () => {
    const dup = spend(1, 424242);
    expect((await writer.write(planFor(dup), insert(dup))).ok).toBe(true);
    const r = await writer.write(planFor(dup), insert(dup)); // same primary key
    expect(r.ok === false && r.error.type === 'StorageError' && r.error.cause).toEqual(expect.any(String));
    expect(JSON.stringify(r)).not.toMatch(/424242/);
  });

  test('one failed write does not stall the writes queued behind it', async () => {
    const declared = spend(1, 300000);
    const bad = writer.write({ touchedAccountIds: [BANK], insertedTransactions: [declared] }, insert({ ...declared, amount: paise(1) }));
    const thrown = writer.write(planFor(spend(2, 100)), async () => {
      throw new Error('boom');
    });
    const good = spend(3, 5000);
    const after = writer.write(planFor(good), insert(good));
    const [a, b, c] = await Promise.all([bad, thrown, after]);
    expect(a.ok).toBe(false);
    expect(b.ok === false && b.error.type).toBe('StorageError');
    expect(c).toMatchObject({ ok: true, value: { canonicalVersion: 1 } });
    expect(await transactionRepository(db).getById(good.id)).toEqual(good);
  });

  test('fix 1: a back stored with a different backOfId than declared is rejected and rolled back', async () => {
    const p1 = spend(1, 300000);
    const p2 = spend(2, 300000);
    expect((await writer.write(planFor(p1), insert(p1))).ok).toBe(true);
    expect((await writer.write(planFor(p2), insert(p2))).ok).toBe(true);
    const declared = backOf(1, p1, 100000);
    const r = await writer.write(planFor(declared), insert({ ...declared, backOfId: p2.id }));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [declared.id] });
    expect(await transactionRepository(db).getById(declared.id)).toBeNull();
    expect(await metaRepository(db).canonicalVersion()).toBe(2);
    expect(await db.all('SELECT event, record_id FROM diagnostics_log')).toEqual([
      { event: 'invariant_failure', record_id: declared.id },
    ]);
  });

  test('fix 1: a row stored with different flags than declared is rejected', async () => {
    const declared = spend(1, 1000);
    const r = await writer.write(planFor(declared), insert({ ...declared, essential: false }));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [declared.id] });
    expect(await transactionRepository(db).getById(declared.id)).toBeNull();
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
  });

  test('fix 2: a move that declares only one side is still fully checked, and both sides are asserted', async () => {
    const move = tx({ id: idFor(400), kind: 'move', amount: paise(1000), fromAccountId: BANK, toAccountId: CASH });
    const first = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [move] }, insert(move));
    expect(first.ok && [...first.value.assertedAccountIds].sort()).toEqual([BANK, CASH].sort());
    const move2 = { ...move, id: idFor(401) };
    const r = await writer.write(
      { touchedAccountIds: [], insertedTransactions: [move2] },
      insert({ ...move2, amount: paise(2000) }),
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-01' });
    expect(await transactionRepository(db).getById(move2.id)).toBeNull();
  });

  test('fix 2: an undeclared extra row on an untouched account is rejected', async () => {
    const declared = spend(1, 1000);
    const extra = tx({ ...spend(2, 500), id: idFor(299), fromAccountId: CASH });
    const r = await writer.write(planFor(declared), async (ex) => {
      await transactionRepository(ex).insert(declared);
      await transactionRepository(ex).insert(extra);
    });
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', recordIds: [extra.id] });
    expect(await transactionRepository(db).listAll()).toEqual([]);
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
  });

  test('fix 3: a bad amount is an INV-15 violation with a diagnostics row, not a StorageError', async () => {
    const bad = { ...spend(1, 100), amount: 1.5 as unknown as Money };
    const r = await writer.write(planFor(bad), insert(bad));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-15', recordIds: [bad.id] });
    expect(await db.all('SELECT rule, record_id FROM diagnostics_log')).toEqual([{ rule: 'INV-15', record_id: bad.id }]);
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
  });

  test('fix 5: two writers on one database still serialise', async () => {
    const other = createWriter(db, { clock });
    const t1 = spend(1, 100);
    const t2 = spend(2, 200);
    const slow = (t: Transaction) => async (ex: SqlExecutor) => {
      await tick();
      await transactionRepository(ex).insert(t);
    };
    const [a, b] = await Promise.all([writer.write(planFor(t1), slow(t1)), other.write(planFor(t2), slow(t2))]);
    expect(a.ok && b.ok).toBe(true);
    expect(await metaRepository(db).canonicalVersion()).toBe(2);
  });
});

describe('Writer.run(prepare) (P1-SR finding 1)', () => {
  test('a prepare err rolls back with no diagnostics row and no version bump', async () => {
    const r = await writer.run(async () => err(constraintViolation('stale_write')));
    expect(r).toEqual(err(constraintViolation('stale_write')));
    expect(await db.all('SELECT * FROM diagnostics_log')).toEqual([]);
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
  });

  test('a prepare err undoes any write that prepare made through tx', async () => {
    const t = spend(1, 100);
    const r = await writer.run(async (ex) => {
      await transactionRepository(ex).insert(t);
      return err(constraintViolation('stale_write'));
    });
    expect(r).toEqual(err(constraintViolation('stale_write')));
    expect(await transactionRepository(db).getById(t.id)).toBeNull();
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
  });

  test('prepare reads through tx and sees the slot queued before it', async () => {
    const first = spend(1, 100);
    const a = writer.write(planFor(first), insert(first)); // not awaited
    const b = writer.run(async (ex) => {
      const seen = await transactionRepository(ex).getById(first.id);
      return seen === null
        ? err(notFound('transaction', first.id))
        : ok({ plan: { touchedAccountIds: [], insertedTransactions: [] }, run: async () => 'saw it' });
    });
    expect((await a).ok).toBe(true);
    expect(await b).toMatchObject({ ok: true, value: { value: 'saw it' } });
  });

  test('the plan prepare returns is asserted like a write() plan', async () => {
    const declared = spend(1, 300000);
    const r = await writer.run(async () => ok({ plan: planFor(declared), run: insert({ ...declared, amount: paise(310000) }) }));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-01', recordIds: [BANK] });
    expect(await transactionRepository(db).getById(declared.id)).toBeNull();
    expect(await db.all('SELECT rule FROM diagnostics_log')).toEqual([{ rule: 'INV-01' }]);
  });

  test('a prepare that throws is a StorageError, rolls back, and does not stall the queue', async () => {
    const thrown = writer.run(async () => {
      throw new Error('boom');
    });
    const good = spend(1, 5000);
    const after = writer.write(planFor(good), insert(good));
    const [a, b] = await Promise.all([thrown, after]);
    expect(a.ok === false && a.error).toMatchObject({ type: 'StorageError', rule: 'write_failed' });
    expect(b).toMatchObject({ ok: true, value: { canonicalVersion: 1 } });
    expect(await db.all('SELECT * FROM diagnostics_log')).toEqual([]);
  });
});

describe('INV-01 from a lean read; read counts pinned (phase-2 Task 4, P1-SR finding 2, BD-33)', () => {
  const SEEDED = 2000;
  const FULL_ROW_COLUMNS = 19; // every column of a `transactions` row (transactionRepository COLUMNS)
  let counted: Counted<SqlDatabase>;
  let measured: Writer;

  beforeEach(async () => {
    // BANK holds 2,000 rows, inserted directly so that no Writer read is counted.
    await db.transaction(async (ex) => {
      for (let i = 0; i < SEEDED; i += 1) await transactionRepository(ex).insert({ ...spend(0, 1000), id: idFor(10000 + i) });
    });
    counted = countingExecutor(db);
    measured = createWriter(counted.executor, { clock });
  });

  const fullRowsRead = () => counted.reads.flatMap((r) => r.columnsPerRow).filter((c) => c === FULL_ROW_COLUMNS).length;
  const totalRows = () => counted.reads.reduce((n, r) => n + r.rows, 0);
  const totalCells = () => counted.reads.reduce((n, r) => n + r.columnsPerRow.reduce((a, c) => a + c, 0), 0);
  const balanceReads = () => counted.reads.filter((r) => r.rows >= SEEDED);

  test('a save reads the balance cells with exactly 3 columns per row and decodes only the declared row in full', async () => {
    const t = spend(1, 300000);
    const r = await measured.write(planFor(t), insert(t));
    expect(r).toMatchObject({ ok: true, value: { assertedAccountIds: [BANK], canonicalVersion: 1 } });

    // Before and after: one lean read each over BANK's rows (2,000, then 2,001), 3 columns per row.
    expect(balanceReads().map((b) => b.rows)).toEqual([SEEDED, SEEDED + 1]);
    for (const b of balanceReads()) expect(new Set(b.columnsPerRow)).toEqual(new Set([3]));
    // The only full transaction row decoded is the declared row, read back to compare with the plan.
    expect(fullRowsRead()).toBe(1);
    // Pinned on first green (2026-12-25): 2,000 + 2,001 lean rows of 3 cells, the declared row (19 cells), and three
    // 1-cell reads (rowid mark, added IDs, canonical_version). Before Task 4 it was 4,005 rows and 76,041 cells.
    // A change here changes the cost of every save: re-pin it on purpose.
    expect({ rows: totalRows(), cells: totalCells() }).toEqual({ rows: 4005, cells: 12025 });
  });

  test('the lean read searches the two account indexes, not the whole table', async () => {
    const t = spend(1, 300000);
    expect((await measured.write(planFor(t), insert(t))).ok).toBe(true);
    const lean = balanceReads()[0];
    const plan = (await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${lean.sql}`, lean.params)).map((p) => p.detail).join(' | ');
    // Each side is an index SEARCH (MULTI-INDEX OR); a SCAN of any kind, covering index or not, would read the whole table.
    expect(plan).toMatch(/SEARCH transactions USING (COVERING )?INDEX idx_tx_account_date/);
    expect(plan).toMatch(/SEARCH transactions USING (COVERING )?INDEX idx_tx_to_account_date/);
    expect(plan).not.toMatch(/SCAN transactions/);
  });

  test('a back decodes in full only the declared row and its back ledger (parent and sibling backs)', async () => {
    const parent = spend(1, 300000);
    expect((await measured.write(planFor(parent), insert(parent))).ok).toBe(true);
    const sibling = tx({ id: idFor(301), kind: 'back', amount: paise(100000), toAccountId: BANK, backOfId: parent.id });
    expect((await measured.write(planFor(sibling), insert(sibling))).ok).toBe(true);
    counted.reset();

    const back = tx({ id: idFor(302), kind: 'back', amount: paise(50000), toAccountId: BANK, backOfId: parent.id });
    expect((await measured.write(planFor(back), insert(back))).ok).toBe(true);
    // The declared back, its parent, and the parent's backs (the sibling and the new back).
    expect(fullRowsRead()).toBe(4);
    for (const b of balanceReads()) expect(new Set(b.columnsPerRow)).toEqual(new Set([3]));
  });

  test('a planted undeclared INSERT into a touched account still fails with INV-01 and stores nothing', async () => {
    const declared = spend(1, 1000);
    const planted = spend(2, 500); // on BANK, the touched account, not in the plan
    const r = await measured.write(planFor(declared), async (ex) => {
      await transactionRepository(ex).insert(declared);
      await transactionRepository(ex).insert(planted);
    });
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-01', recordIds: [BANK] });
    expect(await transactionRepository(db).getById(declared.id)).toBeNull();
    expect(await transactionRepository(db).getById(planted.id)).toBeNull();
    expect(await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions')).toEqual({ n: SEEDED });
    expect(await metaRepository(db).canonicalVersion()).toBe(0);
    expect(await db.all('SELECT rule, record_id FROM diagnostics_log')).toEqual([{ rule: 'INV-01', record_id: BANK }]);
  });

  test('D-02: accounts.balance(id) equals the manifest balance of every account', async () => {
    const spec = buildD02();
    const loaded = await loadDataset(spec);
    try {
      for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
        expect(await loaded.services.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
      }
    } finally {
      await loaded.db.close();
    }
  }, 120000);
});
