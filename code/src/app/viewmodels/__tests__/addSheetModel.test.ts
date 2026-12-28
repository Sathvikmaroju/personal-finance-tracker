import type { TransactionDetail } from '../../../application/transactionQueryService';
import type { CommitmentId, Transaction } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import {
  CALC_BELOW_ZERO,
  CALC_DIVIDE_BY_ZERO,
  addEditingFromDetail,
  addSheetReducer,
  amount,
  amountChanged,
  amountHidden,
  chipChangeClears,
  initialAddState,
  isDirty,
  primaryAccountId,
  quickCategoryIds,
  saveBlock,
  toEditCommand,
  toRecordCommand,
  type AddDefaults,
  type AddEditing,
  type AddPreset,
  type AddState,
} from '../addSheetModel';

const defaults: AddDefaults = {
  today: '2026-12-25',
  nowTime: '09:07',
  assetAccountIds: ['cash', 'bank'],
  owedAccountIds: ['card'],
  lastUsedAccountId: { Spent: 'bank' },
};

function press(state: AddState, keys: string[]): AddState {
  return keys.reduce((s, k) => addSheetReducer(s, { type: 'key', key: k }), state);
}
const fresh = () => initialAddState({ defaults });

const editing: AddEditing = {
  id: 't1',
  expectedUpdatedAt: 'u1',
  chip: 'Spent',
  amount: paise(34000),
  fromId: 'cash',
  toId: null,
  categoryId: 'food',
  payeeName: 'Fresh Mart',
  note: null,
  date: '2026-12-20',
  time: '18:30',
  essential: null,
};

describe('keys and calculator', () => {
  it('keeps the typed dot (FX-30 a)', () => {
    expect(press(fresh(), ['3', '4', '.']).typed).toBe('34.');
  });
  it('evaluates 340 + 120 x 2 = to 580 rupees', () => {
    const s = press(fresh(), ['3', '4', '0', '+', '1', '2', '0', '×', '2', '=']);
    expect(s.expr).toBe('');
    expect(s.typed).toBe('580');
    expect(amount(s)).toBe(paise(58000));
  });
  it('shows the live amount while an expression is pending', () => {
    expect(amount(press(fresh(), ['3', '4', '0', '+', '1', '2', '0', '×', '2']))).toBe(paise(58000));
  });
  it('sets the BD-39 message on a divide by 0 and keeps the sum', () => {
    const s = press(fresh(), ['1', '0', '0', '÷', '0', '=']);
    expect(s.calcMessage).toBe(CALC_DIVIDE_BY_ZERO);
    expect(CALC_DIVIDE_BY_ZERO).toBe("Can't divide by 0. That step was skipped.");
    expect(amount(s)).toBe(paise(10000));
  });
  it('blocks a sum below zero and says why', () => {
    const s = press(fresh(), ['5', '−', '9', '=']);
    expect(s.calcMessage).toBe(CALC_BELOW_ZERO);
    expect(saveBlock(s)).toBe('calc_error');
  });
  it('clears the message on the next key', () => {
    expect(press(fresh(), ['1', '÷', '0', '=', '5']).calcMessage).toBe('');
  });
  it('allows two decimals and one dot', () => {
    expect(press(fresh(), ['1', '.', '2', '5', '9', '.']).typed).toBe('1.25');
  });
  it('replaces a leading zero', () => {
    expect(press(fresh(), ['0', '5']).typed).toBe('5');
  });
  it('replaces a trailing operator and supports delete and clear', () => {
    let s = press(fresh(), ['3', '+', '×']);
    expect(s.expr).toBe('3 × ');
    s = press(s, ['del']);
    expect(s.typed).toBe('3');
    expect(s.expr).toBe('');
    s = press(s, ['clear']);
    expect(s.typed).toBe('');
  });
  it('caps typed rupee digits at 9 for Spent and 12 for Moved', () => {
    const nine = press(fresh(), Array<string>(12).fill('7'));
    expect(nine.typed).toBe('777777777');
    const moved = press(addSheetReducer(fresh(), { type: 'chip', chip: 'Moved' }), Array<string>(15).fill('7'));
    expect(moved.typed).toBe('777777777777');
    expect(press(nine, ['.', '5']).typed).toBe('777777777.5');
  });
});

