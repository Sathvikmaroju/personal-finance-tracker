/**
 * Card dues (Phase 5 Task 5; PL5-6, PL5-30, P5-12, D-20, P1-12a, FX-06, BD-01). Every figure is a literal.
 */
import type { Account, AccountId, CommitmentId } from '../../entities';
import { paise, ZERO_MONEY, type Money } from '../../money';
import { periodRange } from '../../periods';
import type { Commitment, MatchCandidate, OccurrenceStatus, OccurrenceView } from '../../planning';
import { cardAmountDue, cardDues, unpaidCardPaid } from '../cardDues';

const cid = (s: string) => s as CommitmentId;
const rs = (rupees: number): Money => paise(rupees * 100);
const AT = '2026-01-01T12:00:00+05:30';

function card(id: AccountId, dueDay: number | null, patch: Partial<Account> = {}): Account {
  return {
    id,
    name: id,
    icon: 'card',
    class: 'owed',
    subtype: 'card',
    countsAsAvailable: false,
    dueDay,
    isSystem: false,
    isArchived: false,
    isPrivate: false,
    sortOrder: 0,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}

const bill = (id: string, accountId: AccountId): Commitment => ({
  id: cid(id),
  name: id,
  kind: 'out',
  payeeId: null,
  categoryId: 'cat-net',
  accountId,
  toAccountId: null,
  expected: rs(500),
  cadence: 'monthly',
  anchor: '2026-01-05',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
});

const occurrence = (id: string, dueDate: string, expected: Money, status: OccurrenceStatus = 'upcoming'): OccurrenceView => ({
  commitmentId: cid(id),
  dueDate,
  expected,
  status,
  transactionId: null,
  paidAmount: null,
  paidOn: null,
  stored: false,
  manual: false,
  cardPaid: true,
});

const pay = (id: string, date: string, amount: Money, to: AccountId = 'card', from: AccountId = 'bank'): MatchCandidate => ({
  id,
  kind: 'move',
  date,
  amount,
  payeeId: null,
  categoryId: null,
  fromAccountId: from,
  toAccountId: to,
});

type Input = Parameters<typeof cardDues>[0];

/** `owed` maps a date to what the card owes at its end; `asked` records the dates read. */
function input(patch: Partial<Input> = {}): Input {
  return {
    cards: [card('card', 10)],
    moveBillTargets: new Set(),
    owedNow: new Map(),
    owedAt: () => ZERO_MONEY,
    payments: [],
    occurrences: [],
    commitments: [],
    period: periodRange('this', '2026-09-08', 1),
    ...patch,
  };
}

describe('cardAmountDue (P5-12)', () => {
  test('owed at D − 1, plus the window payments added back, plus unpaid card-paid', () => {
    expect(cardAmountDue(rs(1000), rs(200), rs(30))).toBe(rs(1230));
    expect(cardAmountDue(paise(-50_000), ZERO_MONEY, rs(800))).toBe(rs(300));
  });
});

describe('cardDues', () => {
  test('paid in full before the due day: the early payment is added back, so it matches', () => {
    const asked: string[] = [];
    const [due] = cardDues(
      input({
        owedAt: (_, date) => {
          asked.push(date);
          return date >= '2026-09-07' ? ZERO_MONEY : rs(20000);
        },
        payments: [pay('t', '2026-09-07', rs(20000))],
        owedNow: new Map([['card', ZERO_MONEY]]),
      }),
    );
    expect(due).toEqual({
      accountId: 'card',
      dueDate: '2026-09-10',
      amountDue: rs(20000),
      paid: { transactionId: 't', date: '2026-09-07' },
      counted: ZERO_MONEY,
    });
    expect(asked).toEqual(['2026-09-09']);
  });

  test('FX-06: a payment outside the band does not pay it; live owed and unpaid card-paid count', () => {
    const [due] = cardDues(
      input({
        owedAt: () => rs(20000),
        owedNow: new Map([['card', rs(15000)]]),
        payments: [pay('t', '2026-09-11', rs(5000))],
        commitments: [bill('net', 'card')],
        occurrences: [occurrence('net', '2026-09-05', rs(500), 'overdue')],
      }),
    );
    expect(due).toMatchObject({ amountDue: rs(20500), paid: null, counted: rs(15500) });
  });

  test('the band is 20 per cent, both ends included', () => {
    const paid = (amount: number) => cardDues(input({ owedAt: () => paise(250_000), payments: [pay('t', '2026-09-10', paise(amount))] }))[0].paid;
    // A payment on the due day is not added back.
    expect(paid(200_000)).not.toBeNull();
    expect(paid(300_000)).not.toBeNull();
    expect(paid(199_800)).toBeNull();
    expect(paid(300_200)).toBeNull();
  });

  test('the window is D − 5 to D + 7, across the period border; only a move into the card counts', () => {
    const run = (p: MatchCandidate, owedBefore: Money = rs(1000)) =>
      cardDues(input({ cards: [card('card', 3)], owedAt: () => owedBefore, payments: [p] }))[0];
    // Day 29 of August pays the due on 3 September; it is inside D − 5 to D − 1, so it is added back.
    expect(run(pay('t', '2026-08-29', rs(1000)), ZERO_MONEY).paid).toEqual({ transactionId: 't', date: '2026-08-29' });
    expect(run(pay('t', '2026-08-28', rs(1000))).paid).toBeNull();
    expect(run(pay('t', '2026-09-10', rs(1000))).paid).not.toBeNull();
    expect(run(pay('t', '2026-09-11', rs(1000))).paid).toBeNull();
    expect(run(pay('t', '2026-09-03', rs(1000), 'savings')).paid).toBeNull();
    expect(run(pay('t', '2026-09-03', rs(1000), 'bank', 'card')).paid).toBeNull();
  });

  test('two payments in the window: the one nearest the due day pays it', () => {
    const [due] = cardDues(
      input({ owedAt: () => rs(1000), payments: [pay('far', '2026-09-15', rs(1000)), pay('near', '2026-09-11', rs(1000))] }),
    );
    expect(due.paid?.transactionId).toBe('near');
  });

  test('a card with a move bill, with no due day, or archived has no due', () => {
    expect(cardDues(input({ moveBillTargets: new Set(['card']) }))).toEqual([]);
    expect(cardDues(input({ cards: [card('card', null), card('old', 5, { isArchived: true })] }))).toEqual([]);
  });

  test('BD-01: due day 31 in a 30-day period is day 30', () => {
    expect(cardDues(input({ cards: [card('card', 31)] }))[0].dueDate).toBe('2026-09-30');
  });

  test('month start day 25 across the year end: each due day falls inside 25 Dec to 24 Jan', () => {
    const period = periodRange('this', '2027-01-10', 25);
    const dueOn = (day: number) => cardDues(input({ cards: [card('card', day)], period }))[0].dueDate;
    expect([dueOn(25), dueOn(31), dueOn(1), dueOn(24)]).toEqual(['2026-12-25', '2026-12-31', '2027-01-01', '2027-01-24']);
  });

  test('P1-12, L1: card-paid bills from the period start to the due day count; later and earlier ones do not', () => {
    const [due] = cardDues(
      input({
        owedNow: new Map([['card', rs(1000)]]),
        owedAt: () => rs(1000),
        commitments: [bill('net', 'card'), bill('other', 'card2')],
        occurrences: [
          occurrence('net', '2026-08-31', rs(1), 'overdue'),
          occurrence('net', '2026-09-01', rs(20), 'overdue'),
          occurrence('net', '2026-09-10', rs(300)),
          occurrence('net', '2026-09-11', rs(4000)),
          occurrence('net', '2026-09-06', rs(50000), 'matched'),
          occurrence('net', '2026-09-07', rs(60000), 'skipped'),
          occurrence('other', '2026-09-05', rs(7)),
        ],
      }),
    );
    expect(due).toMatchObject({ amountDue: rs(1320), counted: rs(1320) });
  });

  test('a card in credit counts only the unpaid card-paid bills', () => {
    const [due] = cardDues(
      input({
        owedNow: new Map([['card', paise(-100_000)]]),
        commitments: [bill('net', 'card')],
        occurrences: [occurrence('net', '2026-09-05', rs(500))],
      }),
    );
    expect(due.counted).toBe(rs(500));
  });

  test('unpaidCardPaid sums only open dates inside the range', () => {
    const views = [occurrence('a', '2026-09-01', rs(1)), occurrence('a', '2026-09-02', rs(2), 'dueNow'), occurrence('a', '2026-09-03', rs(4))];
    expect(unpaidCardPaid(views, '2026-09-01', '2026-09-02')).toBe(rs(3));
  });
});
