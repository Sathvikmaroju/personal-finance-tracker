/** @jest-environment node */
/// <reference types="node" />
import { canonicalDump } from '../../data/dump';
import { categoryRepository } from '../../data/repositories/categoryRepository';
import { limitRepository } from '../../data/repositories/limitRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { createWriter } from '../../data/writer';
import type { CategoryId } from '../../domain/entities';
import { paise } from '../../domain/money';
import { normalizePayeeName, type Payee } from '../../domain/payees';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { createCategoryService } from '../categoryService';
import { createServices, type AppServices } from '../createServices';

/** CategoryService write path (phase-2 Task 21; T-100, T-101, T-102, BD-15, S-47). */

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
const ruleOf = <T>(r: Result<T>): string => (r.ok ? 'ok' : r.error.rule);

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

const stored = async (id: CategoryId) => (await categoryRepository(db).getById(id))!;
const version = () => metaRepository(db).canonicalVersion();
const byName = async (name: string) => (await s.categories.list({ includeSystem: true })).find((c) => c.name === name)!;
const payee = (id: string, name: string, usual: string | null): Payee => ({
  id,
  name,
  normalizedName: normalizePayeeName(name),
  usualCategoryId: usual,
  timesUsed: 1,
  firstSeen: '2026-01-01T00:00:00+05:30',
  lastSeen: '2026-08-01T10:00:00+05:30',
});
const bank = async () =>
  (await s.accounts.listActive())[0]?.id ?? unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(500000) }));
const spend = async (categoryId: CategoryId) =>
  unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(1000), date: '2026-08-16', accountId: await bank(), categoryId }));

describe('CategoryService.create', () => {
  test('stores a new user category after the existing ones, and bumps canonical_version', async () => {
    const before = await version();
    const last = Math.max(...(await s.categories.list({ includeSystem: true })).map((c) => c.sortOrder));
    const id = unwrap(await s.categories.create({ name: '  Pets  ', icon: 'other', kind: 'out', essentialDefault: true }));
    expect(await stored(id)).toEqual({
      id,
      name: 'Pets',
      icon: 'other',
      kind: 'out',
      essentialDefault: true,
      repeatingDefault: false,
      isSystem: false,
      sortOrder: last + 1,
      createdAt: stamp,
      updatedAt: stamp,
    });
    expect(await version()).toBe(before + 1);
    expect((await s.categories.list({ kind: 'out' })).map((c) => c.name)).toContain('Pets');
  });

  test('a money-in category with a flag is flags_out_only and writes nothing', async () => {
    const before = await version();
    expect(ruleOf(await s.categories.create({ name: 'Gifts in', icon: 'other_income', kind: 'in', repeatingDefault: true }))).toBe('flags_out_only');
    expect(await version()).toBe(before);
    expect((await s.categories.list()).some((c) => c.name === 'Gifts in')).toBe(false);
  });

  test('BD-15: 40 characters are accepted, 41 are category_name_length', async () => {
    unwrap(await s.categories.create({ name: 'x'.repeat(40), icon: 'other', kind: 'out' }));
    expect(ruleOf(await s.categories.create({ name: 'y'.repeat(41), icon: 'other', kind: 'out' }))).toBe('category_name_length');
    expect(ruleOf(await s.categories.create({ name: '   ', icon: 'other', kind: 'out' }))).toBe('category_name_length');
  });

  test('a name used in another case is category_name_used, in either kind and against system names', async () => {
    unwrap(await s.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    expect(ruleOf(await s.categories.create({ name: 'PETS', icon: 'other', kind: 'out' }))).toBe('category_name_used');
    expect(ruleOf(await s.categories.create({ name: 'pets', icon: 'other_income', kind: 'in' }))).toBe('category_name_used');
    expect(ruleOf(await s.categories.create({ name: 'food & groceries', icon: 'other', kind: 'out' }))).toBe('category_name_used');
    expect(ruleOf(await s.categories.create({ name: 'Not recorded', icon: 'other', kind: 'out' }))).toBe('category_name_used');
  });

  test('an unknown icon is icon_unknown', async () => {
    expect(ruleOf(await s.categories.create({ name: 'Pets', icon: 'rocket', kind: 'out' }))).toBe('icon_unknown');
  });

  test('two creates with one name in one tick: one wins, one is category_name_used', async () => {
    const [a, b] = await Promise.all([
      s.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }),
      s.categories.create({ name: 'pets', icon: 'other', kind: 'out' }),
    ]);
    expect([ruleOf(a), ruleOf(b)].sort()).toEqual(['category_name_used', 'ok']);
  });
});

