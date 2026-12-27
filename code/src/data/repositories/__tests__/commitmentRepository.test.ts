/** @jest-environment node */
import type { CommitmentId, OccurrenceId, TransactionId } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import type { AmountChange, Commitment, StoredOccurrence } from '../../../domain/planning';
import type { Clock } from '../../../domain/time';
import { countingExecutor } from '../../../testfixtures/countingExecutor';
import { initializeDatabase } from '../../bootstrap';
import { openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../sqlite/sqlDatabase';
import { amountChangeSnapshot, commitmentRepository, commitmentSnapshot, occurrenceSnapshot } from '../commitmentRepository';
import { RowDecodeError } from '../rowDecodeError';
import { rowSnapshotRepository } from '../rowSnapshotRepository';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const BANK = idFor(1);
const CASH = idFor(2);
const CARD = idFor(3);
const TX = idFor(10) as TransactionId;
const PAYEE = idFor(11);

const bill = (over: Partial<Commitment> & { id: CommitmentId; name: string }): Commitment => ({
  kind: 'out',
  payeeId: null,
  categoryId: 'not_recorded',
  accountId: null,
  toAccountId: null,
  expected: paise(1500000),
  cadence: 'monthly',
  anchor: '2026-09-05',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});
const RENT = idFor(20) as CommitmentId;
const SIP = idFor(21) as CommitmentId;
const OFF = idFor(22) as CommitmentId;
const rent = bill({ id: RENT, name: 'Rent', accountId: BANK, payeeId: PAYEE });
const sip = bill({ id: SIP, name: 'insurance', kind: 'move', categoryId: null, accountId: CASH, toAccountId: BANK, cadence: 'annual' });
const off = bill({ id: OFF, name: 'Aaa', isActive: false, cadence: 'quarterly', accountId: CARD });

const occ = (n: number, over: Partial<StoredOccurrence> = {}): StoredOccurrence => ({
  id: idFor(n) as OccurrenceId,
  commitmentId: RENT,
  dueDate: '2026-08-05',
  expected: paise(1500000),
  status: 'skipped',
  transactionId: null,
  matchedAt: null,
  ...over,
});

let db: SqlDatabase;
const repo = () => commitmentRepository(db);

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  let n = 8000;
  expect((await initializeDatabase(db, { clock, newId: () => idFor(++n) })).ok).toBe(true);
  for (const [id, name, i] of [[BANK, 'Bank', 1], [CASH, 'Cash', 2], [CARD, 'Card', 3]] as const) {
    await db.run(
      `INSERT INTO accounts (id, name, icon, class, subtype, counts_as_available, sort_order, created_at, updated_at)
       VALUES (?, ?, 'wallet', 'asset', 'bank', 1, ?, ?, ?)`,
      [id, name, i, AT, AT],
    );
  }
  await db.run(`INSERT INTO payees (id, name, normalized_name, first_seen, last_seen) VALUES (?, 'Landlord', 'landlord', ?, ?)`, [PAYEE, AT, AT]);
});
afterEach(() => db.close());

async function seedBills(): Promise<void> {
  for (const c of [off, rent, sip]) await repo().insert(c);
}

async function insertTx(): Promise<void> {
  await db.run(
    `INSERT INTO transactions (id, kind, amount_paise, date, from_account_id, category_id, essential, repeating, created_at, updated_at)
     VALUES (?, 'out', 1500000, '2026-08-05', ?, 'not_recorded', 1, 1, ?, ?)`,
    [TX, BANK, AT, AT],
  );
}

describe('commitments', () => {
  test('round trips every field; list is active first, then name without case', async () => {
    await seedBills();
    expect(await repo().get(SIP)).toEqual(sip);
    expect(await repo().get(idFor(99) as CommitmentId)).toBeNull();
    expect(await repo().list()).toEqual([sip, rent, off]);
  });

  test('update writes the after row', async () => {
    await seedBills();
    const after = { ...rent, name: 'Flat rent', expected: paise(1600000), anchor: '2026-10-05', isActive: false };
    await repo().update(rent, after);
    expect(await repo().get(RENT)).toEqual(after);
    expect(await repo().get(SIP)).toEqual(sip);
  });

  test('the snapshot is the stored row, every column', async () => {
    await repo().insert(rent);
    expect(await rowSnapshotRepository(db).get('commitments', RENT)).toEqual(commitmentSnapshot(rent));
  });

  test('a custom_days row throws RowDecodeError that names the column, not the value', async () => {
    await repo().insert(rent);
    await db.run(`UPDATE commitments SET cadence = 'custom_days', cadence_days = 10 WHERE id = ?`, [RENT]);
    for (const read of [repo().get(RENT), repo().list()]) {
      await expect(read).rejects.toThrow(RowDecodeError);
      await expect(read).rejects.toThrow(/commitments\.cadence/);
      await expect(read).rejects.not.toThrow(/custom_days/);
    }
  });

  test("a source other than 'user_added' throws RowDecodeError", async () => {
    await repo().insert(rent);
    await db.run(`UPDATE commitments SET source = 'detected' WHERE id = ?`, [RENT]);
    for (const read of [repo().get(RENT), repo().list()]) {
      await expect(read).rejects.toThrow(RowDecodeError);
      await expect(read).rejects.toThrow(/commitments\.source/);
    }
  });

  test('usingAccount counts paying and receiving references', async () => {
    await seedBills();
    expect(await repo().usingAccount(BANK)).toEqual({ active: 2, any: 2 }); // rent pays, sip receives
    expect(await repo().usingAccount(CARD)).toEqual({ active: 0, any: 1 }); // only the bill that is off
    expect(await repo().usingAccount(idFor(99))).toEqual({ active: 0, any: 0 });
  });
});

