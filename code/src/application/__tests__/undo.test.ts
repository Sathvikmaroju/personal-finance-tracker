/** @jest-environment node */
/// <reference types="node" />
import { canonicalDump } from '../../data/dump';
import { metaRepository } from '../../data/repositories/metaRepository';
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { rowSnapshotRepository } from '../../data/repositories/rowSnapshotRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { createWriter } from '../../data/writer';
import { applyOrder, type ChangeSet, type RowChange, type RowSnapshot, type SnapshotTable } from '../../domain/changeSet';
import type { AccountId, Category, Transaction } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { createServices, type AppServices } from '../createServices';

/** The clock's timestamp moves on each call to `tick()`, so an edit stamps a new `updated_at` and `last_seen`. */
let now = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => now };
const tick = (minute: number) => {
  now = `2026-08-16T12:${String(minute).padStart(2, '0')}:00+05:30`;
};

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
let cash: AccountId;
let food: Category;
let eating: Category;

beforeEach(async () => {
  now = '2026-08-16T12:00:00+05:30';
  db = openNodeSqliteDatabase(':memory:');
  s = unwrap(await createServices({ db, clock, newId: counterIds() }));
  cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(500000) }));
  const cats = await s.categories.list();
  food = cats.find((c) => c.name === 'Food & Groceries')!;
  eating = cats.find((c) => c.name === 'Eating Out')!;
});
afterEach(async () => {
  await db.close();
});

/** The canonical dump without `app_meta`: every write, the undo included, bumps `canonical_version`. */
const dataDump = async () =>
  (await canonicalDump(db))
    .split('\n')
    .filter((line) => !line.startsWith('app_meta\t'))
    .join('\n');
const version = () => metaRepository(db).canonicalVersion();
const diagnosticsRows = async () => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM diagnostics_log'))!.n;
const payee = async (name: string) => payeeRepository(db).findByNormalized(name.toLowerCase());

const spend = async (amount: number, payeeName?: string): Promise<Transaction> => {
  const id = unwrap(
    await s.transactions.record({
      chip: 'Spent',
      amount: paise(amount),
      date: '2026-08-16',
      accountId: cash,
      categoryId: food.id,
      ...(payeeName === undefined ? {} : { payeeName }),
    }),
  );
  return unwrap(await s.transactions.get(id));
};

/** A `back` row written through the Writer directly (not `recordMoneyBack`), so it registers no undo. */
const backOf = async (parent: Transaction, amount: number): Promise<Transaction> => {
  const row: Transaction = {
    ...parent,
    id: '00000000-0000-4000-9000-000000000001',
    kind: 'back',
    amount: paise(amount),
    fromAccountId: null,
    toAccountId: parent.fromAccountId,
    categoryId: null,
    payeeId: null,
    essential: null,
    repeating: null,
    backOfId: parent.id,
  };
  const w = createWriter(db, { clock });
  unwrap(await w.write({ touchedAccountIds: [row.toAccountId!], insertedTransactions: [row] }, (ex) => transactionRepository(ex).insert(row)));
  return row;
};

