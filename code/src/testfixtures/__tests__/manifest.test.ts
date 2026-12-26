/** @jest-environment node */
/// <reference types="node" />
import { paise } from '../../domain/money';
import { buildD02 } from '../d02';
import { buildD06 } from '../d06';
import { buildD08 } from '../d08';
import { buildD10 } from '../d10';
import { buildManifest, type GeneratedAccount, type GeneratedTransaction } from '../dataset';

jest.setTimeout(120000);

const accounts: GeneratedAccount[] = [
  { name: 'Bank', subtype: 'bank', opening: paise(10000000), dueDay: null, openedOn: '2026-07-01' },
  { name: 'Cash', subtype: 'cash', opening: paise(200000), dueDay: null, openedOn: '2026-07-01' },
  { name: 'Card', subtype: 'card', opening: paise(0), dueDay: 20, openedOn: '2026-07-01' },
];

function row(ref: string, kind: GeneratedTransaction['kind'], date: string, over: Partial<GeneratedTransaction>): GeneratedTransaction {
  return { ref, kind, date, amount: paise(0), from: null, to: null, category: null, backOfRef: null, ...over };
}

const out = (ref: string, date: string, from: string, amount: number, category: string) =>
  row(ref, 'out', date, { from, amount: paise(amount), category });

test('a hand-made spec of 8 rows gives the literal figures', () => {
  const m = buildManifest('D-08', accounts, [
    out('1', '2026-07-28', 'Bank', 100000, 'Shopping'),
    row('2', 'in', '2026-08-01', { to: 'Bank', amount: paise(1000000), category: 'Salary' }),
    out('3', '2026-08-02', 'Bank', 400000, 'Food & Groceries'),
    out('4', '2026-08-03', 'Bank', 200000, 'Home & Rent'),
    out('5', '2026-08-04', 'Cash', 150000, 'Eating Out'),
    out('6', '2026-08-05', 'Card', 100000, 'Transport'),
    row('7', 'back', '2026-08-06', { to: 'Bank', amount: paise(30000), backOfRef: '1' }), // July's Shopping purchase
    row('8', 'check', '2026-08-07', { from: 'Cash', reported: paise(20000) }), // 30000 not recorded
  ]);

  expect(m.keptByMonth).toEqual({ '2026-07': -100000, '2026-08': 150000 });
  expect(m.keptPctPartsByMonth).toEqual({
    '2026-07': { received: 0, kept: -100000 },
    '2026-08': { received: 1000000, kept: 150000 },
  });
  expect(m.spentByCategoryByMonth).toEqual({
    '2026-07': { Shopping: 100000 },
    '2026-08': { 'Eating Out': 150000, 'Food & Groceries': 400000, 'Home & Rent': 200000, Shopping: -30000, Transport: 100000 },
  });
  expect(m.mustPayByMonth).toEqual({ '2026-07': 0, '2026-08': 600000 });
  expect(m.flexibleByMonth).toEqual({ '2026-07': 100000, '2026-08': 220000 });
  expect(m.topThreeByMonth).toEqual({
    '2026-07': { topThree: 100000, denominator: 100000 },
    '2026-08': { topThree: 750000, denominator: 820000 },
  });
});

test('a month whose categories sum to 0 or less has no top-3', () => {
  const m = buildManifest('D-08', accounts, [
    out('1', '2026-07-28', 'Bank', 100000, 'Shopping'),
    row('2', 'back', '2026-08-06', { to: 'Bank', amount: paise(30000), backOfRef: '1' }),
  ]);
  expect(m.topThreeByMonth['2026-08']).toBeNull();
});

test.each([buildD02, buildD06, buildD08, buildD10])('the category and must-pay figures add up to Spent (%p)', (build) => {
  const { manifest: m } = build();
  const months = Object.keys(m.spentByMonth);
  expect(months.length).toBeGreaterThan(0);
  for (const month of months) {
    const notRecorded = m.notRecordedByMonth[month] ?? 0;
    const inCategories = Object.values(m.spentByCategoryByMonth[month]).reduce<number>((a, b) => a + b, 0);
    expect(inCategories + notRecorded).toBe(m.spentByMonth[month]);
    expect(m.mustPayByMonth[month] + m.flexibleByMonth[month] + notRecorded).toBe(m.spentByMonth[month]);
    expect(m.keptByMonth[month]).toBe((m.receivedByMonth[month] ?? 0) - m.spentByMonth[month]);
  }
});
