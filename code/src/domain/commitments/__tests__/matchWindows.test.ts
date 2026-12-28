/**
 * Bounded bill-state reads, domain part (Phase 5 Task 28b, T2; docs/build/tasks/P5-T28b-design.md): which dates are
 * open (`buildSlots`), how far off a payment may be (`toleranceBand`), which payments a read must bring
 * (`matchWindows`) and the resolve without the card test. The last test is the point of the step: resolving with only
 * the payments inside the windows, plus the held ones, gives what resolving with every payment gives.
 */
import { mulberry32 } from '../../../testfixtures/prng';
import type { Account, AccountId, CommitmentId, OccurrenceId } from '../../entities';
import { addDays } from '../../listing';
import { paise, ZERO_MONEY, type Money } from '../../money';
import type { Commitment, MatchCandidate, OccurrenceView, StoredOccurrence } from '../../planning';
import { cardAmountDueFor } from '../cardDues';
import {
  bestPayment,
  buildSlots,
  isOpen,
  matchWindows,
  resolveOccurrences,
  toleranceBand,
  type MatchWindows,
  type ResolveInput,
} from '../matching';
import { previousDueDate } from '../schedule';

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
    account('card2', card),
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

const moved = (id: string, date: string, amount: Money, to: AccountId) =>
  pay(id, date, amount, { kind: 'move', categoryId: null, toAccountId: to });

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
    to: '2026-10-31',
    ...patch,
  };
}

const slotsOf = (patch: Partial<ResolveInput> & Pick<ResolveInput, 'commitments'>) =>
  buildSlots(input(patch)).map(({ view }) => [view.commitmentId, view.dueDate, view.status, view.expected, isOpen(view)]);

