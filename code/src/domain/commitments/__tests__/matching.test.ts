/**
 * Bill matching (Phase 5 Task 5; PL5-1, PL5-3, PL5-4, PL5-5, PL5-7, PL5-11, PL5-12, PL5-23, PL5-29; doc 07 §7,
 * INV-08, FX-08). Every expected date and paise figure is a literal.
 */
import type { Account, AccountId, CommitmentId, OccurrenceId, TransactionId } from '../../entities';
import { assertOccurrenceRows } from '../../invariants';
import { paise, ZERO_MONEY, type Money } from '../../money';
import { periodRange } from '../../periods';
import type { Commitment, MatchCandidate, OccurrenceView, StoredOccurrence } from '../../planning';
import {
  editDefaults,
  freezeRows,
  linkCandidates,
  nextUnresolved,
  resolveOccurrences,
  type ResolveInput,
} from '../matching';

const cid = (s: string) => s as CommitmentId;
const rs = (rupees: number): Money => paise(rupees * 100);

function account(id: AccountId, patch: Partial<Account> = {}): Account {
  return {
    id,
    name: id,
    icon: 'wallet',
    class: 'asset',
    subtype: 'bank',
    countsAsAvailable: true,
    dueDay: null,
    isSystem: false,
    isArchived: false,
    isPrivate: false,
    sortOrder: 0,
    createdAt: '2026-01-01T12:00:00+05:30',
    updatedAt: '2026-01-01T12:00:00+05:30',
    ...patch,
  };
}

const card = { class: 'owed', subtype: 'card', countsAsAvailable: false, dueDay: 20 } as const;
const accountsById = new Map(
  [
    account('bank'),
    account('savings', { subtype: 'savings' }),
    account('card', card),
    account('old-card', { ...card, isArchived: true }),
    account('outside', { class: 'system', subtype: 'system', isSystem: true }),
  ].map((a) => [a.id, a]),
);

function bill(id: string, anchor: string, expected: Money, patch: Partial<Commitment> = {}): Commitment {
  return {
    id: cid(id),
    name: id,
    kind: 'out',
    payeeId: null,
    categoryId: 'cat-home',
    accountId: 'bank',
    toAccountId: null,
    expected,
    cadence: 'monthly',
    anchor,
    isActive: true,
    createdAt: '2026-01-01T12:00:00+05:30',
    updatedAt: '2026-01-01T12:00:00+05:30',
    ...patch,
  };
}

const moveBill = (id: string, anchor: string, expected: Money, to: AccountId, patch: Partial<Commitment> = {}) =>
  bill(id, anchor, expected, { kind: 'move', categoryId: null, toAccountId: to, ...patch });

function pay(id: string, date: string, amount: Money, patch: Partial<MatchCandidate> = {}): MatchCandidate {
  return { id, kind: 'out', date, amount, payeeId: null, categoryId: 'cat-home', fromAccountId: 'bank', toAccountId: null, ...patch };
}

const moved = (id: string, date: string, amount: Money, to: AccountId, patch: Partial<MatchCandidate> = {}) =>
  pay(id, date, amount, { kind: 'move', categoryId: null, toAccountId: to, ...patch });

function row(c: string, dueDate: string, status: StoredOccurrence['status'], expected: Money, patch: Partial<StoredOccurrence> = {}): StoredOccurrence {
  return {
    id: `row-${c}-${dueDate}` as OccurrenceId,
    commitmentId: cid(c),
    dueDate,
    expected,
    status,
    transactionId: null,
    matchedAt: null,
    ...patch,
  };
}

function input(patch: Partial<ResolveInput> & Pick<ResolveInput, 'commitments'>): ResolveInput {
  return {
    stored: [],
    candidates: [],
    accountsById,
    cardAmountDueAt: () => ZERO_MONEY,
    today: '2026-09-10',
    monthStartDay: 1,
    to: '2026-09-30',
    ...patch,
  };
}

const resolve = (patch: Partial<ResolveInput> & Pick<ResolveInput, 'commitments'>) => resolveOccurrences(input(patch));

function at(occ: readonly OccurrenceView[], id: string, due: string): OccurrenceView {
  const found = occ.find((o) => o.commitmentId === id && o.dueDate === due);
  if (!found) throw new Error(`no occurrence ${id} ${due}`);
  return found;
}

const seen = (occ: readonly OccurrenceView[]) => occ.map((o) => [o.commitmentId, o.dueDate, o.status, o.transactionId]);

describe('window and amount band (FX-08, doc 07 §7)', () => {
  test('a payment across the period border matches, both ways', () => {
    const rent = bill('rent', '2026-09-01', rs(20000));
    const early = resolve({ commitments: [rent], candidates: [pay('t1', '2026-08-28', rs(20000))] });
    expect(at(early, 'rent', '2026-09-01')).toEqual({
      commitmentId: 'rent',
      dueDate: '2026-09-01',
      expected: rs(20000),
      status: 'matched',
      transactionId: 't1',
      paidAmount: rs(20000),
      paidOn: '2026-08-28',
      stored: false,
      manual: false,
      cardPaid: false,
    });
    const phone = bill('phone', '2026-08-28', rs(500));
    const late = resolve({ commitments: [phone], candidates: [pay('t2', '2026-09-03', rs(500))] });
    expect(at(late, 'phone', '2026-08-28').transactionId).toBe('t2');
    expect(at(late, 'phone', '2026-09-28').status).toBe('upcoming');
  });

  test('a window across the year end: due 30 Dec, paid 4 Jan', () => {
    const c = bill('rent', '2026-12-30', rs(1000));
    const occ = resolve({ commitments: [c], candidates: [pay('t', '2027-01-04', rs(1000))], today: '2027-01-05', to: '2027-01-31' });
    expect(seen(occ)).toEqual([
      ['rent', '2026-12-30', 'matched', 't'],
      ['rent', '2027-01-30', 'upcoming', null],
    ]);
  });

  test('7 days either side matches and 8 days does not', () => {
    const c = bill('rent', '2026-09-10', rs(1000));
    for (const [date, status] of [
      ['2026-09-02', 'upcoming'],
      ['2026-09-03', 'matched'],
      ['2026-09-17', 'matched'],
      ['2026-09-18', 'upcoming'],
    ] as const) {
      const occ = resolve({ commitments: [c], candidates: [pay('t', date, rs(1000))] });
      expect([date, at(occ, 'rent', '2026-09-10').status]).toEqual([date, status]);
    }
  });

  test('20.00 per cent off matches and 20.08 per cent does not', () => {
    const c = bill('rent', '2026-09-10', paise(250_000));
    for (const [amount, status] of [
      [300_000, 'matched'],
      [300_200, 'upcoming'],
      [200_000, 'matched'],
      [199_800, 'upcoming'],
    ] as const) {
      const occ = resolve({ commitments: [c], candidates: [pay('t', '2026-09-10', paise(amount))] });
      expect([amount, at(occ, 'rent', '2026-09-10').status]).toEqual([amount, status]);
    }
  });
});

