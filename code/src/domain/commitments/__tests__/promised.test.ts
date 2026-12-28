/**
 * Promised and Left to spend (Phase 5 Task 8; M-12, M-13, D-20, FX-07, FX-28; PL5-14, PL5-15, PL5-16, PL5-30, BD-76).
 * D-05 (private accounts count) holds by construction: no input here names an account of a bill.
 * The inputs are built by hand, and every amount is a literal in paise. The period is September 2026.
 */
import type { CommitmentId } from '../../entities';
import { paise, sumMoney } from '../../money';
import type { CardDue, Commitment, OccurrenceStatus, OccurrenceView, Promised } from '../../planning';
import { leftToSpend, promised, sheetLines, type SheetLines } from '../promised';

const rs = (rupees: number) => paise(rupees * 100);
const PERIOD_START = '2026-09-01';
const HORIZON = '2026-09-30';
const TODAY = '2026-09-16';

type Bill = Pick<Commitment, 'id' | 'kind' | 'isActive' | 'accountId' | 'toAccountId'>;
const id = (name: string) => name as CommitmentId;
const out = (name: string, isActive = true, accountId = 'bank'): Bill => ({ id: id(name), kind: 'out', isActive, accountId, toAccountId: null });
const move = (name: string, isActive = true, toAccountId = 'outside'): Bill => ({ id: id(name), kind: 'move', isActive, accountId: 'bank', toAccountId });
const noDueDay = [{ id: 'hdfc', dueDay: null }];

function occ(
  name: string,
  dueDate: string,
  rupees: number,
  status: OccurrenceStatus = 'upcoming',
  extra: Partial<OccurrenceView> = {},
): OccurrenceView {
  const matched = status === 'matched';
  return {
    commitmentId: id(name),
    dueDate,
    expected: rs(rupees),
    status,
    transactionId: matched ? `tx-${name}-${dueDate}` : null,
    paidAmount: matched ? rs(rupees) : null,
    paidOn: matched ? dueDate : null,
    stored: false,
    manual: false,
    cardPaid: false,
    ...extra,
  };
}

function card(accountId: string, dueDate: string, counted: number, paidOn: string | null = null): CardDue {
  return {
    accountId,
    dueDate,
    amountDue: rs(counted),
    paid: paidOn === null ? null : { transactionId: `tx-${accountId}`, date: paidOn },
    counted: rs(counted),
  };
}

interface Case {
  commitments?: readonly Bill[];
  occurrences?: readonly OccurrenceView[];
  cardDues?: readonly CardDue[];
  cards?: readonly { id: string; dueDay: number | null }[];
  activeBills?: number;
  anyCardOwing?: boolean;
}

/** Every call also checks PL5-14: the total is exactly the sum of its items. */
function calc(c: Case): Promised {
  const commitments = c.commitments ?? [];
  const p = promised({
    commitments,
    occurrences: c.occurrences ?? [],
    cardDues: c.cardDues ?? [],
    cards: c.cards ?? [],
    today: TODAY,
    horizon: HORIZON,
    activeBills: c.activeBills ?? commitments.filter((b) => b.isActive).length,
    anyCardOwing: c.anyCardOwing ?? false,
  });
  expect(p.total).toBe(sumMoney(p.items.map((item) => item.amount)));
  return p;
}