describe('undo restores what the write changed', () => {
  test('record: the dump equals the dump before the record, except canonical_version', async () => {
    await spend(1000, 'Fresh Mart');
    const before = await dataDump();
    const v = await version();
    await spend(2500, 'Fresh Mart');
    expect(s.undo.current()).toEqual({ label: 'record' });
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(before);
    expect(unwrap(await s.accounts.balance(cash))).toBe(499000);
    expect(await version()).toBe(v + 2);
  });

  test('record that created a payee: undo removes the payee', async () => {
    const before = await dataDump();
    await spend(1000, 'New Shop');
    expect(await payee('New Shop')).not.toBeNull();
    unwrap(await s.undo.apply());
    expect(await payee('New Shop')).toBeNull();
    expect(await dataDump()).toBe(before);
  });

  test('edit: undo restores the row byte-identical and the payee counts (old payee back, new payee gone)', async () => {
    const t = await spend(1000, 'Shop A');
    await spend(500, 'Shop A');
    const before = await dataDump();
    tick(30);
    unwrap(
      await s.transactions.edit(t.id, { amount: paise(2000), categoryId: eating.id, payeeName: 'Shop B', expectedUpdatedAt: t.updatedAt }),
    );
    expect(await payee('Shop A')).toMatchObject({ timesUsed: 1 });
    expect(await payee('Shop B')).toMatchObject({ timesUsed: 1 });
    expect(s.undo.current()).toEqual({ label: 'edit' });
    unwrap(await s.undo.apply());
    expect(unwrap(await s.transactions.get(t.id))).toEqual(t);
    expect(await payee('Shop A')).toMatchObject({ timesUsed: 2 });
    expect(await payee('Shop B')).toBeNull();
    expect(await dataDump()).toBe(before);
  });

  test('delete of a parent with its back (cascade): undo inserts the parent before the back; every row is byte-identical', async () => {
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 }); // a back inserted first would be refused
    const parent = await spend(1000, 'Shop A');
    await backOf(parent, 400);
    const before = await dataDump();
    unwrap(await s.transactions.delete(parent.id, true));
    expect(await payee('Shop A')).toMatchObject({ timesUsed: 0 });
    expect(s.undo.current()).toEqual({ label: 'delete' });
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(before);
    expect(unwrap(await s.accounts.balance(cash))).toBe(499400);
  });

  test('duplicate: undo removes the copy and the payee use it added', async () => {
    const t = await spend(1000, 'Shop A');
    const before = await dataDump();
    unwrap(await s.transactions.duplicate(t.id));
    expect(await payee('Shop A')).toMatchObject({ timesUsed: 2 });
    expect(s.undo.current()).toEqual({ label: 'duplicate' });
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(before);
  });

  test('a successful undo leaves nothing to undo: undo of undo is not offered (C-21)', async () => {
    await spend(1000);
    unwrap(await s.undo.apply());
    expect(s.undo.current()).toBeNull();
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { type: 'ConstraintViolation', rule: 'undo_empty' } });
  });
});