describe('BD-49, BD-50, chip change', () => {
  it('keeps an over-cap sum and says the box cannot hold it (BD-49)', () => {
    const s = press(fresh(), [...'99999999', '×', ...'99999999', '=']);
    expect(s.expr).toBe('99999999 × ');
    expect(s.typed).toBe('99999999');
    expect(s.calcMessage).toBe("That's more than the amount box can hold.");
    expect(amount(s)).toBe(paise(0));
    expect(saveBlock(s)).toBe('calc_error');
  });
  it('accepts decimals after 9 rupee digits (BD-50)', () => {
    expect(press(fresh(), [...'123456789', '.', '5', '0']).typed).toBe('123456789.50');
  });
  it('a chip change keeps a pending sum, as the prototype does', () => {
    const s = addSheetReducer(press(fresh(), ['3', '+', '4']), { type: 'chip', chip: 'Received' });
    expect(s.expr).toBe('3 + ');
    expect(amount(s)).toBe(paise(700));
  });
  it('a touched account survives a chip change; an untouched one re-defaults', () => {
    const d = { ...defaults, lastUsedAccountId: { Spent: 'bank', Received: 'bank' } };
    const touched = addSheetReducer(
      addSheetReducer(initialAddState({ defaults: d }), { type: 'account', field: 'from', accountId: 'cash' }),
      { type: 'chip', chip: 'Received' },
    );
    expect(touched.toId).toBe('cash');
    expect(addSheetReducer(initialAddState({ defaults: d }), { type: 'chip', chip: 'Received' }).toId).toBe('bank');
  });
  it('an edit with a payee change is dirty (FX-29)', () => {
    const e = initialAddState({ defaults, editing });
    expect(isDirty(addSheetReducer(e, { type: 'payee', name: 'Other' }))).toBe(true);
  });
});

describe('chips, defaults, presets', () => {
  it('defaults to the last used account, else the first asset (BD-41)', () => {
    expect(fresh().fromId).toBe('bank');
    expect(initialAddState({ defaults: { ...defaults, lastUsedAccountId: {} } }).fromId).toBe('cash');
    expect(initialAddState({ defaults: { ...defaults, lastUsedAccountId: { Spent: 'archived' } } }).fromId).toBe('cash');
    expect(initialAddState({ defaults: { ...defaults, assetAccountIds: [], lastUsedAccountId: {} } }).fromId).toBeNull();
  });
  it('a Moved preset with only To set never defaults From to that same account (Phase 3 T12, brief §5.9)', () => {
    const only = { ...defaults, assetAccountIds: ['bank'], lastUsedAccountId: { Moved: 'bank' } };
    const s = initialAddState({ defaults: only, preset: { chip: 'Moved', toId: 'bank' } });
    expect(s.toId).toBe('bank');
    expect(s.fromId).toBeNull();
    const two = initialAddState({ defaults: { ...defaults, lastUsedAccountId: { Moved: 'bank' } }, preset: { chip: 'Moved', toId: 'bank' } });
    expect(two.fromId).toBe('cash');
  });

  it('picking From equal to the preselected To moves To to another account and Save works', () => {
    let s = addSheetReducer(press(fresh(), ['5']), { type: 'chip', chip: 'Moved' });
    s = addSheetReducer(s, { type: 'account', field: 'from', accountId: 'cash' });
    expect(s.toId).toBe('bank');
    s = addSheetReducer(s, { type: 'account', field: 'from', accountId: 'bank' });
    expect(s.toId).toBe('cash');
    expect(saveBlock(s)).toBeNull();
  });
  it('never replaces a To the user picked', () => {
    let s = addSheetReducer(press(fresh(), ['5']), { type: 'chip', chip: 'Moved' });
    s = addSheetReducer(s, { type: 'account', field: 'to', accountId: 'card' });
    s = addSheetReducer(s, { type: 'account', field: 'from', accountId: 'card' });
    expect(s.toId).toBe('card');
    expect(saveBlock(s)).toBe('self_transfer');
  });
  it('Spent to Moved drops the category and the flag (T-77)', () => {
    let s = addSheetReducer(addSheetReducer(fresh(), { type: 'account', field: 'from', accountId: 'bank' }), { type: 'category', categoryId: 'food' });
    s = addSheetReducer(s, { type: 'essential', essential: true });
    s = addSheetReducer(s, { type: 'chip', chip: 'Moved' });
    expect(s.categoryId).toBeNull();
    expect(s.essential).toBeNull();
    expect(s.fromId).toBe('bank');
    expect(s.toId).toBe('cash');
  });
  it('Moved preselects "To": the first open account in picker order that is not "From"', () => {
    const moved = (d: AddDefaults) => addSheetReducer(initialAddState({ defaults: d }), { type: 'chip', chip: 'Moved' });
    expect(moved(defaults).toId).toBe('bank'); // From is Cash (no Moved entry yet)
    expect(moved({ ...defaults, assetAccountIds: ['cash'] }).toId).toBe('card'); // what you owe comes after what you have
    expect(moved({ ...defaults, assetAccountIds: ['cash'], owedAccountIds: [] }).toId).toBeNull();
    expect(initialAddState({ defaults, preset: { chip: 'Moved' } }).toId).toBe('bank');
    // A preset that names From keeps "To" empty (brief phase-3 §5.9).
    expect(initialAddState({ defaults, preset: { chip: 'Moved', fromId: 'bank' } }).toId).toBeNull();
  });
  it('Spent to Received drops the category and moves the account to Into', () => {
    let s = addSheetReducer(addSheetReducer(fresh(), { type: 'account', field: 'from', accountId: 'bank' }), { type: 'category', categoryId: 'food' });
    s = addSheetReducer(s, { type: 'chip', chip: 'Received' });
    expect(s.categoryId).toBeNull();
    expect(s.toId).toBe('bank');
    expect(s.fromId).toBeNull();
  });
  it('an untouched account follows the new chip default (BD-41)', () => {
    const d = { ...defaults, lastUsedAccountId: { Spent: 'bank', Received: 'cash' } };
    const s = addSheetReducer(initialAddState({ defaults: d }), { type: 'chip', chip: 'Received' });
    expect(s.toId).toBe('cash');
  });
  it('a preset starts with its values and is not dirty', () => {
    const s = initialAddState({ defaults, preset: { chip: 'Moved', fromId: 'acc', amount: paise(50000) } });
    expect(s.chip).toBe('Moved');
    expect(s.fromId).toBe('acc');
    expect(s.typed).toBe('500');
    expect(amount(s)).toBe(paise(50000));
    expect(isDirty(s)).toBe(false);
    expect(isDirty(press(s, ['1']))).toBe(true);
  });
});

