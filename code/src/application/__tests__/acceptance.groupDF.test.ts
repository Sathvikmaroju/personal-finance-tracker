/** @jest-environment node */
/// <reference types="node" />
/**
 * Doc 22 T-64 (Group D) and T-89 (Group F) through the services, read back with `transactionQuery.summary`.
 * Expected values are literal paise. T-64's "Kept" half is Phase 4. T-90, T-91 and T-94 are tagged tests in
 * `domain/validation`, `data/schema` and `domain`.
 */
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../../data/startupChecks';
import type { AccountId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { seededIdGenerator } from '../../testfixtures/ids';
import { createServices, type AppServices } from '../createServices';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let db: SqlDatabase;
let s: AppServices;
let clock: ReturnType<typeof testClock>;

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  clock = testClock(ANCHOR_TIMESTAMP);
  s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('groupDF') }));
});
afterEach(async () => {
  await db.close();
});

const summary = () => s.transactionQuery.summary({ period: 'all' });
const check = async (account: AccountId, reported: number) =>
  unwrap(await s.balanceChecks.submit(account, paise(reported), unwrap(await s.accounts.balance(account))));

test('T-64: a from-side correction is Spent, an asset to-side one is Received, the owed-less one is neither', async () => {
  const cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(215000) }));
  const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(1000000) }));
  const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(300000), dueDay: 5 }));

  await check(cash, 190000); // 250 missing from Cash
  expect(await summary()).toEqual({ count: 1, spent: paise(25000), cameBack: paise(0), received: paise(0) });

  await check(bank, 1030000); // 300 more in Bank
  expect(await summary()).toEqual({ count: 2, spent: paise(25000), cameBack: paise(0), received: paise(30000) });

  await check(card, -260000); // the card owes 400 less than the app says (D-18a)
  expect(await summary()).toEqual({ count: 3, spent: paise(25000), cameBack: paise(0), received: paise(30000) });

  expect(await runStartupChecks(db, { clock })).toEqual({ ok: true, failures: [] });
});

test('T-89: a starting balance is in no list total: count 0, Received 0', async () => {
  const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) }));
  // The `start` row is there, so the zeros below are an exclusion and not an empty ledger.
  expect(await db.all('SELECT kind, amount_paise, to_account_id FROM transactions')).toEqual([
    { kind: 'start', amount_paise: 10000000, to_account_id: bank },
  ]);
  expect(await summary()).toEqual({ count: 0, spent: paise(0), cameBack: paise(0), received: paise(0) });
  expect((await s.transactionQuery.list({ period: 'all' })).rows).toEqual([]);
});