describe('undo is valid only until the next write', () => {
  test('undo after a second write: stale_write, nothing changes, no diagnostics row, the slot clears', async () => {
    await spend(1000);
    const first = s.undo.current();
    // A write that registers no undo (an account), so the record's undo is still in the slot.
    unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(100) }));
    expect(s.undo.current()).toEqual(first);
    const dump = await canonicalDump(db);
    const logs = await diagnosticsRows();
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { type: 'ConstraintViolation', rule: 'stale_write' } });
    expect(await canonicalDump(db)).toBe(dump);
    expect(await diagnosticsRows()).toBe(logs);
    expect(s.undo.current()).toBeNull();
  });

  test('a write queued between a record commit and its registration makes that undo stale_write', async () => {
    const w = createWriter(db, { clock });
    const recorded = s.transactions.record({ chip: 'Spent', amount: paise(1000), date: '2026-08-16', accountId: cash, categoryId: food.id });
    // Queued right behind the record, on the same write queue, before the record's registration can run.
    const queued = w.write({ touchedAccountIds: [], insertedTransactions: [] }, async () => undefined);
    const id = unwrap(await recorded);
    unwrap(await queued);
    expect(s.undo.current()).toEqual({ label: 'record' });
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'stale_write' } });
    expect(await transactionRepository(db).getById(id)).not.toBeNull();
  });

  test('a new registration replaces the old one: only the latest write is undone', async () => {
    const a = await spend(1000);
    const b = await spend(2000);
    unwrap(await s.undo.apply());
    expect(await transactionRepository(db).getById(b.id)).toBeNull();
    expect(await transactionRepository(db).getById(a.id)).not.toBeNull();
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'undo_empty' } });
  });

  test('a failed record registers nothing: the earlier undo still applies', async () => {
    const t = await spend(1000);
    const failed = await s.transactions.record({ chip: 'Spent', amount: paise(1000), date: '2026-08-16', accountId: cash, categoryId: 'no-such-category' });
    expect(failed.ok).toBe(false);
    expect(s.undo.current()).toEqual({ label: 'record' });
    unwrap(await s.undo.apply());
    expect(await transactionRepository(db).getById(t.id)).toBeNull();
  });

  test('empty slot: undo_empty with its message; nothing is written', async () => {
    const v = await version();
    expect(s.undo.current()).toBeNull();
    expect(await s.undo.apply()).toEqual({
      ok: false,
      error: { type: 'ConstraintViolation', rule: 'undo_empty', message: 'There is nothing to undo' },
    });
    expect(await version()).toBe(v);
  });

  test('clear() drops the undo (the next action, or a sheet or dialog opening: FX-03)', async () => {
    const t = await spend(1000);
    s.undo.clear();
    expect(s.undo.current()).toBeNull();
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'undo_empty' } });
    expect(await transactionRepository(db).getById(t.id)).not.toBeNull();
  });

  test('a registration older than the one in the slot is ignored (it is already stale)', async () => {
    await spend(1000);
    const v = await version();
    s.undo.register('edit', { inserted: [], updated: [], deleted: [], otherRows: [] }, v - 1);
    expect(s.undo.current()).toEqual({ label: 'record' });
  });

  test('apply() empties the slot first: an apply that fails in the Writer loses the undo', async () => {
    const t = await spend(1000);
    // A change set naming a row that was never stored: its inverse deletes a missing row, which the Writer refuses.
    s.undo.register('record', { inserted: [{ ...t, id: '00000000-0000-4000-9000-000000000099' }], updated: [], deleted: [], otherRows: [] }, await version());
    const dump = await canonicalDump(db);
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { type: 'InvariantViolation' } });
    expect(await canonicalDump(db)).toBe(dump);
    expect(s.undo.current()).toBeNull();
  });

  test('a double tap: two applies at once give one ok and one undo_empty', async () => {
    const t = await spend(1000);
    const results = await Promise.all([s.undo.apply(), s.undo.apply()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([expect.objectContaining({ ok: false, error: expect.objectContaining({ rule: 'undo_empty' }) })]);
    expect(await transactionRepository(db).getById(t.id)).toBeNull();
  });
});

describe('action entries (Phase 3 T01, BD-58)', () => {
  test('apply() runs a registered action once with its version and returns its result; the slot then empties', async () => {
    const v = await version();
    const action = jest.fn(async (_expected: number) => ({ ok: true as const, value: undefined }));
    s.undo.registerAction('balanceCheck', v, action);
    expect(s.undo.current()).toEqual({ label: 'balanceCheck' });
    expect(await s.undo.apply()).toEqual({ ok: true, value: undefined });
    expect(action).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledWith(v);
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'undo_empty' } });
    expect(action).toHaveBeenCalledTimes(1);
  });

  test("an action's refusal passes through unchanged", async () => {
    s.undo.registerAction('balanceCheck', await version(), async () => ({ ok: false as const, error: { type: 'ConstraintViolation' as const, rule: 'stale_write', message: 'm' } }));
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'stale_write' } });
  });

  test('a later register replaces an action, and a later action replaces a change set', async () => {
    const action = jest.fn(async () => ({ ok: true as const, value: undefined }));
    s.undo.registerAction('balanceCheck', await version(), action);
    const t = await spend(1000);
    expect(s.undo.current()).toEqual({ label: 'record' });
    s.undo.registerAction('moneyBack', await version(), action);
    expect(s.undo.current()).toEqual({ label: 'moneyBack' });
    await s.undo.apply();
    expect(action).toHaveBeenCalledTimes(1);
    expect(await transactionRepository(db).getById(t.id)).not.toBeNull();
  });

  test('an action registered with a lower version than the slot is ignored', async () => {
    await spend(1000);
    s.undo.registerAction('balanceCheck', (await version()) - 1, async () => ({ ok: true as const, value: undefined }));
    expect(s.undo.current()).toEqual({ label: 'record' });
  });

  test('clear() drops an action', async () => {
    const action = jest.fn(async () => ({ ok: true as const, value: undefined }));
    s.undo.registerAction('balanceCheck', await version(), action);
    s.undo.clear();
    expect(s.undo.current()).toBeNull();
    expect(await s.undo.apply()).toMatchObject({ ok: false, error: { rule: 'undo_empty' } });
    expect(action).not.toHaveBeenCalled();
  });
});