describe('saveBlock', () => {
  it('walks the reasons in order', () => {
    let s = fresh();
    expect(saveBlock(s)).toBe('amount_zero');
    s = press(s, ['5']);
    expect(saveBlock(s)).toBe('category_required');
    s = addSheetReducer(s, { type: 'category', categoryId: 'food' });
    expect(saveBlock(s)).toBeNull();
    let m = addSheetReducer(s, { type: 'chip', chip: 'Moved' });
    m = addSheetReducer(m, { type: 'account', field: 'from', accountId: 'bank' });
    m = addSheetReducer(m, { type: 'account', field: 'to', accountId: 'bank' });
    expect(saveBlock(m)).toBe('self_transfer');
    m = addSheetReducer(m, { type: 'account', field: 'to', accountId: 'cash' });
    expect(saveBlock(m)).toBeNull();
  });
  it('a zero amount is blocked', () => {
    expect(saveBlock(press(fresh(), ['0', '.', '0']))).toBe('amount_zero');
  });
  it('tried is set by a save attempt', () => {
    expect(addSheetReducer(fresh(), { type: 'tried' }).tried).toBe(true);
  });
});

describe('isDirty (G-43, FX-29)', () => {
  it('an empty sheet and a lone 0 are not dirty', () => {
    expect(isDirty(fresh())).toBe(false);
    expect(isDirty(press(fresh(), ['0']))).toBe(false);
  });
  it('digits, an expression, a payee or a note are dirty', () => {
    expect(isDirty(press(fresh(), ['3']))).toBe(true);
    expect(isDirty(press(fresh(), ['0', '+']))).toBe(true);
    expect(isDirty(addSheetReducer(fresh(), { type: 'payee', name: 'Fresh Mart' }))).toBe(true);
    expect(isDirty(addSheetReducer(fresh(), { type: 'note', note: 'x' }))).toBe(true);
    expect(isDirty(addSheetReducer(fresh(), { type: 'note', note: '  ' }))).toBe(false);
  });
  it('edit mode compares with the loaded values', () => {
    const e = initialAddState({ defaults, editing });
    expect(e.typed).toBe('340');
    expect(isDirty(e)).toBe(false);
    const changed = addSheetReducer(e, { type: 'date', date: '2026-12-21' });
    expect(isDirty(changed)).toBe(true);
    expect(isDirty(addSheetReducer(changed, { type: 'date', date: '2026-12-20' }))).toBe(false);
  });
});

