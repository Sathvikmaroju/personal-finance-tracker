/** @jest-environment node */
/// <reference types="node" />
/**
 * Bill links on the transaction write paths (Phase 5 Task 12; PL5-24, P0-11, BD-02, FX-46, M3, M4, A3): Record it now
 * links the saved row, and edit and delete keep the stored occurrence rows in step, with Undo.
 */
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { leftToSpend, promised } from '../../domain/commitments/promised';
import type { AccountId, CategoryId, CommitmentId, OccurrenceId, TransactionId } from '../../domain/entities';
import { ZERO_MONEY, paise } from '../../domain/money';
import type { Commitment, StoredOccurrence } from '../../domain/planning';
import type { Result } from '../../domain/result';
import type { Clock, IdGenerator } from '../../domain/time';
import { countingExecutor } from '../../testfixtures/countingExecutor';
import { seededIdGenerator } from '../../testfixtures/ids';
import { readBillState } from '../billState';
import { createServices, type AppServices } from '../createServices';
import type { RecordTransactionCommand } from '../transactionService';

const AT = '2026-01-01T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => '2026-08-16T12:00:00+05:30' };
function counterIds(): IdGenerator {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}
function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}
const ruleOf = <T>(r: Result<T>): string => (r.ok ? 'ok' : r.error.rule);

const RENT = '00000000-0000-4000-8000-000000000901' as CommitmentId;
const rowId = (n: number) => `00000000-0000-4000-8000-00000000080${n}` as OccurrenceId;

let db: SqlDatabase;
let s: AppServices;
let bank: AccountId;
let home: CategoryId;
let salary: CategoryId;

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  s = unwrap(await createServices({ db, clock, newId: counterIds() }));
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(5000000) }));
  const categories = await s.categories.list();
  home = categories.find((c) => c.name === 'Home & Rent')!.id;
  salary = categories.find((c) => c.kind === 'in')!.id;
});
afterEach(async () => {
  await db.close();
});

const bill = (over: Partial<Commitment> = {}): Commitment => ({
  id: RENT,
  name: 'Rent',
  kind: 'out',
  payeeId: null,
  categoryId: home,
  accountId: bank,
  toAccountId: null,
  expected: paise(2000000),
  cadence: 'monthly',
  anchor: '2026-08-20',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});
const addBill = (over: Partial<Commitment> = {}) => commitmentRepository(db).insert(bill(over));

const row = (n: number, over: Partial<StoredOccurrence> = {}): StoredOccurrence => ({
  id: rowId(n),
  commitmentId: RENT,
  dueDate: '2026-07-20',
  expected: paise(1800000),
  status: 'upcoming',
  transactionId: null,
  matchedAt: null,
  ...over,
});
const addRow = (n: number, over: Partial<StoredOccurrence> = {}) => commitmentRepository(db).insertStored(row(n, over));

const spent = (over: Partial<RecordTransactionCommand> = {}): RecordTransactionCommand => ({
  chip: 'Spent',
  amount: paise(2000000),
  date: '2026-08-16',
  accountId: bank,
  categoryId: home,
  ...over,
});
const payRent = (dueDate = '2026-08-20', over: Partial<RecordTransactionCommand> = {}) =>
  spent({ bill: { commitmentId: RENT, dueDate }, ...over });

const stored = () => commitmentRepository(db).stored();
const version = () => metaRepository(db).canonicalVersion();
const state = () => readBillState(db, { clock, monthStartDay: 1 }, { to: '2026-09-30' });
const occurrence = async (dueDate: string) => (await state()).occurrences.find((o) => o.dueDate === dueDate);
const get = async (id: TransactionId) => unwrap(await s.transactions.get(id));
const editRow = async (id: TransactionId, patch: Omit<Parameters<AppServices['transactions']['edit']>[1], 'expectedUpdatedAt'>) =>
  s.transactions.edit(id, { expectedUpdatedAt: (await get(id)).updatedAt, ...patch });