describe('matching keys (P5-4, PL5-5, H3, H4)', () => {
  test('a bill with no payee matches by category; a bill with a payee ignores another payee in the same category', () => {
    const noPayee = bill('maint', '2026-09-10', rs(1000));
    expect(at(resolve({ commitments: [noPayee], candidates: [pay('t', '2026-09-10', rs(1000), { payeeId: 'anyone' })] }), 'maint', '2026-09-10').status).toBe('matched');
    expect(
      at(resolve({ commitments: [noPayee], candidates: [pay('t', '2026-09-10', rs(1000), { categoryId: 'cat-food' })] }), 'maint', '2026-09-10').status,
    ).toBe('upcoming');
    const withPayee = bill('rent', '2026-09-10', rs(1000), { payeeId: 'landlord' });
    for (const payeeId of ['other', null]) {
      const occ = resolve({ commitments: [withPayee], candidates: [pay('t', '2026-09-10', rs(1000), { payeeId })] });
      expect(at(occ, 'rent', '2026-09-10').status).toBe('upcoming');
    }
  });

  const rent = bill('rent', '2026-09-02', rs(22000), { payeeId: 'landlord' });
  const maintenance = bill('maint', '2026-09-03', rs(20000));

  test('H3: one Landlord payment pays Rent and leaves Maintenance unpaid', () => {
    const occ = resolve({
      commitments: [maintenance, rent],
      candidates: [pay('t', '2026-09-02', rs(22000), { payeeId: 'landlord' })],
    });
    expect(seen(occ)).toEqual([
      ['rent', '2026-09-02', 'matched', 't'],
      ['maint', '2026-09-03', 'overdue', null],
    ]);
  });

  test('H3: a payment to a payee that another bill names is never taken by a category bill, even when Rent rejects it', () => {
    // Rs 17,000 is 23 per cent off Rent and 15 per cent off Maintenance.
    const occ = resolve({
      commitments: [rent, maintenance],
      candidates: [pay('t', '2026-09-02', rs(17000), { payeeId: 'landlord' })],
    });
    expect(seen(occ)).toEqual([
      ['rent', '2026-09-02', 'overdue', null],
      ['maint', '2026-09-03', 'overdue', null],
    ]);
  });

  test('H3: a payment with no payee, or a payee no active bill names, still pays the category bill', () => {
    for (const payeeId of [null, 'someone']) {
      const occ = resolve({ commitments: [rent, maintenance], candidates: [pay('m', '2026-09-03', rs(20000), { payeeId })] });
      expect(at(occ, 'maint', '2026-09-03').transactionId).toBe('m');
      expect(at(occ, 'rent', '2026-09-02').transactionId).toBeNull();
    }
    const off = resolve({
      commitments: [{ ...rent, isActive: false }, maintenance],
      candidates: [pay('m', '2026-09-03', rs(20000), { payeeId: 'landlord' })],
    });
    expect(at(off, 'maint', '2026-09-03').transactionId).toBe('m'); // a turned-off bill names nothing
  });

  test('H3: a payee on a move bill blocks no category bill; only spending bills name a payee', () => {
    const sip = moveBill('sip', '2026-09-20', rs(5000), 'savings', { payeeId: 'broker' });
    const occ = resolve({ commitments: [sip, maintenance], candidates: [pay('m', '2026-09-03', rs(20000), { payeeId: 'broker' })] });
    expect(at(occ, 'maint', '2026-09-03').transactionId).toBe('m');
  });

  test('payee bills and move bills take their payments before any category bill', () => {
    const first = bill('cat', '2026-09-01', rs(1000));
    const second = bill('named', '2026-09-05', rs(1000), { payeeId: 'p' });
    const occ = resolve({ commitments: [first, second], candidates: [pay('t', '2026-09-03', rs(1000), { payeeId: 'p' })] });
    expect(seen(occ)).toEqual([
      ['cat', '2026-09-01', 'overdue', null],
      ['named', '2026-09-05', 'matched', 't'],
    ]);
  });

  test('H4: the result depends on every bill, never on their order; one bill is a filter of the full result', () => {
    const payment = pay('t', '2026-09-02', rs(17000), { payeeId: 'landlord' });
    const full = resolve({ commitments: [rent, maintenance], candidates: [payment] });
    expect(full.filter((o) => o.commitmentId === 'maint').map((o) => o.status)).toEqual(['overdue']);
    // Resolved alone the same bill takes the payment, which is why a subset is never the input.
    expect(resolve({ commitments: [maintenance], candidates: [payment] }).map((o) => o.status)).toEqual(['matched']);

    // Equal due date: the lower bill id takes the one payment, whatever the order of the input.
    const a = bill('a', '2026-09-05', rs(1000));
    const b = bill('b', '2026-09-05', rs(1000));
    const one = [pay('t', '2026-09-05', rs(1000))];
    const forwards = resolve({ commitments: [a, b], candidates: one });
    expect(seen(forwards)).toEqual([
      ['a', '2026-09-05', 'matched', 't'],
      ['b', '2026-09-05', 'overdue', null],
    ]);
    expect(resolve({ commitments: [b, a], candidates: one })).toEqual(forwards);
  });

  test('the earlier due date takes a payment both bills could use', () => {
    const later = bill('a', '2026-09-06', rs(1000));
    const earlier = bill('b', '2026-09-03', rs(1000));
    const occ = resolve({ commitments: [later, earlier], candidates: [pay('t', '2026-09-06', rs(1000))] });
    expect(seen(occ)).toEqual([
      ['b', '2026-09-03', 'matched', 't'],
      ['a', '2026-09-06', 'overdue', null],
    ]);
  });

  test('T-87 and the tie-breaks: day distance, then amount difference, then earlier date, then lower id', () => {
    const c = bill('rent', '2026-08-02', rs(22000));
    const run = (candidates: MatchCandidate[]) =>
      resolve({ commitments: [c], candidates, today: '2026-08-10', to: '2026-08-31' });
    const two = run([pay('t3', '2026-08-03', rs(22000)), pay('t1', '2026-08-01', rs(22000))]);
    expect(seen(two)).toEqual([['rent', '2026-08-02', 'matched', 't1']]);
    const nearer = run([pay('far', '2026-08-04', rs(22000)), pay('near', '2026-08-03', rs(18000))]);
    expect(nearer[0].transactionId).toBe('near');
    const closer = run([pay('a', '2026-08-01', rs(21000)), pay('b', '2026-08-03', rs(21500))]);
    expect(closer[0].transactionId).toBe('b');
    const same = run([pay('z', '2026-08-01', rs(22000)), pay('y', '2026-08-01', rs(22000))]);
    expect(same[0].transactionId).toBe('y');
  });

  test('T-87: the payment that was not used stays free for another occurrence', () => {
    const c = bill('rent', '2026-08-02', rs(22000));
    const other = bill('zz', '2026-08-05', rs(22000));
    const occ = resolve({
      commitments: [c, other],
      candidates: [pay('t1', '2026-08-01', rs(22000)), pay('t3', '2026-08-03', rs(22000))],
      today: '2026-08-10',
      to: '2026-08-31',
    });
    expect(seen(occ)).toEqual([
      ['rent', '2026-08-02', 'matched', 't1'],
      ['zz', '2026-08-05', 'matched', 't3'],
    ]);
  });

  test('a back or a correction never matches', () => {
    const c = bill('rent', '2026-09-10', rs(1000));
    for (const kind of ['back', 'correction', 'in']) {
      const t = { ...pay('t', '2026-09-10', rs(1000)), kind } as unknown as MatchCandidate;
      expect(at(resolve({ commitments: [c], candidates: [t] }), 'rent', '2026-09-10').status).toBe('upcoming');
    }
  });

  test('a move bill matches a move into its account within the band, never a move out of it or a payment', () => {
    const sip = moveBill('sip', '2026-09-10', rs(5000), 'savings', { payeeId: 'ignored' });
    const run = (t: MatchCandidate) => at(resolve({ commitments: [sip], candidates: [t] }), 'sip', '2026-09-10').status;
    expect(run(moved('t', '2026-09-10', rs(5000), 'savings'))).toBe('matched');
    expect(run(moved('t', '2026-09-10', rs(5000), 'bank', { fromAccountId: 'savings' }))).toBe('upcoming');
    expect(run(moved('t', '2026-09-10', rs(3000), 'savings'))).toBe('upcoming');
    expect(run(pay('t', '2026-09-10', rs(5000), { toAccountId: 'savings' }))).toBe('upcoming');
    const gift = moveBill('gift', '2026-09-10', rs(5000), 'outside');
    expect(at(resolve({ commitments: [gift], candidates: [moved('o', '2026-09-12', rs(5000), 'outside')] }), 'gift', '2026-09-10').transactionId).toBe('o');
  });
});

