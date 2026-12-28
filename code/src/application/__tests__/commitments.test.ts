/** @jest-environment node */
/**
 * CommitmentService (Phase 5 Task 11; F-11, G-46, P5-5, P5-9, P5-10, PL5-10, PL5-11, PL5-12, PL5-23; T-111 history
 * half, T-112; INV-08). Bill writes must never lose a paid month or count one twice.
 */
import { assertOccurrenceRows } from '../../domain/invariants';
import { canonicalDump } from '../../data/dump';
import { commitmentRepository, occurrenceSnapshot } from '../../data/repositories/commitmentRepository';
import { metaRepository } from '../../data/repositories/metaRepository';
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { runStartupChecks } from '../../data/startupChecks';
import { createWriter } from '../../data/writer';
import type { AccountId, CategoryId, CommitmentId, OccurrenceId, TransactionId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { OccurrenceView, StoredOccurrence } from '../../domain/planning';
import type { Result } from '../../domain/result';
import type { IdGenerator } from '../../domain/time';
import { testClock } from '../../testfixtures/clock';
import { countingExecutor } from '../../testfixtures/countingExecutor';
import { createCommitmentService, type CommitmentCommand, type CommitmentService } from '../commitmentService';
import { createServices, type AppServices } from '../createServices';

function counterIds(): IdGenerator {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}
function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}
const rule = (r: Result<unknown>): string => (r.ok ? 'ok' : r.error.rule);

let db: SqlDatabase;
let clock: ReturnType<typeof testClock>;
let s: AppServices;
let bills: CommitmentService;
let bank: AccountId;
let savings: AccountId;
let home: CategoryId;
let health: CategoryId;

const on = (date: string) => clock.set(`${date}T12:00:00+05:30`);

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  clock = testClock('2026-01-01T12:00:00+05:30');
  const newId = counterIds();
  const writer = createWriter(db, { clock });
  s = unwrap(await createServices({ db, clock, newId, writer }));
  bills = createCommitmentService({ db, clock, newId, writer, undo: s.undo });
  bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(100_000_000) }));
  savings = unwrap(await s.accounts.create({ name: 'Savings', subtype: 'bank', openingBalance: paise(0) }));
  const categories = await s.categories.list();
  home = categories.find((c) => c.name === 'Home & Rent')!.id;
  health = categories.find((c) => c.name === 'Health')!.id;
  on('2026-08-16');
});

/** INV-08 over every stored bill row, and the ledger checks. */
async function invariantsHold(): Promise<void> {
  const rows = await commitmentRepository(db).stored();
  const held = await transactionRepository(db).byIds(rows.flatMap((r) => (r.transactionId === null ? [] : [r.transactionId])));
  assertOccurrenceRows(rows, new Map(held.map((t) => [t.id, t])));
  expect(await runStartupChecks(db, { clock })).toEqual({ ok: true, failures: [] });
}

afterEach(async () => {
  await invariantsHold();
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM diagnostics_log'))!.n).toBe(0);
  await db.close();
});

const command = (over: Partial<CommitmentCommand> = {}): CommitmentCommand => ({
  name: 'Rent',
  kind: 'out',
  categoryId: home,
  expected: paise(2_000_000),
  cadence: 'monthly',
  nextDue: '2026-08-05',
  ...over,
});

/** Creates a bill on `created`, then goes back to the date the clock showed. */
async function createOn(created: string, over: Partial<CommitmentCommand> = {}): Promise<CommitmentId> {
  const now = clock.today();
  on(created);
  const id = unwrap(await bills.create(command(over)));
  on(now);
  return id;
}

async function pay(date: string, amount: number, over: { payeeName?: string; categoryId?: CategoryId } = {}): Promise<TransactionId> {
  return unwrap(
    await s.transactions.record({ chip: 'Spent', amount: paise(amount), date, accountId: bank, categoryId: home, ...over }),
  );
}

/** What the form sends on Save: every term as stored, "Next due" prefilled, then the change. */
async function formOf(id: CommitmentId, over: Partial<CommitmentCommand> = {}): Promise<CommitmentCommand> {
  const { commitment: c, payeeName } = (await bills.detail(id))!;
  const { prefill } = await bills.editDefaults(id);
  return {
    name: c.name,
    kind: c.kind,
    ...(c.categoryId === null ? {} : { categoryId: c.categoryId }),
    ...(c.toAccountId === null ? {} : { toAccountId: c.toAccountId }),
    payeeName,
    accountId: c.accountId,
    expected: c.expected,
    cadence: c.cadence,
    nextDue: prefill,
    ...over,
  };
}
const edit = async (id: CommitmentId, over: Partial<CommitmentCommand>) => bills.update(id, await formOf(id, over));

const bill = async (id: CommitmentId) => (await commitmentRepository(db).get(id))!;
const stored = (id: CommitmentId) => commitmentRepository(db).stored([id]);
const history = async (id: CommitmentId) => (await commitmentRepository(db).history(id)).map((h) => h.amount);
const summary = async (id: CommitmentId) => (await bills.list()).find((b) => b.commitment.id === id)!;
const dates = (occ: readonly OccurrenceView[]) => occ.map((o) => o.dueDate);
const rows = (occ: readonly StoredOccurrence[]) => occ.map((o) => [o.dueDate, o.status, o.expected]);
const version = () => metaRepository(db).canonicalVersion();
/** The database without `app_meta`, whose version moves on every write and Undo. */
const dataDump = async () =>
  (await canonicalDump(db))
    .split('\n')
    .filter((line) => !line.startsWith('app_meta\t'))
    .join('\n');