describe('rowSnapshotRepository.restore', () => {
  test('inserts, updates and deletes a whitelisted row by id from its snapshot', async () => {
    const repo = rowSnapshotRepository(db);
    const row = {
      id: 'p1',
      name: 'Shop',
      normalized_name: 'shop',
      usual_category_id: null,
      times_used: 1,
      first_seen: now,
      last_seen: now,
    };
    await repo.restore({ table: 'payees', id: 'p1', before: null, after: row });
    expect(await repo.get('payees', 'p1')).toEqual(row);
    await repo.restore({ table: 'payees', id: 'p1', before: row, after: { ...row, times_used: 4 } });
    expect(await repo.get('payees', 'p1')).toEqual({ ...row, times_used: 4 });
    await repo.restore({ table: 'payees', id: 'p1', before: { ...row, times_used: 4 }, after: null });
    expect(await repo.get('payees', 'p1')).toBeNull();
  });

  test('refuses a table outside the whitelist and a column name that is not a plain identifier', async () => {
    const repo = rowSnapshotRepository(db);
    await expect(
      repo.restore({ table: 'transactions' as never, id: 'x', before: null, after: { id: 'x' } }),
    ).rejects.toThrow('not a snapshot table');
    await expect(
      repo.restore({ table: 'payees', id: 'x', before: null, after: { id: 'x', 'name) VALUES (1); --': 'y' } }),
    ).rejects.toThrow('not a column name');
  });

  test('refuses a plain identifier that is not a column of the table, before any write', async () => {
    const repo = rowSnapshotRepository(db);
    const row = { id: 'p1', name: 'Shop', normalized_name: 'shop', usual_category_id: null, times_used: 1, first_seen: now, last_seen: now };
    await expect(repo.restore({ table: 'payees', id: 'p1', before: null, after: { ...row, bogus: 1 } })).rejects.toThrow('not a column name');
    expect(await repo.get('payees', 'p1')).toBeNull();
  });

  test('a restore that changes no row says it changed an unexpected number of rows', async () => {
    const repo = rowSnapshotRepository(db);
    const row = { id: 'p9', name: 'Shop', normalized_name: 'shop', usual_category_id: null, times_used: 1, first_seen: now, last_seen: now };
    await expect(repo.restore({ table: 'payees', id: 'p9', before: row, after: { ...row, times_used: 2 } })).rejects.toThrow(
      'restore changed an unexpected number of rows',
    );
  });

  test('the preferences row (INTEGER id 1, change id "1") restores by id', async () => {
    const repo = rowSnapshotRepository(db);
    const before = (await repo.get('preferences', '1'))!;
    expect(before.id).toBe(1);
    await repo.restore({ table: 'preferences', id: '1', before, after: { ...before, theme: 'dark' } });
    expect(await repo.get('preferences', '1')).toEqual({ ...before, theme: 'dark' });
    await repo.restore({ table: 'preferences', id: '1', before: { ...before, theme: 'dark' }, after: before });
    expect(await repo.get('preferences', '1')).toEqual(before);
  });
});