describe('status (PL5-3, P5-6, P5-7, T-88)', () => {
  test('T-88: paid 9 days early stays unmatched and is overdue from the day after the due date', () => {
    const c = bill('rent', '2026-08-20', rs(1000));
    const candidates = [pay('t', '2026-08-11', rs(1000))];
    const on = (today: string) => at(resolve({ commitments: [c], candidates, today, to: '2026-08-31' }), 'rent', '2026-08-20').status;
    expect(on('2026-08-20')).toBe('upcoming');
    expect(on('2026-08-21')).toBe('overdue');
  });

  test('a payment up to due + 7 turns an overdue occurrence matched', () => {
    const c = bill('rent', '2026-09-01', rs(1000));
    expect(at(resolve({ commitments: [c], today: '2026-09-05' }), 'rent', '2026-09-01').status).toBe('overdue');
    const paid = resolve({ commitments: [c], today: '2026-09-08', candidates: [pay('t', '2026-09-08', rs(1000))] });
    expect(at(paid, 'rent', '2026-09-01').status).toBe('matched');
  });

  test('P5-6: a date before the bill was created is due now to the end of that period, then overdue', () => {
    const c = bill('rent', '2026-08-05', rs(1000), { createdAt: '2026-08-16T12:00:00+05:30' });
    const on = (today: string) => at(resolve({ commitments: [c], today, to: '2026-09-30' }), 'rent', '2026-08-05').status;
    expect(on('2026-08-16')).toBe('dueNow');
    expect(on('2026-08-31')).toBe('dueNow');
    expect(on('2026-09-01')).toBe('overdue');
  });

  test('P5-7: an unpaid July occurrence is still overdue in September', () => {
    const occ = resolve({ commitments: [bill('rent', '2026-07-05', rs(1000))] });
    expect(seen(occ)).toEqual([
      ['rent', '2026-07-05', 'overdue', null],
      ['rent', '2026-08-05', 'overdue', null],
      ['rent', '2026-09-05', 'overdue', null],
    ]);
  });
});