/** M-12 and M-13 at the end of August, over the same database the services write. */
async function promisedAndLeft() {
  const { commitments, occurrences } = await state();
  const due = promised({
    commitments,
    occurrences,
    cardDues: [],
    cards: [],
    today: clock.today(),
    horizon: '2026-08-31',
    activeBills: commitments.filter((c) => c.isActive).length,
    anyCardOwing: false,
  });
  const { available } = await s.accounts.summary();
  return { promised: due.total, left: leftToSpend(available, due, ZERO_MONEY)!.left };
}

describe('record with a bill (PL5-24, P0-11)', () => {
  test('links an upcoming occurrence by hand, and Left to spend is unchanged', async () => {
    await addBill();
    const before = await promisedAndLeft();
    expect(before.promised).toBe(paise(2000000));
    const at = await version();

    const id = unwrap(await s.transactions.record(payRent()));

    expect(await version()).toBe(at + 1);
    expect(await stored()).toEqual([
      expect.objectContaining({ commitmentId: RENT, dueDate: '2026-08-20', expected: paise(2000000), status: 'matched', transactionId: id, matchedAt: clock.nowTimestamp() }),
    ]);
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', manual: true, transactionId: id });
    expect(await promisedAndLeft()).toEqual({ promised: ZERO_MONEY, left: before.left });
  });

  test('updates the stored open row of that date in place, keeping its id and amount', async () => {
    await addBill();
    await addRow(1);
    const id = unwrap(await s.transactions.record(payRent('2026-07-20')));
    expect(await stored()).toEqual([row(1, { status: 'matched', transactionId: id, matchedAt: clock.nowTimestamp() })]);
  });

  test('FX-18, BD-02: a second payment for the same date is saved unlinked', async () => {
    await addBill();
    const first = unwrap(await s.transactions.record(payRent()));
    const second = unwrap(await s.transactions.record(payRent()));
    expect((await get(second)).kind).toBe('out');
    expect((await stored()).map((r) => r.transactionId)).toEqual([first]);
  });

  test('Undo removes the row and its link', async () => {
    await addBill();
    const id = unwrap(await s.transactions.record(payRent()));
    expect(await stored()).toHaveLength(1);
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual([]);
    expect(await transactionRepository(db).getById(id)).toBeNull();
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'upcoming' });
  });

  test('Undo turns an updated row back into the open row', async () => {
    await addBill();
    await addRow(1);
    unwrap(await s.transactions.record(payRent('2026-07-20')));
    expect((await stored())[0].status).toBe('matched');
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual([row(1)]);
  });

  test('A3: a move to a card that owes nothing is settled, so the payment is saved unlinked', async () => {
    const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: ZERO_MONEY, dueDay: 10 }));
    await addBill({ kind: 'move', categoryId: null, toAccountId: card, anchor: '2026-08-10' });
    expect(await occurrence('2026-08-10')).toMatchObject({ status: 'matched', transactionId: null });
    unwrap(await s.transactions.record(spent({ chip: 'Moved', categoryId: undefined, destinationAccountId: card, bill: { commitmentId: RENT, dueDate: '2026-08-10' } })));
    expect(await stored()).toEqual([]);
  });

  test('a skipped date is saved unlinked and stays skipped', async () => {
    await addBill();
    await addRow(1, { status: 'skipped' });
    const id = unwrap(await s.transactions.record(payRent('2026-07-20')));
    expect((await get(id)).kind).toBe('out');
    expect(await stored()).toEqual([row(1, { status: 'skipped' })]);
  });

  test('a turned-off bill is saved unlinked, even on a date it no longer derives', async () => {
    await addBill({ isActive: false });
    const id = unwrap(await s.transactions.record(payRent()));
    expect((await get(id)).kind).toBe('out');
    expect(await stored()).toEqual([]);
  });

  test('a saved row that does not fit the bill is saved unlinked', async () => {
    await addBill();
    unwrap(await s.transactions.record(payRent('2026-08-20', { chip: 'Received', categoryId: salary })));
    expect(await stored()).toEqual([]);
  });

  test('a date the bill does not have is refused and nothing is saved', async () => {
    await addBill();
    const [at, rows] = [await version(), await transactionRepository(db).listAll()];
    expect(ruleOf(await s.transactions.record(payRent('2026-08-21')))).toBe('occurrence_not_found');
    expect(ruleOf(await s.transactions.record(spent({ bill: { commitmentId: rowId(9) as string as CommitmentId, dueDate: '2026-08-20' } })))).toBe('not_found');
    expect(await version()).toBe(at);
    expect(await transactionRepository(db).listAll()).toEqual(rows);
  });
});

