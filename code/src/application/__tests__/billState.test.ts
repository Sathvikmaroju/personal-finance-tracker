/** @jest-environment node */
/**
 * readBillState (Phase 5 Task 9; PL5-1, PL5-29, H4, M7): the only path to occurrence statuses. It reads and never
 * writes. Also the Writer's INV-08 check as an Undo meets it (M3).
 */
import type { ChangeSet } from '../../domain/changeSet';
import { SYSTEM_IDS, type Account, type CommitmentId, type OccurrenceId, type Transaction, type TransactionId } from '../../domain/entities';
import { resolveOccurrences } from '../../domain/commitments/matching';
import { promised } from '../../domain/commitments/promised';
import { paise, ZERO_MONEY } from '../../domain/money';
import type { Commitment, MatchCandidate, StoredOccurrence } from '../../domain/planning';
import type { Clock, IdGenerator } from '../../domain/time';
import { countingExecutor } from '../../testfixtures/countingExecutor';
import { initializeDatabase } from '../../data/bootstrap';
import { accountRepository } from '../../data/repositories/accountRepository';
import { categoryRepository } from '../../data/repositories/categoryRepository';
import { commitmentRepository, occurrenceSnapshot } from '../../data/repositories/commitmentRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase, SqlExecutor, SqlValue } from '../../data/sqlite/sqlDatabase';
import { createWriter, type Writer } from '../../data/writer';
import { readBillState } from '../billState';
import { ReportReadUnstableError } from '../reportService';
import { createUndoService } from '../undoService';

const AT = '2026-01-01T12:00:00+05:30';
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}
const clockAt = (today: string): Clock => ({ today: () => today, nowTime: () => '12:00', nowTimestamp: () => `${today}T12:00:00+05:30` });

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
const CARD = idFor(103);
const LANDLORD = idFor(110);
const RENT = idFor(120) as CommitmentId;
const MAINTENANCE = idFor(121) as CommitmentId;
const CARD_BILL = idFor(122) as CommitmentId;

const tx = (n: number, over: Partial<Transaction> & Pick<Transaction, 'kind'>): Transaction => ({
  id: idFor(1000 + n),
  amount: paise(100000),
  date: '2026-08-02',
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
let writer: Writer;
let home: string;

const out = (n: number, over: Partial<Transaction> = {}): Transaction =>
  tx(n, { kind: 'out', fromAccountId: BANK, categoryId: home, essential: true, repeating: true, ...over });

const bill = (id: CommitmentId, name: string, over: Partial<Commitment> = {}): Commitment => ({
  id,
  name,
  kind: 'out',
  payeeId: null,
  categoryId: home,
  accountId: BANK,
  toAccountId: null,
  expected: paise(2000000),
  cadence: 'monthly',
  anchor: '2026-08-03',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});
const rent = () => bill(RENT, 'Rent', { payeeId: LANDLORD, expected: paise(2200000), anchor: '2026-08-02' });
const maintenance = () => bill(MAINTENANCE, 'Maintenance');

const row = (n: number, over: Partial<StoredOccurrence> = {}): StoredOccurrence => ({
  id: idFor(2000 + n) as OccurrenceId,
  commitmentId: RENT,
  dueDate: '2026-08-02',
  expected: paise(2200000),
  status: 'matched',
  transactionId: null,
  matchedAt: AT,
  ...over,
});

async function store(...rows: Transaction[]): Promise<void> {
  for (const t of rows) await transactionRepository(db).insert(t);
}
async function bills(...rows: Commitment[]): Promise<void> {
  for (const c of rows) await commitmentRepository(db).insert(c);
}
const candidate = (t: Transaction): MatchCandidate => ({
  id: t.id,
  kind: t.kind as MatchCandidate['kind'],
  date: t.date,
  amount: t.amount,
  payeeId: t.payeeId,
  categoryId: t.categoryId,
  fromAccountId: t.fromAccountId,
  toAccountId: t.toAccountId,
});

const deps = (today = '2026-08-16') => ({ clock: clockAt(today), monthStartDay: 1 });
const TO = { to: '2026-09-30' };
const short = (occ: readonly { commitmentId: CommitmentId; dueDate: string; status: string }[]) =>
  occ.map((o) => [o.commitmentId, o.dueDate, o.status]);

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  expect((await initializeDatabase(db, { clock: clockAt('2026-01-01'), newId: counterIds() })).ok).toBe(true);
  await accountRepository(db).insert(account(101));
  await accountRepository(db).insert(account(103, { class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 }));
  await payeeRepository(db).insert({ id: LANDLORD, name: 'Landlord', normalizedName: 'landlord', usualCategoryId: null, firstSeen: AT, lastSeen: AT, timesUsed: 1 });
  home = (await categoryRepository(db).list()).find((c) => c.name === 'Home & Rent')!.id;
  writer = createWriter(db, { clock: clockAt('2026-08-16') });
});
afterEach(() => db.close());

