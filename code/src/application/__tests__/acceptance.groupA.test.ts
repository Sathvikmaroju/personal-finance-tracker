/** @jest-environment node */
/// <reference types="node" />
/**
 * Doc 22 section A, the six Group A rows that need the list summary (T-01, T-02, T-19 to T-22), and F-07 (a card
 * purchase, then its payment). Default preconditions: one bank account "Bank" with Rs 1,00,000, default categories,
 * month start day 1. Expected values are the doc 22 figures, written as literal paise; none is read back from the code.
 * Every test ends with the startup checks, which re-run INV-01 and the other ledger rules over the stored rows.
 */
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../../data/startupChecks';
import type { AccountId } from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { seededIdGenerator } from '../../testfixtures/ids';
import { createServices, type AppServices } from '../createServices';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

const rupees = (n: number): Money => paise(n * 100);
const TODAY = '2026-08-16';

let db: SqlDatabase;
let s: AppServices;
let clock: ReturnType<typeof testClock>;
let bank: AccountId;

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  clock = testClock(ANCHOR_TIMESTAMP);
  s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('groupA') }));
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rupees(100000) }));
});
afterEach(async () => {
  await db.close();
});

const food = async () => (await s.categories.list({ kind: 'out' })).find((c) => c.name === 'Food & Groceries')!.id;
const salary = async () => (await s.categories.list({ kind: 'in' })).find((c) => c.name === 'Salary')!.id;
const cash = async (opening: number) => unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: rupees(opening) }));
const balance = async (id: AccountId) => unwrap(await s.accounts.balance(id));
/** The month's rows and its summary (doc 17 §3: the summary is its own call). */
const month = async () => ({ ...(await s.transactionQuery.list({ period: 'this' })), summary: await s.transactionQuery.summary({ period: 'this' }) });

/** INV-01 and every other ledger rule, from the stored rows (the universal pass condition of doc 22). */
async function invariantsHold(): Promise<void> {
  expect(await runStartupChecks(db, { clock })).toEqual({ ok: true, failures: [] });
}

describe('doc 22 section A', () => {
  test('T-01: Cash 5,000, Spent 3,000 Food from Cash: Cash 2,000, Spent 3,000', async () => {
    const wallet = await cash(5000);
    unwrap(await s.transactions.record({ chip: 'Spent', amount: rupees(3000), date: TODAY, accountId: wallet, categoryId: await food() }));
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['out']);
    expect(await balance(wallet)).toBe(paise(200000));
    expect(page.summary).toEqual({ count: 1, spent: paise(300000), cameBack: paise(0), received: paise(0) });
    await invariantsHold();
  });

  test('T-02: Spent 3,000 Food from Bank: Bank 97,000, Spent 3,000', async () => {
    unwrap(await s.transactions.record({ chip: 'Spent', amount: rupees(3000), date: TODAY, accountId: bank, categoryId: await food() }));
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['out']);
    expect(await balance(bank)).toBe(paise(9700000));
    expect(page.summary.spent).toBe(paise(300000));
    await invariantsHold();
  });

  test('T-19: Moved 5,000 Bank to Cash: Bank 95,000, Cash 5,000, Spent 0', async () => {
    const wallet = await cash(0);
    unwrap(await s.transactions.record({ chip: 'Moved', amount: rupees(5000), date: TODAY, accountId: bank, destinationAccountId: wallet }));
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['move']);
    expect(await balance(bank)).toBe(paise(9500000));
    expect(await balance(wallet)).toBe(paise(500000));
    expect(page.summary.spent).toBe(paise(0));
    expect(page.summary.received).toBe(paise(0));
    await invariantsHold();
  });

  test('T-20: after T-19, Spent 1,200 from Cash: Cash 3,800, Spent 1,200 in total', async () => {
    const wallet = await cash(0);
    unwrap(await s.transactions.record({ chip: 'Moved', amount: rupees(5000), date: TODAY, accountId: bank, destinationAccountId: wallet }));
    unwrap(await s.transactions.record({ chip: 'Spent', amount: rupees(1200), date: TODAY, accountId: wallet, categoryId: await food() }));
    const page = await month();
    expect(page.rows.map((r) => r.kind).sort()).toEqual(['move', 'out']);
    expect(await balance(wallet)).toBe(paise(380000));
    expect(page.summary.spent).toBe(paise(120000));
    await invariantsHold();
  });

  test('T-21: Cash 5,000, Moved 2,000 Cash to Bank: no income', async () => {
    const wallet = await cash(5000);
    unwrap(await s.transactions.record({ chip: 'Moved', amount: rupees(2000), date: TODAY, accountId: wallet, destinationAccountId: bank }));
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['move']);
    expect(page.summary.received).toBe(paise(0));
    expect(page.summary.spent).toBe(paise(0));
    expect(await balance(wallet)).toBe(paise(300000));
    expect(await balance(bank)).toBe(paise(10200000));
    await invariantsHold();
  });

  test('T-22: Received 2,000 to Bank: Income 2,000', async () => {
    unwrap(await s.transactions.record({ chip: 'Received', amount: rupees(2000), date: TODAY, accountId: bank, categoryId: await salary() }));
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['in']);
    expect(page.summary.received).toBe(paise(200000));
    expect(page.summary.spent).toBe(paise(0));
    expect(await balance(bank)).toBe(paise(10200000));
    await invariantsHold();
  });
});

describe('F-07 card purchase, then its payment (doc 04: INV-03)', () => {
  test('Spent 3,000 from the card owes 3,000; Moved 3,000 Bank to Card clears it; the month shows Spent 3,000 once', async () => {
    const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: rupees(0), dueDay: 5 }));
    expect(await balance(card)).toBe(paise(0));

    unwrap(await s.transactions.record({ chip: 'Spent', amount: rupees(3000), date: TODAY, accountId: card, categoryId: await food() }));
    // A card that owes money has a negative balance.
    expect(await balance(card)).toBe(paise(-300000));
    expect((await s.accounts.summary()).owed).toBe(paise(300000));
    const afterPurchase = await month();
    expect(afterPurchase.summary.spent).toBe(paise(300000));
    await invariantsHold();

    unwrap(await s.transactions.record({ chip: 'Moved', amount: rupees(3000), date: TODAY, accountId: bank, destinationAccountId: card }));
    expect(await balance(card)).toBe(paise(0));
    expect(await balance(bank)).toBe(paise(9700000));
    expect((await s.accounts.summary()).owed).toBe(paise(0));
    const afterPayment = await month();
    expect(afterPayment.rows.map((r) => r.kind).sort()).toEqual(['move', 'out']);
    // The payment is a move: the 3,000 is spending once, not twice.
    expect(afterPayment.summary).toEqual({ count: 2, spent: paise(300000), cameBack: paise(0), received: paise(0) });
    await invariantsHold();
  });
});