describe('delete of a linked payment (FX-46, M3, M4)', () => {
  test('a date the schedule derives: the stored row is deleted and the date is open again; Undo restores both', async () => {
    await addBill({ anchor: '2026-08-05' });
    const id = unwrap(await s.transactions.record(payRent('2026-08-05')));
    const linked = await stored();

    unwrap(await s.transactions.delete(id, false));

    expect(await stored()).toEqual([]);
    expect(await occurrence('2026-08-05')).toMatchObject({ status: 'overdue', transactionId: null });
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual(linked);
    expect(await occurrence('2026-08-05')).toMatchObject({ status: 'matched', transactionId: id });
  });

  test('the freed date is matched to another payment that fits', async () => {
    await addBill({ anchor: '2026-08-05' });
    const linked = unwrap(await s.transactions.record(payRent('2026-08-05')));
    const other = unwrap(await s.transactions.record(spent({ date: '2026-08-06' })));
    unwrap(await s.transactions.delete(linked, false));
    expect(await occurrence('2026-08-05')).toMatchObject({ status: 'matched', manual: false, transactionId: other });
  });

  test('a date of an earlier schedule stays open as a stored row at its own amount, still promised', async () => {
    await addBill();
    await addRow(1);
    const id = unwrap(await s.transactions.record(payRent('2026-07-20')));
    const linked = await stored();

    unwrap(await s.transactions.delete(id, false));

    expect(await stored()).toEqual([row(1)]);
    expect((await promisedAndLeft()).promised).toBe(paise(1800000 + 2000000));
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual(linked);
  });

  test('a turned-off bill: the row is deleted, never left open, and Promised does not change', async () => {
    await addBill({ isActive: false });
    const id = unwrap(await s.transactions.record(spent()));
    await addRow(1, { status: 'matched', transactionId: id });
    const before = (await promisedAndLeft()).promised;

    unwrap(await s.transactions.delete(id, false));

    expect(await stored()).toEqual([]);
    expect((await promisedAndLeft()).promised).toBe(before);
    unwrap(await s.undo.apply());
    expect(await stored()).toHaveLength(1);
  });

  test('M3, D-22: deleting all parts of a split releases the linked part in the same write; Undo restores it', async () => {
    await addBill();
    const linked = unwrap(await s.transactions.record(payRent()));
    const part = unwrap(await s.transactions.record(spent({ amount: paise(50000) })));
    await db.run('UPDATE transactions SET group_id = ? WHERE id IN (?, ?)', ['group-1', linked, part]);
    const rows = await stored();

    expect(unwrap(await s.transactions.delete(part, true)).linkedDeleted).toBe(1);

    expect(await stored()).toEqual([]);
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual(rows);
    expect((await get(linked)).groupId).toBe('group-1');
  });
});