describe('stored rows (PL5-1, M4, PL5-24)', () => {
  test('a manual link outside the window holds and its transaction is used nowhere else', () => {
    const a = bill('a', '2026-09-05', rs(1000));
    const b = bill('b', '2026-09-06', rs(1000));
    const occ = resolve({
      commitments: [a, b],
      stored: [row('b', '2026-09-06', 'matched', rs(1000), { transactionId: 't', matchedAt: '2026-09-06T10:00:00+05:30' })],
      candidates: [pay('t', '2026-09-05', rs(1000))],
    });
    expect(seen(occ)).toEqual([
      ['a', '2026-09-05', 'overdue', null],
      ['b', '2026-09-06', 'matched', 't'],
    ]);
    expect(occ[1]).toMatchObject({ stored: true, manual: true, paidAmount: rs(1000), paidOn: '2026-09-05' });
    const far = resolve({
      commitments: [a],
      stored: [row('a', '2026-09-05', 'matched', rs(1000), { transactionId: 'old', matchedAt: '2026-09-06T10:00:00+05:30' })],
      candidates: [pay('old', '2025-09-05', rs(9999))],
    });
    expect(far[0]).toMatchObject({ status: 'matched', transactionId: 'old', paidAmount: rs(9999), paidOn: '2025-09-05' });
  });

  test('a skipped row is skipped and takes no payment', () => {
    const occ = resolve({
      commitments: [bill('rent', '2026-09-05', rs(1000))],
      stored: [row('rent', '2026-09-05', 'skipped', rs(1000))],
      candidates: [pay('t', '2026-09-05', rs(1000))],
    });
    expect(seen(occ)).toEqual([['rent', '2026-09-05', 'skipped', null]]);
  });

  test('a stored upcoming row shows overdue once past and matches at its stored amount (M4)', () => {
    const c = bill('rent', '2026-10-05', rs(3000));
    const stored = [row('rent', '2026-09-05', 'upcoming', rs(2000))];
    expect(seen(resolve({ commitments: [c], stored, to: '2026-10-31' }))).toEqual([
      ['rent', '2026-09-05', 'overdue', null],
      ['rent', '2026-10-05', 'upcoming', null],
    ]);
    const paid = resolve({ commitments: [c], stored, candidates: [pay('t', '2026-09-07', rs(2000))] });
    expect(at(paid, 'rent', '2026-09-05')).toMatchObject({ status: 'matched', transactionId: 't', expected: rs(2000), stored: true, manual: false });
  });

  test('a turned-off bill shows only its stored rows', () => {
    const c = bill('gym', '2026-07-05', rs(1000), { isActive: false });
    const occ = resolve({
      commitments: [c],
      stored: [row('gym', '2026-07-05', 'matched', rs(900), { transactionId: 'g' })],
      candidates: [pay('g', '2026-07-05', rs(900)), pay('h', '2026-09-05', rs(1000))],
    });
    expect(seen(occ)).toEqual([['gym', '2026-07-05', 'matched', 'g']]);
    expect(occ[0]).toMatchObject({ manual: false, expected: rs(900) });
  });

  test('an open row left on a turned-off bill is not open: never counted and never matched', () => {
    const c = bill('gym', '2026-07-05', rs(1000), { isActive: false });
    const occ = resolve({
      commitments: [c],
      stored: [row('gym', '2026-07-05', 'upcoming', rs(1000))],
      candidates: [pay('g', '2026-07-05', rs(1000))],
    });
    expect(seen(occ)).toEqual([['gym', '2026-07-05', 'matched', null]]);
    expect(occ[0]).toMatchObject({ stored: true, manual: false, paidOn: null });
    expect(promisedRows(occ, '2026-09-30')).toEqual([]);
  });

  test('card-paid is an out bill on an active card', () => {
    const on = (accountId: string) => resolve({ commitments: [bill('n', '2026-09-12', rs(500), { accountId })] })[0].cardPaid;
    expect(on('card')).toBe(true);
    expect(on('old-card')).toBe(false);
    expect(on('bank')).toBe(false);
  });
});

describe('a move bill to a credit card (PL5-29)', () => {
  const cardBill = moveBill('cc', '2026-09-20', rs(10000), 'card');

  test('the band is taken from the card amount due, not the bill amount', () => {
    const run = (amount: Money) =>
      resolve({
        commitments: [cardBill],
        candidates: [moved('t', '2026-09-18', amount, 'card')],
        cardAmountDueAt: () => rs(14000),
        today: '2026-09-18',
      })[0];
    expect(run(rs(14000))).toMatchObject({ status: 'matched', transactionId: 't', paidAmount: rs(14000) });
    expect(run(rs(5000))).toMatchObject({ status: 'upcoming', transactionId: null });
  });

  test('the window is due − 5 to due + 7 and the payment goes into the card', () => {
    const run = (t: MatchCandidate) =>
      resolve({ commitments: [cardBill], candidates: [t], cardAmountDueAt: () => rs(10000), today: '2026-09-27' })[0].status;
    expect(run(moved('t', '2026-09-14', rs(10000), 'card'))).toBe('overdue');
    expect(run(moved('t', '2026-09-15', rs(10000), 'card'))).toBe('matched');
    expect(run(moved('t', '2026-09-27', rs(10000), 'card'))).toBe('matched');
    expect(run(moved('t', '2026-09-20', rs(10000), 'savings'))).toBe('overdue');
    expect(run(moved('t', '2026-09-20', rs(10000), 'bank', { fromAccountId: 'card' }))).toBe('overdue');
  });

  test('the card amount due is asked for after the card-paid bills have their statuses', () => {
    const net = bill('net', '2026-09-12', rs(500), { accountId: 'card', categoryId: 'cat-net' });
    const asked: [string, string, unknown][] = [];
    resolve({
      commitments: [cardBill, net],
      candidates: [pay('n', '2026-09-12', rs(500), { categoryId: 'cat-net', fromAccountId: 'card' })],
      cardAmountDueAt: (cardId, due, cardPaid) => {
        asked.push([cardId, due, cardPaid.map((o) => [o.commitmentId, o.dueDate, o.status])]);
        return rs(10000);
      },
    });
    expect(asked).toEqual([['card', '2026-09-20', [['net', '2026-09-12', 'matched']]]]);
  });

  test('nothing owed settles the occurrence: no payment, not overdue', () => {
    const occ = resolve({ commitments: [cardBill], today: '2026-09-25', cardAmountDueAt: () => ZERO_MONEY });
    expect(occ[0]).toMatchObject({ status: 'matched', transactionId: null, paidAmount: null, paidOn: null, stored: false, manual: false });
  });

  test('a date after the current period is not settled from today’s balance', () => {
    const occ = resolve({ commitments: [cardBill], to: '2026-10-31' });
    expect(occ.map((o) => [o.dueDate, o.status])).toEqual([
      ['2026-09-20', 'matched'],
      ['2026-10-20', 'upcoming'],
    ]);
  });

  test('month start day 25 across the year end: the period is 25 Dec to 24 Jan', () => {
    const on = (anchor: string, owed: Money) =>
      resolve({
        commitments: [moveBill('cc', anchor, rs(10000), 'card')],
        today: '2027-01-10',
        monthStartDay: 25,
        to: '2027-02-28',
        cardAmountDueAt: () => owed,
      }).map((o) => [o.dueDate, o.status]);
    // 24 Dec is the last day of the earlier period; 24 Jan is the last day of this one.
    expect(on('2026-12-24', rs(14000))).toEqual([
      ['2026-12-24', 'matched'],
      ['2027-01-24', 'upcoming'],
      ['2027-02-24', 'upcoming'],
    ]);
    expect(on('2026-12-24', ZERO_MONEY)).toEqual([
      ['2026-12-24', 'matched'],
      ['2027-01-24', 'matched'],
      ['2027-02-24', 'upcoming'],
    ]);
    expect(on('2026-12-25', rs(14000))[0]).toEqual(['2026-12-25', 'overdue']);
    expect(on('2027-01-25', ZERO_MONEY)[0]).toEqual(['2027-01-25', 'upcoming']);
  });

  test('unpaid July and August: July comes back settled, never unpaid; only August’s expected amount is promised', () => {
    const c = moveBill('cc', '2026-07-05', rs(10000), 'card');
    // An open date of an earlier schedule, stored, is in the same case.
    for (const stored of [[], [row('cc', '2026-07-05', 'upcoming', rs(9000))]]) {
      const occ = resolve({ commitments: [c], stored, today: '2026-08-20', to: '2026-08-31', cardAmountDueAt: () => rs(14000) });
      expect(occ.map((o) => [o.dueDate, o.status, o.transactionId])).toEqual([
        ['2026-07-05', 'matched', null],
        ['2026-08-05', 'overdue', null],
      ]);
      expect(occ.filter((o) => o.status !== 'matched' && o.status !== 'skipped').map((o) => o.expected)).toEqual([rs(10000)]);
    }
  });

  test('a payment in its window still pays an earlier period’s date', () => {
    const c = moveBill('cc', '2026-07-05', rs(10000), 'card');
    const occ = resolve({
      commitments: [c],
      candidates: [moved('j', '2026-07-06', rs(14000), 'card')],
      today: '2026-08-20',
      to: '2026-07-31',
      cardAmountDueAt: () => rs(14000),
    });
    expect(seen(occ)).toEqual([['cc', '2026-07-05', 'matched', 'j']]);
  });
});

