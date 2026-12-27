/** @jest-environment node */
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { balancesFromInputs } from '../../domain/balance';
import type { RowChange } from '../../domain/changeSet';
import { SYSTEM_IDS, type Account, type CommitmentId, type OccurrenceId, type Transaction, type TransactionId } from '../../domain/entities';
import { constraintViolation, notFound } from '../../domain/errors';
import { paise, type Money } from '../../domain/money';
import type { StoredOccurrence } from '../../domain/planning';
import { err, ok } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { countingExecutor, type Counted } from '../../testfixtures/countingExecutor';
import { buildD02 } from '../../testfixtures/d02';
import { loadDataset } from '../../testfixtures/load';
import { initializeDatabase } from '../bootstrap';
import { accountRepository, accountSnapshot } from '../repositories/accountRepository';
import { categoryRepository } from '../repositories/categoryRepository';
import { commitmentRepository, occurrenceSnapshot } from '../repositories/commitmentRepository';
import { metaRepository } from '../repositories/metaRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';
import type { SqlDatabase, SqlExecutor } from '../sqlite/sqlDatabase';
import { causeOf, createWriter, type WritePlan, type Writer } from '../writer';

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

const noRowsPlan: WritePlan = { touchedAccountIds: [], insertedTransactions: [] };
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
    expect(r).toEqual({
      ok: true,
      value: {
        value: undefined,
        assertedAccountIds: [BANK],
        canonicalVersion: 1,
        changeSet: { inserted: [spend3000], updated: [], deleted: [], otherRows: [] },
      },
    });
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
    // Caught by the change count (total_changes), which cannot name the extra row: no record ID (phase-2 Task 7).
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [] });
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
    // Task 7 replaced the rowid mark and added-IDs reads with two total_changes() reads (1 cell each), so the pin is
    // unchanged.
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

  test('a plain save runs no back lookup (review item 6: backs are read only for an edited row)', async () => {
    const t = spend(1, 300000);
    expect((await measured.write(planFor(t), insert(t))).ok).toBe(true);
    expect(counted.reads.filter((r) => /back_of_id = \?/.test(r.sql))).toEqual([]);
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

describe('WritePlan updates, deletes and other rows; total_changes() (phase-2 Task 7, P1-SR finding 3)', () => {
  const balanceOfAccount = async (id: string) =>
    balancesFromInputs([id], await transactionRepository(db).balanceInputs([id])).get(id)!;
  const store = async (...rows: Transaction[]) => {
    for (const t of rows) expect((await writer.write(planFor(t), insert(t))).ok).toBe(true);
  };
  const noRows: WritePlan = { touchedAccountIds: [], insertedTransactions: [] };
  const update = (t: Transaction) => (ex: SqlExecutor) => transactionRepository(ex).update(t);
  const remove = (t: Transaction) => (ex: SqlExecutor) => transactionRepository(ex).deleteById(t.id);
  const cashSpend = (n: number, amount: number): Transaction => ({ ...spend(n, amount), fromAccountId: CASH });

  test('an fn that updates an undeclared existing row (same rowid) is plan_mismatch and stores nothing', async () => {
    const stored = spend(1, 1000);
    await store(stored);
    const r = await writer.write(noRows, update({ ...stored, note: 'changed' }));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch' });
    expect(await transactionRepository(db).getById(stored.id)).toEqual(stored);
    expect(await metaRepository(db).canonicalVersion()).toBe(1);
  });

  test('an fn that deletes an undeclared row is plan_mismatch', async () => {
    const stored = cashSpend(1, 1000);
    await store(stored);
    const r = await writer.write(noRows, remove(stored));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch' });
    expect(await transactionRepository(db).getById(stored.id)).toEqual(stored);
  });

  test('an fn that deletes an undeclared row and reuses its rowid for the declared insert is plan_mismatch', async () => {
    const stored = cashSpend(1, 1000);
    await store(stored);
    const declared = spend(2, 500);
    const r = await writer.write(planFor(declared), async (ex) => {
      await transactionRepository(ex).deleteById(stored.id);
      await transactionRepository(ex).insert(declared);
    });
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch' });
    expect(await transactionRepository(db).listAll()).toEqual([stored]);
  });

  test('an fn that writes an undeclared row in another table is plan_mismatch', async () => {
    const r = await writer.write(noRows, (ex) => accountRepository(ex).insert(account({ id: idFor(103), name: 'Wallet' })));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch' });
    expect(await accountRepository(db).getById(idFor(103))).toBeNull();
  });

  test('a declared update that moves Rs 500 from CASH to BANK commits; both balances move by exactly the declared deltas', async () => {
    const before = cashSpend(1, 50000);
    await store(before);
    const [bank0, cash0] = [await balanceOfAccount(BANK), await balanceOfAccount(CASH)];
    const after: Transaction = { ...before, fromAccountId: BANK, updatedAt: '2026-08-16T13:00:00+05:30' };
    const r = await writer.write(
      { touchedAccountIds: [], insertedTransactions: [], updatedTransactions: [{ before, after }] },
      update(after),
    );
    expect(r.ok && [...r.value.assertedAccountIds].sort()).toEqual([BANK, CASH].sort());
    expect(r.ok && r.value.changeSet).toEqual({ inserted: [], updated: [{ before, after }], deleted: [], otherRows: [] });
    expect(await balanceOfAccount(BANK)).toBe(bank0 - 50000);
    expect(await balanceOfAccount(CASH)).toBe(cash0 + 50000);
    expect(await transactionRepository(db).getById(before.id)).toEqual(after);
    expect(await metaRepository(db).canonicalVersion()).toBe(2);
  });

  test('a declared update whose stored result differs from after is plan_mismatch', async () => {
    const before = spend(1, 1000);
    await store(before);
    const after = { ...before, note: 'declared' };
    const r = await writer.write(
      { touchedAccountIds: [BANK], insertedTransactions: [], updatedTransactions: [{ before, after }] },
      update({ ...after, note: 'written' }),
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [before.id] });
    expect(await transactionRepository(db).getById(before.id)).toEqual(before);
  });

  test('a declared before that is not the stored row is plan_mismatch, and fn never runs', async () => {
    const stored = spend(1, 1000);
    await store(stored);
    const after = { ...stored, amount: paise(800) };
    const fn = jest.fn(update(after));
    const r = await writer.write(
      { touchedAccountIds: [BANK], insertedTransactions: [], updatedTransactions: [{ before: { ...stored, amount: paise(900) }, after }] },
      fn,
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [stored.id] });
    expect(fn).not.toHaveBeenCalled();
  });

  test('a declared deleted row that is not the stored row is plan_mismatch', async () => {
    const stored = spend(1, 1000);
    await store(stored);
    const r = await writer.write(
      { touchedAccountIds: [BANK], insertedTransactions: [], deletedTransactions: [{ ...stored, note: 'other' }] },
      remove(stored),
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [stored.id] });
    expect(await transactionRepository(db).getById(stored.id)).toEqual(stored);
  });

  test('one ID declared twice in a plan is plan_mismatch', async () => {
    const stored = spend(1, 1000);
    await store(stored);
    const after = { ...stored, note: 'x' };
    const r = await writer.write(
      { touchedAccountIds: [BANK], insertedTransactions: [], updatedTransactions: [{ before: stored, after }], deletedTransactions: [stored] },
      async (ex) => {
        await transactionRepository(ex).update(after);
        await transactionRepository(ex).deleteById(stored.id);
      },
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [stored.id] });
    expect(await transactionRepository(db).getById(stored.id)).toEqual(stored);
  });

  test('a declared update whose before and after IDs differ is plan_mismatch', async () => {
    const stored = spend(1, 1000);
    await store(stored);
    const r = await writer.write(
      { touchedAccountIds: [BANK], insertedTransactions: [], updatedTransactions: [{ before: stored, after: { ...stored, id: idFor(299) } }] },
      update(stored),
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch' });
  });

  test('INV-06 on a parent edit: lowering the parent below what already came back fails, nothing stored', async () => {
    const parent = spend(1, 1000);
    const back = backOf(1, parent, 600);
    await store(parent, back);
    const after = { ...parent, amount: paise(500) };
    const r = await writer.write(
      { touchedAccountIds: [BANK], insertedTransactions: [], updatedTransactions: [{ before: parent, after }] },
      update(after),
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-06', recordIds: [parent.id, back.id] });
    expect(await transactionRepository(db).getById(parent.id)).toEqual(parent);
    expect(await metaRepository(db).canonicalVersion()).toBe(2);
    expect(await db.all('SELECT rule, record_id FROM diagnostics_log')).toEqual([{ rule: 'INV-06', record_id: parent.id }]);
  });

  test('INV-06 on a back edit: raising one back past the parent, counting its siblings, fails', async () => {
    const parent = spend(1, 1000);
    const first = backOf(1, parent, 600);
    const second = backOf(2, parent, 300);
    await store(parent, first, second);
    const after = { ...second, amount: paise(500) };
    const r = await writer.write(
      { touchedAccountIds: [CASH], insertedTransactions: [], updatedTransactions: [{ before: second, after }] },
      update(after),
    );
    expect(r.ok === false && r.error).toMatchObject({
      type: 'InvariantViolation',
      invariant: 'INV-06',
      recordIds: [parent.id, first.id, second.id],
    });
  });

  test('INV-06 on a re-parented back: the new parent is checked with its own backs', async () => {
    const p1 = spend(1, 1000);
    const p2 = spend(2, 700);
    const onP2 = backOf(1, p2, 400);
    const moving = backOf(2, p1, 600);
    await store(p1, p2, onP2, moving);
    const after = { ...moving, backOfId: p2.id };
    const r = await writer.write(
      { touchedAccountIds: [CASH], insertedTransactions: [], updatedTransactions: [{ before: moving, after }] },
      update(after),
    );
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-06', recordIds: [p2.id, onP2.id, moving.id] });
    expect(await transactionRepository(db).getById(moving.id)).toEqual(moving);
  });

  test('a re-parented back that fits its new parent commits', async () => {
    const p1 = spend(1, 1000);
    const p2 = spend(2, 700);
    const moving = backOf(1, p1, 600);
    await store(p1, p2, moving);
    const after = { ...moving, backOfId: p2.id };
    const r = await writer.write(
      { touchedAccountIds: [CASH], insertedTransactions: [], updatedTransactions: [{ before: moving, after }] },
      update(after),
    );
    expect(r.ok).toBe(true);
    expect(await transactionRepository(db).listBacksOf(p2.id)).toEqual([after]);
  });

  test('an after amount of 1.5 is INV-15 before any delta is computed (not a StorageError), and fn never runs', async () => {
    const before = spend(1, 1000);
    await store(before);
    const after = { ...before, amount: 1.5 as unknown as Money };
    const fn = jest.fn(update(before));
    const r = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [], updatedTransactions: [{ before, after }] }, fn);
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-15', recordIds: [before.id] });
    expect(fn).not.toHaveBeenCalled();
    expect(await db.all('SELECT rule, record_id FROM diagnostics_log')).toEqual([{ rule: 'INV-15', record_id: before.id }]);
  });

  describe('a start row deleted with its account (account row in otherRows)', () => {
    const WALLET = idFor(103);
    const wallet = account({ id: WALLET, name: 'Wallet', sortOrder: 3 });
    const walletRow: RowChange = {
      table: 'accounts',
      id: WALLET,
      before: {
        id: WALLET,
        name: 'Wallet',
        icon: 'wallet',
        class: 'asset',
        subtype: 'bank',
        counts_as_available: 1,
        due_day: null,
        is_system: 0,
        is_archived: 0,
        is_private: 0,
        sort_order: 3,
        created_at: AT,
        updated_at: AT,
      },
      after: null,
    };
    const start = tx({ id: idFor(500), kind: 'start', amount: paise(90000), fromAccountId: SYSTEM_IDS.startingBalance, toAccountId: WALLET });
    const deleteBoth = async (ex: SqlExecutor) => {
      await transactionRepository(ex).deleteById(start.id);
      await ex.run('DELETE FROM accounts WHERE id = ?', [WALLET]);
    };

    beforeEach(async () => {
      await accountRepository(db).insert(wallet);
      await store(start);
    });

    test('declared: commits, both rows are gone, StartingBalance moves back by the start amount', async () => {
      const sb0 = await balanceOfAccount(SYSTEM_IDS.startingBalance);
      const plan: WritePlan = { touchedAccountIds: [WALLET], insertedTransactions: [], deletedTransactions: [start], otherRows: [walletRow] };
      const r = await writer.write(plan, deleteBoth);
      expect(r.ok && r.value.changeSet).toEqual({ inserted: [], updated: [], deleted: [start], otherRows: [walletRow] });
      expect(await transactionRepository(db).getById(start.id)).toBeNull();
      expect(await accountRepository(db).getById(WALLET)).toBeNull();
      expect(await balanceOfAccount(SYSTEM_IDS.startingBalance)).toBe(sb0 + 90000);
    });

    test('otherRows one short: plan_mismatch, nothing deleted', async () => {
      const plan: WritePlan = { touchedAccountIds: [WALLET], insertedTransactions: [], deletedTransactions: [start], otherRows: [] };
      const r = await writer.write(plan, deleteBoth);
      expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch' });
      expect(await transactionRepository(db).getById(start.id)).toEqual(start);
      expect(await accountRepository(db).getById(WALLET)).toEqual(wallet);
    });
  });

  test('a declared delete that fn skips, with count and balances matched by an undeclared delete, is plan_mismatch', async () => {
    const declared = spend(1, 1000);
    const twin = spend(2, 1000); // same account, same amount: INV-01 and the count cannot tell them apart
    await store(declared, twin);
    const r = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [], deletedTransactions: [declared] }, remove(twin));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [declared.id] });
    expect(await transactionRepository(db).listAll()).toEqual([declared, twin]);
  });

  test('a parent deleted with its back, both declared, commits', async () => {
    const parent = spend(1, 1000);
    const back = backOf(1, parent, 600);
    await store(parent, back);
    const r = await writer.write({ touchedAccountIds: [], insertedTransactions: [], deletedTransactions: [parent, back] }, async (ex) => {
      await transactionRepository(ex).deleteById(back.id);
      await transactionRepository(ex).deleteById(parent.id);
    });
    expect(r.ok).toBe(true);
    expect(await transactionRepository(db).listAll()).toEqual([]);
  });

  test('a parent deleted while its back stays fails on the foreign key (RESTRICT) as a StorageError', async () => {
    const parent = spend(1, 1000);
    const back = backOf(1, parent, 600);
    await store(parent, back);
    const r = await writer.write({ touchedAccountIds: [], insertedTransactions: [], deletedTransactions: [parent] }, remove(parent));
    expect(r.ok === false && r.error).toMatchObject({ type: 'StorageError', cause: 'FOREIGN KEY constraint failed' });
    expect(await transactionRepository(db).getById(parent.id)).toEqual(parent);
  });

  test('with foreign keys off (a connection without the pragma), the Writer still refuses an orphaned back: INV-11', async () => {
    const parent = spend(1, 1000);
    const back = backOf(1, parent, 600);
    await store(parent, back);
    await db.run('PRAGMA foreign_keys = OFF');
    const r = await writer.write({ touchedAccountIds: [], insertedTransactions: [], deletedTransactions: [parent] }, remove(parent));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-11', recordIds: [back.id] });
    expect(await transactionRepository(db).getById(parent.id)).toEqual(parent);
  });

  test('pins an environment assumption the change count depends on: rows nulled by ON DELETE SET NULL count in total_changes() (measured on Node 22 / SQLite 3.49; the phone\'s SQLite 3.53.3 documents the same)', async () => {
    await db.run('INSERT INTO payees (id, name, normalized_name, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)', [
      idFor(600),
      'Shop',
      'shop',
      AT,
      AT,
    ]);
    await store({ ...spend(1, 100), payeeId: idFor(600) }, { ...spend(2, 200), payeeId: idFor(600) });
    const n = async () => (await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
    const before = await n();
    await db.run('DELETE FROM payees WHERE id = ?', [idFor(600)]);
    // 1 deleted payee + 2 transactions set to NULL. Task 21 declares those transaction rows to match.
    expect((await n()) - before).toBe(3);
  });

  test('review item 3: an update whose after equals before is plan_mismatch, and fn never runs', async () => {
    const stored = spend(1, 1000);
    await store(stored);
    const fn = jest.fn(update(stored));
    const r = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [], updatedTransactions: [{ before: stored, after: { ...stored } }] }, fn);
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [stored.id] });
    expect(fn).not.toHaveBeenCalled();
  });

  test('review item 1: fn writes a different account row than the declared one (count matches) is plan_mismatch', async () => {
    const declared = account({ id: idFor(103), name: 'Wallet', sortOrder: 3 });
    const written = account({ id: idFor(104), name: 'Spare', sortOrder: 4 });
    const plan: WritePlan = {
      touchedAccountIds: [],
      insertedTransactions: [],
      otherRows: [{ table: 'accounts', id: declared.id, before: null, after: accountSnapshot(declared) }],
    };
    const r = await writer.write(plan, (ex) => accountRepository(ex).insert(written));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [declared.id] });
    expect(await accountRepository(db).getById(written.id)).toBeNull();
  });

  test('review item 1: a declared other row stored with different values than its after is plan_mismatch', async () => {
    const declared = account({ id: idFor(103), name: 'Wallet', sortOrder: 3 });
    const plan: WritePlan = {
      touchedAccountIds: [],
      insertedTransactions: [],
      otherRows: [{ table: 'accounts', id: declared.id, before: null, after: accountSnapshot(declared) }],
    };
    const r = await writer.write(plan, (ex) => accountRepository(ex).insert({ ...declared, isPrivate: true }));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [declared.id] });
  });

  test('review item 1: a declared other-row delete that fn skips, the count matched by another change, is plan_mismatch', async () => {
    const wallet = account({ id: idFor(103), name: 'Wallet', sortOrder: 3 });
    await accountRepository(db).insert(wallet);
    const plan: WritePlan = {
      touchedAccountIds: [],
      insertedTransactions: [],
      otherRows: [{ table: 'accounts', id: wallet.id, before: accountSnapshot(wallet), after: null }],
    };
    const r = await writer.write(plan, (ex) => ex.run('UPDATE accounts SET icon = ? WHERE id = ?', ['cash', CASH]).then(() => undefined));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'plan_mismatch', recordIds: [wallet.id] });
    expect(await accountRepository(db).getById(wallet.id)).toEqual(wallet);
  });

  test('review item 4: no file under src/data uses OR REPLACE or ON CONFLICT (REPLACE deletes are not counted by total_changes())', () => {
    const dataDir = join(__dirname, '..');
    const files = (readdirSync(dataDir, { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !f.split(/[\\/]/).includes('__tests__'))
      .map((f) => join(dataDir, f));
    expect(files.length).toBeGreaterThan(5);
    const offenders = files.filter((f) => /\bOR\s+REPLACE\b|\bON\s+CONFLICT\b|\bREPLACE\s+INTO\b/i.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  describe('a UNIQUE failure keeps the SQLite constraint text as its cause (no value)', () => {
    test('account name, through the node adapter', async () => {
      const r = await writer.write(noRows, (ex) => accountRepository(ex).insert(account({ id: idFor(103), name: 'BANK' })));
      expect(r.ok === false && r.error).toMatchObject({
        type: 'StorageError',
        cause: "UNIQUE constraint failed: index 'uq_accounts_name_active'",
      });
    });

    test('category name, through the node adapter', async () => {
      const food = (await categoryRepository(db).list()).find((c) => c.id === foodId)!;
      const r = await writer.write(noRows, (ex) =>
        categoryRepository(ex).insert({ ...food, id: idFor(700), name: food.name.toUpperCase(), isSystem: false }),
      );
      expect(r.ok === false && r.error).toMatchObject({ type: 'StorageError', cause: "UNIQUE constraint failed: index 'uq_categories_name'" });
    });

    test('the expo adapter message shape ("Error code 19: ..." inside a wrapper) and the node shape', () => {
      const expo = (m: string) => new Error(`Calling the 'runAsync' function has failed\n→ Caused by: Error code 19: ${m}`);
      expect(causeOf(expo("UNIQUE constraint failed: index 'uq_accounts_name_active'"))).toBe(
        "UNIQUE constraint failed: index 'uq_accounts_name_active'",
      );
      expect(causeOf(expo("UNIQUE constraint failed: index 'uq_categories_name'"))).toBe("UNIQUE constraint failed: index 'uq_categories_name'");
      expect(causeOf(expo('UNIQUE constraint failed: accounts.name'))).toBe('UNIQUE constraint failed: accounts.name');
      expect(causeOf(new Error('UNIQUE constraint failed: t.a, t.b'))).toBe('UNIQUE constraint failed: t.a, t.b');
      expect(causeOf(new Error('CHECK constraint failed: ck_tx_essential_bool'))).toBe('CHECK constraint failed: ck_tx_essential_bool');
      expect(causeOf(expo('FOREIGN KEY constraint failed'))).toBe('FOREIGN KEY constraint failed');
      expect(causeOf(new Error('boom'))).toBe('Error');
      expect(causeOf('not an error')).toBe('unknown');
    });

    test('review item 8: a name is returned only when it is one word, so no value can ride on it', () => {
      expect(causeOf({ name: 'MoneyIntegrityError', message: 'x' })).toBe('MoneyIntegrityError');
      expect(causeOf({ name: 'amount 300000 for Shop', message: 'x' })).toBe('unknown');
      expect(causeOf({ name: '', message: 'x' })).toBe('unknown');
    });
  });
});

describe('Writer and bill rows (M3, INV-08)', () => {
  const RENT = idFor(900) as CommitmentId;
  const paid = spendOf(1);
  function spendOf(n: number): Transaction {
    return tx({ id: idFor(200 + n), kind: 'out', amount: paise(1000), fromAccountId: BANK, categoryId: 'not_recorded', essential: true, repeating: false });
  }
  const linked: StoredOccurrence = {
    id: idFor(901) as OccurrenceId,
    commitmentId: RENT,
    dueDate: '2026-08-05',
    expected: paise(1000),
    status: 'matched',
    transactionId: idFor(201) as TransactionId,
    matchedAt: AT,
  };
  const unlinked: StoredOccurrence = { ...linked, status: 'upcoming', transactionId: null, matchedAt: null };
  const change = (before: StoredOccurrence | null, after: StoredOccurrence | null): RowChange => ({
    table: 'commitment_occurrences',
    id: (before ?? after)!.id,
    before: before && occurrenceSnapshot(before),
    after: after && occurrenceSnapshot(after),
  });
  const deletePlan = (otherRows: RowChange[] = []): WritePlan => ({
    touchedAccountIds: [BANK],
    insertedTransactions: [],
    deletedTransactions: [paid],
    otherRows,
  });
  const rowsNow = () => commitmentRepository(db).stored();
  const unchanged = async (rows: StoredOccurrence[]) => {
    expect(await transactionRepository(db).getById(paid.id)).toEqual(paid);
    expect(await rowsNow()).toEqual(rows);
    expect(await metaRepository(db).canonicalVersion()).toBe(1);
  };

  beforeEach(async () => {
    expect((await writer.write(planFor(paid), insert(paid))).ok).toBe(true);
    await commitmentRepository(db).insert({
      id: RENT,
      name: 'Rent',
      kind: 'out',
      payeeId: null,
      categoryId: foodId,
      accountId: BANK,
      toAccountId: null,
      expected: paise(1000),
      cadence: 'monthly',
      anchor: '2026-08-05',
      isActive: true,
      createdAt: AT,
      updatedAt: AT,
    });
  });

  test('deleting a transaction a stored row holds, without declaring the row, is INV-08 and changes nothing', async () => {
    await commitmentRepository(db).insertStored(linked);
    const fn = jest.fn((ex: SqlExecutor) => transactionRepository(ex).deleteById(paid.id));
    const r = await writer.write(deletePlan(), fn);
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-08', recordIds: [linked.id] });
    expect(fn).not.toHaveBeenCalled();
    await unchanged([linked]);
    expect(await db.all('SELECT rule, table_name, record_id FROM diagnostics_log')).toEqual([
      { rule: 'INV-08', table_name: 'commitment_occurrences', record_id: linked.id },
    ]);
  });

  test('a declared update that still holds the deleted transaction is INV-08', async () => {
    await commitmentRepository(db).insertStored(linked);
    const same = { ...linked, expected: paise(900) };
    const r = await writer.write(deletePlan([change(linked, same)]), async (ex) => {
      await commitmentRepository(ex).updateStored(same);
      await transactionRepository(ex).deleteById(paid.id);
    });
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-08', recordIds: [linked.id] });
    await unchanged([linked]);
  });

  test('with the row declared as unlinked, the delete commits', async () => {
    await commitmentRepository(db).insertStored(linked);
    const r = await writer.write(deletePlan([change(linked, unlinked)]), async (ex) => {
      await commitmentRepository(ex).updateStored(unlinked);
      await transactionRepository(ex).deleteById(paid.id);
    });
    expect(r.ok).toBe(true);
    expect(await rowsNow()).toEqual([unlinked]);
  });

  test('with the row declared as deleted, the delete commits', async () => {
    await commitmentRepository(db).insertStored(linked);
    const r = await writer.write(deletePlan([change(linked, null)]), async (ex) => {
      await commitmentRepository(ex).deleteStored(linked.id);
      await transactionRepository(ex).deleteById(paid.id);
    });
    expect(r.ok).toBe(true);
    expect(await rowsNow()).toEqual([]);
  });

  test('after the statements: a row stored as matched with no transaction is INV-08 and is not kept', async () => {
    const bad: StoredOccurrence = { ...linked, transactionId: null };
    const r = await writer.write({ ...noRowsPlan, otherRows: [change(null, bad)] }, (ex) => commitmentRepository(ex).insertStored(bad));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-08', recordIds: [bad.id] });
    await unchanged([]);
  });

  test('after the statements: a link to a missing transaction is INV-08 where no foreign key stops it', async () => {
    await db.run('PRAGMA foreign_keys = OFF');
    const bad: StoredOccurrence = { ...linked, transactionId: idFor(999) as TransactionId };
    const r = await writer.write({ ...noRowsPlan, otherRows: [change(null, bad)] }, (ex) => commitmentRepository(ex).insertStored(bad));
    expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-08', recordIds: [bad.id] });
    await unchanged([]);
  });

  test('a new row cannot take a link before the old row lets it go: the unique index refuses it, nothing changes', async () => {
    await commitmentRepository(db).insertStored(linked);
    const next: StoredOccurrence = { ...linked, id: idFor(902) as OccurrenceId, dueDate: '2026-09-05' };
    const r = await writer.write({ ...noRowsPlan, otherRows: [change(null, next), change(linked, unlinked)] }, async (ex) => {
      await commitmentRepository(ex).insertStored(next);
      await commitmentRepository(ex).updateStored(unlinked);
    });
    expect(r.ok === false && r.error).toMatchObject({ type: 'StorageError' });
    await unchanged([linked]);
  });

  test('an ordinary save issues no bill statement; a delete issues exactly one lookup of held transactions', async () => {
    const counted = countingExecutor(db);
    const counting = createWriter(counted.executor, { clock });
    const billReads = () => counted.reads.filter((r) => /commitment_occurrences/.test(r.sql));
    const second = spendOf(2);
    expect((await counting.write(planFor(second), insert(second))).ok).toBe(true);
    expect(billReads()).toHaveLength(0);
    counted.reset();
    const r = await counting.write(deletePlan(), (ex) => transactionRepository(ex).deleteById(paid.id));
    expect(r.ok).toBe(true);
    expect(billReads()).toHaveLength(1);
  });
});