describe('edit of a linked payment (PL5-24)', () => {
  test('a new amount and date keep the link', async () => {
    await addBill();
    const id = unwrap(await s.transactions.record(payRent()));
    const rows = await stored();
    unwrap(await editRow(id, { amount: paise(2500000), date: '2026-08-01' }));
    expect(await stored()).toEqual(rows);
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', transactionId: id });
  });

  test('changing a spending payment to money in drops the link; Undo restores it', async () => {
    await addBill();
    const id = unwrap(await s.transactions.record(payRent()));
    const rows = await stored();
    unwrap(await editRow(id, { kind: 'in', categoryId: salary, toAccountId: bank }));
    expect(await stored()).toEqual([]);
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual(rows);
    expect((await get(id)).kind).toBe('out');
  });

  test('a date of an earlier schedule stays open when the edit drops its link', async () => {
    await addBill();
    await addRow(1);
    const id = unwrap(await s.transactions.record(payRent('2026-07-20')));
    unwrap(await editRow(id, { kind: 'in', categoryId: salary, toAccountId: bank }));
    expect(await stored()).toEqual([row(1)]);
  });

  test('a move bill keeps its link on a new source and drops it on a new destination', async () => {
    const savings = unwrap(await s.accounts.create({ name: 'Savings', subtype: 'savings', openingBalance: ZERO_MONEY }));
    const cash = unwrap(await s.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100000) }));
    await addBill({ kind: 'move', categoryId: null, toAccountId: savings, expected: paise(500000) });
    const id = unwrap(
      await s.transactions.record(
        spent({ chip: 'Moved', amount: paise(500000), categoryId: undefined, destinationAccountId: savings, bill: { commitmentId: RENT, dueDate: '2026-08-20' } }),
      ),
    );
    expect(await stored()).toHaveLength(1);

    unwrap(await editRow(id, { fromAccountId: cash }));
    expect(await stored()).toHaveLength(1);

    unwrap(await editRow(id, { fromAccountId: bank, toAccountId: cash }));
    expect(await stored()).toEqual([]);
  });
});

/** A match the app derived has no stored row, so an amount edit would drop it (prototype 2124: the link stays). */
describe('edit of an automatically matched payment (D-29)', () => {
  const RENT_PAID = paise(1800000);
  const pay = async () => unwrap(await s.transactions.record(spent({ amount: RENT_PAID })));

  test('an amount more than 20 % off keeps the match: the date is not owed and Promised is unchanged', async () => {
    await addBill({ expected: RENT_PAID });
    const id = await pay();
    expect(await stored()).toEqual([]);
    const before = await promisedAndLeft();
    unwrap(await editRow(id, { amount: paise(1000000) }));
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', transactionId: id, manual: false });
    expect(await stored()).toMatchObject([{ commitmentId: RENT, dueDate: '2026-08-20', expected: RENT_PAID, status: 'matched', transactionId: id, matchedAt: null }]);
    expect((await promisedAndLeft()).promised).toBe(before.promised);
  });

  test('Undo takes the amount and the stored row back', async () => {
    await addBill({ expected: RENT_PAID });
    const id = await pay();
    unwrap(await editRow(id, { amount: paise(1000000) }));
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual([]);
    expect((await get(id)).amount).toBe(RENT_PAID);
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', transactionId: id });
  });

  test('a smaller change keeps the same payment although another now fits better', async () => {
    await addBill({ expected: RENT_PAID });
    const first = await pay();
    const second = await pay();
    const matched = (await occurrence('2026-08-20'))!.transactionId!;
    expect([first, second]).toContain(matched);
    unwrap(await editRow(matched, { amount: paise(1700000) }));
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', transactionId: matched });
  });

  test('a stored open row on the date becomes the match', async () => {
    await addBill();
    await addRow(1);
    const id = unwrap(await s.transactions.record(spent({ amount: RENT_PAID, date: '2026-07-20' })));
    expect(await occurrence('2026-07-20')).toMatchObject({ status: 'matched', transactionId: id });
    unwrap(await editRow(id, { amount: paise(1000000) }));
    expect(await stored()).toEqual([row(1, { status: 'matched', transactionId: id })]);
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual([row(1)]);
  });

  test('a new kind still releases the match, whatever the amount', async () => {
    await addBill({ expected: RENT_PAID });
    const id = await pay();
    unwrap(await editRow(id, { kind: 'in', categoryId: salary, toAccountId: bank, amount: paise(1000000) }));
    expect(await stored()).toEqual([]);
    expect(await occurrence('2026-08-20')).toMatchObject({ transactionId: null });
  });
});

