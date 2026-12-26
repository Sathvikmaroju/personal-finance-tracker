import type { Category, Transaction } from '../../entities';
import { paise } from '../../money';
import { applyEdit, checkAmountAgainstBacks, checkDateAgainstBacks, duplicateToToday } from '../editRules';

const AT = '2026-08-16T12:00:00+05:30';
const LATER = '2026-08-17T09:00:00+05:30';

function row(patch: Partial<Transaction> = {}): Transaction {
  return {
    id: 't1', kind: 'out', amount: paise(34000), date: '2026-08-10', time: '09:30', fromAccountId: 'bank', toAccountId: null,
    categoryId: 'food', payeeId: 'p1', note: 'lunch', essential: true, repeating: true, backOfId: null,
    commitmentId: 'c1', groupId: 'g1', outsideLabel: null, excludeFromTypical: true, createdAt: AT, updatedAt: AT, ...patch,
  };
}
function cat(id: string, patch: Partial<Category> = {}): Category {
  return { id, name: id, icon: 'tag', kind: 'out', essentialDefault: false, repeatingDefault: false, isSystem: false, sortOrder: 0, createdAt: AT, updatedAt: AT, ...patch };
}
const back = (patch: Partial<Transaction> = {}) =>
  row({ id: 'b1', kind: 'back', amount: paise(10000), fromAccountId: null, toAccountId: 'cash', categoryId: null, essential: null, repeating: null, backOfId: 't1', commitmentId: null, groupId: null, ...patch });

function edited(t: Transaction, edit: Parameters<typeof applyEdit>[1], category?: Category) {
  const r = applyEdit(t, edit, { category, at: LATER });
  if (!r.ok) throw new Error(r.error.rule);
  return r.value;
}

describe('applyEdit', () => {
  it('T-77: Spent to Moved nulls category, essential and repeating and keeps links', () => {
    const t = edited(row(), { kind: 'move', toAccountId: 'cash' });
    expect(t).toMatchObject({ kind: 'move', categoryId: null, essential: null, repeating: null, fromAccountId: 'bank', toAccountId: 'cash', groupId: 'g1' });
  });

  it('Moved to Spent takes the category defaults and clears the to side', () => {
    const m = row({ kind: 'move', categoryId: null, essential: null, repeating: null, toAccountId: 'cash' });
    const t = edited(m, { kind: 'out', categoryId: 'rent' }, cat('rent', { essentialDefault: true, repeatingDefault: true }));
    expect(t).toMatchObject({ kind: 'out', categoryId: 'rent', essential: true, repeating: true, toAccountId: null });
  });

  it('an amount edit patches: id, createdAt, links and excludeFromTypical survive', () => {
    const t = edited(row(), { amount: paise(50000) }, cat('food'));
    expect(t).toMatchObject({ id: 't1', createdAt: AT, updatedAt: LATER, amount: 50000, groupId: 'g1', commitmentId: 'c1', excludeFromTypical: true });
  });

  it('keeps the user choice for essential and the original repeating when the category is unchanged', () => {
    const t = edited(row({ essential: false, repeating: true }), { note: 'x' }, cat('food', { essentialDefault: true, repeatingDefault: false }));
    expect(t).toMatchObject({ essential: false, repeating: true });
  });

  it('takes the new category repeating default when the category changes', () => {
    const t = edited(row({ repeating: true }), { categoryId: 'fun' }, cat('fun', { repeatingDefault: false }));
    expect(t.repeating).toBe(false);
  });

  it('a back edit keeps its kind and account side and rejects a kind change', () => {
    const t = edited(back(), { amount: paise(9000), note: 'n' });
    expect(t).toMatchObject({ kind: 'back', toAccountId: 'cash', fromAccountId: null, categoryId: null, backOfId: 't1', amount: 9000 });
    expect(applyEdit(back(), { kind: 'out' }, { at: LATER }).ok).toBe(false);
  });

  it('BD-54: a back edit that names another account is refused; naming its own account passes', () => {
    expect(applyEdit(back(), { toAccountId: 'bank' }, { at: LATER })).toMatchObject({ ok: false, error: { rule: 'shape' } });
    expect(edited(back(), { toAccountId: 'cash' })).toMatchObject({ toAccountId: 'cash', fromAccountId: null });
  });

  const correction = (patch: Partial<Transaction> = {}) =>
    row({ kind: 'correction', fromAccountId: null, toAccountId: 'bank', categoryId: 'not_recorded', essential: null, repeating: null, backOfId: null, ...patch });

  it('MT-3: a correction takes amount, date, time and note edits and keeps its account and category', () => {
    const t = edited(correction(), { amount: paise(5), date: '2026-08-11', time: null, note: 'n' });
    expect(t).toMatchObject({ kind: 'correction', amount: 5, date: '2026-08-11', time: null, note: 'n', toAccountId: 'bank', fromAccountId: null, categoryId: 'not_recorded' });
  });

  it('MT-3: a correction edit that changes its kind is refused', () => {
    expect(applyEdit(correction(), { kind: 'out' }, { at: LATER })).toMatchObject({ ok: false, error: { rule: 'shape' } });
  });

  it('MT-3: a correction edit may name the account it already has', () => {
    expect(edited(correction(), { fromAccountId: null, toAccountId: 'bank' })).toMatchObject({ toAccountId: 'bank', fromAccountId: null });
  });

  it.each<[string, Transaction, Parameters<typeof applyEdit>[1]]>([
    ['another to account', correction(), { toAccountId: 'cash' }],
    ['another from account', correction({ fromAccountId: 'bank', toAccountId: null }), { fromAccountId: 'cash' }],
    ['an account on the empty side', correction(), { fromAccountId: 'cash' }],
    ['no account on its own side', correction(), { toAccountId: null }],
  ])('MT-3: a correction edit that names %s is rejected (shape)', (_name, c, edit) => {
    expect(applyEdit(c, edit, { at: LATER })).toMatchObject({ ok: false, error: { type: 'ValidationError', field: 'kind', rule: 'shape' } });
  });

  it('out to in needs a category and a to account', () => {
    const noCat = applyEdit(row(), { kind: 'in', toAccountId: 'bank', categoryId: null }, { at: LATER });
    expect(noCat).toMatchObject({ ok: false, error: { rule: 'category_required' } });
    const noTo = applyEdit(row(), { kind: 'in', categoryId: 'salary' }, { category: cat('salary', { kind: 'in' }), at: LATER });
    expect(noTo).toMatchObject({ ok: false, error: { rule: 'account_required' } });
  });

  it('out to move needs both sides', () => {
    expect(applyEdit(row(), { kind: 'move' }, { at: LATER })).toMatchObject({ ok: false, error: { rule: 'account_required' } });
    expect(applyEdit(row(), { kind: 'move', fromAccountId: null, toAccountId: 'cash' }, { at: LATER })).toMatchObject({ ok: false, error: { rule: 'account_required' } });
  });

  it('a Spent row needs its from account', () => {
    expect(applyEdit(row(), { fromAccountId: null }, { category: cat('food'), at: LATER })).toMatchObject({ ok: false, error: { rule: 'account_required' } });
  });

  it('a parent with backs cannot change kind (back_parent_not_out); an amount edit is fine', () => {
    const backs = [back()];
    expect(applyEdit(row(), { kind: 'move', toAccountId: 'cash' }, { backs, at: LATER })).toMatchObject({ ok: false, error: { rule: 'back_parent_not_out' } });
    expect(applyEdit(row(), { amount: paise(40000) }, { category: cat('food'), backs, at: LATER }).ok).toBe(true);
  });

  it('a start row is not edited here', () => {
    const s = row({ kind: 'start', fromAccountId: 'starting_balance', toAccountId: 'bank', categoryId: null });
    expect(applyEdit(s, { amount: paise(1) }, { at: LATER })).toMatchObject({ ok: false, error: { rule: 'shape' } });
  });
});