describe('nextUnresolved (L3)', () => {
  test('a yearly bill paid early this period points at next year', () => {
    const c = bill('ins', '2026-08-20', rs(12000), { cadence: 'annual' });
    const occ = resolve({
      commitments: [c],
      candidates: [pay('t', '2026-08-14', rs(12000))],
      today: '2026-08-16',
      to: '2027-09-30',
    });
    expect(nextUnresolved(occ, c.id, '2026-08-16')?.dueDate).toBe('2027-08-20');
  });

  test('overdue dates are not the next one, and no date gives null', () => {
    const occ = resolve({ commitments: [bill('rent', '2026-08-05', rs(1000))], to: '2026-10-31' });
    expect(nextUnresolved(occ, cid('rent'), '2026-09-10')?.dueDate).toBe('2026-10-05');
    expect(nextUnresolved(occ, cid('nope'), '2026-09-10')).toBeNull();
  });
});

// today is 16 Aug 2026 and the period is August.
const TODAY = '2026-08-16';
const AUGUST = periodRange('this', TODAY, 1);
type Next = { anchor: string; cadence: Commitment['cadence']; expected: Money } | null;

/** INV-08 holds over the stored rows that a freeze leaves behind. */
function assertRows(rows: StoredOccurrence[], candidates: MatchCandidate[]) {
  assertOccurrenceRows(rows, new Map(candidates.map((t) => [t.id, { kind: t.kind }])));
}

let ids = 0;

function edit(
  c: Commitment,
  stored: StoredOccurrence[],
  candidates: MatchCandidate[],
  next: Next,
  today = TODAY,
  cardOwes: Money = ZERO_MONEY,
) {
  const terms = { today, to: '2027-08-31', cardAmountDueAt: () => cardOwes };
  const occurrences = resolve({ commitments: [c], stored, candidates, ...terms });
  const plan = freezeRows({
    commitment: c,
    occurrences,
    stored,
    next,
    period: periodRange('this', today, 1),
    newId: () => `new-${(ids += 1)}` as OccurrenceId,
  });
  const changed = new Map((plan.update ?? []).map((r) => [r.id, r]));
  const after = [...stored.filter((s) => !plan.remove.includes(s)).map((s) => changed.get(s.id) ?? s), ...plan.insert];
  assertRows(after, candidates);
  const resolved = resolve({ commitments: [next ? { ...c, ...next } : { ...c, isActive: false }], stored: after, candidates, ...terms });
  return { plan, after, resolved, rows: plan.insert.map((r) => [r.dueDate, r.status, r.expected, r.transactionId]) };
}

/** The M-12 first term as Task 8 will take it: open, not left to a card, due by the end of the period. */
const promisedRows = (occ: readonly OccurrenceView[], horizon: string) =>
  occ.filter((o) => o.status !== 'matched' && o.status !== 'skipped' && !o.cardPaid && o.dueDate <= horizon).map((o) => [o.dueDate, o.expected]);