describe('price history', () => {
  test('round trips, newest first, per bill; the snapshot is the stored row', async () => {
    await seedBills();
    const h = (n: number, effectiveFrom: string, commitmentId = RENT): AmountChange => ({
      id: idFor(n),
      commitmentId,
      amount: paise(n * 100),
      effectiveFrom,
      createdAt: AT,
    });
    await repo().insertHistory(h(30, '2026-01-01'));
    await repo().insertHistory(h(31, '2026-06-01'));
    await repo().insertHistory(h(32, '2026-03-01'));
    await repo().insertHistory(h(33, '2026-09-01', SIP));
    expect(await repo().history(RENT)).toEqual([h(31, '2026-06-01'), h(32, '2026-03-01'), h(30, '2026-01-01')]);
    expect(await rowSnapshotRepository(db).get('commitment_amount_history', idFor(30))).toEqual(amountChangeSnapshot(h(30, '2026-01-01')));
  });
});

describe('stored occurrences', () => {
  beforeEach(async () => {
    await seedBills();
    await insertTx();
  });
  const matched = occ(40, { status: 'matched', transactionId: TX, matchedAt: AT });

  test('insert, update, delete round trip; the snapshot is the stored row', async () => {
    await repo().insertStored(matched);
    expect(await repo().stored()).toEqual([matched]);
    expect(await rowSnapshotRepository(db).get('commitment_occurrences', matched.id)).toEqual(occurrenceSnapshot(matched));
    const open = occ(40, { status: 'upcoming', expected: paise(100) });
    await repo().updateStored(open);
    expect(await repo().stored()).toEqual([open]);
    await repo().deleteStored(open.id);
    expect(await repo().stored()).toEqual([]);
  });

  test('stored filters by bill; no ids reads nothing', async () => {
    const other = occ(41, { commitmentId: SIP });
    await repo().insertStored(matched);
    await repo().insertStored(other);
    expect(await repo().stored([SIP])).toEqual([other]);
    expect(await repo().stored([])).toEqual([]);
    expect(await repo().stored()).toEqual([matched, other]);
  });

  test('stored reads 2,000 rows per statement, keyed by bill and due date', async () => {
    const dayAfter = (from: number, n: number) => new Date(Date.UTC(from, 0, 1 + n)).toISOString().slice(0, 10);
    // The first chunk ends on the first bill's latest date; the second bill's dates are all earlier than it.
    for (let n = 0; n < 2000; n += 1) await repo().insertStored(occ(1000 + n, { dueDate: dayAfter(2010, n) }));
    for (let n = 0; n < 2; n += 1) await repo().insertStored(occ(4000 + n, { commitmentId: SIP, dueDate: dayAfter(2000, n) }));
    const counted = countingExecutor(db);
    const rows = await commitmentRepository(counted.executor).stored([SIP, RENT]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2002);
    expect(counted.reads.map((r) => r.rows)).toEqual([2000, 2]);
    for (const read of counted.reads) {
      const plan = await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${read.sql}`, read.params);
      expect(plan.map((p) => p.detail).join(' ')).toMatch(/USING INDEX uq_occurrence /);
    }
  });

  test('storedByTransactions reads 1,200 ids in 3 statements over the link index', async () => {
    await repo().insertStored(matched);
    const ids = Array.from({ length: 1199 }, (_, n) => idFor(5000 + n) as TransactionId);
    const counted = countingExecutor(db);
    const reader = commitmentRepository(counted.executor);
    expect(await reader.storedByTransactions([...ids, TX])).toEqual([matched]);
    expect(counted.reads).toHaveLength(3);
    const plan = await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${counted.reads[0].sql}`, counted.reads[0].params);
    expect(plan.map((p) => p.detail).join(' ')).toMatch(/uq_occurrence_tx/);
    counted.reset();
    expect(await reader.storedByTransactions([])).toEqual([]);
    expect(counted.reads).toHaveLength(0);
  });

  test("a stored status of 'overdue' throws RowDecodeError", async () => {
    await repo().insertStored(occ(42));
    await db.run(`UPDATE commitment_occurrences SET status = 'overdue'`);
    await expect(repo().stored()).rejects.toThrow(/commitment_occurrences\.status/);
  });
});