describe('create', () => {
  test('writes the bill and its first history row; list shows the current date upcoming', async () => {
    const id = unwrap(await bills.create(command({ name: '  Rent  ', nextDue: '2026-08-20', accountId: bank })));
    expect(await bill(id)).toMatchObject({ name: 'Rent', anchor: '2026-08-20', isActive: true, accountId: bank, payeeId: null });
    expect(await history(id)).toEqual([paise(2_000_000)]);
    expect((await commitmentRepository(db).history(id))[0].effectiveFrom).toBe('2026-08-16');
    const row = await summary(id);
    expect(row.current).toMatchObject({ dueDate: '2026-08-20', status: 'upcoming' });
    expect(row.next).toMatchObject({ dueDate: '2026-08-20' });
    expect(row.overdue).toEqual([]);
    expect(row.setAside).toBeNull();
    expect(row.payeeName).toBeNull();
    expect(await stored(id)).toEqual([]);
    expect(s.undo.current()).toBeNull(); // BD-53
  });

  test('P5-6: a first date already passed this month is "due now"', async () => {
    const id = unwrap(await bills.create(command({ nextDue: '2026-08-05' })));
    const row = await summary(id);
    expect(row.current).toMatchObject({ dueDate: '2026-08-05', status: 'dueNow' });
    expect(row.next).toMatchObject({ dueDate: '2026-09-05' });
    expect(row.overdue).toEqual([]);
  });

  test.each<[string, Partial<CommitmentCommand>, string]>([
    ['day 29', { nextDue: '2026-08-29' }, 'bill_due_day'],
    ['before the period', { nextDue: '2026-07-28' }, 'bill_next_due_range'],
    ['more than a year ahead', { nextDue: '2027-08-20' }, 'bill_next_due_range'],
    ['no name', { name: '   ' }, 'bill_name'],
    ['no amount', { expected: paise(0) }, 'bill_amount'],
    ['no category', { categoryId: undefined }, 'bill_kind_fields'],
    ['an unknown account', { accountId: 'nope' as AccountId }, 'bill_account_inactive'],
    ['a long payee', { payeeName: 'x'.repeat(61) }, 'payee_name_length'],
  ])('refuses %s and writes nothing', async (_, over, expected) => {
    const before = await canonicalDump(db);
    expect(rule(await bills.create(command({ payeeName: 'Landlord', ...over })))).toBe(expected);
    expect(await canonicalDump(db)).toBe(before);
  });

  test('a new "Paid to" creates a payee with no use yet; a known one is reused (FX-44)', async () => {
    const first = unwrap(await bills.create(command({ payeeName: ' Land Lord ' })));
    const payee = (await payeeRepository(db).findByNormalized('land lord'))!;
    expect(payee).toMatchObject({ name: 'Land Lord', timesUsed: 0, usualCategoryId: null });
    const second = unwrap(await bills.create(command({ name: 'Garage', payeeName: 'land lord.' })));
    expect((await bill(first)).payeeId).toBe(payee.id);
    expect((await bill(second)).payeeId).toBe(payee.id);
    expect((await summary(second)).payeeName).toBe('Land Lord');
  });

  test('a move bill keeps no payee and matches a move into its account (PL5-5)', async () => {
    const id = unwrap(
      await bills.create(command({ name: 'SIP', kind: 'move', categoryId: undefined, toAccountId: savings, accountId: bank, payeeName: 'Fund' })),
    );
    expect(await bill(id)).toMatchObject({ payeeId: null, categoryId: null, toAccountId: savings });
    expect(await payeeRepository(db).findByNormalized('fund')).toBeNull();
    const moved = unwrap(
      await s.transactions.record({ chip: 'Moved', amount: paise(2_000_000), date: '2026-08-06', accountId: bank, destinationAccountId: savings }),
    );
    expect(await bills.billFor(moved)).toEqual({ commitmentId: id, name: 'SIP', dueDate: '2026-08-05', manual: false });
  });
});

describe('price history (T-111 history half, PL5-10, G-46)', () => {
  test('a rise of 150 on 2,000 appends a row; a rise of 50 does not', async () => {
    const up = unwrap(await bills.create(command({ expected: paise(200_000), nextDue: '2026-08-20' })));
    unwrap(await edit(up, { expected: paise(215_000) }));
    expect(await history(up)).toEqual([paise(215_000), paise(200_000)]);
    const small = unwrap(await bills.create(command({ name: 'Water', expected: paise(200_000), nextDue: '2026-08-20' })));
    unwrap(await edit(small, { expected: paise(205_000) }));
    expect(await history(small)).toEqual([paise(200_000)]);
    expect((await bill(small)).expected).toBe(paise(205_000));
  });

  test('small rises add up against the last recorded amount; detail reads the direction and the year', async () => {
    const id = unwrap(await bills.create(command({ expected: paise(200_000), nextDue: '2026-08-20' })));
    unwrap(await edit(id, { expected: paise(205_000) }));
    on('2026-08-17');
    unwrap(await edit(id, { expected: paise(210_000) }));
    expect((await bills.detail(id))!.history).toEqual([
      { amount: paise(210_000), since: '2026-08-17', change: { direction: 'up', perYear: paise(120_000) } },
      { amount: paise(200_000), since: '2026-08-16', change: null },
    ]);
  });

  test('649 to 549 reads "went down"', async () => {
    const id = unwrap(await bills.create(command({ expected: paise(64_900), nextDue: '2026-08-20' })));
    unwrap(await edit(id, { expected: paise(54_900) }));
    expect((await bills.detail(id))!.history[0].change).toEqual({ direction: 'down', perYear: paise(120_000) });
  });
});

