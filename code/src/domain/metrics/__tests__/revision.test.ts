/** Revised periods (doc 04 §4, doc 15 §5 step 5, PL4-11). */
import type { Transaction } from '../../entities';
import { paise } from '../../money';
import { closedPeriodStarts, revisingDates } from '../revision';

const TODAY = '2026-08-16';

const row = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  kind: 'out',
  amount: paise(1000),
  date: '2026-06-10',
  time: '10:00',
  fromAccountId: 'a1',
  toAccountId: null,
  categoryId: 'c1',
  payeeId: null,
  note: null,
  essential: false,
  repeating: false,
  backOfId: null,
  commitmentId: null,
  groupId: null,
  outsideLabel: null,
  excludeFromTypical: false,
  createdAt: '2026-06-10T10:00:00+05:30',
  updatedAt: '2026-06-10T10:00:00+05:30',
  ...over,
});

const none = { inserted: [], updated: [], deleted: [] };
const edit = (over: Partial<Transaction>) => ({ ...none, updated: [{ before: row(), after: row(over) }] });

describe('closedPeriodStarts', () => {
  test('ignores the current period and later dates', () => {
    expect(closedPeriodStarts(['2026-08-01', TODAY, '2026-09-02'], TODAY, 1)).toEqual([]);
  });

  test('groups two dates of one closed month', () => {
    expect(closedPeriodStarts(['2026-06-02', '2026-06-30', '2026-07-01'], TODAY, 1)).toEqual(['2026-06-01', '2026-07-01']);
  });

  test('honours start day 25', () => {
    // Today is in the period 25 Jul to 24 Aug.
    expect(closedPeriodStarts(['2026-07-24', '2026-07-25'], TODAY, 25)).toEqual(['2026-06-25']);
  });
});

describe('revisingDates', () => {
  test('an insert and a delete give their dates', () => {
    expect(revisingDates({ ...none, inserted: [row()] })).toEqual(['2026-06-10']);
    expect(revisingDates({ ...none, deleted: [row()] })).toEqual(['2026-06-10']);
  });

  test('a note-only edit and a time-only edit give none', () => {
    expect(revisingDates(edit({ note: 'x', updatedAt: '2026-08-16T12:00:00+05:30' }))).toEqual([]);
    expect(revisingDates(edit({ time: '11:00' }))).toEqual([]);
  });

  test.each<[string, Partial<Transaction>]>([
    ['amount', { amount: paise(2000) }],
    ['kind', { kind: 'move' }],
    ['category', { categoryId: 'c2' }],
    ['essential', { essential: true }],
    ['source account', { fromAccountId: 'a2' }],
    ['destination account', { toAccountId: 'a2' }],
  ])('an edit of the %s gives its date', (_field, over) => {
    expect(revisingDates(edit(over))).toEqual(['2026-06-10']);
  });

  test('a date edit gives both dates', () => {
    expect(revisingDates(edit({ date: '2026-07-03' }))).toEqual(['2026-06-10', '2026-07-03']);
  });

  test('a start row never revises, inserted, edited or deleted', () => {
    const start = row({ kind: 'start' });
    expect(revisingDates({ inserted: [start], deleted: [start], updated: [{ before: start, after: { ...start, amount: paise(5) } }] })).toEqual([]);
  });
});
