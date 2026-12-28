/**
 * Card dues (Phase 5 Task 5; PL5-6, PL5-30, BD-76, P5-12, D-20, P1-12a, FX-06, BD-01). Every figure is a literal.
 */
import type { Account, AccountId, CommitmentId } from '../../entities';
import { paise, ZERO_MONEY, type Money } from '../../money';
import { periodRange } from '../../periods';
import type { Commitment, MatchCandidate, OccurrenceStatus, OccurrenceView } from '../../planning';
import { cardAmountDue, cardAmountDueFor, cardDues, cardOwedAt, cardsOwedNow, unpaidCardPaid } from '../cardDues';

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

  test('P1-12, BD-76: open card-paid bills after the previous due day, to this one, count', () => {
    const [due] = cardDues(
      input({
        owedNow: new Map([['card', rs(1000)]]),
        owedAt: () => rs(1000),
        commitments: [bill('net', 'card'), bill('other', 'card2')],
        occurrences: [
          occurrence('net', '2026-08-10', rs(9000), 'overdue'),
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
    expect(due).toMatchObject({ amountDue: rs(1321), counted: rs(1321) });
  });

  test('BD-76: an older date that is linked, skipped or of a turned-off bill (matched) adds nothing', () => {
    const [due] = cardDues(
      input({
        owedNow: new Map([['card', rs(1000)]]),
        owedAt: () => rs(1000),
        commitments: [bill('net', 'card')],
        occurrences: [occurrence('net', '2026-08-15', rs(500), 'matched'), occurrence('net', '2026-08-25', rs(500), 'skipped')],
      }),
    );
    expect(due).toMatchObject({ amountDue: rs(1000), counted: rs(1000) });
  });

  describe('BD-76: an unrecorded charge counts once, in the first card due on or after its date', () => {
    const run = (dueDate: string, payments: MatchCandidate[] = []) =>
      cardDues(
        input({
          owedAt: () => rs(1000),
          payments,
          commitments: [bill('net', 'card')],
          occurrences: [occurrence('net', dueDate, rs(5000), 'overdue')],
        }),
      )[0];

    test('after the previous due day and before the period start: in this due, once', () => {
      expect(run('2026-08-11')).toMatchObject({ amountDue: rs(6000), paid: null });
      expect(
        cardDues(
          input({
            owedNow: new Map([['card', rs(1000)]]),
            owedAt: () => rs(1000),
            commitments: [bill('net', 'card')],
            occurrences: [occurrence('net', '2026-08-15', rs(5000), 'overdue')],
          }),
        )[0].counted,
      ).toBe(rs(6000));
    });

    test('a payment that includes it pays the due, and nothing extra is counted', () => {
      expect(run('2026-08-15', [pay('t', '2026-09-10', rs(6000))])).toMatchObject({ paid: { transactionId: 't' }, counted: ZERO_MONEY });
    });

    test('on or before the previous due day: it was the earlier statement’s, and is not counted again', () => {
      expect(run('2026-08-10')).toMatchObject({ amountDue: rs(1000), counted: ZERO_MONEY });
    });

    // Netflix, Rs 649 by card on the 3rd, card due on the 15th, never recorded.
    test.each([
      ['2026-09-08', '2026-09-15'],
      ['2026-10-08', '2026-10-15'],
    ])('on %s: one month of the charge, and nothing once the statement is paid', (today, dueDate) => {
      const netflix = ['2026-07-03', '2026-08-03', '2026-09-03', '2026-10-03'].map((d) => occurrence('net', d, rs(649), 'overdue'));
      const due = (payments: MatchCandidate[]) =>
        cardDues(
          input({
            cards: [card('card', 15)],
            period: periodRange('this', today, 1),
            payments,
            commitments: [bill('net', 'card')],
            occurrences: netflix,
          }),
        )[0];
      expect(due([])).toMatchObject({ dueDate, amountDue: rs(649), counted: rs(649) });
      expect(due([pay('t', dueDate, rs(649))])).toMatchObject({ paid: { transactionId: 't' }, counted: ZERO_MONEY });
    });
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

  test('unpaidCardPaid sums only open dates after the first date, up to the second', () => {
    const views = [occurrence('a', '2026-09-01', rs(1)), occurrence('a', '2026-09-02', rs(2), 'dueNow'), occurrence('a', '2026-09-03', rs(4))];
    expect(unpaidCardPaid(views, '2026-08-31', '2026-09-02')).toBe(rs(3));
    expect(unpaidCardPaid(views, '2026-09-01', '2026-09-02')).toBe(rs(2));
  });
});

describe('what a card owed at the end of a date (PL5-29, the card test’s inputs)', () => {
  const later = [
    { date: '2026-08-18', amount: rs(1000), fromAccountId: 'bank', toAccountId: 'c' },
    { date: '2026-08-20', amount: rs(2000), fromAccountId: 'c', toAccountId: null },
  ];
  // The derived balance of an owed account is negative: the card owes Rs 5,000 now.
  const owedAt = cardOwedAt(['c'], new Map([['c', paise(-500000)]]), later);

  test('the rows dated after the date are taken back out of the live balance', () => {
    expect(owedAt('c', '2026-08-20')).toBe(rs(5000));
    expect(owedAt('c', '2026-08-19')).toBe(rs(3000));
    expect(owedAt('c', '2026-08-17')).toBe(rs(4000));
  });

  test('the amount due at D: owed at D − 1, early payments added back, unpaid card-paid bills to D', () => {
    const amount = cardAmountDueFor({
      cardId: 'c',
      dueDate: '2026-08-20',
      previousDue: '2026-07-20',
      owedAt,
      payments: [
        { id: 'p' as never, kind: 'move', date: '2026-08-18', amount: rs(1000), payeeId: null, categoryId: null, fromAccountId: 'bank', toAccountId: 'c' },
      ],
      cardPaid: [
        occurrence('net', '2026-07-20', rs(9000)),
        occurrence('net', '2026-07-25', rs(50)),
        occurrence('net', '2026-08-05', rs(500)),
        occurrence('gym', '2026-08-25', rs(700)),
      ],
    });
    expect(amount).toBe(rs(4550));
  });
});

describe('cardsOwedNow', () => {
  test('turns live balances into what is owed, and says whether any card owes', () => {
    const balances = new Map([
      ['a', paise(-500000)],
      ['b', paise(20000)],
    ]);
    expect(cardsOwedNow(['a', 'b', 'c'], balances)).toEqual({
      owed: new Map([
        ['a', rs(5000)],
        ['b', rs(-200)],
        ['c', 0],
      ]),
      anyOwing: true,
    });
    expect(cardsOwedNow(['b', 'c'], balances).anyOwing).toBe(false);
    expect(cardsOwedNow([], balances)).toEqual({ owed: new Map(), anyOwing: false });
  });
});