describe('buildSlots', () => {
  test('a matched or skipped row closes its date; an upcoming row, off the schedule too, is open at its own amount', () => {
    const rent = bill('rent', '2026-08-05', rs(1000));
    const stored = [
      row('rent', '2026-07-20', 'upcoming', rs(700)), // an earlier schedule
      row('rent', '2026-08-05', 'matched', rs(900), { transactionId: 't' }),
      row('rent', '2026-09-05', 'skipped', rs(1000)),
      row('gone', '2026-09-05', 'upcoming', rs(1)), // no such bill
    ];
    expect(slotsOf({ commitments: [rent], stored })).toEqual([
      ['rent', '2026-07-20', 'overdue', rs(700), true],
      ['rent', '2026-08-05', 'matched', rs(900), false],
      ['rent', '2026-09-05', 'skipped', rs(1000), false],
      ['rent', '2026-10-05', 'upcoming', rs(1000), true],
    ]);
  });

  test('BD-01: an anchor on the 31st clamps to each month end and keeps its own day', () => {
    const c = bill('rent', '2026-01-31', rs(1000));
    expect(buildSlots(input({ commitments: [c], to: '2026-04-30' })).map((s) => s.view.dueDate)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  test('a turned-off bill derives nothing and its open row is not open (P5-9)', () => {
    const gym = bill('gym', '2026-07-05', rs(1000), { isActive: false });
    expect(slotsOf({ commitments: [gym] })).toEqual([]);
    expect(slotsOf({ commitments: [gym], stored: [row('gym', '2026-07-05', 'upcoming', rs(800))] })).toEqual([
      ['gym', '2026-07-05', 'matched', rs(800), false],
    ]);
  });

  test('sorted by due date then bill, and a row’s payment is filled in from the payments given', () => {
    const b = bill('b', '2026-10-01', rs(1000));
    const a = bill('a', '2026-10-01', rs(1000));
    const stored = [row('b', '2026-09-01', 'matched', rs(1000), { transactionId: 't' })];
    const slots = buildSlots(input({ commitments: [b, a], stored }), new Map([['t', pay('t', '2026-09-02', rs(950))]]));
    expect(slots.map((s) => [s.bill.id, s.view.dueDate, s.view.paidAmount, s.view.paidOn])).toEqual([
      ['b', '2026-09-01', rs(950), '2026-09-02'],
      ['a', '2026-10-01', null, null],
      ['b', '2026-10-01', null, null],
    ]);
  });
});

describe('toleranceBand (Q-4)', () => {
  test('floor of 20 per cent in whole paise', () => {
    for (const [target, band] of [
      [250_000, 50_000],
      [99_999, 19_999],
      [5, 1],
      [4, 0],
      [0, 0],
      [-1, -1], // a card in credit: nothing is inside a band below zero
    ] as const) {
      expect([target, toleranceBand(paise(target))]).toEqual([target, band]);
    }
  });

  test('bestPayment takes exactly the band, on both sides of an amount where the floor matters', () => {
    const window = { before: 7, after: 7 };
    for (const [amount, taken] of [
      [119_998, true],
      [119_999, false],
      [80_000, true],
      [79_999, false],
    ] as const) {
      // target 99,999: the band is 19,999 (20 per cent is 19,999.8).
      const found = bestPayment([pay('t', '2026-09-10', paise(amount))], '2026-09-10', paise(99_999), window, () => true);
      expect([amount, found !== undefined]).toEqual([amount, taken]);
    }
  });
});

describe('matchWindows', () => {
  const only = (w: MatchWindows) => w.bills.map((b) => [b.commitmentId, b.key, b.windows, b.band]);

  test('per bill: its key, one inclusive window per open date and the band; closed dates have no window', () => {
    const rent = bill('rent', '2026-09-05', rs(1000), { payeeId: 'landlord' });
    const net = bill('net', '2026-09-12', paise(99_999));
    const sip = moveBill('sip', '2026-10-15', rs(5000), 'savings', { payeeId: 'ignored' });
    const w = matchWindows(input({ commitments: [rent, net, sip], stored: [row('rent', '2026-09-05', 'skipped', rs(1000))] }));
    expect(only(w)).toEqual([
      [
        'net',
        { kind: 'category', categoryId: 'cat-home' },
        [
          { start: '2026-09-05', end: '2026-09-19' },
          { start: '2026-10-05', end: '2026-10-19' },
        ],
        { min: paise(80_000), max: paise(119_998) },
      ],
      ['rent', { kind: 'payee', payeeId: 'landlord' }, [{ start: '2026-09-28', end: '2026-10-12' }], { min: rs(800), max: rs(1200) }],
      ['sip', { kind: 'moveTo', toAccountId: 'savings' }, [{ start: '2026-10-08', end: '2026-10-22' }], { min: rs(4000), max: rs(6000) }],
    ]);
    expect(w.cardOwedFrom).toEqual(new Map());
  });

  test('the window edges are dates that still match', () => {
    const rent = bill('rent', '2026-09-10', rs(1000));
    const at = input({ commitments: [rent], to: '2026-09-30' });
    const [{ start, end }] = matchWindows(at).bills[0].windows;
    expect([start, end]).toEqual(['2026-09-03', '2026-09-17']);
    for (const date of [start, end]) {
      expect(resolveOccurrences({ ...at, candidates: [pay('t', date, rs(1000))] })[0].transactionId).toBe('t');
    }
  });

  test('a stored row with its own amount widens the band to cover it', () => {
    const rent = bill('rent', '2026-10-05', rs(3000));
    const w = matchWindows(input({ commitments: [rent], stored: [row('rent', '2026-09-05', 'upcoming', rs(2000))] }));
    expect(only(w)[0][2]).toEqual([
      { start: '2026-08-29', end: '2026-09-12' },
      { start: '2026-09-28', end: '2026-10-12' },
    ]);
    expect(w.bills[0].band).toEqual({ min: rs(1600), max: rs(3600) });
  });

  test('a turned-off bill and a bill with every date closed are left out', () => {
    const off = bill('gym', '2026-09-05', rs(1000), { isActive: false });
    const done = bill('tax', '2026-09-05', rs(1000), { cadence: 'annual' });
    const stored = [row('gym', '2026-09-05', 'upcoming', rs(1000)), row('tax', '2026-09-05', 'skipped', rs(1000))];
    expect(matchWindows(input({ commitments: [off, done], stored }))).toEqual({ bills: [], cardOwedFrom: new Map() });
  });

  test('a bill that names nothing to match by is refused', () => {
    for (const c of [bill('none', '2026-09-05', rs(1000), { categoryId: null }), moveBill('nowhere', '2026-09-05', rs(1000), 'x', { toAccountId: null })]) {
      expect(() => matchWindows(input({ commitments: [c] }))).toThrow('nothing to match by');
    }
  });

  const toCard = moveBill('cc', '2026-08-20', rs(10000), 'card');
  const toCard2 = moveBill('cc2', '2026-07-05', rs(500), 'card2');
  const paidAugust = [row('cc', '2026-08-20', 'matched', rs(10000), { transactionId: 't' })];

  test('a move to a card has no band, and each card gives the day before its earliest open date', () => {
    const w = matchWindows(input({ commitments: [toCard, toCard2], stored: paidAugust }));
    expect(w.bills.map((b) => [b.commitmentId, b.key, b.band, b.windows[0]])).toEqual([
      ['cc2', { kind: 'moveTo', toAccountId: 'card2' }, null, { start: '2026-06-28', end: '2026-07-12' }],
      ['cc', { kind: 'moveTo', toAccountId: 'card' }, null, { start: '2026-09-13', end: '2026-09-27' }],
    ]);
    expect(w.cardOwedFrom).toEqual(
      new Map([
        ['card2', '2026-07-04'],
        ['card', '2026-09-19'],
      ]),
    );
  });

  test('without the card test no move-to-card bill and no card date is asked for', () => {
    const rent = bill('rent', '2026-09-05', rs(1000));
    const w = matchWindows(input({ commitments: [toCard, toCard2, rent], withoutCardTest: true }));
    expect(w.bills.map((b) => b.commitmentId)).toEqual(['rent']);
    expect(w.cardOwedFrom).toEqual(new Map());
  });
});

describe('resolveOccurrences without the card test', () => {
  test('leaves out only the open move-to-card dates and never asks what a card owes', () => {
    const cc = moveBill('cc', '2026-07-20', rs(10000), 'card');
    const net = bill('net', '2026-09-12', rs(500), { accountId: 'card' });
    const at = input({
      commitments: [cc, net],
      stored: [
        row('cc', '2026-07-20', 'matched', rs(10000), { transactionId: 'held' }),
        row('cc', '2026-08-20', 'skipped', rs(10000)),
      ],
      candidates: [pay('held', '2026-07-20', rs(10000)), pay('n', '2026-09-12', rs(500)), moved('m', '2026-09-20', rs(10000), 'card')],
      cardAmountDueAt: () => {
        throw new Error('card test ran');
      },
    });
    const without = resolveOccurrences({ ...at, withoutCardTest: true });
    expect(without.map((o) => [o.commitmentId, o.dueDate, o.status, o.transactionId])).toEqual([
      ['cc', '2026-07-20', 'matched', 'held'],
      ['cc', '2026-08-20', 'skipped', null],
      ['net', '2026-09-12', 'matched', 'n'],
      ['net', '2026-10-12', 'upcoming', null],
    ]);
    expect(() => resolveOccurrences(at)).toThrow('card test ran');
  });
});

// --- The property: the windows bring every payment the result needs. ---

const CASES = 400;
const PAYEES = ['p1', 'p2'];
const CATEGORIES = ['cat-home', 'cat-food'];
const TARGETS: AccountId[] = ['savings', 'card', 'card2'];
const EPOCH = '2026-05-01';

function generate(seed: number) {
  const random = mulberry32(seed);
  const int = (n: number) => Math.floor(random() * n);
  const pick = <T>(xs: readonly T[]) => xs[int(xs.length)];
  const day = () => addDays(EPOCH, int(200));
  const amount = () => paise(pick([99_999, 100_000, 250_000, 250_001]) + int(3) * 7);

  const commitments: Commitment[] = Array.from({ length: 1 + int(5) }, (_, n) => {
    const patch = {
      isActive: random() > 0.15,
      cadence: pick(['monthly', 'monthly', 'quarterly', 'annual'] as const),
      createdAt: `${day()}T12:00:00+05:30`,
    };
    const id = `b${n}`;
    if (random() < 0.45) return moveBill(id, day(), amount(), pick(TARGETS), patch);
    return bill(id, day(), amount(), {
      ...patch,
      payeeId: random() < 0.4 ? pick(PAYEES) : null,
      categoryId: pick(CATEGORIES),
      accountId: pick(['bank', 'card', 'card2']),
    });
  });

  const base: ResolveInput = input({
    commitments,
    today: day(),
    monthStartDay: pick([1, 5, 25]),
    to: addDays(EPOCH, 120 + int(120)),
  });

  const owed = new Map(TARGETS.map((id) => [id, int(3) * 100_000]));

  // Payments are dense around the due dates, with amounts on and one paisa past both band edges. A move to a card aims
  // at what the card owed the day before, which is what the card test compares.
  const candidates: MatchCandidate[] = [];
  const near = (c: Commitment, due: string, expected: Money) => {
    const toCard = c.toAccountId === 'card' || c.toAccountId === 'card2';
    const target = toCard ? owedOn(owed, c.toAccountId as AccountId, addDays(due, -1)) : expected;
    const off = pick([0, 0, 1, toleranceBand(target), toleranceBand(target) + 1, 90_000]) * pick([1, -1]);
    const patch = {
      date: addDays(due, pick([-8, -7, -6, -5, -1, 0, 1, 5, 7, 8, int(41) - 20])),
      amount: paise(Math.max(1, target + off)),
    };
    const id = `t${candidates.length}`;
    candidates.push(
      c.kind === 'move'
        ? { ...moved(id, patch.date, patch.amount, c.toAccountId as AccountId) }
        : pay(id, patch.date, patch.amount, {
            payeeId: c.payeeId ?? (random() < 0.3 ? pick(PAYEES) : null),
            categoryId: c.categoryId,
          }),
    );
  };
  const stored: StoredOccurrence[] = [];
  for (const { bill: c, view } of buildSlots(base)) {
    for (let n = int(3); n > 0; n -= 1) near(c, view.dueDate, view.expected);
    const roll = random();
    if (roll < 0.08) stored.push(row(c.id, view.dueDate, 'skipped', view.expected));
    else if (roll < 0.16) {
      near(c, view.dueDate, view.expected);
      const transactionId = candidates[candidates.length - 1].id;
      stored.push(row(c.id, view.dueDate, 'matched', view.expected, { transactionId }));
    } else if (roll < 0.24) stored.push(row(c.id, view.dueDate, 'upcoming', amount()));
  }
  // Open rows of an earlier schedule, at amounts of their own.
  for (const c of commitments) {
    if (random() < 0.3) {
      const s = row(c.id, day(), 'upcoming', paise(amount() * pick([1, 2])));
      if (!stored.some((x) => x.commitmentId === s.commitmentId && x.dueDate === s.dueDate)) {
        stored.push(s);
        near(c, s.dueDate, s.expected);
      }
    }
  }
  // And payments that belong to no bill in particular.
  for (let n = int(25); n > 0; n -= 1) {
    const id = `t${candidates.length}`;
    candidates.push(
      random() < 0.5
        ? moved(id, day(), amount(), pick(TARGETS))
        : pay(id, day(), amount(), { payeeId: random() < 0.5 ? pick(PAYEES) : null, categoryId: pick(CATEGORIES) }),
    );
  }
  return { ...base, stored, candidates, owed };
}

/** A made-up card history: what a card owed at the end of a date. */
const owedOn = (owed: ReadonlyMap<AccountId, number>, id: AccountId, date: string) =>
  paise((owed.get(id) ?? 0) + Number(date.slice(8)) * 7);

/** The read the windows describe, as a filter: what the data layer's query must select. */
function inWindows(t: MatchCandidate, w: MatchWindows): boolean {
  return w.bills.some(({ key, windows, band }) => {
    const hasKey =
      key.kind === 'moveTo'
        ? t.kind === 'move' && t.toAccountId === key.toAccountId
        : t.kind === 'out' && (key.kind === 'payee' ? t.payeeId === key.payeeId : t.categoryId === key.categoryId);
    return (
      hasKey &&
      (band === null || (t.amount >= band.min && t.amount <= band.max)) &&
      windows.some((r) => t.date >= r.start && t.date <= r.end)
    );
  });
}

/** `resolveOccurrences` with the real card test over `candidates`; no date before the card's own bound is asked for. */
function resolveWith(i: ResolveInput, owed: ReadonlyMap<AccountId, number>, w: MatchWindows, candidates: MatchCandidate[]) {
  return resolveOccurrences({
    ...i,
    candidates,
    cardAmountDueAt: (cardId, dueDate, cardPaid) =>
      cardAmountDueFor({
        cardId,
        dueDate,
        previousDue: previousDueDate(dueDate),
        owedAt: (id, date) => {
          const from = w.cardOwedFrom.get(id);
          if (from === undefined || date < from) throw new Error(`card ${id} asked at ${date}, bound ${from}`);
          return owedOn(owed, id, date);
        },
        payments: candidates,
        cardPaid,
      }),
  });
}

describe('the windows bring every payment the result needs', () => {
  test(`${CASES} seeded cases: all payments and the windowed ones plus the held ones resolve the same`, () => {
    const seen = { excluded: 0, matched: 0, byCardTest: 0, open: 0, leftOut: 0 };
    for (let seed = 1; seed <= CASES; seed += 1) {
      const { owed, ...i } = generate(seed);
      const held = new Set(i.stored.map((s) => s.transactionId));
      for (const withoutCardTest of [false, true]) {
        const at = { ...i, withoutCardTest };
        const w = matchWindows(at);
        const read = i.candidates.filter((t) => held.has(t.id) || inWindows(t, w));
        const all: OccurrenceView[] = resolveWith(at, owed, w, [...i.candidates]);
        expect([seed, withoutCardTest, resolveWith(at, owed, w, read)]).toEqual([seed, withoutCardTest, all]);
        const toCards = new Set(
          i.commitments.filter((c) => c.toAccountId === 'card' || c.toAccountId === 'card2').map((c) => c.id),
        );
        if (withoutCardTest) {
          // The full result, less the move-to-card dates that no stored row or other bill had closed.
          const openToCard = new Set(
            buildSlots(at)
              .filter((s) => toCards.has(s.bill.id) && isOpen(s.view))
              .map((s) => `${s.bill.id}|${s.view.dueDate}`),
          );
          const full = resolveWith(i, owed, matchWindows(i), [...i.candidates]);
          expect([seed, all]).toEqual([seed, full.filter((o) => !openToCard.has(`${o.commitmentId}|${o.dueDate}`))]);
          seen.leftOut += full.length - all.length;
          continue;
        }
        seen.excluded += i.candidates.length - read.length;
        seen.matched += all.filter((o) => o.transactionId !== null && !o.stored).length;
        seen.open += all.filter(isOpen).length;
        seen.byCardTest += all.filter((o) => toCards.has(o.commitmentId) && o.transactionId !== null && !o.stored).length;
      }
    }
    // Not vacuous: the windows leave payments out, and payments still match, by the card test too.
    expect(seen.excluded).toBeGreaterThan(CASES);
    expect(seen.matched).toBeGreaterThan(CASES);
    expect(seen.byCardTest).toBeGreaterThan(50);
    expect(seen.open).toBeGreaterThan(CASES);
    expect(seen.leftOut).toBeGreaterThan(CASES);
  });
});