describe('terms edits never rewrite the past (PL5-11)', () => {
  test('payee and amount edit: July stays matched, August stays overdue at the old amount, September takes the new', async () => {
    const id = await createOn('2026-07-01', { nextDue: '2026-07-05', payeeName: 'Landlord', expected: paise(2_200_000) });
    const july = await pay('2026-07-05', 2_200_000, { payeeName: 'Landlord' });
    on('2026-09-16');
    unwrap(await edit(id, { payeeName: 'New Landlord', expected: paise(2_500_000) }));

    expect(rows(await stored(id))).toEqual([
      ['2026-07-05', 'matched', paise(2_200_000)],
      ['2026-08-05', 'upcoming', paise(2_200_000)],
      ['2026-09-05', 'upcoming', paise(2_500_000)],
    ]);
    expect((await stored(id))[0]).toMatchObject({ transactionId: july, matchedAt: null });
    expect(await bill(id)).toMatchObject({ anchor: '2026-10-05', expected: paise(2_500_000) });
    const after = await bills.detail(id);
    expect(dates(after!.matched)).toEqual(['2026-07-05']);
    expect(after!.matched[0].manual).toBe(false);
    expect(after!.overdue.map((o) => [o.dueDate, o.expected])).toEqual([
      ['2026-08-05', paise(2_200_000)],
      ['2026-09-05', paise(2_500_000)],
    ]);
    expect(after!.next).toMatchObject({ dueDate: '2026-10-05', expected: paise(2_500_000) });
    expect(after!.payeeName).toBe('New Landlord');
    expect(await history(id)).toEqual([paise(2_500_000), paise(2_200_000)]);
  });

  test('H1: quarterly to monthly in August shows no Feb, Mar, May or Jun date', async () => {
    const id = await createOn('2026-01-05', { cadence: 'quarterly', nextDue: '2026-01-10' });
    await pay('2026-01-10', 2_000_000);
    await pay('2026-04-10', 2_000_000);
    unwrap(await edit(id, { cadence: 'monthly', nextDue: '2026-09-10' }));
    const after = (await bills.detail(id))!;
    expect(dates(after.matched)).toEqual(['2026-04-10', '2026-01-10']);
    expect(dates(after.overdue)).toEqual(['2026-07-10']);
    expect(dates(after.upcoming).slice(0, 3)).toEqual(['2026-09-10', '2026-10-10', '2026-11-10']);
    expect(rows(await stored(id))).toEqual([
      ['2026-01-10', 'matched', paise(2_000_000)],
      ['2026-04-10', 'matched', paise(2_000_000)],
      ['2026-07-10', 'upcoming', paise(2_000_000)],
    ]);
  });

  test('H1: a rename while overdue writes the name only and freezes nothing', async () => {
    const id = await createOn('2026-08-01');
    const before = await bill(id);
    on('2026-08-17');
    unwrap(await edit(id, { name: 'Flat rent' }));
    expect(await bill(id)).toEqual({ ...before, name: 'Flat rent', updatedAt: '2026-08-17T12:00:00+05:30' });
    expect(await stored(id)).toEqual([]);
    expect(await history(id)).toEqual([paise(2_000_000)]);
    expect((await summary(id)).overdue.map((o) => o.dueDate)).toEqual(['2026-08-05']);
  });

  test('a save with no change writes no row', async () => {
    const id = await createOn('2026-08-01');
    const before = await bill(id);
    on('2026-08-17');
    unwrap(await edit(id, {}));
    expect(await bill(id)).toEqual(before);
  });

  test('a command without "Paid to" or "Paid from" keeps them', async () => {
    const id = await createOn('2026-08-01', { payeeName: 'Landlord', accountId: bank });
    const { payeeName: _p, accountId: _a, ...form } = await formOf(id, { expected: paise(2_100_000) });
    unwrap(await bills.update(id, form));
    expect(await bill(id)).toMatchObject({ accountId: bank, payeeId: expect.any(String) });
  });

  test('H2: next due moved from an unpaid 5 August keeps August owed', async () => {
    const id = await createOn('2026-08-01');
    const owed = [['2026-08-05', paise(2_000_000)]];
    // 5 September is the prefill: saving it is no change, and August is still derived.
    unwrap(await edit(id, { nextDue: '2026-09-05' }));
    expect((await summary(id)).overdue.map((o) => [o.dueDate, o.expected])).toEqual(owed);
    unwrap(await edit(id, { nextDue: '2026-09-10' }));
    const row = await summary(id);
    expect(row.overdue.map((o) => [o.dueDate, o.expected])).toEqual(owed);
    expect(row.next).toMatchObject({ dueDate: '2026-09-10' });
    expect(rows(await stored(id))).toEqual([['2026-08-05', 'upcoming', paise(2_000_000)]]);
  });

  test('re-dated inside this month: the old unpaid date is dropped, and again after a second edit (A5)', async () => {
    const id = await createOn('2026-08-01');
    unwrap(await edit(id, { expected: paise(2_100_000) }));
    expect(rows(await stored(id))).toEqual([['2026-08-05', 'upcoming', paise(2_100_000)]]);
    unwrap(await edit(id, { nextDue: '2026-08-25' }));
    expect(await stored(id)).toEqual([]);
    const after = (await bills.detail(id))!;
    expect(after.overdue).toEqual([]);
    expect(dates(after.upcoming).slice(0, 2)).toEqual(['2026-08-25', '2026-09-25']);
  });

  test('M2: a manual link and a skip survive an amount edit, once each', async () => {
    const id = await createOn('2026-07-01', { nextDue: '2026-07-05' });
    const big = await pay('2026-08-05', 5_000_000);
    unwrap(await bills.skip(id, '2026-07-05'));
    unwrap(await bills.link(id, '2026-08-05', big));
    const before = await stored(id);
    unwrap(await edit(id, { expected: paise(2_500_000) }));
    expect(await stored(id)).toEqual(before);
    const after = (await bills.detail(id))!;
    expect(dates(after.matched)).toEqual(['2026-08-05']);
    expect(after.matched[0]).toMatchObject({ manual: true, transactionId: big });
    expect(after.overdue).toEqual([]);
  });

  test('after an early payment, a date in this period is refused', async () => {
    const id = await createOn('2026-08-01', { nextDue: '2026-08-20' });
    await pay('2026-08-14', 2_000_000);
    expect(await bills.editDefaults(id)).toEqual({ prefill: '2026-09-20', min: '2026-08-21', max: '2027-08-16', settledUntil: '2026-08-31' });
    const before = await canonicalDump(db);
    expect(rule(await edit(id, { nextDue: '2026-08-25' }))).toBe('bill_next_due_settled');
    expect(await canonicalDump(db)).toBe(before);
  });

  test('an open stored row paid this month settles the month, and the edit keeps the match in place', async () => {
    const id = await createOn('2026-08-01');
    unwrap(await edit(id, { expected: paise(2_100_000) }));
    const [open] = await stored(id);
    const paid = await pay('2026-08-10', 2_100_000);
    expect((await bills.editDefaults(id)).settledUntil).toBe('2026-08-31');
    expect(rule(await edit(id, { nextDue: '2026-08-25' }))).toBe('bill_next_due_settled');
    unwrap(await edit(id, { expected: paise(2_400_000) }));
    expect(await stored(id)).toEqual([{ ...open, status: 'matched', transactionId: paid }]);
    // The match is now stored: the month stays settled.
    expect(rule(await edit(id, { nextDue: '2026-08-25' }))).toBe('bill_next_due_settled');
  });

  test('an unknown bill is not found', async () => {
    expect(await bills.update('nope' as CommitmentId, command())).toMatchObject({ ok: false, error: { type: 'NotFound' } });
  });
});