describe('a derived match is kept only while the row still has the bill key', () => {
  const RENT_PAID = paise(1800000);
  const groceries = async () => (await s.categories.list()).find((c) => c.name === 'Food & Groceries')!.id;
  const pay = async (over: Partial<RecordTransactionCommand> = {}) => unwrap(await s.transactions.record(spent({ amount: RENT_PAID, ...over })));
  /** A bill keyed on the payee the payment created. */
  const payeeBill = async () => {
    const id = await pay({ payeeName: 'Landlord' });
    await addBill({ expected: RENT_PAID, payeeId: (await get(id)).payeeId, categoryId: home });
    return id;
  };

  test('a new category and amount release the match: the date is owed again and Promised goes back up', async () => {
    await addBill({ expected: RENT_PAID });
    const id = await pay();
    expect((await promisedAndLeft()).promised).toBe(ZERO_MONEY);
    unwrap(await editRow(id, { categoryId: await groceries(), amount: paise(200000) }));
    expect(await stored()).toEqual([]);
    expect(await occurrence('2026-08-20')).toMatchObject({ transactionId: null });
    expect((await promisedAndLeft()).promised).toBe(RENT_PAID);
  });

  test('a new payee and amount release the match', async () => {
    const id = await payeeBill();
    unwrap(await editRow(id, { payeeName: 'Corner Shop', amount: paise(200000) }));
    expect(await stored()).toEqual([]);
    expect((await promisedAndLeft()).promised).toBe(RENT_PAID);
  });

  test('a stored automatic match is released by a later category change; Undo restores it', async () => {
    await addBill({ expected: RENT_PAID });
    const id = await pay();
    unwrap(await editRow(id, { amount: paise(1000000) }));
    const rows = await stored();
    expect(rows).toHaveLength(1);
    unwrap(await editRow(id, { categoryId: await groceries() }));
    expect(await stored()).toEqual([]);
    expect((await promisedAndLeft()).promised).toBe(RENT_PAID);
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual(rows);
    expect((await get(id)).categoryId).toBe(home);
  });

  test('a manual link survives a category change', async () => {
    await addBill({ expected: RENT_PAID });
    const id = unwrap(await s.transactions.record(payRent('2026-08-20', { amount: RENT_PAID })));
    const rows = await stored();
    unwrap(await editRow(id, { categoryId: await groceries(), amount: paise(200000) }));
    expect(await stored()).toEqual(rows);
  });

  test('a date moved 10 days keeps the match; Undo restores the no-row state', async () => {
    await addBill({ expected: RENT_PAID, anchor: '2026-07-20' });
    const id = await pay({ date: '2026-07-20' });
    unwrap(await editRow(id, { date: '2026-07-30' }));
    expect(await occurrence('2026-07-20')).toMatchObject({ status: 'matched', transactionId: id, manual: false });
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual([]);
    expect((await get(id)).date).toBe('2026-07-20');
  });

  test('a payee bill keeps its match past 20 %', async () => {
    const id = await payeeBill();
    unwrap(await editRow(id, { amount: paise(1000000) }));
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', transactionId: id });
  });

  test.each(['savings', 'card'] as const)('a move bill into a %s account keeps its match past 20 %%', async (subtype) => {
    const into = unwrap(
      await s.accounts.create(
        subtype === 'card'
          ? { name: 'Card', subtype, openingBalance: paise(500000), dueDay: 20 }
          : { name: 'Savings', subtype, openingBalance: ZERO_MONEY },
      ),
    );
    await addBill({ kind: 'move', categoryId: null, toAccountId: into, expected: paise(500000) });
    const id = await pay({ chip: 'Moved', amount: paise(500000), categoryId: undefined, destinationAccountId: into });
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', transactionId: id });
    unwrap(await editRow(id, { amount: paise(100000) }));
    expect(await occurrence('2026-08-20')).toMatchObject({ status: 'matched', transactionId: id, manual: false });
  });
});