describe('CategoryService.update', () => {
  test('a rename keeps the ID, the stored transactions and their links (S-47)', async () => {
    const food = await stored((await byName('Food & Groceries')).id);
    const txId = await spend(food.id);
    const txBefore = (await transactionRepository(db).getById(txId))!;
    const before = await version();
    stamp = '2026-08-17T09:00:00+05:30';
    unwrap(await s.categories.update(food.id, { expectedUpdatedAt: food.updatedAt, name: 'Groceries' }));
    const after = await stored(food.id);
    expect(after).toEqual({ ...food, name: 'Groceries', updatedAt: stamp });
    expect(await transactionRepository(db).getById(txId)).toEqual(txBefore);
    expect(await version()).toBe(before + 1);
    expect((await s.categories.list({ kind: 'out' })).find((c) => c.id === food.id)!.usageCount).toBe(1);
  });

  test('T-102: changing essential_default changes no stored transaction', async () => {
    const food = await byName('Food & Groceries'); // essential by default
    const txId = await spend(food.id);
    const txBefore = (await transactionRepository(db).getById(txId))!;
    expect(txBefore.essential).toBe(true);
    unwrap(await s.categories.update(food.id, { expectedUpdatedAt: food.updatedAt, essentialDefault: false, repeatingDefault: true }));
    const after = await stored(food.id);
    expect(after.essentialDefault).toBe(false);
    expect(after.repeatingDefault).toBe(true);
    expect(await transactionRepository(db).getById(txId)).toEqual(txBefore);
  });

  test('a case-only rename of its own name is allowed; another category name is category_name_used', async () => {
    const food = await byName('Food & Groceries');
    unwrap(await s.categories.update(food.id, { expectedUpdatedAt: food.updatedAt, name: 'FOOD & GROCERIES' }));
    const now = await stored(food.id);
    expect(ruleOf(await s.categories.update(food.id, { expectedUpdatedAt: now.updatedAt, name: 'transport' }))).toBe('category_name_used');
    expect(ruleOf(await s.categories.update(food.id, { expectedUpdatedAt: now.updatedAt, name: 'Interest & Charges' }))).toBe(
      'category_name_used',
    );
  });

  test('BD-15 on rename: 41 characters are category_name_length', async () => {
    const food = await byName('Food & Groceries');
    expect(ruleOf(await s.categories.update(food.id, { expectedUpdatedAt: food.updatedAt, name: 'z'.repeat(41) }))).toBe('category_name_length');
  });

  test('flags on a money-in category are flags_out_only; kind is not editable', async () => {
    const salary = await byName('Salary');
    expect(ruleOf(await s.categories.update(salary.id, { expectedUpdatedAt: salary.updatedAt, essentialDefault: true }))).toBe('flags_out_only');
    unwrap(await s.categories.update(salary.id, { expectedUpdatedAt: salary.updatedAt, icon: 'other_income', essentialDefault: false }));
    expect((await stored(salary.id)).kind).toBe('in');
  });

  test('a stale expectedUpdatedAt is stale_write and a missing ID is not_found', async () => {
    const food = await byName('Food & Groceries');
    expect(ruleOf(await s.categories.update(food.id, { expectedUpdatedAt: '2020-01-01T00:00:00+05:30', name: 'Groceries' }))).toBe('stale_write');
    expect(ruleOf(await s.categories.update('nope', { expectedUpdatedAt: food.updatedAt, name: 'Groceries' }))).toBe('not_found');
    expect((await stored(food.id)).name).toBe('Food & Groceries');
  });

  test('T-101: rename of interest and not_recorded is system_category and writes nothing', async () => {
    const before = await version();
    for (const id of ['interest', 'not_recorded']) {
      const c = await stored(id);
      expect(ruleOf(await s.categories.update(id, { expectedUpdatedAt: c.updatedAt, name: 'Mine' }))).toBe('system_category');
      expect(await stored(id)).toEqual(c);
    }
    expect(await version()).toBe(before);
  });
});