describe('turn off and on (PL5-12, P5-9, T-112)', () => {
  /** Due the 20th: June paid, July unpaid, August paid early on the 14th. */
  async function threeMonths(): Promise<CommitmentId> {
    const id = await createOn('2026-06-01', { nextDue: '2026-06-20' });
    await pay('2026-06-20', 2_000_000);
    await pay('2026-08-14', 2_000_000);
    return id;
  }

  test('off keeps the matched history, this month included, and drops the unpaid', async () => {
    const id = await threeMonths();
    unwrap(await bills.setActive(id, false));
    const after = (await bills.detail(id))!;
    expect(after.commitment.isActive).toBe(false);
    expect(dates(after.matched)).toEqual(['2026-08-20', '2026-06-20']);
    expect(after.upcoming).toEqual([]);
    expect(after.overdue).toEqual([]);
    expect(after.next).toBeNull();
    expect(rows(await stored(id))).toEqual([
      ['2026-06-20', 'matched', paise(2_000_000)],
      ['2026-08-20', 'matched', paise(2_000_000)],
    ]);
  });

  test('off removes a stored open row and keeps a skip', async () => {
    const id = await createOn('2026-07-01', { nextDue: '2026-07-05' });
    unwrap(await bills.skip(id, '2026-07-05'));
    unwrap(await edit(id, { expected: paise(2_100_000) }));
    unwrap(await bills.setActive(id, false));
    expect(rows(await stored(id))).toEqual([['2026-07-05', 'skipped', paise(2_000_000)]]);
  });

  test('on starts after the stored dates: no back-dated overdue and no second copy', async () => {
    const id = await threeMonths();
    unwrap(await bills.setActive(id, false));
    const kept = await stored(id);
    unwrap(await bills.setActive(id, true));
    const after = (await bills.detail(id))!;
    expect(after.commitment).toMatchObject({ isActive: true, anchor: '2026-09-20' });
    expect(after.overdue).toEqual([]);
    expect(dates(after.matched)).toEqual(['2026-08-20', '2026-06-20']);
    expect(dates(after.upcoming)[0]).toBe('2026-09-20');
    expect(await stored(id)).toEqual(kept);
  });

  test('on months later starts from today', async () => {
    const id = await createOn('2026-08-01');
    unwrap(await bills.setActive(id, false));
    on('2026-10-25');
    unwrap(await bills.setActive(id, true));
    expect(await bill(id)).toMatchObject({ anchor: '2026-11-05' });
    expect((await summary(id)).overdue).toEqual([]);
  });

  test('off then on does not revive a settled stored upcoming row', async () => {
    const id = await createOn('2026-08-01');
    unwrap(await bills.setActive(id, false));
    const left: StoredOccurrence = {
      id: '00000000-0000-4000-8000-999999999999' as OccurrenceId,
      commitmentId: id,
      dueDate: '2026-07-05',
      expected: paise(2_000_000),
      status: 'upcoming',
      transactionId: null,
      matchedAt: null,
    };
    const writer = createWriter(db, { clock });
    unwrap(
      await writer.write(
        {
          touchedAccountIds: [],
          insertedTransactions: [],
          otherRows: [{ table: 'commitment_occurrences', id: left.id, before: null, after: occurrenceSnapshot(left) }],
        },
        (tx) => commitmentRepository(tx).insertStored(left),
      ),
    );
    unwrap(await bills.setActive(id, true));
    expect(await stored(id)).toEqual([]);
    expect((await summary(id)).overdue).toEqual([]);
  });

  test('on is refused when the account of the bill is archived meanwhile', async () => {
    const id = await createOn('2026-08-01', { accountId: savings });
    unwrap(await bills.setActive(id, false));
    unwrap(await s.accounts.archive(savings));
    expect(rule(await bills.setActive(id, true))).toBe('bill_account_inactive');
    expect((await bill(id)).isActive).toBe(false);
  });

  test('the same state again writes no row; an unknown bill is not found', async () => {
    const id = await createOn('2026-08-01');
    const before = await bill(id);
    unwrap(await bills.setActive(id, true));
    expect(await bill(id)).toEqual(before);
    expect(await bills.setActive('nope' as CommitmentId, false)).toMatchObject({ ok: false, error: { type: 'NotFound' } });
  });
});

