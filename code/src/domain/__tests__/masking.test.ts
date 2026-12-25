import type { Account, Transaction } from '../entities';
import { isMaskedAmount, isMaskedBalance } from '../masking';
import { paise } from '../money';

const acc = (id: string, isPrivate: boolean): Account => ({
  id, name: id, icon: 'bank', class: 'asset', subtype: 'bank', countsAsAvailable: true, dueDay: null,
  isSystem: false, isArchived: false, isPrivate, sortOrder: 0, createdAt: 't', updatedAt: 't',
});
const tx = (kind: Transaction['kind'], from: string | null, to: string | null): Transaction => ({
  id: 'x', kind, amount: paise(100), date: '2026-08-01', time: null, fromAccountId: from, toAccountId: to,
  categoryId: null, payeeId: null, note: null, essential: null, repeating: null, backOfId: null, commitmentId: null,
  groupId: null, outsideLabel: null, excludeFromTypical: false, createdAt: 't', updatedAt: 't',
});
const byId = new Map([['priv', acc('priv', true)], ['pub', acc('pub', false)]]);

test('D-05c: an in into a private account is masked', () => {
  expect(isMaskedAmount(tx('in', null, 'priv'), byId, false)).toBe(true);
});
test('an in into a public account is visible, and masked under Hide all (D-05e)', () => {
  expect(isMaskedAmount(tx('in', null, 'pub'), byId, false)).toBe(false);
  expect(isMaskedAmount(tx('in', null, 'pub'), byId, true)).toBe(true);
});
test('an out from a private account is not masked', () => {
  expect(isMaskedAmount(tx('out', 'priv', null), byId, false)).toBe(false);
  expect(isMaskedAmount(tx('out', 'priv', null), byId, true)).toBe(false);
});
test('back, move, start and correction stay visible', () => {
  for (const k of ['back', 'move', 'start', 'correction'] as const) {
    expect(isMaskedAmount(tx(k, null, 'priv'), byId, true)).toBe(false);
  }
});
test('balances: masked for a private account or under Hide all', () => {
  expect(isMaskedBalance(acc('p', true), false)).toBe(true);
  expect(isMaskedBalance(acc('p', false), false)).toBe(false);
  expect(isMaskedBalance(acc('p', false), true)).toBe(true);
});