describe('freezeRows on a terms edit (PL5-11)', () => {
  test('H1: quarterly to monthly keeps Jan, Apr and Jul and brings back no other month', () => {
    const c = bill('tax', '2026-01-10', rs(3000), { cadence: 'quarterly' });
    const candidates = [pay('jan', '2026-01-10', rs(3000)), pay('apr', '2026-04-09', rs(3100))];
    const { plan, rows, resolved } = edit(c, [], candidates, { anchor: '2026-09-10', cadence: 'monthly', expected: rs(1000) });
    expect(rows).toEqual([
      ['2026-01-10', 'matched', rs(3000), 'jan'],
      ['2026-04-10', 'matched', rs(3000), 'apr'],
      ['2026-07-10', 'upcoming', rs(3000), null],
    ]);
    expect(plan.remove).toEqual([]);
    expect(plan.insert.every((r) => r.matchedAt === null && r.commitmentId === 'tax')).toBe(true);
    expect(new Set(plan.insert.map((r) => r.id)).size).toBe(3);
    expect(resolved.filter((o) => o.dueDate < '2026-10-01').map((o) => [o.dueDate, o.status])).toEqual([
      ['2026-01-10', 'matched'],
      ['2026-04-10', 'matched'],
      ['2026-07-10', 'overdue'],
      ['2026-09-10', 'upcoming'],
    ]);
  });

  const monthly = bill('rent', '2026-08-05', rs(2000));

  test('H2: an unpaid 5 Aug moved to 5 Sep stays as August at the new amount and stays promised', () => {
    const { rows, resolved } = edit(monthly, [], [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(2500) });
    expect(rows).toEqual([['2026-08-05', 'upcoming', rs(2500), null]]);
    expect(promisedRows(resolved, AUGUST.end)).toEqual([['2026-08-05', rs(2500)]]);
    expect(at(resolved, 'rent', '2026-08-05').status).toBe('overdue');
  });

  test('H2: moved to 25 Aug the old 5 Aug is dropped and 25 Aug takes its place', () => {
    const { rows, resolved } = edit(monthly, [], [], { anchor: '2026-08-25', cadence: 'monthly', expected: rs(2000) });
    expect(rows).toEqual([]);
    expect(promisedRows(resolved, AUGUST.end)).toEqual([['2026-08-25', rs(2000)]]);
  });

  const august = (occ: readonly OccurrenceView[]) =>
    occ.filter((o) => o.dueDate >= AUGUST.start && o.dueDate <= AUGUST.end).map((o) => [o.dueDate, o.status]);

  test('a second edit that re-dates this month drops the open row the first edit stored', () => {
    const first = edit(monthly, [], [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(2000) });
    expect(august(first.resolved)).toEqual([['2026-08-05', 'overdue']]);
    const moved5Sep = { ...monthly, anchor: '2026-09-05' };
    const second = edit(moved5Sep, first.after, [], { anchor: '2026-08-28', cadence: 'monthly', expected: rs(2000) });
    expect(august(second.resolved)).toEqual([['2026-08-28', 'upcoming']]);
    expect(promisedRows(second.resolved, AUGUST.end)).toEqual([['2026-08-28', rs(2000)]]);
    expect(second.plan).toEqual({ insert: [], update: [], remove: first.after });
  });

  test('a re-date removes only this month’s unpaid row: paid, skipped and earlier rows stay', () => {
    const c = bill('rent', '2026-09-05', rs(2000));
    const stored = [
      row('rent', '2026-07-05', 'upcoming', rs(2000)),
      row('rent', '2026-08-01', 'skipped', rs(2000)),
      row('rent', '2026-08-02', 'matched', rs(2000), { transactionId: 'm' }),
      // An open row, however it came to be open: an earlier schedule, or a deleted link (PL5-24).
      row('rent', '2026-08-05', 'upcoming', rs(2000)),
      row('rent', '2026-08-12', 'upcoming', rs(2000)),
    ];
    const candidates = [pay('m', '2026-08-02', rs(2000)), pay('late', '2026-08-13', rs(2000))];
    const { plan } = edit(c, stored, candidates, { anchor: '2026-08-28', cadence: 'monthly', expected: rs(2000) });
    expect(plan.remove).toEqual([stored[3]]);
    expect(plan.update).toEqual([{ ...stored[4], status: 'matched', transactionId: 'late' }]);
  });

  test('an edit that does not re-date this month keeps its open row', () => {
    const c = bill('rent', '2026-09-05', rs(2000));
    const stored = [row('rent', '2026-08-05', 'upcoming', rs(2000))];
    const { plan } = edit(c, stored, [], { anchor: '2026-09-10', cadence: 'monthly', expected: rs(2000) });
    expect(plan).toEqual({ insert: [], update: [], remove: [] });
  });

  test('a row the card settled is not owed again when "Moves to" changes to another account', () => {
    const c = moveBill('cc', '2026-08-05', rs(10000), 'card');
    // The August edit keeps the unpaid 5 Aug as an open row.
    const august16 = edit(c, [], [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(10000) }, TODAY, rs(14000));
    expect(august16.rows).toEqual([['2026-08-05', 'upcoming', rs(10000), null]]);
    // In September the card carries August. Then the bill is pointed at savings.
    const september = { ...c, anchor: '2026-09-05' };
    const next = { anchor: '2026-10-05', cadence: 'monthly', expected: rs(10000) } as const;
    const second = edit(september, august16.after, [], next, '2026-09-10', rs(14000));
    const toSavings = resolve({
      commitments: [{ ...september, ...next, toAccountId: 'savings' }],
      stored: second.after,
      today: '2026-09-10',
      to: '2026-10-31',
    });
    expect(promisedRows(toSavings, '2026-09-30')).toEqual([['2026-09-05', rs(10000)]]);
    expect(second.plan.remove).toEqual(august16.after);
  });

  test('month start day 25 across the year end: the period freeze is 25 Dec to 24 Jan', () => {
    const c = bill('rent', '2026-11-28', rs(2000));
    const period = periodRange('this', '2027-01-10', 25);
    const occurrences = resolve({ commitments: [c], today: '2027-01-10', monthStartDay: 25, to: '2027-03-31' });
    const freeze = (anchor: string) =>
      freezeRows({
        commitment: c,
        occurrences,
        stored: [],
        next: { anchor, cadence: 'monthly', expected: rs(2500) },
        period,
        newId: () => `new-${(ids += 1)}` as OccurrenceId,
      }).insert;
    const later = freeze('2027-01-28');
    assertRows(later, []);
    expect(later.map((r) => [r.dueDate, r.expected])).toEqual([
      ['2026-11-28', rs(2000)],
      ['2026-12-28', rs(2500)],
    ]);
    // A new date on 24 Jan is still in this period, so December's unpaid date is dropped.
    expect(freeze('2027-01-24').map((r) => r.dueDate)).toEqual(['2026-11-28']);
  });

  test('a second amount edit in the same month moves this month’s open row to the new amount, in place', () => {
    const c = bill('rent', '2026-07-05', rs(2000));
    const first = edit(c, [], [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(2500) });
    const [july, aug] = first.after;
    const amended = { ...c, anchor: '2026-09-05', expected: rs(2500) };
    const second = edit(amended, first.after, [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(3000) });
    expect(promisedRows(second.resolved, AUGUST.end)).toEqual([
      ['2026-07-05', rs(2000)],
      ['2026-08-05', rs(3000)],
    ]);
    expect(second.plan).toEqual({ insert: [], update: [{ ...aug, expected: rs(3000) }], remove: [] });
    expect(second.after).toEqual([july, { ...aug, expected: rs(3000) }]);
  });

  test('an amount edit never changes a paid or skipped row of this month', () => {
    const c = bill('rent', '2026-09-05', rs(2000));
    const stored = [
      row('rent', '2026-08-02', 'skipped', rs(2000)),
      row('rent', '2026-08-05', 'matched', rs(2000), { transactionId: 'm' }),
    ];
    const next = { anchor: '2026-09-05', cadence: 'monthly', expected: rs(3000) } as const;
    expect(edit(c, stored, [pay('m', '2026-08-05', rs(2000))], next).plan).toEqual({ insert: [], update: [], remove: [] });
  });

  test('P5-10: an unpaid July keeps the old amount after an amount edit', () => {
    const c = bill('rent', '2026-07-05', rs(2000));
    const { rows, resolved } = edit(c, [], [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(2500) });
    expect(rows).toEqual([
      ['2026-07-05', 'upcoming', rs(2000), null],
      ['2026-08-05', 'upcoming', rs(2500), null],
    ]);
    expect(promisedRows(resolved, AUGUST.end)).toEqual([
      ['2026-07-05', rs(2000)],
      ['2026-08-05', rs(2500)],
    ]);
  });

  test('an early payment is frozen, so the next due falls after this period', () => {
    const c = bill('rent', '2026-08-20', rs(2000));
    const candidates = [pay('t', '2026-08-14', rs(2000))];
    const occurrences = resolve({ commitments: [c], candidates, today: TODAY, to: '2027-08-31' });
    expect(editDefaults(c, occurrences, [], TODAY, AUGUST)).toEqual({
      prefill: '2026-09-20',
      min: '2026-08-21',
      max: '2027-08-16',
      settledUntil: '2026-08-31',
    });
    const { rows, resolved } = edit(c, [], candidates, { anchor: '2026-09-20', cadence: 'monthly', expected: rs(2000) });
    expect(rows).toEqual([['2026-08-20', 'matched', rs(2000), 't']]);
    expect(promisedRows(resolved, AUGUST.end)).toEqual([]);
  });

  test('M2: a manual link and a skip are left as they are and nothing is inserted on their dates', () => {
    const c = bill('rent', '2026-07-05', rs(2000));
    const stored = [
      row('rent', '2026-07-05', 'skipped', rs(2000)),
      row('rent', '2026-08-05', 'matched', rs(2000), { transactionId: 'm', matchedAt: '2026-08-05T10:00:00+05:30' }),
    ];
    const { plan, after, resolved } = edit(c, stored, [pay('m', '2026-08-05', rs(2000))], {
      anchor: '2026-09-05',
      cadence: 'monthly',
      expected: rs(2500),
    });
    expect(plan).toEqual({ insert: [], update: [], remove: [] });
    expect(after).toEqual(stored);
    expect(resolved.filter((o) => o.dueDate < '2026-09-01').map((o) => [o.status, o.manual])).toEqual([
      ['skipped', false],
      ['matched', true],
    ]);
  });

  test('an unpaid stored upcoming row of an earlier schedule is never removed or rewritten by an edit', () => {
    const c = bill('rent', '2026-08-05', rs(2000));
    const stored = [row('rent', '2026-07-05', 'upcoming', rs(1500))];
    const { plan } = edit(c, stored, [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(2500) });
    expect(plan.remove).toEqual([]);
    expect(plan.update).toEqual([]);
    expect(plan.insert.map((r) => r.dueDate)).toEqual(['2026-08-05']);
  });

  // A July date of an earlier schedule, stored as open, then paid inside its window.
  const paidLate = bill('rent', '2026-09-05', rs(2000), { payeeId: 'landlord' });
  const openJuly = row('rent', '2026-07-05', 'upcoming', rs(2000));
  const julyPayment = [pay('j', '2026-07-07', rs(2000), { payeeId: 'landlord' })];

  test.each<[string, Partial<Commitment>]>([
    ['payee', { payeeId: 'new-landlord' }],
    ['category', { payeeId: null, categoryId: 'cat-other' }],
    ['amount', { expected: rs(5000) }],
  ])('a paid stored upcoming row is frozen in place, so a change of %s never promises that month again', (_, change) => {
    const occurrences = resolve({ commitments: [paidLate], stored: [openJuly], candidates: julyPayment, today: TODAY, to: '2027-08-31' });
    const plan = freezeRows({
      commitment: paidLate,
      occurrences,
      stored: [openJuly],
      next: { anchor: '2026-09-05', cadence: 'monthly', expected: change.expected ?? rs(2000) },
      period: AUGUST,
      newId: () => 'unused' as OccurrenceId,
    });
    assertRows(plan.update, julyPayment);
    const rows = (plan.update ?? []).length > 0 ? plan.update : [openJuly];
    const after = resolve({ commitments: [{ ...paidLate, ...change }], stored: rows, candidates: julyPayment, today: TODAY, to: '2027-08-31' });
    expect(at(after, 'rent', '2026-07-05')).toMatchObject({ status: 'matched', transactionId: 'j', manual: false });
    expect(promisedRows(after, AUGUST.end)).toEqual([]);
    // Same id and (bill, due date): changed in place, never removed and inserted again.
    expect(plan).toEqual({ insert: [], remove: [], update: [{ ...openJuly, status: 'matched', transactionId: 'j' }] });
  });

  test('the same edit on 16 Aug and on 26 Aug gives the same rows and the same promised amount', () => {
    const c = bill('rent', '2026-08-25', rs(2000));
    const next = { anchor: '2026-09-25', cadence: 'monthly', expected: rs(2500) } as const;
    const early = edit(c, [], [], next, '2026-08-16');
    const late = edit(c, [], [], next, '2026-08-26');
    expect(early.rows).toEqual([['2026-08-25', 'upcoming', rs(2500), null]]);
    expect(late.rows).toEqual(early.rows);
    expect(promisedRows(late.resolved, AUGUST.end)).toEqual(promisedRows(early.resolved, AUGUST.end));
    expect(promisedRows(late.resolved, AUGUST.end)).toEqual([['2026-08-25', rs(2500)]]);
  });

  test('a settled card move of an earlier month is not stored; this month’s is stored as open', () => {
    const c = moveBill('cc', '2026-07-05', rs(10000), 'card');
    const { rows } = edit(c, [], [], { anchor: '2026-09-05', cadence: 'monthly', expected: rs(12000) });
    expect(rows).toEqual([['2026-08-05', 'upcoming', rs(12000), null]]);
    const occurrences = resolve({ commitments: [c], today: TODAY, to: '2026-08-31' });
    expect(editDefaults(c, occurrences, [], TODAY, AUGUST)).toMatchObject({ prefill: '2026-09-05', min: TODAY, settledUntil: null });
  });
});