describe('link and skip (P5-5, PL5-23)', () => {
  test('an overdue date linked to a payment from 20 days earlier; Undo makes it overdue again', async () => {
    const id = await createOn('2026-08-01');
    const early = await pay('2026-07-16', 2_000_000);
    expect((await bills.linkCandidates(id, '2026-08-05')).map((t) => t.id)).toEqual([early]);
    unwrap(await bills.link(id, '2026-08-05', early));
    const [row] = await stored(id);
    expect(row).toMatchObject({ dueDate: '2026-08-05', status: 'matched', transactionId: early, matchedAt: '2026-08-16T12:00:00+05:30' });
    expect((await summary(id)).current).toMatchObject({ status: 'matched', manual: true, paidOn: '2026-07-16' });
    expect(await bills.billFor(early)).toEqual({ commitmentId: id, name: 'Rent', dueDate: '2026-08-05', manual: true });
    expect(s.undo.current()).toEqual({ label: 'link' });
    unwrap(await s.undo.apply());
    expect(await stored(id)).toEqual([]);
    expect((await summary(id)).current).toMatchObject({ status: 'overdue', transactionId: null });
  });

  test('a stored open row is updated in place, and Undo restores it', async () => {
    const id = await createOn('2026-08-01');
    unwrap(await edit(id, { nextDue: '2026-09-10' }));
    const [open] = await stored(id);
    expect(open).toMatchObject({ dueDate: '2026-08-05', status: 'upcoming' });
    const other = await pay('2026-08-10', 9_000_000);
    unwrap(await bills.link(id, '2026-08-05', other));
    expect(await stored(id)).toEqual([{ ...open, status: 'matched', transactionId: other, matchedAt: '2026-08-16T12:00:00+05:30' }]);
    unwrap(await s.undo.apply());
    expect(await stored(id)).toEqual([open]);
  });

  test('refuses a paid date, a payment that is not a candidate and a date that is not there', async () => {
    const id = await createOn('2026-07-01', { nextDue: '2026-07-05', payeeName: 'Landlord' });
    const july = await pay('2026-07-05', 2_000_000, { payeeName: 'Landlord' });
    const other = await pay('2026-08-05', 2_000_000, { payeeName: 'Grocer' });
    const spare = await pay('2026-08-12', 9_000_000, { payeeName: 'Landlord' });
    const before = await canonicalDump(db);
    expect(rule(await bills.link(id, '2026-07-05', spare))).toBe('occurrence_resolved');
    expect(rule(await bills.link(id, '2026-08-05', other))).toBe('link_not_candidate');
    expect(rule(await bills.link(id, '2026-08-05', july))).toBe('link_not_candidate');
    expect(rule(await bills.link(id, '2026-08-06', spare))).toBe('occurrence_not_found');
    expect(await bills.link('nope' as CommitmentId, '2026-08-05', spare)).toMatchObject({ ok: false, error: { type: 'NotFound' } });
    expect(await canonicalDump(db)).toBe(before);
    expect((await bills.linkCandidates(id, '2026-08-05')).map((t) => t.id)).toEqual([spare]);
  });

  test('skip stores a skipped row; Undo makes it overdue again; a resolved date is refused', async () => {
    const id = await createOn('2026-07-01', { nextDue: '2026-07-05' });
    unwrap(await bills.skip(id, '2026-07-05'));
    expect(rows(await stored(id))).toEqual([['2026-07-05', 'skipped', paise(2_000_000)]]);
    expect((await summary(id)).overdue.map((o) => o.dueDate)).toEqual(['2026-08-05']);
    expect(rule(await bills.skip(id, '2026-07-05'))).toBe('occurrence_resolved');
    expect(s.undo.current()).toEqual({ label: 'skip' });
    unwrap(await s.undo.apply());
    expect(await stored(id)).toEqual([]);
    expect((await summary(id)).overdue.map((o) => o.dueDate)).toEqual(['2026-07-05', '2026-08-05']);
    expect(rule(await bills.skip(id, '2026-07-06'))).toBe('occurrence_not_found');
    expect(await bills.skip('nope' as CommitmentId, '2026-07-05')).toMatchObject({ ok: false, error: { type: 'NotFound' } });
  });

  test('skip of a stored open row updates it, and Undo restores it', async () => {
    const id = await createOn('2026-08-01');
    unwrap(await edit(id, { nextDue: '2026-09-10' }));
    const [open] = await stored(id);
    expect(open).toMatchObject({ dueDate: '2026-08-05', status: 'upcoming' });
    unwrap(await bills.skip(id, '2026-08-05'));
    expect(await stored(id)).toEqual([{ ...open, status: 'skipped' }]);
    unwrap(await s.undo.apply());
    expect(await stored(id)).toEqual([open]);
  });
});

