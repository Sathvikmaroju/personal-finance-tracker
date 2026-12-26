import type { Account, Category, Transaction } from '../../../domain/entities';
import { SYSTEM_IDS } from '../../../domain/entities';
import { paise, type Money } from '../../../domain/money';
import { MASKED, MASKED_LABEL } from '../../format/money';
import {
  buildListItems,
  buildRowModel,
  emptyCopy,
  isFilteredList,
  summaryLine,
  toQueryFilter,
  type RowContext,
} from '../transactionListModel';

const stamp = '2026-08-16T12:00:00+05:30';

function account(id: string, name: string, extra: Partial<Account> = {}): Account {
  return {
    id,
    name,
    icon: 'bank',
    class: 'asset',
    subtype: 'bank',
    countsAsAvailable: true,
    dueDay: null,
    isSystem: false,
    isArchived: false,
    isPrivate: false,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    ...extra,
  };
}

function category(id: string, name: string, icon: string, kind: 'in' | 'out' = 'out'): Category {
  return { id, name, icon, kind, essentialDefault: false, repeatingDefault: false, isSystem: false, sortOrder: 0, createdAt: stamp, updatedAt: stamp };
}

function tx(id: string, kind: Transaction['kind'], amount: Money, extra: Partial<Transaction> = {}): Transaction {
  return {
    id,
    kind,
    amount,
    date: '2026-08-16',
    time: null,
    fromAccountId: null,
    toAccountId: null,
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
    createdAt: stamp,
    updatedAt: stamp,
    ...extra,
  };
}

const bank = account('bank', 'HDFC Bank');
const cash = account('cash', 'Cash', { subtype: 'cash' });
const wallet = account('wallet', 'PhonePe', { subtype: 'upi_wallet', isPrivate: true });
const food = category('food', 'Food & Groceries', 'food');
const salary = category('salary', 'Salary', 'salary', 'in');

function ctx(extra: Partial<RowContext> = {}): RowContext {
  return {
    accounts: new Map([bank, cash, wallet].map((a) => [a.id, a] as const)),
    categories: new Map([food, salary].map((c) => [c.id, c] as const)),
    payeeNames: {},
    parentOf: {},
    refunds: {},
    hideAll: false,
    showNotes: false,
    today: '2026-08-16',
    ...extra,
  };
}