describe('freezeRows on turning a bill off (PL5-12, P5-9, M6)', () => {
  test('matched rows are stored, skips stay, open rows go and unpaid dates are dropped', () => {
    const c = bill('rent', '2026-05-20', rs(2000));
    const stored = [row('rent', '2026-05-20', 'upcoming', rs(1500)), row('rent', '2026-06-20', 'skipped', rs(2000))];
    const candidates = [pay('jul', '2026-07-20', rs(2000)), pay('aug', '2026-08-14', rs(2000))];
    const { plan, rows, resolved } = edit(c, stored, candidates, null);
    expect(rows).toEqual([
      ['2026-07-20', 'matched', rs(2000), 'jul'],
      ['2026-08-20', 'matched', rs(2000), 'aug'],
    ]);
    expect(plan.remove).toEqual([stored[0]]);
    expect(plan.update).toEqual([]);
    expect(seen(resolved).map(([, due, status]) => [due, status])).toEqual([
      ['2026-06-20', 'skipped'],
      ['2026-07-20', 'matched'],
      ['2026-08-20', 'matched'],
    ]);
  });
});

describe('freezeRows on turning off a bill with a paid stored upcoming row', () => {
  test('the row is frozen in place with its link and only the unpaid one is removed', () => {
    const c = bill('rent', '2026-09-05', rs(2000));
    const stored = [row('rent', '2026-06-05', 'upcoming', rs(1500)), row('rent', '2026-07-05', 'upcoming', rs(2000))];
    const { plan, after, resolved } = edit(c, stored, [pay('j', '2026-07-07', rs(2000))], null);
    expect(plan).toEqual({ insert: [], remove: [stored[0]], update: [{ ...stored[1], status: 'matched', transactionId: 'j' }] });
    expect(after).toEqual(plan.update);
    expect(seen(resolved)).toEqual([['rent', '2026-07-05', 'matched', 'j']]);
  });
});