/** PL5-4 H3 with BD-79: a category bill never keeps, by itself, a payment whose payee another active bill names. */
describe('a category bill’s payment that gains a payee another bill names (H3)', () => {
  const RENT_PAID = paise(1800000);
  const LANDLORD = '00000000-0000-4000-8000-000000000902' as CommitmentId;
  const holder = async (id: CommitmentId) =>
    (await state()).occurrences.find((o) => o.commitmentId === id && o.dueDate === '2026-08-20')!.transactionId;

  /** RENT is the category bill; LANDLORD names the payee. Both are due on 20 August at the same amount. */
  async function arrange() {
    // An old payment outside every bill window creates the payee.
    const old = unwrap(await s.transactions.record(spent({ amount: paise(100), date: '2026-05-01', payeeName: 'Landlord' })));
    await addBill({ expected: RENT_PAID });
    await addBill({ id: LANDLORD, name: 'Landlord', expected: RENT_PAID, payeeId: (await get(old)).payeeId });
  }

  test('a payee and amount edit in one save does not freeze it to the category bill', async () => {
    await arrange();
    const id = unwrap(await s.transactions.record(spent({ amount: RENT_PAID })));
    expect(await holder(RENT)).toBe(id);
    unwrap(await editRow(id, { payeeName: 'Landlord', amount: paise(1900000) }));
    expect(await stored()).toEqual([]);
    expect([await holder(RENT), await holder(LANDLORD)]).toEqual([null, id]);
  });

  test('a stored automatic match is released to the payee bill; Undo restores the category bill’s row', async () => {
    await arrange();
    const id = unwrap(await s.transactions.record(spent({ amount: RENT_PAID })));
    unwrap(await editRow(id, { amount: paise(1900000) }));
    const rows = await stored();
    expect(rows).toMatchObject([{ commitmentId: RENT, transactionId: id, matchedAt: null }]);
    unwrap(await editRow(id, { payeeName: 'Landlord' }));
    expect(await stored()).toEqual([]);
    expect([await holder(RENT), await holder(LANDLORD)]).toEqual([null, id]);
    unwrap(await s.undo.apply());
    expect(await stored()).toEqual(rows);
    expect(await holder(RENT)).toBe(id);
  });

  test('a manual link to the category bill is not released (PL5-24)', async () => {
    await arrange();
    const id = unwrap(await s.transactions.record(payRent('2026-08-20', { amount: RENT_PAID })));
    const rows = await stored();
    unwrap(await editRow(id, { payeeName: 'Landlord', amount: paise(1900000) }));
    expect(await stored()).toEqual(rows);
    expect(await holder(RENT)).toBe(id);
  });
});

/** The card test can only take a move (PL5-29), so the bill read of any other edit reads nothing of a card. */
describe('the card reads of an edit with a move-to-card bill', () => {
  const CARD_BILL = '00000000-0000-4000-8000-000000000903' as CommitmentId;
  const RENT_PAID = paise(1800000);

  async function cardWithBill(): Promise<AccountId> {
    const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(500000), dueDay: 20 }));
    await addBill({ id: CARD_BILL, name: 'Card bill', kind: 'move', categoryId: null, toAccountId: card, expected: paise(500000) });
    return card;
  }

  /** Edits the amount over a counted database and returns the reads of the card's balance inputs and later rows. */
  async function cardReadsOfEdit(id: TransactionId, card: AccountId, amount: number) {
    const { updatedAt } = await get(id);
    const counted = countingExecutor(db);
    const counting = unwrap(await createServices({ db: counted.executor, clock, newId: seededIdGenerator('edit-count') }));
    counted.reset();
    unwrap(await counting.transactions.edit(id, { expectedUpdatedAt: updatedAt, amount: paise(amount) }));
    return counted.reads.filter((r) => /^SELECT (date, )?amount_paise/.test(r.sql) && r.params.includes(card));
  }

  test('an out row: the match is kept and nothing of the card is read', async () => {
    await addBill({ expected: RENT_PAID });
    const card = await cardWithBill();
    const id = unwrap(await s.transactions.record(spent({ amount: RENT_PAID })));

    expect(await cardReadsOfEdit(id, card, 1000000)).toEqual([]);
    expect(await stored()).toMatchObject([{ commitmentId: RENT, status: 'matched', transactionId: id }]);
  });

  test('a move into the card: the card test still keeps its match', async () => {
    const card = await cardWithBill();
    const id = unwrap(
      await s.transactions.record(spent({ chip: 'Moved', amount: paise(500000), categoryId: undefined, destinationAccountId: card })),
    );

    expect((await cardReadsOfEdit(id, card, 100000)).length).toBeGreaterThan(0);
    expect(await stored()).toMatchObject([{ commitmentId: CARD_BILL, status: 'matched', transactionId: id }]);
  });
});