describe('buildRowModel (C-10)', () => {
  it('a Spent row: minus sign, payee as title, "Category · Account" as sub, category icon', () => {
    const row = tx('t1', 'out', paise(34000), { fromAccountId: 'bank', categoryId: 'food', payeeId: 'p1' });
    const m = buildRowModel(row, ctx({ payeeNames: { t1: 'Fresh Mart' } }));
    expect(m.title).toBe('Fresh Mart');
    expect(m.sub).toBe('Food & Groceries · HDFC Bank');
    expect(m.amount).toBe('−₹340');
    expect(m.tone).toBe('out');
    expect(m.iconName).toBe('food');
    expect(m.label).toBe('₹340 spent, Fresh Mart, Food & Groceries, HDFC Bank, Today');
  });

  it('with no payee the category names the row; with neither it reads "Transaction"', () => {
    expect(buildRowModel(tx('t1', 'out', paise(100), { fromAccountId: 'bank', categoryId: 'food' }), ctx()).title).toBe('Food & Groceries');
    const bare = buildRowModel(tx('t2', 'out', paise(100), { fromAccountId: 'bank' }), ctx());
    expect(bare.title).toBe('Transaction');
    expect(bare.sub).toBe('Uncategorised · HDFC Bank');
    expect(bare.iconName).toBe('other');
  });

  it('a Received row: plus sign, positive tone', () => {
    const m = buildRowModel(tx('t1', 'in', paise(5000000), { toAccountId: 'bank', categoryId: 'salary' }), ctx());
    expect(m.amount).toBe('+₹50,000');
    expect(m.tone).toBe('pos');
    expect(m.label).toContain('received');
  });

  it('a move in the all-accounts list has no sign, the move glyph and "Moved" in the sub (BD-12)', () => {
    const m = buildRowModel(tx('t1', 'move', paise(250000), { fromAccountId: 'bank', toAccountId: 'cash' }), ctx());
    expect(m.amount).toBe('₹2,500');
    expect(m.tone).toBe('moved');
    expect(m.title).toBe('HDFC Bank → Cash');
    expect(m.sub).toBe('Moved · HDFC Bank → Cash');
    expect(m.iconName).toBe('move');
    expect(m.label).toBe('₹2,500 moved, HDFC Bank → Cash, Today');
  });

  it('a move seen from an account carries that account\'s sign', () => {
    const row = tx('t1', 'move', paise(250000), { fromAccountId: 'bank', toAccountId: 'cash' });
    expect(buildRowModel(row, ctx({ accountInView: 'bank' })).amount).toBe('−₹2,500');
    expect(buildRowModel(row, ctx({ accountInView: 'cash' })).amount).toBe('+₹2,500');
  });

  it('a move to Outside names the typed label, or "Somewhere else"', () => {
    const out = tx('t1', 'move', paise(100000), { fromAccountId: 'bank', toAccountId: SYSTEM_IDS.outside });
    expect(buildRowModel(out, ctx()).sub).toBe('Moved · HDFC Bank → Somewhere else');
    expect(buildRowModel({ ...out, outsideLabel: 'Mutual fund' }, ctx()).sub).toBe('Moved · HDFC Bank → Mutual fund');
  });

  it('money that came back: plus sign, "Came back" sub', () => {
    const m = buildRowModel(tx('t1', 'back', paise(12000), { toAccountId: 'bank', categoryId: 'food' }), ctx());
    expect(m.amount).toBe('+₹120');
    expect(m.sub).toBe('Came back · Food & Groceries · HDFC Bank');
    expect(m.iconName).toBe('back');
    expect(m.label).toContain('came back');
  });

  it('a balance fix reads "Not recorded · found by a balance check"', () => {
    const m = buildRowModel(tx('t1', 'correction', paise(5000), { toAccountId: 'bank' }), ctx());
    expect(m.sub).toBe('Not recorded · found by a balance check · HDFC Bank');
    expect(m.amount).toBe('+₹50');
  });

  it('a Received amount into a private account is masked, and its label has the words and no figure (D-05e, BD-46)', () => {
    const m = buildRowModel(tx('t1', 'in', paise(34050), { toAccountId: 'wallet', categoryId: 'salary' }), ctx());
    expect(m.amount).toBe(MASKED);
    expect(m.label.startsWith(`${MASKED_LABEL} received`)).toBe(true);
    expect(m.label).not.toContain('₹');
    expect(m.label).not.toContain('340');
    expect(m.tone).toBe('pos');
  });

  it('Hide all masks every Received amount; Spent stays visible', () => {
    expect(buildRowModel(tx('t1', 'in', paise(100), { toAccountId: 'bank' }), ctx({ hideAll: true })).amount).toBe(MASKED);
    expect(buildRowModel(tx('t2', 'out', paise(100), { fromAccountId: 'bank' }), ctx({ hideAll: true })).amount).toBe('−₹1');
  });

  it('the note joins the sub only when show_notes is on', () => {
    const row = tx('t1', 'out', paise(100), { fromAccountId: 'bank', categoryId: 'food', note: 'for Diwali' });
    expect(buildRowModel(row, ctx()).sub).toBe('Food & Groceries · HDFC Bank');
    expect(buildRowModel(row, ctx({ showNotes: true })).sub).toBe('Food & Groceries · HDFC Bank · for Diwali');
  });

  it('the date in the label is "Yesterday" or "16 Aug" as the day header would say', () => {
    const row = tx('t1', 'out', paise(100), { fromAccountId: 'bank', date: '2026-08-15' });
    expect(buildRowModel(row, ctx()).label.endsWith('Yesterday')).toBe(true);
    expect(buildRowModel({ ...row, date: '2026-08-02' }, ctx()).label.endsWith('2 Aug')).toBe(true);
  });
});

describe('buildRowModel: money back and refunds (T24, C-10)', () => {
  const back = tx('b1', 'back', paise(12000), { toAccountId: 'bank', backOfId: 'p1' });
  const purchase = tx('p1', 'out', paise(30000), { fromAccountId: 'bank', categoryId: 'food' });

  it('a back of a purchase with a payee is titled by it; the sub names the purchase category and the account', () => {
    const m = buildRowModel(back, ctx({ parentOf: { b1: { categoryId: 'food', payeeName: 'Udupi Cafe' } } }));
    expect(m.title).toBe('Udupi Cafe');
    expect(m.sub).toBe('Came back · Food & Groceries · HDFC Bank');
    expect(m.iconName).toBe('back');
    expect(m.label).toBe('₹120 came back, Udupi Cafe, Food & Groceries, HDFC Bank, Today');
  });

  it('a back of a purchase with no payee is titled by the purchase category', () => {
    const m = buildRowModel(back, ctx({ parentOf: { b1: { categoryId: 'food', payeeName: null } } }));
    expect(m.title).toBe('Food & Groceries');
    expect(m.sub).toBe('Came back · Food & Groceries · HDFC Bank');
  });

  const refund = (inFull: boolean) => ({ cameBack: paise(inFull ? 30000 : 12000), stillCounted: paise(inFull ? 0 : 18000), count: 1, inFull });

  it.each([
    [true, 'Came back in full'],
    [false, 'Came back in part'],
  ])('a refunded purchase (in full: %s) carries the badge, and its spoken label ends with the words', (inFull, words) => {
    const m = buildRowModel(purchase, ctx({ refunds: { p1: refund(inFull) } }));
    expect(m.badge).toBe(words);
    expect(m.label.endsWith(`, ${words}`)).toBe(true);
  });

  it('a purchase with nothing back has no badge', () => {
    expect(buildRowModel(purchase, ctx()).badge).toBeUndefined();
  });
});