describe('commands', () => {
  it('builds a record command', () => {
    let s = press(fresh(), ['3', '4', '0']);
    s = addSheetReducer(s, { type: 'category', categoryId: 'food' });
    s = addSheetReducer(s, { type: 'payee', name: ' Fresh Mart ' });
    expect(toRecordCommand(s)).toEqual({
      chip: 'Spent',
      amount: paise(34000),
      date: '2026-12-25',
      time: '09:07',
      accountId: 'bank',
      categoryId: 'food',
      payeeName: 'Fresh Mart',
    });
  });
  it('builds a Moved record command and returns null when blocked', () => {
    let s = addSheetReducer(fresh(), { type: 'chip', chip: 'Moved' });
    s = addSheetReducer(s, { type: 'account', field: 'from', accountId: 'bank' });
    expect(toRecordCommand(s)).toBeNull();
    s = press(s, ['5']);
    s = addSheetReducer(s, { type: 'account', field: 'to', accountId: 'cash' });
    expect(toRecordCommand(s)).toMatchObject({ chip: 'Moved', accountId: 'bank', destinationAccountId: 'cash' });
  });
  it('carries a trimmed outside label for a move to the Outside account, and only then', () => {
    let s = addSheetReducer(fresh(), { type: 'chip', chip: 'Moved' });
    s = addSheetReducer(s, { type: 'account', field: 'from', accountId: 'bank' });
    s = press(s, ['5']);
    s = addSheetReducer(s, { type: 'account', field: 'to', accountId: 'outside' });
    expect(toRecordCommand(s)).toEqual({
      chip: 'Moved',
      amount: paise(500),
      date: '2026-12-25',
      time: '09:07',
      accountId: 'bank',
      destinationAccountId: 'outside',
    });
    s = addSheetReducer(s, { type: 'outsideLabel', label: '  Mutual fund ' });
    expect(toRecordCommand(s)).toMatchObject({ destinationAccountId: 'outside', outsideLabel: 'Mutual fund' });
    // A blank label is no label.
    expect(toRecordCommand(addSheetReducer(s, { type: 'outsideLabel', label: '   ' }))).not.toHaveProperty('outsideLabel');
    // Choosing a real account, or another chip, drops the label.
    const back = addSheetReducer(s, { type: 'account', field: 'to', accountId: 'cash' });
    expect(back.outsideLabel).toBe('');
    expect(toRecordCommand(back)).not.toHaveProperty('outsideLabel');
    expect(addSheetReducer(s, { type: 'chip', chip: 'Spent' }).outsideLabel).toBe('');
  });
  /** Moved, From "Somewhere else", To Bank, 5 paise typed. */
  const fromOutside = () => {
    let s = addSheetReducer(fresh(), { type: 'chip', chip: 'Moved' });
    s = press(s, ['5']);
    s = addSheetReducer(s, { type: 'account', field: 'from', accountId: 'outside' });
    return addSheetReducer(s, { type: 'account', field: 'to', accountId: 'bank' });
  };

  it('carries the label when Outside is the source (P1-34, T-29)', () => {
    const s = addSheetReducer(fromOutside(), { type: 'outsideLabel', label: ' Mutual fund ' });
    expect(toRecordCommand(s)).toMatchObject({ accountId: 'outside', destinationAccountId: 'bank', outsideLabel: 'Mutual fund' });
    // Picking a real account for From leaves no Outside side, so the label goes.
    const real = addSheetReducer(s, { type: 'account', field: 'from', accountId: 'cash' });
    expect(real.outsideLabel).toBe('');
    expect(toRecordCommand(real)).not.toHaveProperty('outsideLabel');
  });
  it('keeps at most 40 characters of a label, counted after trimming, and a blank one is none (BD-56)', () => {
    const long = addSheetReducer(fromOutside(), { type: 'outsideLabel', label: `  ${'x'.repeat(41)}` });
    expect(toRecordCommand(long)?.outsideLabel).toBe('x'.repeat(40));
    // Characters, as the database counts them: an emoji is one and is never cut in half.
    const emoji = addSheetReducer(fromOutside(), { type: 'outsideLabel', label: '😀'.repeat(41) });
    expect(emoji.outsideLabel).toBe('😀'.repeat(40));
    expect(toRecordCommand(addSheetReducer(fromOutside(), { type: 'outsideLabel', label: '   ' }))).not.toHaveProperty('outsideLabel');
  });
  it('blocks Outside on both sides', () => {
    const s = addSheetReducer(fromOutside(), { type: 'account', field: 'to', accountId: 'outside' });
    expect(saveBlock(s)).toBe('self_transfer');
    expect(toRecordCommand(s)).toBeNull();
  });
  it('never carries the Outside source to Spent or Received', () => {
    for (const chip of ['Spent', 'Received'] as const) {
      const s = addSheetReducer(fromOutside(), { type: 'chip', chip });
      expect(primaryAccountId(s)).not.toBe('outside');
      expect(primaryAccountId(s)).not.toBeNull();
      expect(s.outsideLabel).toBe('');
    }
  });
  it('builds an edit command with the stale-write token', () => {
    const s = addSheetReducer(initialAddState({ defaults, editing }), { type: 'payee', name: '' });
    expect(toEditCommand(s)).toMatchObject({
      expectedUpdatedAt: 'u1',
      kind: 'out',
      amount: paise(34000),
      categoryId: 'food',
      fromAccountId: 'cash',
      toAccountId: null,
      payeeName: null,
      note: null,
      date: '2026-12-20',
      time: '18:30',
    });
    expect(toEditCommand(fresh())).toBeNull();
  });
});