describe('a bill write never takes the paid month of another bill (BD-75)', () => {
  /** A bill with no payee, due the 5th, whose July was paid to "Landlord": matched by category, derived. */
  async function julyPaidByCategory(): Promise<{ id: CommitmentId; paid: TransactionId }> {
    const id = await createOn('2026-07-01', { name: 'Maintenance', nextDue: '2026-07-05' });
    const paid = await pay('2026-07-05', 2_000_000, { payeeName: 'Landlord' });
    return { id, paid };
  }

  async function keptJuly(id: CommitmentId, paid: TransactionId): Promise<void> {
    expect(await bills.billFor(paid)).toEqual({ commitmentId: id, name: 'Maintenance', dueDate: '2026-07-05', manual: false });
    expect((await summary(id)).overdue.map((o) => o.dueDate)).not.toContain('2026-07-05');
    expect(await stored(id)).toMatchObject([{ dueDate: '2026-07-05', status: 'matched', transactionId: paid, matchedAt: null }]);
  }

  test('creating a bill for that payee', async () => {
    const { id, paid } = await julyPaidByCategory();
    unwrap(await bills.create(command({ payeeName: 'Landlord', nextDue: '2026-08-20' })));
    await keptJuly(id, paid);
  });

  test('turning on a bill for that payee', async () => {
    const other = await createOn('2026-07-01', { payeeName: 'Landlord', nextDue: '2026-08-20' });
    on('2026-07-01');
    unwrap(await bills.setActive(other, false));
    on('2026-08-16');
    const { id, paid } = await julyPaidByCategory();
    unwrap(await bills.setActive(other, true));
    await keptJuly(id, paid);
  });

  test('changing the payee of a bill to that payee', async () => {
    const other = await createOn('2026-08-01', { categoryId: health, nextDue: '2026-08-20' });
    const { id, paid } = await julyPaidByCategory();
    unwrap(await edit(other, { payeeName: 'Landlord' }));
    await keptJuly(id, paid);
  });

  test('creating a bill whose key covers the payment: an earlier due date does not steal it', async () => {
    const id = await createOn('2026-08-01', { name: 'Maintenance', nextDue: '2026-08-05' });
    const paid = await pay('2026-08-05', 2_000_000);
    unwrap(await bills.create(command({ nextDue: '2026-08-03' })));
    expect(await bills.billFor(paid)).toMatchObject({ commitmentId: id, dueDate: '2026-08-05' });
  });

  test('a stored open row that the payment holds is matched in place', async () => {
    const id = await createOn('2026-08-01', { name: 'Maintenance' });
    unwrap(await edit(id, { expected: paise(2_100_000) }));
    const [open] = await stored(id);
    const paid = await pay('2026-08-10', 2_100_000, { payeeName: 'Landlord' });
    unwrap(await bills.create(command({ payeeName: 'Landlord', nextDue: '2026-08-20' })));
    expect(await stored(id)).toEqual([{ ...open, status: 'matched', transactionId: paid }]);
  });

  test('a payment that the new bill cannot take stays derived', async () => {
    const id = await createOn('2026-08-01', { name: 'Maintenance' });
    await pay('2026-08-05', 2_000_000);
    unwrap(await bills.create(command({ categoryId: health, nextDue: '2026-08-20' })));
    expect(await stored(id)).toEqual([]);
  });

  /** A card that owes Rs 10,000, and a move bill into it due the 10th. */
  async function cardAndMoveBill(): Promise<{ card: AccountId; move: CommitmentId }> {
    on('2026-01-01');
    const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(1_000_000), dueDay: 10 }));
    on('2026-08-16');
    const move = await createOn('2026-08-01', {
      name: 'Card bill',
      kind: 'move',
      categoryId: undefined,
      toAccountId: card,
      expected: paise(1_000_000),
      nextDue: '2026-08-10',
    });
    return { card, move };
  }
  const settle = async (card: AccountId, amount: number) =>
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(amount), date: '2026-08-10', accountId: bank, destinationAccountId: card }));
  const onCard = (card: AccountId) => command({ name: 'Cloud', categoryId: health, accountId: card, expected: paise(500_000), nextDue: '2026-08-08' });

  test('T28b: billFor reads nothing of a card unless the transaction is a move', async () => {
    const { card, move } = await cardAndMoveBill();
    const rent = unwrap(await bills.create(command({ expected: paise(500_000), nextDue: '2026-08-20' })));
    // Recorded after the bills, so neither match is stored: the card move is matched by the card test alone.
    const paid = await settle(card, 1_000_000);
    const spent = await pay('2026-08-16', 500_000);
    const counted = countingExecutor(db);
    const reading = createCommitmentService({
      db: counted.executor,
      clock,
      newId: counterIds(),
      writer: createWriter(counted.executor, { clock }),
      undo: s.undo,
    });
    const cardReads = () => counted.reads.filter((r) => /^SELECT (date, )?amount_paise/.test(r.sql));

    expect(await reading.billFor(spent)).toEqual({ commitmentId: rent, name: 'Rent', dueDate: '2026-08-20', manual: false });
    expect(cardReads()).toEqual([]);

    counted.reset();
    expect(await reading.billFor(paid)).toEqual({ commitmentId: move, name: 'Card bill', dueDate: '2026-08-10', manual: false });
    // The balance inputs and the later rows of the card.
    expect(cardReads()).toHaveLength(2);
  });

  test('a new card-paid bill raises what the card owes: the paid move bill stays paid', async () => {
    const { card, move } = await cardAndMoveBill();
    const paid = await settle(card, 1_000_000);
    unwrap(await bills.create(onCard(card)));
    expect(await bills.billFor(paid)).toMatchObject({ commitmentId: move, dueDate: '2026-08-10' });
    expect((await summary(move)).overdue).toEqual([]);
  });

  test('turning off a card-paid bill lowers what the card owes: the paid move bill stays paid', async () => {
    const { card, move } = await cardAndMoveBill();
    const cloud = unwrap(await bills.create(onCard(card)));
    const paid = await settle(card, 1_500_000);
    unwrap(await bills.setActive(cloud, false));
    expect(await bills.billFor(paid)).toMatchObject({ commitmentId: move, dueDate: '2026-08-10' });
    expect((await summary(move)).overdue).toEqual([]);
  });

  test.each(['turn-off', 'payee change'] as const)('%s of a bank bill frees a payment for a card-paid bill: the paid move bill stays paid', async (action) => {
    const { card, move } = await cardAndMoveBill();
    const society = unwrap(await bills.create(command({ name: 'Society', accountId: card, expected: paise(500_000), nextDue: '2026-08-08' })));
    const landlord = unwrap(
      await bills.create(command({ payeeName: 'Landlord', accountId: bank, expected: paise(9_000_000), nextDue: '2026-08-20' })),
    );
    // To the landlord, so the category bill leaves it, and far off the rent, so the rent leaves it too.
    const free = await pay('2026-08-08', 500_000, { payeeName: 'Landlord' });
    const paid = await settle(card, 1_500_000);
    expect(await bills.billFor(free)).toBeNull();
    unwrap(await (action === 'turn-off' ? bills.setActive(landlord, false) : edit(landlord, { payeeName: 'Maid' })));
    // The card-paid bill now takes the payment, so the card owes less.
    expect(await bills.billFor(free)).toMatchObject({ commitmentId: society });
    expect(await bills.billFor(paid)).toMatchObject({ commitmentId: move, dueDate: '2026-08-10' });
    expect((await summary(move)).overdue).toEqual([]);
  });

  test.each(['skip', 'link'] as const)('%s of a card-paid date lowers what the card owes: the paid move bill stays paid', async (action) => {
    const { card, move } = await cardAndMoveBill();
    const cloud = unwrap(await bills.create(onCard(card)));
    const paid = await settle(card, 1_500_000);
    // Paid from the bank and far off the amount, so only a manual link takes it.
    const byHand = await pay('2026-08-08', 9_000_000, { categoryId: health });
    unwrap(await (action === 'skip' ? bills.skip(cloud, '2026-08-08') : bills.link(cloud, '2026-08-08', byHand)));
    expect(await bills.billFor(paid)).toMatchObject({ commitmentId: move, dueDate: '2026-08-10' });
    expect(await stored(move)).toMatchObject([{ dueDate: '2026-08-10', status: 'matched', transactionId: paid }]);
    unwrap(await s.undo.apply());
    expect(await stored(move)).toEqual([]);
    expect(await stored(cloud)).toEqual([]);
  });

  test('a category merge that lets a card-paid date take a free payment keeps the paid move bill paid', async () => {
    const { card, move } = await cardAndMoveBill();
    const fitness = unwrap(await s.categories.create({ name: 'Fitness', icon: 'other', kind: 'out' }));
    const cloud = unwrap(await bills.create({ ...onCard(card), categoryId: fitness }));
    // No Health bill takes it, so it is free until the merge gives it to the card-paid bill.
    const free = await pay('2026-08-08', 500_000, { categoryId: health });
    const paid = await settle(card, 1_500_000);
    expect(await bills.billFor(paid)).toMatchObject({ commitmentId: move, dueDate: '2026-08-10' });
    const dump = await dataDump();
    unwrap(await s.categories.merge(fitness, health));
    expect(await bills.billFor(free)).toMatchObject({ commitmentId: cloud, dueDate: '2026-08-08' });
    expect(await bills.billFor(paid)).toMatchObject({ commitmentId: move, dueDate: '2026-08-10' });
    expect((await summary(move)).overdue).toEqual([]);
    expect(await stored(move)).toMatchObject([{ dueDate: '2026-08-10', status: 'matched', transactionId: paid, matchedAt: null }]);
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(dump);
    expect(await commitmentRepository(db).stored()).toEqual([]);
  });
});