describe('checkAmountAgainstBacks (C-33)', () => {
  const backs = [back({ amount: paise(10000) }), back({ id: 'b2', amount: paise(5000) })];
  it('passes at the boundary and fails one paisa below', () => {
    expect(checkAmountAgainstBacks(paise(15000), backs)).toBeNull();
    expect(checkAmountAgainstBacks(paise(14999), backs)).toMatchObject({ type: 'ValidationError', field: 'amount', rule: 'below_refunded' });
  });
  it('passes with no backs', () => {
    expect(checkAmountAgainstBacks(paise(1), [])).toBeNull();
  });
});

describe('checkDateAgainstBacks (BD-03)', () => {
  const backs = [back({ date: '2026-08-14' }), back({ id: 'b2', date: '2026-08-12' })];
  it('passes before and on the earliest back date', () => {
    expect(checkDateAgainstBacks('2026-08-11', backs)).toBeNull();
    expect(checkDateAgainstBacks('2026-08-12', backs)).toBeNull();
  });
  it('fails one day after the earliest back date', () => {
    expect(checkDateAgainstBacks('2026-08-13', backs)).toMatchObject({ type: 'ValidationError', field: 'date', rule: 'parent_after_back' });
  });
  it('passes with no backs', () => {
    expect(checkDateAgainstBacks('2026-08-16', [])).toBeNull();
  });
});

describe('duplicateToToday (FX-09)', () => {
  const ctx = { id: 'new1', today: '2026-08-20', nowTime: '18:05', at: LATER };
  it('copies with today and now, strips links, keeps the rest', () => {
    expect(duplicateToToday(row(), ctx)).toMatchObject({
      ok: true,
      value: { id: 'new1', date: '2026-08-20', time: '18:05', backOfId: null, groupId: null, commitmentId: null, amount: 34000, categoryId: 'food', createdAt: LATER, updatedAt: LATER },
    });
  });
  it.each(['back', 'correction', 'start'] as const)('refuses a %s', (kind) => {
    expect(duplicateToToday(row({ kind }), ctx)).toMatchObject({ ok: false, error: { type: 'ConstraintViolation', rule: 'duplicate_not_allowed' } });
  });
});