describe('quickCategoryIds', () => {
  it('gives no grid for Moved', () => {
    expect(quickCategoryIds('Moved', [], [], '2026-12-25')).toEqual([]);
  });
});

describe('edit mode (S-09, C-33)', () => {
  const row = (over: Partial<Transaction>): Transaction => ({
    id: 't1',
    kind: 'out',
    amount: paise(100000),
    date: '2026-12-20',
    time: '18:30',
    fromAccountId: 'cash',
    toAccountId: null,
    categoryId: 'food',
    payeeId: null,
    note: null,
    essential: true,
    repeating: false,
    backOfId: null,
    commitmentId: null,
    groupId: null,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: '2026-12-20T18:30:00.000Z',
    updatedAt: 'u1',
    ...over,
  });
  const detail = (t: Transaction, over: Partial<TransactionDetail> = {}): TransactionDetail => ({
    transaction: t,
    backs: [],
    parent: null,
    group: [],
    cascade: [],
    balanceCheck: null,
    payeeNames: {},
    ...over,
  });
  const back = (id: string, rupees: number) =>
    row({ id, kind: 'back', amount: paise(rupees * 100), fromAccountId: null, toAccountId: 'cash', backOfId: 't1', essential: null, repeating: null });

  it('maps a Spent row, with money back, to an edit that cannot go below it', () => {
    const e = addEditingFromDetail(detail(row({}), { backs: [back('b1', 300), back('b2', 200)], cascade: [] }));
    expect(e).toMatchObject({ chip: 'Spent', cameBack: paise(50000), room: null, linked: true, fixed: null, expectedUpdatedAt: 'u1' });
    let s = initialAddState({ defaults, editing: e });
    s = press(s, ['clear', '4', '9', '9']);
    expect(saveBlock(s)).toBe('below_refunded');
    expect(toEditCommand(s)).toBeNull();
    s = press(s, ['clear', '5', '0', '0']);
    expect(saveBlock(s)).toBeNull(); // equal passes
  });

  it('maps a money-back row: fixed kind, no category needed, room left on its purchase', () => {
    const parent = row({ amount: paise(100000) });
    const mine = back('b1', 300);
    const e = addEditingFromDetail(detail(mine, { parent }), [mine, back('b2', 500)]);
    expect(e).toMatchObject({ chip: 'Received', fixed: 'back', room: paise(50000), linked: true });
    let s = initialAddState({ defaults, editing: e });
    expect(addSheetReducer(s, { type: 'chip', chip: 'Spent' }).chip).toBe('Received'); // no chip change
    s = press(s, ['clear', '5', '0', '1']);
    expect(saveBlock(s)).toBe('over_room');
    s = press(s, ['clear', '4', '0', '0']);
    expect(toEditCommand(s)).toMatchObject({ kind: 'back', amount: paise(40000), fromAccountId: null, toAccountId: 'cash' });
    expect(toEditCommand(s)).not.toHaveProperty('categoryId');
  });

  it('a correction keeps its kind and its own account side', () => {
    const corr = row({ kind: 'correction', fromAccountId: 'bank', toAccountId: null, categoryId: null, essential: null, repeating: null });
    const e = addEditingFromDetail(detail(corr));
    expect(e).toMatchObject({ chip: 'Spent', fixed: 'correction', linked: false });
    expect(toEditCommand(initialAddState({ defaults, editing: e }))).toMatchObject({ kind: 'correction', fromAccountId: 'bank', toAccountId: null });
  });

  it('a changed amount on a linked row is flagged; the same amount is not', () => {
    const s = initialAddState({ defaults, editing: addEditingFromDetail(detail(row({}), { group: [row({ id: 'g' })] })) });
    expect(amountChanged(s)).toBe(false);
    expect(amountChanged(press(s, ['0']))).toBe(true);
    expect(amountChanged(fresh())).toBe(false);
  });

  it('a chip change names the fields it clears (NC-12), and clears them (T-77)', () => {
    let s = initialAddState({ defaults, editing: addEditingFromDetail(detail(row({}))) });
    expect(chipChangeClears(s)).toEqual([]);
    s = addSheetReducer(s, { type: 'chip', chip: 'Moved' });
    expect(chipChangeClears(s)).toEqual(['category', 'must-pay or flexible']);
    expect(s.categoryId).toBeNull();
    expect(toEditCommand(addSheetReducer(s, { type: 'account', field: 'to', accountId: 'bank' }))).toMatchObject({
      kind: 'move',
      categoryId: null,
      essential: null,
    });
    // Back to the loaded kind: nothing is named.
    expect(chipChangeClears(addSheetReducer(s, { type: 'chip', chip: 'Spent' }))).toEqual([]);
  });

  it('a Moved row to Outside carries its label and names it when it is cleared', () => {
    const move = row({ kind: 'move', fromAccountId: 'bank', toAccountId: 'outside', categoryId: null, essential: null, repeating: null, outsideLabel: 'Mutual fund' });
    let s = initialAddState({ defaults, editing: addEditingFromDetail(detail(move)) });
    expect(s.outsideLabel).toBe('Mutual fund');
    expect(isDirty(s)).toBe(false);
    expect(toEditCommand(s)).toMatchObject({ kind: 'move', outsideLabel: 'Mutual fund' });
    s = addSheetReducer(s, { type: 'outsideLabel', label: 'Gold' });
    expect(isDirty(s)).toBe(true);
    s = addSheetReducer(initialAddState({ defaults, editing: addEditingFromDetail(detail(move)) }), { type: 'chip', chip: 'Spent' });
    expect(chipChangeClears(s)).toEqual(['what for', 'To account']);
  });

  it('an edit of a move from Outside keeps its label, and a kind change and back restores it', () => {
    const move = row({ kind: 'move', fromAccountId: 'outside', toAccountId: 'bank', categoryId: null, essential: null, repeating: null, outsideLabel: 'Mutual fund' });
    const s = initialAddState({ defaults, editing: addEditingFromDetail(detail(move)) });
    expect(toEditCommand(s)).toMatchObject({ kind: 'move', fromAccountId: 'outside', toAccountId: 'bank', outsideLabel: 'Mutual fund' });
    const there = addSheetReducer(addSheetReducer(s, { type: 'chip', chip: 'Spent' }), { type: 'chip', chip: 'Moved' });
    expect(there).toMatchObject({ fromId: 'outside', toId: 'bank', outsideLabel: 'Mutual fund' });
    expect(isDirty(there)).toBe(false);
  });

  it('returning to the loaded kind before Save restores what the change cleared', () => {
    const base = initialAddState({ defaults, editing: addEditingFromDetail(detail(row({}))) });
    let s = addSheetReducer(base, { type: 'chip', chip: 'Moved' });
    s = addSheetReducer(s, { type: 'chip', chip: 'Spent' });
    expect(s).toMatchObject({ chip: 'Spent', categoryId: 'food', essential: true });
    expect(isDirty(s)).toBe(false);
    // Through a third kind and back, with a category picked on the way.
    s = addSheetReducer(addSheetReducer(base, { type: 'chip', chip: 'Received' }), { type: 'category', categoryId: 'salary' });
    expect(addSheetReducer(s, { type: 'chip', chip: 'Spent' })).toMatchObject({ categoryId: 'food', essential: true });
    // A Moved row gets its destination and label back.
    const move = row({ kind: 'move', fromAccountId: 'bank', toAccountId: 'outside', categoryId: null, essential: null, repeating: null, outsideLabel: 'Gold' });
    const m = initialAddState({ defaults, editing: addEditingFromDetail(detail(move)) });
    const there = addSheetReducer(addSheetReducer(m, { type: 'chip', chip: 'Spent' }), { type: 'chip', chip: 'Moved' });
    expect(there).toMatchObject({ toId: 'outside', outsideLabel: 'Gold' });
    expect(isDirty(there)).toBe(false);
  });

  it('a stale write can rebase the sheet onto the stored row and keep the typed edits', () => {
    const s0 = press(initialAddState({ defaults, editing: addEditingFromDetail(detail(row({}))) }), ['5']);
    const s1 = addSheetReducer(s0, { type: 'rebase', expectedUpdatedAt: 'u2' });
    expect(toEditCommand(s1)).toMatchObject({ expectedUpdatedAt: 'u2', amount: paise(100000 * 10 + 500) });
  });

  it('a masked amount stays hidden until a key is pressed, and an untouched save keeps the stored amount', () => {
    const received = row({ kind: 'in', fromAccountId: null, toAccountId: 'bank', categoryId: 'salary', essential: null, repeating: null, amount: paise(500000) });
    const s0 = initialAddState({ defaults, editing: { ...addEditingFromDetail(detail(received)), masked: true } });
    expect(amountHidden(s0)).toBe(true);
    expect(toEditCommand(addSheetReducer(s0, { type: 'note', note: 'x' }))).toMatchObject({ amount: paise(500000) });
    expect(amountHidden(addSheetReducer(s0, { type: 'note', note: 'x' }))).toBe(true);
    expect(amountHidden(press(s0, ['1']))).toBe(false);
    expect(amountHidden(initialAddState({ defaults, editing: addEditingFromDetail(detail(received)) }))).toBe(false);
    expect(amountHidden(fresh())).toBe(false);
  });
});