describe('readBillState', () => {
  const paid = () => out(1, { payeeId: LANDLORD, amount: paise(2200000) });

  test('gives the statuses resolveOccurrences gives for the same inputs', async () => {
    await bills(rent(), maintenance());
    await store(paid());
    const state = await readBillState(db, deps(), TO);
    const expected = resolveOccurrences({
      commitments: [maintenance(), rent()],
      stored: [],
      candidates: [candidate(paid())],
      accountsById: new Map((await accountRepository(db).listAll()).map((a) => [a.id, a])),
      cardAmountDueAt: () => ZERO_MONEY,
      today: '2026-08-16',
      monthStartDay: 1,
      to: '2026-09-30',
    });
    expect(state.occurrences).toEqual(expected);
    expect(short(state.occurrences)).toEqual([
      [RENT, '2026-08-02', 'matched'],
      [MAINTENANCE, '2026-08-03', 'overdue'],
      [RENT, '2026-09-02', 'upcoming'],
      [MAINTENANCE, '2026-09-03', 'upcoming'],
    ]);
    expect(state.commitments.map((c) => c.id)).toEqual([MAINTENANCE, RENT]);
    expect(state.stored).toEqual([]);
    expect(state.candidates).toEqual([candidate(paid())]);
  });

  test('H4: `only` filters the output, never the input, so Maintenance never takes the Landlord payment', async () => {
    await bills(rent(), maintenance());
    await store(paid());
    const full = await readBillState(db, deps(), TO);
    const only = await readBillState(db, deps(), { ...TO, only: [MAINTENANCE] });
    expect(only.occurrences).toEqual(full.occurrences.filter((o) => o.commitmentId === MAINTENANCE));
    expect(short(only.occurrences)).toEqual([
      [MAINTENANCE, '2026-08-03', 'overdue'],
      [MAINTENANCE, '2026-09-03', 'upcoming'],
    ]);
  });

  test('M7: a manual link to a transaction a year before the window still shows its paid amount and date', async () => {
    const old = out(2, { date: '2025-08-10', amount: paise(2100000) });
    await bills(rent());
    await store(old);
    await commitmentRepository(db).insertStored(row(1, { transactionId: old.id }));
    const state = await readBillState(db, deps(), TO);
    expect(state.occurrences[0]).toMatchObject({
      dueDate: '2026-08-02',
      status: 'matched',
      manual: true,
      transactionId: old.id,
      paidAmount: paise(2100000),
      paidOn: '2025-08-10',
    });
    expect(state.candidates.map((c) => c.id)).toEqual([old.id]);
  });

  test('the candidates start 7 days before the earliest active anchor or open stored row', async () => {
    const early = out(3, { payeeId: LANDLORD, amount: paise(1800000), date: '2026-06-28' });
    const before = out(4, { payeeId: LANDLORD, amount: paise(1800000), date: '2026-06-27' });
    await bills(rent());
    await store(early, before);
    await commitmentRepository(db).insertStored(
      row(2, { dueDate: '2026-07-05', expected: paise(1800000), status: 'upcoming', matchedAt: null }),
    );
    const state = await readBillState(db, deps(), TO);
    expect(state.candidates.map((c) => c.id)).toEqual([early.id]);
    expect(state.occurrences[0]).toMatchObject({ dueDate: '2026-07-05', status: 'matched', transactionId: early.id });
  });

  test('PL5-29: a move bill to a card is matched against what the card owed at D − 1, from the card’s rows', async () => {
    await bills(bill(CARD_BILL, 'Card bill', { kind: 'move', categoryId: null, toAccountId: CARD, expected: paise(1000000), anchor: '2026-08-20' }));
    const spent = out(5, { fromAccountId: CARD, date: '2026-08-10', amount: paise(1400000) });
    const payment = tx(6, { kind: 'move', fromAccountId: BANK, toAccountId: CARD, date: '2026-08-18', amount: paise(1400000) });
    // Dated D: not part of what was owed at D − 1. Counted, it would put the payment outside the 20 per cent band.
    const later = out(7, { fromAccountId: CARD, date: '2026-08-20', amount: paise(900000) });
    await store(spent, payment, later);
    const state = await readBillState(db, deps('2026-08-21'), { to: '2026-08-31' });
    expect(state.occurrences[0]).toMatchObject({ dueDate: '2026-08-20', status: 'matched', transactionId: payment.id });
  });

  test.each([
    ['2026-08-10', 'overdue'],
    ['2026-08-16', 'upcoming'], // due today
  ] as const)(
    'PL5-29: a card added today owing ₹20,000 owes it before today too, so the move bill due %s is unpaid',
    async (anchor, status) => {
      await bills(bill(CARD_BILL, 'Card bill', { kind: 'move', categoryId: null, toAccountId: CARD, expected: paise(1000000), anchor }));
      // The opening balance is dated the day the card was added.
      await store(tx(8, { kind: 'start', fromAccountId: CARD, toAccountId: SYSTEM_IDS.startingBalance, date: '2026-08-16', amount: paise(2000000) }));
      const state = await readBillState(db, deps(), { to: '2026-08-31' });
      expect(state.occurrences[0]).toMatchObject({ dueDate: anchor, status, transactionId: null });
      const counted = promised({
        commitments: state.commitments,
        occurrences: state.occurrences,
        cardDues: [],
        cards: [],
        today: '2026-08-16',
        horizon: '2026-08-31',
        activeBills: 1,
        anyCardOwing: true,
      });
      expect(counted.items).toEqual([{ kind: 'move', commitmentId: CARD_BILL, dueDate: anchor, status, amount: paise(1000000) }]);
    },
  );

  // The 20 per cent band has both ₹16,000 and ₹24,000 inside it only when the amount due is exactly ₹20,000.
  test.each([1600000, 2400000])('PL5-29: the amount due of that card is ₹20,000, so a payment of %i paise matches', async (amount) => {
    await bills(bill(CARD_BILL, 'Card bill', { kind: 'move', categoryId: null, toAccountId: CARD, expected: paise(1000000), anchor: '2026-08-10' }));
    const payment = tx(9, { kind: 'move', fromAccountId: BANK, toAccountId: CARD, date: '2026-08-16', amount: paise(amount) });
    await store(tx(8, { kind: 'start', fromAccountId: CARD, toAccountId: SYSTEM_IDS.startingBalance, date: '2026-08-16', amount: paise(2000000) }), payment);
    const state = await readBillState(db, deps(), { to: '2026-08-31' });
    expect(state.occurrences[0]).toMatchObject({ status: 'matched', transactionId: payment.id });
  });

  test('no bill: nothing to resolve and no transaction read', async () => {
    await store(paid());
    const counted = countingExecutor(db);
    expect(await readBillState(counted.executor, deps(), TO)).toEqual({ commitments: [], stored: [], occurrences: [], candidates: [] });
    expect(counted.reads.filter((r) => /FROM transactions/.test(r.sql))).toEqual([]);
  });

  test('writes nothing: canonical_version and total_changes() stay, and a pending Undo still applies', async () => {
    await bills(rent(), maintenance());
    const t = paid();
    const written = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [t] }, (ex) => transactionRepository(ex).insert(t));
    if (!written.ok) throw new Error('write failed');
    const undo = createUndoService({ writer });
    undo.register('record', written.value.changeSet, written.value.canonicalVersion);
    const changes = async () => (await db.get<{ n: number }>('SELECT total_changes() AS n'))!.n;
    const [before, version] = [await changes(), await metaRepository(db).canonicalVersion()];
    await readBillState(db, deps(), TO);
    expect(await changes()).toBe(before);
    expect(await metaRepository(db).canonicalVersion()).toBe(version);
    expect(await undo.apply()).toEqual({ ok: true, value: undefined });
    expect(await transactionRepository(db).listAll()).toEqual([]);
  });

  /** Moves `canonical_version` as the bills are read, on the first `times` attempts. */
  function writesUnder(times: number): { ex: SqlExecutor; versionReads: () => number } {
    let writes = 0;
    let versionReads = 0;
    const ex: SqlExecutor = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) => db.run(sql, params),
      get: <R>(sql: string, params?: readonly SqlValue[]) => {
        if (/canonical_version/.test(sql)) versionReads += 1;
        return db.get<R>(sql, params);
      },
      async all<R>(sql: string, params?: readonly SqlValue[]) {
        const rows = await db.all<R>(sql, params);
        if (/FROM commitments\b/.test(sql) && writes < times) {
          writes += 1;
          await metaRepository(db).bumpCanonicalVersion();
        }
        return rows;
      },
    };
    // bumpCanonicalVersion goes through `db`, so it is not counted.
    return { ex, versionReads: () => versionReads };
  }

  test('a write between the two version reads triggers one retry', async () => {
    await bills(rent());
    const under = writesUnder(1);
    const state = await readBillState(under.ex, deps(), TO);
    expect(state.commitments).toHaveLength(1);
    expect(under.versionReads()).toBe(4);
  });

  test('a read that never settles throws after the one retry', async () => {
    await bills(rent());
    const under = writesUnder(99);
    await expect(readBillState(under.ex, deps(), TO)).rejects.toBeInstanceOf(ReportReadUnstableError);
    expect(under.versionReads()).toBe(4);
  });
});

