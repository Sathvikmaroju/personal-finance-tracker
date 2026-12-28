/** @jest-environment node */
/// <reference types="node" />
/**
 * Doc 22 section A: the P0 rows that run through the services (T-01 to T-14, T-17 to T-22, T-28 to T-32), including
 * F-07 (a card purchase, then its payment, T-04). Default preconditions: one bank account "Bank" with Rs 1,00,000, default categories,
 * month start day 1. Expected values are the doc 22 figures, written as literal paise; none is read back from the code.
 * The startup checks (INV-01 and the other ledger rules over the stored rows) run after every committed write (below).
 * T-86: the services write through a wrapped Writer that also runs those checks after every committed write.
 */
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../../data/startupChecks';
import { createWriter, type Writer } from '../../data/writer';
import { SYSTEM_IDS, type AccountId, type TransactionId } from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { Result } from '../../domain/result';
import { formatBalance } from '../../app/format/money';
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
/** Every startup-check failure seen after a committed write (T-86). Flag-only checks count too. */
let writeFailures: unknown[];

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  clock = testClock(ANCHOR_TIMESTAMP);
  writeFailures = [];
  const inner = createWriter(db, { clock });
  const checked = async <R extends Result<unknown>>(result: R): Promise<R> => {
    if (result.ok) writeFailures.push(...(await runStartupChecks(db, { clock })).failures);
    return result;
  };
  const writer: Writer = {
    ...inner,
    run: async (prepare) => checked(await inner.run(prepare)),
    write: async (plan, fn) => checked(await inner.write(plan, fn)),
  };
  s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('groupA'), writer }));
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: rupees(100000) }));
});
afterEach(async () => {
  try {
    expect(writeFailures).toEqual([]);
  } finally {
    await db.close();
  }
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

describe('T-04 / F-07 card purchase, then its payment (doc 04: INV-03)', () => {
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

const card = async (name = 'Card', owed = 0) =>
  unwrap(await s.accounts.create({ name, subtype: 'card', openingBalance: rupees(owed), dueDay: 5 }));
const spend = async (from: AccountId, amount: number) =>
  unwrap(await s.transactions.record({ chip: 'Spent', amount: rupees(amount), date: TODAY, accountId: from, categoryId: await food() }));
const move = async (from: AccountId, to: AccountId, amount: number, outsideLabel?: string) =>
  unwrap(
    await s.transactions.record({
      chip: 'Moved',
      amount: rupees(amount),
      date: TODAY,
      accountId: from,
      destinationAccountId: to,
      ...(outsideLabel === undefined ? {} : { outsideLabel }),
    }),
  );
const moneyBack = (parent: TransactionId, amount: number, to: AccountId) =>
  s.transactions.recordMoneyBack(parent, rupees(amount), TODAY, to);
const totals = () => s.accounts.summary();
const foodSpent = async () => (await s.transactionQuery.summary({ period: 'this', categoryId: await food() })).spent;

/** T-03: a card owing nothing, then Spent 3,000 on it. */
async function cardPurchase(): Promise<{ cardId: AccountId; purchase: TransactionId }> {
  const cardId = await card();
  const purchase = await spend(cardId, 3000);
  return { cardId, purchase };
}

describe('doc 22 section A: cards', () => {
  test('T-03: Spent 3,000 on a card owing 0: owed 3,000, Spent 3,000, Available unchanged', async () => {
    const cardId = await card();
    expect((await totals()).available).toBe(paise(10000000));
    await spend(cardId, 3000);
    const page = await month();
    expect(page.rows.map((r) => [r.kind, r.fromAccountId])).toEqual([['out', cardId]]);
    expect((await totals()).owed).toBe(paise(300000));
    expect((await totals()).available).toBe(paise(10000000));
    expect(page.summary.spent).toBe(paise(300000));
    expect(formatBalance('owed', await balance(cardId)).text).toBe('owed \u20b93,000');
  });

  test('T-05: after T-03, Moved 1,000 Bank to Card: owed 2,000, Spent 3,000', async () => {
    const { cardId } = await cardPurchase();
    await move(bank, cardId, 1000);
    expect((await month()).rows.map((r) => r.kind).sort()).toEqual(['move', 'out']);
    expect((await totals()).owed).toBe(paise(200000));
    expect((await month()).summary.spent).toBe(paise(300000));
  });

  test('T-06: after T-03, 1,000 came back: owed 2,000, Spent 2,000, Income 0', async () => {
    const { cardId, purchase } = await cardPurchase();
    unwrap(await moneyBack(purchase, 1000, cardId));
    const page = await month();
    expect(page.rows.map((r) => r.kind).sort()).toEqual(['back', 'out']);
    expect((await totals()).owed).toBe(paise(200000));
    expect(page.summary.spent).toBe(paise(200000));
    expect(page.summary.received).toBe(paise(0));
  });

  test('T-07: after T-03, 3,000 came back: the category nets 0, Income 0, the purchase is refunded in full', async () => {
    const { cardId, purchase } = await cardPurchase();
    unwrap(await moneyBack(purchase, 3000, cardId));
    const page = await month();
    expect(page.rows.map((r) => r.kind).sort()).toEqual(['back', 'out']);
    expect(await foodSpent()).toBe(paise(0));
    expect(page.summary.received).toBe(paise(0));
    expect(page.refunds[purchase].inFull).toBe(true);
  });

  test('T-08: after T-07, 500 more is rejected and nothing changes', async () => {
    const { cardId, purchase } = await cardPurchase();
    unwrap(await moneyBack(purchase, 3000, cardId));
    const before = await month();
    const refused = await moneyBack(purchase, 500, cardId);
    expect(refused.ok ? 'accepted' : refused.error.rule).toBe('back_exceeds_parent');
    expect(await month()).toEqual(before);
    expect(await balance(cardId)).toBe(paise(0));
  });

  test('T-09: card owed 3,000, Moved Bank B to Card: owed 0, Spent unchanged', async () => {
    const bankB = unwrap(await s.accounts.create({ name: 'Bank B', subtype: 'bank', openingBalance: rupees(5000) }));
    const { cardId } = await cardPurchase();
    await move(bankB, cardId, 3000);
    expect((await month()).rows.map((r) => r.kind).sort()).toEqual(['move', 'out']);
    expect((await totals()).owed).toBe(paise(0));
    expect(await balance(bankB)).toBe(paise(200000));
    expect(await balance(bank)).toBe(paise(10000000));
    expect((await month()).summary.spent).toBe(paise(300000));
  });

  test('T-10: Cash 5,000, card owed 3,000, Moved 3,000 Cash to Card: owed 0, Cash 2,000, Spent unchanged', async () => {
    const wallet = await cash(5000);
    const { cardId } = await cardPurchase();
    await move(wallet, cardId, 3000);
    expect((await month()).rows.map((r) => r.kind).sort()).toEqual(['move', 'out']);
    expect((await totals()).owed).toBe(paise(0));
    expect(await balance(wallet)).toBe(paise(200000));
    expect((await month()).summary.spent).toBe(paise(300000));
  });

  test('T-11: after T-04, Moved 3,000 Card to Bank restores the balances', async () => {
    const { cardId } = await cardPurchase();
    await move(bank, cardId, 3000);
    await move(cardId, bank, 3000);
    expect((await month()).rows.map((r) => r.kind).sort()).toEqual(['move', 'move', 'out']);
    expect(await balance(cardId)).toBe(paise(-300000));
    expect(await balance(bank)).toBe(paise(10000000));
    expect((await month()).summary.spent).toBe(paise(300000));
  });

  test.each([
    ['T-12', 500, 50000],
    ['T-13', 340, 34000],
  ])('%s: Spent %i on the card as Interest & charges adds to owed and Spent', async (_id, amount, expected) => {
    const cardId = await card();
    unwrap(
      await s.transactions.record({ chip: 'Spent', amount: rupees(amount), date: TODAY, accountId: cardId, categoryId: SYSTEM_IDS.interest }),
    );
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['out']);
    expect((await totals()).owed).toBe(paise(expected));
    expect(page.summary.spent).toBe(paise(expected));
  });

  test('T-14: Moved 5,000 Card to Cash: owed 5,000, Cash 5,000, Spent 0', async () => {
    const wallet = await cash(0);
    const cardId = await card();
    await move(cardId, wallet, 5000);
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['move']);
    expect((await totals()).owed).toBe(paise(500000));
    expect(await balance(wallet)).toBe(paise(500000));
    expect(page.summary.spent).toBe(paise(0));
  });

  // T-17 "Moved ₹5,000 A→B … total owed unchanged" is a balance transfer: the debt goes from A to B, which the app
  // stores as a move from B to A (EX-09). Read literally, money from A to B leaves A owing 10,000 and B 5,000 in credit;
  // M-03 counts only negative owed balances and reports credit apart, so owed changes. Both readings are pinned.
  test('T-17: a balance transfer of 5,000 from card A to card B leaves total owed unchanged (EX-09, M-03)', async () => {
    const a = await card('Card A', 5000);
    const b = await card('Card B', 0);
    expect((await totals()).owed).toBe(paise(500000));
    await move(b, a, 5000);
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['move']);
    expect(page.summary.spent).toBe(paise(0));
    expect(await totals()).toMatchObject({ owed: paise(500000), inCredit: paise(0) });
    expect(await balance(a)).toBe(paise(0));
    expect(await balance(b)).toBe(paise(-500000));
  });

  test('T-17, literal reading: Moved 5,000 from card A to card B; A owes 10,000, B is 5,000 in credit (M-03 never nets)', async () => {
    const a = await card('Card A', 5000);
    const b = await card('Card B', 0);
    await move(a, b, 5000);
    expect((await month()).summary.spent).toBe(paise(0));
    expect(await totals()).toMatchObject({ owed: paise(1000000), inCredit: paise(500000) });
  });

  test('T-18: card owing 0, Moved 2,400 Bank to Card: the card is 2,400 in credit', async () => {
    const cardId = await card();
    await move(bank, cardId, 2400);
    expect((await month()).rows.map((r) => r.kind)).toEqual(['move']);
    expect(await balance(cardId)).toBe(paise(240000));
    expect((await totals()).inCredit).toBe(paise(240000));
    expect((await totals()).owed).toBe(paise(0));
    expect(formatBalance('owed', await balance(cardId)).text).toBe('\u20b92,400 in credit');
  });
});

describe('doc 22 section A: Outside and money back', () => {
  const outside = SYSTEM_IDS.outside;

  test('T-28: Moved 20,000 Bank to Outside "Mutual fund": Spent 0, 20,000 put in', async () => {
    await move(bank, outside, 20000, 'Mutual fund');
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['move']);
    expect(page.summary.spent).toBe(paise(0));
    expect(page.summary.received).toBe(paise(0));
    expect(await balance(bank)).toBe(paise(8000000));
    const labels = await s.transactionQuery.outsideLabels();
    expect(labels.map((l) => [l.label, l.putIn, l.withdrawn])).toEqual([['Mutual fund', paise(2000000), false]]);
  });

  test('T-29: after T-28, Moved 50,000 Outside to Bank: Income 0, Bank up 50,000, label withdrawn', async () => {
    await move(bank, outside, 20000, 'Mutual fund');
    await move(outside, bank, 50000, 'Mutual fund');
    const page = await month();
    expect(page.rows.map((r) => r.kind)).toEqual(['move', 'move']);
    expect(page.summary.received).toBe(paise(0));
    expect(page.summary.spent).toBe(paise(0));
    expect(await balance(bank)).toBe(paise(13000000));
    const labels = await s.transactionQuery.outsideLabels();
    expect(labels.map((l) => [l.label, l.putIn, l.withdrawn])).toEqual([['Mutual fund', null, true]]);
  });

  test('T-30: Moved 5,000 Bank to Outside "Loan to Ravi": Spent 0', async () => {
    await move(bank, outside, 5000, 'Loan to Ravi');
    const page = await month();
    expect(page.rows.map((r) => [r.kind, r.outsideLabel])).toEqual([['move', 'Loan to Ravi']]);
    expect(page.summary.spent).toBe(paise(0));
    expect(await balance(bank)).toBe(paise(9500000));
  });

  test('T-31: Spent 4,000, 2,000 came back: the category nets 2,000, Income 0', async () => {
    const dinner = await spend(bank, 4000);
    unwrap(await moneyBack(dinner, 2000, bank));
    const page = await month();
    expect(page.rows.map((r) => r.kind).sort()).toEqual(['back', 'out']);
    expect(await foodSpent()).toBe(paise(200000));
    expect(page.summary.received).toBe(paise(0));
  });

  test('T-32: deleting a purchase with money back deletes both rows and leaves no orphan', async () => {
    const { cardId, purchase } = await cardPurchase();
    const back = unwrap(await moneyBack(purchase, 1000, cardId));
    // Unconfirmed: refused, nothing deleted.
    expect((await s.transactions.delete(purchase, false)).ok).toBe(false);
    expect((await month()).rows).toHaveLength(2);

    expect(unwrap(await s.transactions.delete(purchase, true))).toEqual({ deletedIds: [purchase, back], linkedDeleted: 1 });
    const page = await month();
    expect(page.rows).toEqual([]);
    expect(page.summary.spent).toBe(paise(0));
    expect(await s.transactionQuery.getDetail(back)).toBeNull();
    expect(await balance(cardId)).toBe(paise(0));
    expect(await balance(bank)).toBe(paise(10000000));
  });
});