describe('promised: which bill occurrences count', () => {
  test('T-107: a matched occurrence adds 0', () => {
    const p = calc({
      commitments: [out('rent'), out('phone')],
      occurrences: [occ('rent', '2026-09-02', 22_000, 'matched'), occ('phone', '2026-09-20', 649)],
    });
    expect(p.total).toBe(rs(649));
    expect(p.items).toEqual([
      { kind: 'bill', commitmentId: 'phone', dueDate: '2026-09-20', status: 'upcoming', amount: rs(649) },
    ]);
  });

  test('T-108, P5-7: an overdue July occurrence counts in September', () => {
    const p = calc({
      commitments: [out('rent')],
      occurrences: [occ('rent', '2026-07-02', 22_000, 'overdue'), occ('rent', '2026-09-02', 23_000, 'overdue')],
    });
    expect(p.total).toBe(rs(45_000));
    expect(p.items.map((item) => item.dueDate)).toEqual(['2026-07-02', '2026-09-02']);
  });

  test('a due-now occurrence counts', () => {
    const p = calc({ commitments: [out('rent')], occurrences: [occ('rent', '2026-09-02', 22_000, 'dueNow')] });
    expect(p.total).toBe(rs(22_000));
    expect(p.items).toEqual([
      { kind: 'bill', commitmentId: 'rent', dueDate: '2026-09-02', status: 'dueNow', amount: rs(22_000) },
    ]);
  });

  test('a skipped occurrence does not count', () => {
    const p = calc({ commitments: [out('rent')], occurrences: [occ('rent', '2026-07-02', 22_000, 'skipped')] });
    expect(p.total).toBe(rs(0));
    expect(p.items).toEqual([]);
  });

  test('the horizon is inclusive: an occurrence after it does not count', () => {
    const p = calc({
      commitments: [out('rent'), out('phone')],
      occurrences: [occ('phone', '2026-09-30', 649), occ('rent', '2026-10-01', 22_000)],
    });
    expect(p.total).toBe(rs(649));
  });
});

describe('promised: cards (D-20, P1-12, PL5-30)', () => {
  test('a card-paid bill appears only inside its card due, never as a bill item', () => {
    const p = calc({
      commitments: [out('netflix')],
      occurrences: [occ('netflix', '2026-09-03', 649, 'upcoming', { cardPaid: true })],
      cardDues: [card('hdfc', '2026-09-15', 4_649)],
    });
    expect(p.total).toBe(rs(4_649));
    expect(p.items).toEqual([{ kind: 'card', accountId: 'hdfc', dueDate: '2026-09-15', amount: rs(4_649) }]);
  });

  test('BD-76: a card with a due day holds its card-paid dates; an older one is never an item', () => {
    const p = calc({
      commitments: [out('netflix', true, 'hdfc')],
      occurrences: [occ('netflix', '2026-08-03', 649, 'overdue', { cardPaid: true })],
      cards: [{ id: 'hdfc', dueDay: 15 }],
    });
    expect(p.items).toEqual([]);
  });

  test('BD-76: a card with no due day has no due, so each open card-paid date up to today is its own item', () => {
    const p = calc({
      commitments: [out('netflix', true, 'hdfc')],
      occurrences: [
        occ('netflix', '2026-08-03', 649, 'overdue', { cardPaid: true }),
        occ('netflix', '2026-09-03', 649, 'overdue', { cardPaid: true }),
        occ('netflix', TODAY, 100, 'upcoming', { cardPaid: true }),
        occ('netflix', '2026-09-17', 649, 'upcoming', { cardPaid: true }),
      ],
      cards: noDueDay,
    });
    expect(p.items.map((i) => [i.kind, i.dueDate, i.kind === 'card' ? null : i.status, i.amount])).toEqual([
      ['bill', '2026-08-03', 'overdue', rs(649)],
      ['bill', '2026-09-03', 'overdue', rs(649)],
      ['bill', TODAY, 'upcoming', rs(100)],
    ]);
  });

  test('BD-76: a card an active move bill pays holds its card-paid dates inside that bill', () => {
    const rows = [
      occ('netflix', '2026-08-03', 649, 'overdue', { cardPaid: true }),
      occ('card-bill', '2026-09-20', 8_000),
    ];
    const run = (moveOn: boolean) =>
      calc({
        commitments: [out('netflix', true, 'hdfc'), move('card-bill', moveOn, 'hdfc')],
        occurrences: moveOn ? rows : rows.slice(0, 1),
        cards: noDueDay,
      }).total;
    expect(run(true)).toBe(rs(8_000));
    expect(run(false)).toBe(rs(649));
  });

  test('BD-76: a linked, skipped or turned-off (matched) card-paid date never counts', () => {
    const p = calc({
      commitments: [out('netflix', true, 'hdfc'), out('old', false, 'hdfc')],
      occurrences: [
        occ('netflix', '2026-07-03', 649, 'matched', { cardPaid: true }),
        occ('netflix', '2026-08-03', 649, 'skipped', { cardPaid: true }),
        occ('old', '2026-08-04', 900, 'matched', { cardPaid: true, transactionId: null }),
      ],
      cards: noDueDay,
    });
    expect(p.items).toEqual([]);
  });

  test('a card with a move bill has no card item and its move bill counts its expected amount', () => {
    const p = calc({
      commitments: [move('card-bill')],
      occurrences: [occ('card-bill', '2026-09-10', 10_000)],
      cardDues: [],
      anyCardOwing: true,
    });
    expect(p.total).toBe(rs(10_000));
    expect(p.items).toEqual([
      { kind: 'move', commitmentId: 'card-bill', dueDate: '2026-09-10', status: 'upcoming', amount: rs(10_000) },
    ]);
  });

  test('a move occurrence marked card-paid is not an item either', () => {
    const p = calc({
      commitments: [move('card-bill')],
      occurrences: [occ('card-bill', '2026-08-10', 10_000, 'overdue', { cardPaid: true })],
      anyCardOwing: true,
    });
    expect(p.total).toBe(rs(0));
    expect(p.items).toEqual([]);
  });

  test('a card with nothing counted is not an item', () => {
    const p = calc({ cardDues: [card('hdfc', '2026-09-15', 0, '2026-09-12'), card('axis', '2026-09-20', 0)] });
    expect(p.total).toBe(rs(0));
    expect(p.items).toEqual([]);
  });
});