describe('undo restores commitment rows exactly (Phase 5 T03)', () => {
  const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
  const bill = (): RowSnapshot => ({
    id: id(1),
    name: 'Rent',
    kind: 'out',
    payee_id: null,
    category_id: food.id,
    account_id: cash,
    to_account_id: null,
    expected_amount_paise: 2200000,
    cadence: 'monthly',
    cadence_days: null,
    next_due: '2026-08-05',
    is_active: 1,
    source: 'user_added',
    created_at: now,
    updated_at: now,
  });
  const price = (n: number, amount: number, from: string): RowSnapshot => ({
    id: id(n),
    commitment_id: id(1),
    amount_paise: amount,
    effective_from: from,
    created_at: now,
  });
  const occurrence = (n: number, due: string, status: string, txId: string | null = null): RowSnapshot => ({
    id: id(n),
    commitment_id: id(1),
    due_date: due,
    expected_amount_paise: 2200000,
    status,
    matched_transaction_id: txId,
    matched_at: txId === null ? null : now,
  });
  const change = (table: SnapshotTable, before: RowSnapshot | null, after: RowSnapshot | null): RowChange => ({
    table,
    id: String((before ?? after)!.id),
    before,
    after,
  });
  const seed = async (table: SnapshotTable, row: RowSnapshot) =>
    rowSnapshotRepository(db).restore(change(table, null, row));

  /** One Writer write of `cs` in `applyOrder`, registered for undo as a service would. */
  const writeAndRegister = async (cs: ChangeSet) => {
    const touched = [...cs.inserted, ...cs.deleted].map((t) => t.fromAccountId!);
    const written = unwrap(
      await createWriter(db, { clock }).write(
        {
          touchedAccountIds: touched,
          insertedTransactions: cs.inserted,
          deletedTransactions: cs.deleted,
          otherRows: cs.otherRows,
        },
        async (ex) => {
          for (const step of applyOrder(cs)) {
            if (step.op === 'insertTransaction') await transactionRepository(ex).insert(step.transaction);
            else if (step.op === 'deleteTransaction') await transactionRepository(ex).deleteById(step.transaction.id);
            else if (step.op !== 'updateTransaction') await rowSnapshotRepository(ex).restore(step.change);
          }
        },
      ),
    );
    s.undo.register('edit', written.changeSet, written.canonicalVersion);
  };

  test('a write that inserted, updated and deleted occurrence and history rows: the dump is identical after undo', async () => {
    const paid = await spend(2200000);
    await seed('commitments', bill());
    await seed('commitment_amount_history', price(11, 2000000, '2026-06-05'));
    await seed('commitment_amount_history', price(12, 2100000, '2026-07-05'));
    await seed('commitment_occurrences', occurrence(21, '2026-06-05', 'upcoming'));
    await seed('commitment_occurrences', occurrence(22, '2026-07-05', 'skipped'));
    await seed('commitment_occurrences', occurrence(23, '2026-08-05', 'matched', paid.id));
    const before = await dataDump();

    const newPayment: Transaction = { ...paid, id: id(90) };
    await writeAndRegister({
      inserted: [newPayment],
      updated: [],
      deleted: [paid],
      otherRows: [
        change('commitments', bill(), { ...bill(), expected_amount_paise: 2400000 }),
        change('commitment_amount_history', null, price(13, 2400000, '2026-08-16')),
        change('commitment_amount_history', price(11, 2000000, '2026-06-05'), price(11, 1900000, '2026-06-05')),
        change('commitment_amount_history', price(12, 2100000, '2026-07-05'), null),
        change('commitment_occurrences', null, occurrence(24, '2026-09-05', 'matched', newPayment.id)),
        change('commitment_occurrences', occurrence(21, '2026-06-05', 'upcoming'), occurrence(21, '2026-06-05', 'skipped')),
        change('commitment_occurrences', occurrence(22, '2026-07-05', 'skipped'), null),
        change('commitment_occurrences', occurrence(23, '2026-08-05', 'matched', paid.id), null),
      ],
    });
    expect(await dataDump()).not.toBe(before);
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(before);
  });

  test('undo of a create removes the bill and its rows with no cascade', async () => {
    const before = await dataDump();
    await writeAndRegister({
      inserted: [],
      updated: [],
      deleted: [],
      otherRows: [
        change('commitment_occurrences', null, occurrence(21, '2026-08-05', 'skipped')),
        change('commitment_amount_history', null, price(11, 2200000, '2026-08-16')),
        change('commitments', null, bill()),
      ],
    });
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(before);
  });
});