describe('bill preset (P0-11, BD-02)', () => {
  const bill = { commitmentId: 'b1' as CommitmentId, dueDate: '2026-12-28', name: 'Internet', alreadyPaid: false };
  const out: AddPreset = { chip: 'Spent', amount: paise(99900), categoryId: 'net', payeeName: 'ACT', fromId: 'cash', bill };

  it('opens with amount, category, payee and account, and the command carries the bill date', () => {
    expect(toRecordCommand(initialAddState({ defaults, preset: out }))).toEqual({
      chip: 'Spent',
      amount: paise(99900),
      date: '2026-12-25',
      time: '09:07',
      accountId: 'cash',
      categoryId: 'net',
      payeeName: 'ACT',
      bill: { commitmentId: 'b1', dueDate: '2026-12-28' },
    });
  });

  it('opens a move bill in Moved with both accounts and the bill date', () => {
    const preset: AddPreset = { chip: 'Moved', amount: paise(500000), fromId: 'bank', toId: 'card', bill };
    expect(toRecordCommand(initialAddState({ defaults, preset }))).toMatchObject({
      chip: 'Moved',
      accountId: 'bank',
      destinationAccountId: 'card',
      bill: { commitmentId: 'b1', dueDate: '2026-12-28' },
    });
  });

  it.each([
    ['already paid', { ...bill, alreadyPaid: true }],
    ['skipped', { ...bill, skipped: true }],
  ])('sends no bill when the date is %s', (_, held) => {
    const cmd = toRecordCommand(initialAddState({ defaults, preset: { ...out, bill: held } }));
    expect(cmd).not.toBeNull();
    expect(cmd).not.toHaveProperty('bill');
  });

  it('is dirty while it holds the prefilled amount (G-43), and clean once cleared', () => {
    const state = initialAddState({ defaults, preset: { chip: 'Spent', amount: paise(99900), bill } });
    expect(isDirty(state)).toBe(true);
    expect(isDirty(press(state, ['clear']))).toBe(false);
  });
});