describe('promised: known (PL5-16)', () => {
  test('no active bill and no card owing: not known', () => {
    expect(calc({}).known).toBe(false);
  });

  test('every bill paid: known, and nothing promised', () => {
    const p = calc({ commitments: [out('rent')], occurrences: [occ('rent', '2026-09-02', 22_000, 'matched')] });
    expect(p).toEqual({ total: rs(0), items: [], known: true });
  });

  test('a card owing is enough to be known', () => {
    expect(calc({ cardDues: [card('hdfc', '2026-09-15', 500)], anyCardOwing: true }).known).toBe(true);
  });
});

describe('leftToSpend (M-13)', () => {
  const owed = (rupees: number) =>
    calc({ commitments: [out('rent')], occurrences: [occ('rent', '2026-09-02', rupees)] });

  test('available less promised less buffer', () => {
    expect(leftToSpend(rs(50_000), owed(22_000), rs(2_000))).toEqual({
      available: rs(50_000),
      promised: rs(22_000),
      buffer: rs(2_000),
      left: rs(26_000),
    });
  });

  test('is signed and never floored', () => {
    expect(leftToSpend(rs(10_000), owed(14_000), rs(1_000))?.left).toBe(rs(-5_000));
  });

  test('FX-28: with no accounts it has no value, so the buffer never shows as a negative figure', () => {
    expect(leftToSpend(null, owed(14_000), rs(1_000))).toBeNull();
  });

  test('refuses a result outside the safe integers (INV-15)', () => {
    expect(() => leftToSpend(paise(-Number.MAX_SAFE_INTEGER), owed(1), rs(0))).toThrow('INV-15');
  });
});