describe('the Writer’s INV-08 check and Undo (M3)', () => {
  const rowChange = (before: StoredOccurrence | null, after: StoredOccurrence | null) => ({
    table: 'commitment_occurrences' as const,
    id: (before ?? after)!.id,
    before: before && occurrenceSnapshot(before),
    after: after && occurrenceSnapshot(after),
  });

  /** An Undo whose inverse puts back a link to a transaction that does not exist. */
  async function undoToMissing(): Promise<{ undo: ReturnType<typeof createUndoService>; version: number }> {
    await bills(rent());
    const gone = row(1, { transactionId: idFor(999) as TransactionId });
    const forward: ChangeSet = { inserted: [], updated: [], deleted: [], otherRows: [rowChange(gone, null)] };
    const version = await metaRepository(db).canonicalVersion();
    const undo = createUndoService({ writer });
    undo.register('delete', forward, version);
    return { undo, version };
  }

  test('an Undo that would restore a link to a missing transaction is refused and changes nothing', async () => {
    const { undo, version } = await undoToMissing();
    expect(await undo.apply()).toMatchObject({ ok: false, error: { type: 'StorageError', cause: 'FOREIGN KEY constraint failed' } });
    expect(await commitmentRepository(db).stored()).toEqual([]);
    expect(await metaRepository(db).canonicalVersion()).toBe(version);
  });

  test('without the foreign-key pragma the Writer itself refuses it: INV-08', async () => {
    const { undo, version } = await undoToMissing();
    await db.run('PRAGMA foreign_keys = OFF');
    expect(await undo.apply()).toMatchObject({ ok: false, error: { type: 'InvariantViolation', invariant: 'INV-08' } });
    expect(await commitmentRepository(db).stored()).toEqual([]);
    expect(await metaRepository(db).canonicalVersion()).toBe(version);
  });

  test('an Undo of a delete that unlinked its row puts the payment and the link back', async () => {
    await bills(rent());
    const t = out(1, { payeeId: LANDLORD, amount: paise(2200000) });
    await store(t);
    const linked = row(1, { transactionId: t.id });
    await commitmentRepository(db).insertStored(linked);
    const unlinked: StoredOccurrence = { ...linked, status: 'upcoming', transactionId: null, matchedAt: null };
    const written = await writer.write(
      { touchedAccountIds: [BANK], insertedTransactions: [], deletedTransactions: [t], otherRows: [rowChange(linked, unlinked)] },
      async (ex) => {
        await commitmentRepository(ex).updateStored(unlinked);
        await transactionRepository(ex).deleteById(t.id);
      },
    );
    if (!written.ok) throw new Error('write failed');
    const undo = createUndoService({ writer });
    undo.register('delete', written.value.changeSet, written.value.canonicalVersion);
    expect(await undo.apply()).toEqual({ ok: true, value: undefined });
    expect(await commitmentRepository(db).stored()).toEqual([linked]);
    expect(await transactionRepository(db).getById(t.id)).toEqual(t);
  });
});