describe('CategoryService.delete', () => {
  test('an unused category is deleted; its name can be used again', async () => {
    const id = unwrap(await s.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    const before = await version();
    unwrap(await s.categories.delete(id));
    expect(await categoryRepository(db).getById(id)).toBeNull();
    expect(await version()).toBe(before + 1);
    unwrap(await s.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
  });

  test('T-100: a category with one transaction is ReferenceInUse with the count, and stays', async () => {
    const food = await byName('Food & Groceries');
    await spend(food.id);
    const before = await version();
    const r = await s.categories.delete(food.id);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ type: 'ReferenceInUse', entity: 'category', count: 1, rule: 'reference_in_use' });
    expect(await categoryRepository(db).getById(food.id)).not.toBeNull();
    expect(await version()).toBe(before);
  });

  test('a category that is only a payee usual category deletes, and those payees get a NULL usual category', async () => {
    const id = unwrap(await s.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    const other = await byName('Transport');
    const repo = payeeRepository(db);
    await repo.insert(payee('p1', 'Pet Shop', id));
    await repo.insert(payee('p2', 'Vet', id));
    await repo.insert(payee('p3', 'Metro', other.id));
    unwrap(await s.categories.delete(id));
    expect(await categoryRepository(db).getById(id)).toBeNull();
    expect((await repo.getById('p1'))!.usualCategoryId).toBeNull();
    expect((await repo.getById('p2'))!.usualCategoryId).toBeNull();
    expect((await repo.getById('p3'))!.usualCategoryId).toBe(other.id);
  });

  test('a spending limit or a commitment that names the category blocks the delete', async () => {
    const limited = unwrap(await s.categories.create({ name: 'Limited', icon: 'other', kind: 'out' }));
    await db.run(
      'INSERT INTO spending_limits (id, category_id, amount_paise, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)',
      ['lim-1', limited, 100000, stamp, stamp],
    );
    expect(ruleOf(await s.categories.delete(limited))).toBe('reference_in_use');
    expect(await categoryRepository(db).getById(limited)).not.toBeNull();

    const billed = unwrap(await s.categories.create({ name: 'Billed', icon: 'other', kind: 'out' }));
    await db.run(
      'INSERT INTO commitments (id, name, kind, category_id, expected_amount_paise, cadence, next_due, is_active, created_at, updated_at) ' +
        "VALUES (?, 'Rent', 'out', ?, 1000, 'monthly', '2026-09-01', 1, ?, ?)",
      ['com-1', billed, stamp, stamp],
    );
    expect(ruleOf(await s.categories.delete(billed))).toBe('reference_in_use');
  });

  test('T-101: delete of interest and not_recorded is system_category; an unknown ID is not_found', async () => {
    expect(ruleOf(await s.categories.delete('interest'))).toBe('system_category');
    expect(ruleOf(await s.categories.delete('not_recorded'))).toBe('system_category');
    expect(ruleOf(await s.categories.delete('nope'))).toBe('not_found');
    expect(await categoryRepository(db).getById('interest')).not.toBeNull();
  });
});

describe('CategoryService.list usageCount', () => {
  test('counts the transactions of each category, zero when unused', async () => {
    const food = await byName('Food & Groceries');
    await spend(food.id);
    await spend(food.id);
    const listed = await s.categories.list({ kind: 'out' });
    expect(listed.find((c) => c.id === food.id)!.usageCount).toBe(2);
    expect(listed.find((c) => c.name === 'Transport')!.usageCount).toBe(0);
  });
});

describe('CategoryService.merge (T-99, Q-14, BD-10, BD-53)', () => {
  // createServices does not yet pass `undo` to the category service (the main thread wires it), so the merge tests
  // build one on the same database, write queue and undo slot.
  let cats: ReturnType<typeof createCategoryService>;
  beforeEach(() => {
    cats = createCategoryService({ db, writer: createWriter(db, { clock }), clock, newId: counterIds(), undo: s.undo });
  });
  const dataDump = async () =>
    (await canonicalDump(db))
      .split('\n')
      .filter((line) => !line.startsWith('app_meta\t'))
      .join('\n');
  const addLimit = (id: string, categoryId: string, amount: number) =>
    db.run('INSERT INTO spending_limits (id, category_id, amount_paise, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)', [
      id,
      categoryId,
      amount,
      stamp,
      stamp,
    ]);
  const addCommitment = (id: string, categoryId: string) =>
    db.run(
      'INSERT INTO commitments (id, name, kind, category_id, expected_amount_paise, cadence, next_due, is_active, created_at, updated_at) ' +
        "VALUES (?, 'Rent', 'out', ?, 1000, 'monthly', '2026-09-01', 1, ?, ?)",
      [id, categoryId, stamp, stamp],
    );
  const limitsOf = (categoryId: string) =>
    db.all<{ id: string; amount_paise: number }>('SELECT id, amount_paise FROM spending_limits WHERE category_id = ? ORDER BY id', [categoryId]);

  /** A source category with 12 transactions, two payees and a commitment, plus a target of the same kind. */
  async function seed() {
    const source = unwrap(await s.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    const target = (await byName('Eating Out')).id;
    const bystander = (await byName('Transport')).id;
    const ids: string[] = [];
    for (let i = 0; i < 12; i += 1) ids.push(await spend(source));
    await spend(target);
    await spend(bystander);
    const repo = payeeRepository(db);
    await repo.insert(payee('p1', 'Pet Shop', source));
    await repo.insert(payee('p2', 'Vet', source));
    await repo.insert(payee('p3', 'Metro', bystander));
    await addCommitment('com-1', source);
    s.undo.clear(); // the seeding spends registered undos; each test starts with an empty slot
    return { source, target, bystander, ids };
  }

  test('T-99: every reference moves in one write, the source is gone, and the outcome counts them', async () => {
    const { source, target, bystander, ids } = await seed();
    const before = await version();
    const r = unwrap(await cats.merge(source, target));
    expect(r).toEqual({ reassignedTransactions: 12, reassignedBills: 1, limit: 'none' });
    expect(await version()).toBe(before + 1);
    expect(await categoryRepository(db).getById(source)).toBeNull();
    for (const id of ids) expect((await transactionRepository(db).getById(id))!.categoryId).toBe(target);
    expect((await payeeRepository(db).getById('p1'))!.usualCategoryId).toBe(target);
    expect((await payeeRepository(db).getById('p2'))!.usualCategoryId).toBe(target);
    expect((await payeeRepository(db).getById('p3'))!.usualCategoryId).toBe(bystander);
    expect((await db.get<{ category_id: string }>("SELECT category_id FROM commitments WHERE id = 'com-1'"))!.category_id).toBe(target);
    expect((await cats.list({ kind: 'out' })).find((c) => c.id === target)!.usageCount).toBe(13);
  });

  test('T-99: a failure after the reassignments leaves every row unchanged', async () => {
    const { source, target } = await seed();
    await addLimit('lim-1', source, 100000);
    await db.exec("CREATE TRIGGER boom BEFORE DELETE ON categories BEGIN SELECT RAISE(ABORT, 'injected'); END");
    const dump = await dataDump();
    const before = await version();
    expect(ruleOf(await cats.merge(source, target))).toBe('write_failed');
    expect(await dataDump()).toBe(dump);
    expect(await version()).toBe(before);
    expect(s.undo.current()).toBeNull();
  });

  test('BD-53: a merge through the app services (createServices) offers Undo, and Undo brings the source back', async () => {
    const { source, target } = await seed();
    unwrap(await s.categories.merge(source, target));
    expect(s.undo.current()).not.toBeNull();
    unwrap(await s.undo.apply());
    expect(await categoryRepository(db).getById(source)).not.toBeNull();
  });

  test('Q-14: the target keeps its limit and the source limit is deleted when both have one', async () => {
    const { source, target } = await seed();
    await addLimit('lim-src', source, 100000);
    await addLimit('lim-tgt', target, 250000);
    unwrap(await cats.merge(source, target));
    expect(await limitsOf(target)).toEqual([{ id: 'lim-tgt', amount_paise: 250000 }]);
    expect(await limitsOf(source)).toEqual([]);
  });

  test('Q-14: the source limit moves to the target when the target has none', async () => {
    const { source, target } = await seed();
    await addLimit('lim-src', source, 100000);
    unwrap(await cats.merge(source, target));
    expect(await limitsOf(target)).toEqual([{ id: 'lim-src', amount_paise: 100000 }]);
  });

  test('previewMerge names the entries, bills and the active limits that decide the limit line (prototype 4136)', async () => {
    const { source, target } = await seed();
    expect(unwrap(await cats.previewMerge(source, target))).toEqual({ transactions: 12, bills: 1, limit: 'none' });
    await addLimit('lim-src', source, 100000);
    expect(unwrap(await cats.previewMerge(source, target))).toEqual({
      transactions: 12,
      bills: 1,
      limit: 'moved',
      sourceLimit: paise(100000),
    });
    await addLimit('lim-tgt', target, 250000);
    const dump = await dataDump();
    expect(unwrap(await cats.previewMerge(source, target))).toEqual({
      transactions: 12,
      bills: 1,
      limit: 'dropped',
      sourceLimit: paise(100000),
      targetLimit: paise(250000),
    });
    expect(await dataDump()).toBe(dump); // a preview writes nothing
    expect(unwrap(await cats.merge(source, target))).toEqual({ reassignedTransactions: 12, reassignedBills: 1, limit: 'dropped' });
  });

  test('previewMerge with a limit on the target only gives targetLimit', async () => {
    const { source, target } = await seed();
    await addLimit('lim-tgt', target, 250000);
    expect(unwrap(await cats.previewMerge(source, target))).toEqual({
      transactions: 12,
      bills: 1,
      limit: 'none',
      targetLimit: paise(250000),
    });
  });

  test('usage reports transactions, bills and limits of a category', async () => {
    const { source } = await seed();
    await addLimit('lim-src', source, 100000);
    expect(await cats.usage(source)).toEqual({ transactions: 12, commitments: 1, spendingLimits: 1 });
  });

  test('the outcome limit fate is none and moved for the other two cases', async () => {
    const a = await seed();
    expect(unwrap(await cats.merge(a.source, a.target))).toMatchObject({ limit: 'none' });
    const other = unwrap(await s.categories.create({ name: 'Garden', icon: 'other', kind: 'out' }));
    await addLimit('lim-g', other, 5000);
    expect(unwrap(await cats.merge(other, a.target))).toMatchObject({ limit: 'moved' });
  });

  test('previewMerge refuses like merge does', async () => {
    const { source } = await seed();
    const salary = (await s.categories.list({ kind: 'in' }))[0];
    expect(ruleOf(await cats.previewMerge(source, salary.id))).toBe('merge_kind_mismatch');
    expect(ruleOf(await cats.previewMerge(source, 'interest'))).toBe('merge_into_system');
    expect(ruleOf(await cats.previewMerge('nope', source))).toBe('not_found');
  });

  test('merge_kind_mismatch: a money-in target for a spending source changes nothing', async () => {
    const { source } = await seed();
    const salary = (await s.categories.list({ kind: 'in' }))[0];
    const dump = await dataDump();
    expect(ruleOf(await cats.merge(source, salary.id))).toBe('merge_kind_mismatch');
    expect(await dataDump()).toBe(dump);
    expect(s.undo.current()).toBeNull();
  });

  test('merge_into_system: a built-in target is refused; a built-in source is system_category', async () => {
    const { source } = await seed();
    expect(ruleOf(await cats.merge(source, 'interest'))).toBe('merge_into_system');
    expect(ruleOf(await cats.merge('interest', source))).toBe('system_category');
    expect(ruleOf(await cats.merge(source, 'nope'))).toBe('not_found');
    expect(ruleOf(await cats.merge('nope', source))).toBe('not_found');
    expect(ruleOf(await cats.merge(source, source))).toBe('shape');
  });

  test('mergeTargets (BD-10): every other user category of the same kind, no system rows, none of the other kind', async () => {
    const source = unwrap(await s.categories.create({ name: 'Pets', icon: 'other', kind: 'out' }));
    const targets = await cats.mergeTargets(source);
    const all = await s.categories.list({ includeSystem: true });
    expect(targets.map((c) => c.id)).toEqual(all.filter((c) => c.kind === 'out' && !c.isSystem && c.id !== source).map((c) => c.id));
    expect(targets.length).toBeGreaterThan(5);
    expect(await cats.mergeTargets('interest')).toEqual([]);
    expect(await cats.mergeTargets('nope')).toEqual([]);
  });

  test('undo restores the dump exactly: source, its 12 transactions by ID, payees, commitment, limit', async () => {
    const { source, target, ids } = await seed();
    await addLimit('lim-src', source, 100000);
    await addLimit('lim-tgt', target, 250000);
    const dump = await dataDump();
    stamp = '2026-08-16T12:30:00+05:30';
    unwrap(await cats.merge(source, target));
    expect(s.undo.current()).toEqual({ label: 'merge' });
    expect(await dataDump()).not.toBe(dump);
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(dump);
    expect(await categoryRepository(db).getById(source)).not.toBeNull();
    for (const id of ids) expect((await transactionRepository(db).getById(id))!.categoryId).toBe(source);
    expect((await payeeRepository(db).getById('p1'))!.usualCategoryId).toBe(source);
  });

  test('undo of a limit that moved puts it back on the source', async () => {
    const { source, target } = await seed();
    await addLimit('lim-src', source, 100000);
    const dump = await dataDump();
    unwrap(await cats.merge(source, target));
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(dump);
    expect(await limitsOf(source)).toEqual([{ id: 'lim-src', amount_paise: 100000 }]);
  });

  test('undo after another write is stale_write and changes nothing', async () => {
    const { source, target } = await seed();
    unwrap(await cats.merge(source, target));
    unwrap(await s.categories.create({ name: 'Later', icon: 'other', kind: 'out' })); // a write that offers no Undo of its own
    const dump = await dataDump();
    expect(ruleOf(await s.undo.apply())).toBe('stale_write');
    expect(await dataDump()).toBe(dump);
    expect(await categoryRepository(db).getById(source)).toBeNull();
  });
});

describe('a limit never sits on a repeating category (PL5-20, T-109)', () => {
  const addLimit = (id: string, categoryId: CategoryId, active = 1) =>
    db.run('INSERT INTO spending_limits (id, category_id, amount_paise, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      categoryId,
      500000,
      active,
      stamp,
      stamp,
    ]);
  const create = async (name: string) => unwrap(await s.categories.create({ name, icon: 'other', kind: 'out' }));
  const update = async (id: CategoryId, patch: { repeatingDefault?: boolean; name?: string }) =>
    s.categories.update(id, { expectedUpdatedAt: (await stored(id)).updatedAt, ...patch });
  const limitCount = async () => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM spending_limits'))!.n;

  test('turning a category with a limit into a repeating one is refused', async () => {
    const id = await create('Pets');
    await addLimit('lim-1', id);
    const at = await version();
    expect(await update(id, { repeatingDefault: true })).toMatchObject({ ok: false, error: { rule: 'category_has_limit' } });
    expect(await version()).toBe(at);
    expect((await stored(id)).repeatingDefault).toBe(false);
  });

  test('other edits of a limited category, and the flip without an active limit, are allowed', async () => {
    const id = await create('Pets');
    await addLimit('lim-1', id);
    unwrap(await update(id, { name: 'Animals' }));
    await limitRepository(db).delete('lim-1' as never);
    await addLimit('lim-off', id, 0);
    unwrap(await update(id, { repeatingDefault: true }));
    expect((await stored(id)).repeatingDefault).toBe(true);
  });

  test('a merge into a repeating category deletes every source limit; Undo restores them', async () => {
    const source = await create('Pets');
    const target = (await byName('Home & Rent')).id;
    await addLimit('lim-on', source);
    await addLimit('lim-off', source, 0);

    expect(unwrap(await s.categories.previewMerge(source, target))).toEqual({
      transactions: 0,
      bills: 0,
      limit: 'dropped',
      sourceLimit: paise(500000),
    });
    expect(unwrap(await s.categories.merge(source, target)).limit).toBe('dropped');
    expect(await limitCount()).toBe(0);

    unwrap(await s.undo.apply());
    expect(await limitCount()).toBe(2);
  });
});