describe('BD-75 rules', () => {
  test('a cadence change leaves one history row: the new amount from that day, with no "went up" or "down"', async () => {
    const id = await createOn('2026-08-01', { cadence: 'quarterly', expected: paise(600_000), nextDue: '2026-08-20' });
    unwrap(await edit(id, { expected: paise(660_000) }));
    on('2026-08-17');
    unwrap(await edit(id, { cadence: 'monthly', expected: paise(200_000) }));
    const baseline = { amount: paise(200_000), since: '2026-08-17', change: null };
    expect((await bills.detail(id))!.history).toEqual([baseline]);
    unwrap(await edit(id, { expected: paise(205_000) }));
    expect((await bills.detail(id))!.history).toEqual([baseline]);
  });

  test.each([
    ['up', 250_000, 600_000],
    ['down', 150_000, 600_000],
  ])('after a cadence change, a real change reads "%s" against the new baseline', async (direction, amount, perYear) => {
    const id = await createOn('2026-08-01', { cadence: 'quarterly', expected: paise(600_000), nextDue: '2026-08-20' });
    unwrap(await edit(id, { cadence: 'monthly', expected: paise(200_000) }));
    unwrap(await edit(id, { expected: paise(amount) }));
    expect((await bills.detail(id))!.history.map((h) => [h.amount, h.change])).toEqual([
      [paise(amount), { direction, perYear: paise(perYear) }],
      [paise(200_000), null],
    ]);
  });

  test('a cadence change at the same amount still starts the history again', async () => {
    const id = await createOn('2026-08-01', { expected: paise(200_000), nextDue: '2026-08-20' });
    unwrap(await edit(id, { expected: paise(250_000) }));
    on('2026-08-17');
    unwrap(await edit(id, { cadence: 'quarterly' }));
    expect((await bills.detail(id))!.history).toEqual([{ amount: paise(250_000), since: '2026-08-17', change: null }]);
  });

  test('skip refuses a future date other than the next open one', async () => {
    const id = await createOn('2026-07-01', { nextDue: '2026-07-05' });
    const before = await canonicalDump(db);
    expect(rule(await bills.skip(id, '2027-07-05'))).toBe('skip_not_due');
    expect(rule(await bills.skip(id, '2026-10-05'))).toBe('skip_not_due');
    expect(await canonicalDump(db)).toBe(before);
    unwrap(await bills.skip(id, '2026-09-05')); // the next open date
    unwrap(await bills.skip(id, '2026-10-05')); // now the next open date
    unwrap(await bills.skip(id, '2026-07-05')); // overdue
  });

  test('a date of this period can be skipped even when it is not the next open one', async () => {
    const id = await createOn('2026-08-01', { nextDue: '2026-08-20' });
    unwrap(await bills.skip(id, '2026-08-20'));
    expect((await stored(id)).map((r) => r.status)).toEqual(['skipped']);
  });

  test('an off bill on an archived account can be renamed', async () => {
    const id = await createOn('2026-08-01', { accountId: savings });
    unwrap(await bills.setActive(id, false));
    unwrap(await s.accounts.archive(savings));
    unwrap(await edit(id, { name: 'Old rent' }));
    expect(await bill(id)).toMatchObject({ name: 'Old rent', isActive: false, accountId: savings });
    expect(rule(await edit(id, { name: '  ' }))).toBe('bill_name');
  });

  test('a month start day change cannot refuse a rename', async () => {
    const id = await createOn('2026-08-01');
    await pay('2026-08-05', 2_000_000);
    await db.run('UPDATE preferences SET month_start_day = 10');
    unwrap(await edit(id, { nextDue: '2026-08-25' }));
    await db.run('UPDATE preferences SET month_start_day = 1');
    expect(await bills.editDefaults(id)).toMatchObject({ prefill: '2026-08-25', settledUntil: '2026-08-31' });
    unwrap(await edit(id, { name: 'Flat' }));
    expect((await bill(id)).name).toBe('Flat');
  });

  test('a save with no change and a switch to the same state write nothing', async () => {
    const id = await createOn('2026-08-01');
    const before = await version();
    unwrap(await edit(id, {}));
    unwrap(await edit(id, { name: '  Rent ' }));
    unwrap(await bills.setActive(id, true));
    expect(await version()).toBe(before);
  });

  test('detail().matched leaves out a date that the card settled', async () => {
    on('2026-01-01');
    const card = unwrap(await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(0), dueDay: 10 }));
    on('2026-08-16');
    const id = await createOn('2026-08-01', { kind: 'move', categoryId: undefined, toAccountId: card, nextDue: '2026-08-10' });
    const detail = (await bills.detail(id))!;
    expect(detail.current).toMatchObject({ dueDate: '2026-08-10', status: 'matched', transactionId: null });
    expect(detail.matched).toEqual([]);
  });

  test('turn-off keeps as matched a stored open row that a payment now matches (A1)', async () => {
    const id = await createOn('2026-08-01');
    unwrap(await edit(id, { expected: paise(2_100_000) }));
    const [open] = await stored(id);
    const paid = await pay('2026-08-10', 2_100_000);
    unwrap(await bills.setActive(id, false));
    expect(await stored(id)).toEqual([{ ...open, status: 'matched', transactionId: paid }]);
  });

  test("a second amount edit in the month updates this month's row in place (A6)", async () => {
    const id = await createOn('2026-08-01');
    unwrap(await edit(id, { expected: paise(2_100_000) }));
    const [open] = await stored(id);
    unwrap(await edit(id, { expected: paise(2_400_000) }));
    expect(await stored(id)).toEqual([{ ...open, expected: paise(2_400_000) }]);
  });
});

