/** Phase 7 Task 13: the figures a migration must not change (doc 27 §3 step 2, §4). Every expected value is a literal. */
import type { Account, Transaction, TransactionKind } from '../../entities';
import { paise } from '../../money';
import { fingerprint, sameFingerprint, type Fingerprint } from '../fingerprint';

const AT = '2026-08-16T12:00:00+05:30';

const account = (id: string, cls: Account['class']): Account => ({
  id,
  name: id,
  icon: 'wallet',
  class: cls,
  subtype: cls === 'asset' ? 'bank' : cls === 'owed' ? 'card' : 'system',
  countsAsAvailable: cls === 'asset',
  dueDay: null,
  isSystem: cls === 'system',
  isArchived: false,
  isPrivate: false,
  sortOrder: 0,
  createdAt: AT,
  updatedAt: AT,
});

let next = 0;
const row = (kind: TransactionKind, amount: number, date: string, from: string | null, to: string | null): Transaction => ({
  id: `t${(next += 1)}`,
  kind,
  amount: paise(amount),
  date,
  time: null,
  fromAccountId: from,
  toAccountId: to,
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
});

const ACCOUNTS = [account('bank', 'asset'), account('card', 'owed'), account('idle', 'asset'), account('starting_balance', 'system')];

const ROWS = [
  row('start', 100000, '2026-07-01', 'starting_balance', 'bank'),
  row('in', 5000, '2026-07-31', null, 'bank'),
  row('out', 3000, '2026-07-02', 'bank', null),
  row('back', 1000, '2026-07-03', null, 'bank'),
  row('out', 700, '2026-08-01', 'card', null),
  row('move', 500, '2026-08-02', 'bank', 'card'),
  row('correction', 40, '2026-08-03', 'bank', null),
  row('correction', 60, '2026-08-04', null, 'bank'),
  row('correction', 80, '2026-08-05', null, 'card'),
];

const EXPECTED: Fingerprint = {
  balances: { bank: 102520, card: -120, idle: 0, starting_balance: -100000 } as unknown as Fingerprint['balances'],
  txCount: 9,
  monthly: { '2026-07': 2000, '2026-08': 740 } as unknown as Fingerprint['monthly'],
  received: { '2026-07': 5000, '2026-08': 60 } as unknown as Fingerprint['received'],
};

test('balances of every account, the row count, and spent and received by calendar month', () => {
  expect(fingerprint(ACCOUNTS, ROWS)).toEqual(EXPECTED);
});

describe('sameFingerprint', () => {
  const base = () => fingerprint(ACCOUNTS, ROWS);
  const changed = (over: Partial<Record<keyof Fingerprint, unknown>>) => ({ ...base(), ...over }) as Fingerprint;

  test('equal figures are the same, whatever the key order', () => {
    const reversed = fingerprint([...ACCOUNTS].reverse(), [...ROWS].reverse());
    expect(sameFingerprint(base(), reversed)).toBe(true);
  });

  test.each([
    ['one paisa in one balance', { balances: { ...EXPECTED.balances, bank: 102521 } }],
    ['one paisa in one month of spending', { monthly: { '2026-07': 2001, '2026-08': 740 } }],
    ['one paisa in one month of income', { received: { '2026-07': 5000, '2026-08': 61 } }],
    ['a month gone', { monthly: { '2026-07': 2000 } }],
    ['a month added', { received: { ...EXPECTED.received, '2026-09': 0 } }],
    ['an account gone', { balances: { bank: 102520, card: -120, starting_balance: -100000 } }],
    ['one row fewer', { txCount: 8 }],
  ])('%s is a difference', (_label, over) => {
    expect(sameFingerprint(base(), changed(over))).toBe(false);
    expect(sameFingerprint(changed(over), base())).toBe(false);
  });
});