describe('sheetLines (FX-07, PL5-14, PL5-15)', () => {
  test('a settled move to a card (matched with no payment) has no line; a card with nothing owed keeps its own', () => {
    const commitments = [move('pay-hdfc')];
    const settled = occ('pay-hdfc', '2026-09-10', 5_000, 'matched', { transactionId: null, paidAmount: null, paidOn: null });
    const dues = [card('axis', '2026-09-18', 0)];
    const p = calc({ commitments, occurrences: [settled], cardDues: dues });
    const s = sheetLines(p, [settled], dues, HORIZON, { commitments, periodStart: PERIOD_START });
    expect(s.moves).toEqual([]);
    expect(s.cards).toEqual([{ accountId: 'axis', dueDate: '2026-09-18', amount: rs(0), paidOn: null }]);
  });

  const commitments = [out('rent'), out('phone'), out('netflix'), move('sip'), move('ppf'), move('gold'), move('old', false)];
  const occurrences = [
    occ('gold', '2026-07-07', 1_000, 'overdue'),
    occ('sip', '2026-08-05', 5_000, 'matched'),
    occ('rent', '2026-08-02', 22_000, 'overdue'),
    occ('netflix', '2026-09-03', 649, 'upcoming', { cardPaid: true }),
    occ('old', '2026-09-04', 900, 'matched'),
    occ('sip', '2026-09-05', 5_000, 'matched', { paidOn: '2026-09-04' }),
    occ('gold', '2026-09-07', 1_000, 'skipped'),
    occ('ppf', '2026-09-10', 3_000),
    occ('phone', '2026-09-20', 649),
    occ('ppf', '2026-10-10', 3_000),
  ];
  const cardDues = [
    card('hdfc', '2026-09-15', 4_649),
    card('axis', '2026-09-18', 0, '2026-09-16'),
    card('sbi', '2026-09-25', 0),
  ];
  const lines = (p: Promised) =>
    sheetLines(p, occurrences, cardDues, HORIZON, { commitments, periodStart: PERIOD_START });
  const sumLines = (s: SheetLines) =>
    sumMoney([s.bills.amount, ...[...s.noDueDay, ...s.moves, ...s.cards].map((l) => l.amount)]);

  test('the lines sum to Promised exactly', () => {
    const p = calc({ commitments, occurrences, cardDues });
    expect(p.total).toBe(rs(31_298));
    expect(sumLines(lines(p))).toBe(rs(31_298));
  });

  test('"Bills still to come" counts exactly the plain items inside its amount', () => {
    const p = calc({ commitments, occurrences, cardDues });
    expect(p.items.filter((item) => item.kind === 'bill')).toHaveLength(2);
    expect(lines(p).bills).toEqual({ amount: rs(22_649), count: 2 });
  });

  test('each move bill has a line in due order, a paid one of this period with 0', () => {
    const p = calc({ commitments, occurrences, cardDues });
    expect(lines(p).moves).toEqual([
      { commitmentId: 'gold', dueDate: '2026-07-07', amount: rs(1_000), paidOn: null },
      { commitmentId: 'sip', dueDate: '2026-09-05', amount: rs(0), paidOn: '2026-09-04' },
      { commitmentId: 'ppf', dueDate: '2026-09-10', amount: rs(3_000), paidOn: null },
    ]);
  });

  test('each card due has a line, a paid one and one with nothing owed with 0', () => {
    const p = calc({ commitments, occurrences, cardDues });
    expect(lines(p).cards).toEqual([
      { accountId: 'hdfc', dueDate: '2026-09-15', amount: rs(4_649), paidOn: null },
      { accountId: 'axis', dueDate: '2026-09-18', amount: rs(0), paidOn: '2026-09-16' },
      { accountId: 'sbi', dueDate: '2026-09-25', amount: rs(0), paidOn: null },
    ]);
  });

  test('a paid move line is for a due date from the period start to the horizon, both ends included', () => {
    const paid = [
      occ('sip', PERIOD_START, 5_000, 'matched'),
      occ('ppf', HORIZON, 3_000, 'matched'),
      occ('gold', '2026-10-07', 1_000, 'matched', { paidOn: '2026-09-28' }),
    ];
    const s = sheetLines(calc({ commitments, occurrences: paid }), paid, [], HORIZON, {
      commitments,
      periodStart: PERIOD_START,
    });
    expect(s.moves).toEqual([
      { commitmentId: 'sip', dueDate: PERIOD_START, amount: rs(0), paidOn: PERIOD_START },
      { commitmentId: 'ppf', dueDate: HORIZON, amount: rs(0), paidOn: HORIZON },
    ]);
  });

  test('BD-76: a card-paid item of a card with no due day has a line of its own, outside the "bills" line', () => {
    const bills = [out('rent'), out('netflix', true, 'hdfc')];
    const rows = [
      occ('netflix', '2026-08-03', 649, 'overdue', { cardPaid: true }),
      occ('rent', '2026-09-02', 22_000, 'overdue'),
    ];
    const p = calc({ commitments: bills, occurrences: rows, cards: noDueDay });
    const s = sheetLines(p, rows, [], HORIZON, { commitments: bills, periodStart: PERIOD_START });
    expect(s.noDueDay).toEqual([{ commitmentId: 'netflix', dueDate: '2026-08-03', amount: rs(649) }]);
    expect(s.bills).toEqual({ amount: rs(22_000), count: 1 });
    expect(p.total).toBe(rs(22_649));
  });

  test('with nothing entered it holds the empty bills line only', () => {
    const none = sheetLines(calc({}), [], [], HORIZON, { commitments: [], periodStart: PERIOD_START });
    expect(none).toEqual({ bills: { amount: rs(0), count: 0 }, noDueDay: [], moves: [], cards: [] });
  });
});
