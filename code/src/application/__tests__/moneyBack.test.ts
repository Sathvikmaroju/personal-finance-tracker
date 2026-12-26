/** @jest-environment node */
/// <reference types="node" />
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { runStartupChecks } from '../../data/startupChecks';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { SYSTEM_IDS, type AccountId, type TransactionId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { seededIdGenerator } from '../../testfixtures/ids';
import { createServices, type AppServices } from '../createServices';

/** `TransactionService.recordMoneyBack` (Phase 3 T06: F-06, D-23, BD-03, PL-2, PL-3). Today is 2026-08-16. */
const TODAY = '2026-08-16';
const PURCHASED = '2026-08-10';

let db: SqlDatabase;
let s: AppServices;
let bank: AccountId;
let card: AccountId;

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}
const rupees = (n: number) => paise(n * 100);

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('moneyBack') }));
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rupees(10000) }));
  card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: rupees(0), dueDay: 5 }));
});
afterEach(async () => {
  await db.close();
});

const balance = async (id: AccountId) => unwrap(await s.accounts.balance(id));
const storedRows = () => transactionRepository(db).listAll();
const backRows = async () => (await storedRows()).filter((t) => t.kind === 'back');
const invariantsHold = async () =>
  expect(await runStartupChecks(db, { clock: testClock(ANCHOR_TIMESTAMP) })).toEqual({ ok: true, failures: [] });

/** A card purchase of 3,000 dated PURCHASED. */
const purchase = async (): Promise<TransactionId> => {
  const food = (await s.categories.list({ kind: 'out' })).find((c) => c.name === 'Food & Groceries')!;
  return unwrap(
    await s.transactions.record({ chip: 'Spent', amount: rupees(3000), date: PURCHASED, accountId: card, categoryId: food.id }),
  );
};

/** The call is refused with `rule`, writes nothing and registers no undo. */
async function refused(call: () => Promise<Result<TransactionId>>, rule: string): Promise<void> {
  const rows = await storedRows();
  s.undo.clear();
  expect(await call()).toMatchObject({ ok: false, error: { rule } });
  expect(await storedRows()).toEqual(rows);
  expect(s.undo.current()).toBeNull();
}

describe('recordMoneyBack', () => {
  test('T-06: card purchase 3,000, 1,000 comes back to the card: owed 2,000', async () => {
    const parent = await purchase();

    const id = unwrap(await s.transactions.recordMoneyBack(parent, rupees(1000), TODAY, card));

    expect(await balance(card)).toBe(rupees(-2000));
    expect((await s.accounts.summary()).owed).toBe(rupees(2000));
    expect(unwrap(await s.transactions.get(id))).toEqual({
      id,
      kind: 'back',
      amount: rupees(1000),
      date: TODAY,
      time: null,
      fromAccountId: null,
      toAccountId: card,
      categoryId: null,
      payeeId: null,
      note: null,
      essential: null,
      repeating: null,
      backOfId: parent,
      commitmentId: null,
      groupId: null,
      outsideLabel: null,
      excludeFromTypical: false,
      createdAt: ANCHOR_TIMESTAMP,
      updatedAt: ANCHOR_TIMESTAMP,
    });
    await invariantsHold();
  });

  test('D-23: the money may come back to another account, dated the purchase day', async () => {
    const parent = await purchase();

    unwrap(await s.transactions.recordMoneyBack(parent, rupees(1000), PURCHASED, bank));

    expect(await balance(bank)).toBe(rupees(11000));
    expect(await balance(card)).toBe(rupees(-3000));
    await invariantsHold();
  });

  test('a parent that is not spending: back_parent_not_out', async () => {
    const salary = (await s.categories.list({ kind: 'in' })).find((c) => c.name === 'Salary')!;
    const income = unwrap(
      await s.transactions.record({ chip: 'Received', amount: rupees(3000), date: PURCHASED, accountId: bank, categoryId: salary.id }),
    );
    await refused(() => s.transactions.recordMoneyBack(income, rupees(1000), TODAY, bank), 'back_parent_not_out');
  });

  test('a missing parent: not_found', async () => {
    const missing = '00000000-0000-4000-8000-00000000dead';
    await refused(() => s.transactions.recordMoneyBack(missing, rupees(1000), TODAY, bank), 'not_found');
  });

  test('BD-03: a date before the purchase: back_before_parent', async () => {
    const parent = await purchase();
    await refused(() => s.transactions.recordMoneyBack(parent, rupees(1000), '2026-08-09', card), 'back_before_parent');
  });

  test('BD-03: a date after today: date_in_future', async () => {
    const parent = await purchase();
    await refused(() => s.transactions.recordMoneyBack(parent, rupees(1000), '2026-08-17', card), 'date_in_future');
  });

  test('an archived account: archive_account_selected', async () => {
    const parent = await purchase();
    const old = unwrap(await s.accounts.create({ name: 'Old', subtype: 'bank', openingBalance: rupees(0) }));
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    await refused(() => s.transactions.recordMoneyBack(parent, rupees(1000), TODAY, old), 'archive_account_selected');
  });

  test('the Outside account: system_account', async () => {
    const parent = await purchase();
    await refused(() => s.transactions.recordMoneyBack(parent, rupees(1000), TODAY, SYSTEM_IDS.outside), 'system_account');
  });

  test('two calls of 60 % each, not awaited: one is stored, the other is back_exceeds_parent', async () => {
    const parent = await purchase();

    const [first, second] = await Promise.all([
      s.transactions.recordMoneyBack(parent, rupees(1800), TODAY, card),
      s.transactions.recordMoneyBack(parent, rupees(1800), TODAY, card),
    ]);

    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: false, error: { rule: 'back_exceeds_parent' } });
    expect(await backRows()).toHaveLength(1);
    expect(await balance(card)).toBe(rupees(-1200));
    await invariantsHold();
  });

  test('Undo removes the money back and restores the balance', async () => {
    const parent = await purchase();
    unwrap(await s.transactions.recordMoneyBack(parent, rupees(1000), TODAY, bank));
    expect(s.undo.current()).toEqual({ label: 'moneyBack' });

    unwrap(await s.undo.apply());

    expect(await backRows()).toEqual([]);
    expect(await balance(bank)).toBe(rupees(10000));
    expect(await balance(card)).toBe(rupees(-3000));
    await invariantsHold();
  });
});