describe('editDefaults (PL5-11, PL5-25)', () => {
  test('the prefill is the first unresolved date from today, and the range runs twelve months', () => {
    const c = bill('rent', '2026-07-25', rs(1000));
    const occ = resolve({ commitments: [c], today: TODAY, to: '2027-08-31' });
    expect(editDefaults(c, occ, [], TODAY, AUGUST)).toEqual({ prefill: '2026-08-25', min: TODAY, max: '2027-08-16', settledUntil: null });
  });

  test('min falls after the latest stored date, and other bills do not count', () => {
    const c = bill('rent', '2026-10-05', rs(1000));
    const stored = [row('rent', '2026-08-25', 'upcoming', rs(1000)), row('other', '2027-01-05', 'skipped', rs(1000))];
    const occ = resolve({ commitments: [c], stored, today: TODAY, to: '2027-08-31' });
    expect(editDefaults(c, occ, stored, TODAY, AUGUST)).toMatchObject({ prefill: '2026-10-05', min: '2026-08-26', settledUntil: null });
  });

  test('a skip this month settles the period', () => {
    const c = bill('rent', '2026-08-05', rs(1000));
    const stored = [row('rent', '2026-08-05', 'skipped', rs(1000))];
    const occ = resolve({ commitments: [c], stored, today: TODAY, to: '2027-08-31' });
    expect(editDefaults(c, occ, stored, TODAY, AUGUST)).toMatchObject({ prefill: '2026-09-05', settledUntil: '2026-08-31' });
  });

  test('a yearly bill paid early has a maximum no earlier than its prefill', () => {
    const c = bill('ins', '2026-08-20', rs(12000), { cadence: 'annual' });
    const occ = resolve({ commitments: [c], candidates: [pay('t', '2026-08-14', rs(12000))], today: TODAY, to: '2026-08-31' });
    expect(editDefaults(c, occ, [], TODAY, AUGUST)).toMatchObject({ prefill: '2027-08-20', max: '2027-08-20' });
  });
});

describe('linkCandidates (PL5-23)', () => {
  const rent = bill('rent', '2026-09-10', rs(1000), { payeeId: 'landlord' });
  const paid = (id: string, date: string) => pay(id, date, rs(1), { payeeId: 'landlord' });
  const ids = (xs: MatchCandidate[]) => xs.map((t) => t.id);

  test('31 days before the due date to today, newest first, without held ones, any amount', () => {
    const candidates = [
      paid('too-old', '2026-08-09'),
      paid('oldest', '2026-08-10'),
      paid('held', '2026-09-01'),
      paid('b', '2026-09-02'),
      paid('a', '2026-09-02'),
      paid('future', '2026-09-13'),
      pay('other-payee', '2026-09-02', rs(1000), { payeeId: 'x' }),
    ];
    const held = new Set<TransactionId>(['held']);
    expect(ids(linkCandidates(rent, '2026-09-10', candidates, held, '2026-09-12'))).toEqual(['a', 'b', 'oldest']);
  });

  test('at most 20, and a bill with no payee or a move bill takes its own kind', () => {
    const many = Array.from({ length: 25 }, (_, n) => paid(`t${String(n).padStart(2, '0')}`, '2026-09-01'));
    expect(ids(linkCandidates(rent, '2026-09-10', many, new Set(), '2026-09-12'))).toEqual(ids(many.slice(0, 20)));
    const byCategory = bill('maint', '2026-09-10', rs(1000));
    const rows = [pay('c', '2026-09-01', rs(1), { payeeId: 'x' }), pay('f', '2026-09-01', rs(1), { categoryId: 'cat-food' })];
    expect(ids(linkCandidates(byCategory, '2026-09-10', rows, new Set(), '2026-09-12'))).toEqual(['c']);
    const sip = moveBill('sip', '2026-09-10', rs(1000), 'savings');
    const moves = [moved('in', '2026-09-01', rs(1), 'savings'), moved('out', '2026-09-01', rs(1), 'bank', { fromAccountId: 'savings' })];
    expect(ids(linkCandidates(sip, '2026-09-10', moves, new Set(), '2026-09-12'))).toEqual(['in']);
  });
});