describe('reads', () => {
  test('write nothing', async () => {
    const id = await createOn('2026-07-01', { nextDue: '2026-07-05' });
    const paid = await pay('2026-07-05', 2_000_000);
    const before = await version();
    await bills.list();
    await bills.detail(id);
    await bills.editDefaults(id);
    await bills.linkCandidates(id, '2026-08-05');
    expect(await bills.billFor(paid)).toEqual({ commitmentId: id, name: 'Rent', dueDate: '2026-07-05', manual: false });
    expect(await version()).toBe(before);
  });

  test('a missing bill and an unrelated payment give nothing', async () => {
    const paid = await pay('2026-07-05', 2_000_000);
    expect(await bills.detail('nope' as CommitmentId)).toBeNull();
    expect(await bills.linkCandidates('nope' as CommitmentId, '2026-08-05')).toEqual([]);
    expect(await bills.billFor(paid)).toBeNull();
    await expect(bills.editDefaults('nope' as CommitmentId)).rejects.toMatchObject({ type: 'NotFound' });
  });

  test('a yearly bill paid early has its next date 13 months ahead, and sets aside over 12 months', async () => {
    const id = await createOn('2026-08-01', { name: 'Insurance', cadence: 'annual', categoryId: health, nextDue: '2026-08-20', expected: paise(1_200_000) });
    await pay('2026-08-14', 1_200_000, { categoryId: health });
    const row = await summary(id);
    expect(row.current).toMatchObject({ dueDate: '2026-08-20', status: 'matched' });
    expect(row.next).toMatchObject({ dueDate: '2027-08-20' });
    expect(row.setAside).toEqual({ months: 12, perMonth: paise(100_000) });
  });
});

describe('a category merge never takes the paid month of a bill (BD-75, BD-79)', () => {
  /** Yoga (Health, due the 3rd) paid 27 Mar; Gym (Fitness, due the 12th) paid 5 Apr. Both matched by category, derived. */
  async function twoPaidBills() {
    const fitness = unwrap(await s.categories.create({ name: 'Fitness', icon: 'other', kind: 'out' }));
    on('2026-04-01');
    const yoga = unwrap(await bills.create(command({ name: 'Yoga', categoryId: health, expected: paise(150_000), nextDue: '2026-04-03' })));
    const gym = unwrap(await bills.create(command({ name: 'Gym', categoryId: fitness, expected: paise(150_000), nextDue: '2026-04-12' })));
    on('2026-04-20');
    const yogaPaid = await pay('2026-03-27', 150_000, { categoryId: health });
    const gymPaid = await pay('2026-04-05', 150_000, { categoryId: fitness });
    return { fitness, yoga, gym, yogaPaid, gymPaid };
  }

  const figures = async () => {
    const plan = await s.plan.plan();
    return { promised: plan.promised.value, leftToSpend: plan.leftToSpend.value };
  };

  test('each bill keeps its payment, and Promised and Left to spend do not move', async () => {
    const { fitness, yoga, gym, yogaPaid, gymPaid } = await twoPaidBills();
    const before = await figures();
    unwrap(await s.categories.merge(fitness, health));
    expect(await figures()).toEqual(before);
    expect(await bills.billFor(yogaPaid)).toEqual({ commitmentId: yoga, name: 'Yoga', dueDate: '2026-04-03', manual: false });
    expect(await bills.billFor(gymPaid)).toEqual({ commitmentId: gym, name: 'Gym', dueDate: '2026-04-12', manual: false });
    expect(await stored(yoga)).toMatchObject([{ dueDate: '2026-04-03', status: 'matched', transactionId: yogaPaid, matchedAt: null }]);
    expect(await stored(gym)).toMatchObject([{ dueDate: '2026-04-12', status: 'matched', transactionId: gymPaid, matchedAt: null }]);
  });

  test('Undo restores the state before the merge, with no stored rows', async () => {
    const { fitness } = await twoPaidBills();
    const dump = await dataDump();
    unwrap(await s.categories.merge(fitness, health));
    expect(await commitmentRepository(db).stored()).toHaveLength(2);
    unwrap(await s.undo.apply());
    expect(await dataDump()).toBe(dump);
    expect(await commitmentRepository(db).stored()).toEqual([]);
  });

  test('only the category bills of the two categories are stored: not a payee bill, not a third category', async () => {
    const fitness = unwrap(await s.categories.create({ name: 'Fitness', icon: 'other', kind: 'out' }));
    const club = await createOn('2026-08-01', { name: 'Club', categoryId: fitness, payeeName: 'Club', nextDue: '2026-08-05' });
    const rent = await createOn('2026-08-01', { nextDue: '2026-08-10' });
    const clubPaid = await pay('2026-08-05', 2_000_000, { categoryId: fitness, payeeName: 'Club' });
    const rentPaid = await pay('2026-08-10', 2_000_000);
    // A category bill of the target, so the merge has matches to store and must pick among the three.
    const physio = await createOn('2026-08-01', { name: 'Physio', categoryId: health, expected: paise(150_000), nextDue: '2026-08-03' });
    const physioPaid = await pay('2026-08-03', 150_000, { categoryId: health });
    unwrap(await s.categories.merge(fitness, health));
    expect(await stored(physio)).toMatchObject([{ dueDate: '2026-08-03', status: 'matched', transactionId: physioPaid }]);
    expect(await stored(club)).toEqual([]);
    expect(await stored(rent)).toEqual([]);
    expect((await bill(club)).categoryId).toBe(health);
    expect(await bills.billFor(clubPaid)).toMatchObject({ commitmentId: club, dueDate: '2026-08-05' });
    expect(await bills.billFor(rentPaid)).toMatchObject({ commitmentId: rent, dueDate: '2026-08-10' });
  });

  test('a merge with no bills writes no bill rows', async () => {
    const fitness = unwrap(await s.categories.create({ name: 'Fitness', icon: 'other', kind: 'out' }));
    await pay('2026-08-05', 150_000, { categoryId: fitness });
    unwrap(await s.categories.merge(fitness, health));
    expect(await commitmentRepository(db).stored()).toEqual([]);
  });
});