describe('buildListItems', () => {
  const rows: Transaction[] = [
    tx('a', 'out', paise(10000), { fromAccountId: 'bank', categoryId: 'food', date: '2026-08-16' }),
    tx('b', 'out', paise(5000), { fromAccountId: 'bank', categoryId: 'food', date: '2026-08-16' }),
    tx('c', 'back', paise(2000), { toAccountId: 'bank', categoryId: 'food', date: '2026-08-15' }),
    tx('d', 'in', paise(900000), { toAccountId: 'bank', categoryId: 'salary', date: '2026-08-02' }),
  ];

  it('makes a day item and its rows, newest first, with the day spend net of money back', () => {
    const items = buildListItems(rows, ctx());
    expect(items.map((i) => i.type)).toEqual(['day', 'row', 'row', 'day', 'row', 'day', 'row']);
    const days = items.filter((i) => i.type === 'day');
    expect(days.map((d) => d.type === 'day' && [d.label, d.total])).toEqual([
      ['Today', '₹150'],
      ['Yesterday', '−₹20'],
      ['2 Aug', ''],
    ]);
  });

  it('flags the first and last row of each day so the card edges can be drawn', () => {
    const rowItems = buildListItems(rows, ctx()).filter((i) => i.type === 'row');
    expect(rowItems.map((r) => r.type === 'row' && [r.first, r.last])).toEqual([
      [true, false],
      [false, true],
      [true, true],
      [true, true],
    ]);
  });

  it('keys are stable: a row by transaction id, a day by date', () => {
    expect(buildListItems(rows, ctx()).map((i) => i.key)).toEqual(['day:2026-08-16', 'tx:a', 'tx:b', 'day:2026-08-15', 'tx:c', 'day:2026-08-02', 'tx:d']);
  });

  it('a day that continues on the next page keeps one header and one total', () => {
    const items = buildListItems(rows.slice(0, 2), ctx());
    expect(items.filter((i) => i.type === 'day')).toHaveLength(1);
  });
});

describe('summaryLine (prototype 4389)', () => {
  const sum = (count: number, spent: number, cameBack: number, received: number) => ({
    count,
    spent: paise(spent),
    cameBack: paise(cameBack),
    received: paise(received),
  });

  it('reads "N transactions · ₹X spent · ₹Y in"', () => {
    expect(summaryLine(sum(12, 1234500, 0, 5000000))).toBe('12 transactions · ₹12,345 spent · ₹50,000 in');
  });

  it('is singular for one, and adds the money that came back when there is some', () => {
    expect(summaryLine(sum(1, 10000, 0, 0))).toBe('1 transaction · ₹100 spent · ₹0 in');
    expect(summaryLine(sum(3, 8000, 2000, 0))).toBe('3 transactions · ₹80 spent (net of ₹20 came back) · ₹0 in');
  });
});

describe('filter helpers', () => {
  it('maps the drill-down filter onto the query filter and drops an unlisted kind', () => {
    expect(toQueryFilter({ period: 'last', kind: 'move', accountId: 'bank' })).toEqual({ period: 'last', kind: 'move', accountId: 'bank' });
    expect(toQueryFilter({ period: 'this', kind: 'start' })).toEqual({ period: 'this' });
  });

  it('a list is filtered when a kind, account, category, payee or a search of 2+ characters is set; the period alone is not', () => {
    expect(isFilteredList({ period: 'all' })).toBe(false);
    expect(isFilteredList({ period: 'all', query: 'a' })).toBe(false);
    expect(isFilteredList({ period: 'all', query: 'fr' })).toBe(true);
    expect(isFilteredList({ period: 'this', kind: 'in' })).toBe(true);
    expect(isFilteredList({ period: 'this', accountId: 'bank' })).toBe(true);
  });

  it('empty copy follows prototype 4392-4393', () => {
    expect(emptyCopy(false)).toEqual({ message: 'No transactions in this period yet.', action: 'Record something' });
    expect(emptyCopy(true)).toEqual({ message: 'Nothing matches those filters. Try a wider period.', action: 'Clear filters' });
  });
});
