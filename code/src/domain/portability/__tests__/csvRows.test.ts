import { seededIdGenerator } from '../../../testfixtures/ids';
import { SYSTEM_IDS, type Account, type Category, type CommitmentId, type Transaction } from '../../entities';
import { paise } from '../../money';
import type { Payee } from '../../payees';
import type { Commitment } from '../../planning';
import { parseCsv, writeCsv } from '../csv';
import {
  ACCOUNT_COLUMNS,
  accountRecord,
  CATEGORY_COLUMNS,
  categoryRecord,
  COMMITMENT_COLUMNS,
  commitmentRecord,
  parseAccountRecord,
  parseCategoryRecord,
  parseCommitmentRecord,
  parsePayeeRecord,
  parseTransactionRecord,
  PAYEE_COLUMNS,
  payeeRecord,
  rawRecord,
  sheetOf,
  sortForExport,
  TRANSACTION_COLUMNS,
  transactionRecord,
  type NameLookup,
  type ParsedRow,
} from '../csvRows';
import type { CsvRecord } from '../types';

const newId = seededIdGenerator('pf-tracker-v1:csvRows');
const BANK = newId();
const CASH = newId();
const FOOD = newId();
const PAYEE = newId();
const BILL = newId();
const PARENT = newId();
const GROUP = newId();
const AT = '2026-08-16T12:00:00+05:30';

const names: NameLookup = {
  accounts: new Map([
    [BANK, { name: 'Bank' }],
    [CASH, { name: 'Cash' }],
  ]),
  categories: new Map([[FOOD, { name: 'Food & Groceries' }]]),
  payees: new Map([[PAYEE, { name: 'Fresh Mart' }]]),
};

function tx(over: Partial<Transaction> = {}): Transaction {
  return {
    id: newId(),
    kind: 'out',
    amount: paise(12345),
    date: '2026-08-10',
    time: '09:30',
    fromAccountId: BANK,
    toAccountId: null,
    categoryId: FOOD,
    payeeId: PAYEE,
    note: 'weekly, "big" shop',
    essential: true,
    repeating: false,
    backOfId: null,
    commitmentId: BILL,
    groupId: GROUP,
    outsideLabel: null,
    excludeFromTypical: false,
    createdAt: AT,
    updatedAt: AT,
    ...over,
  };
}

const bare = { payeeId: null, commitmentId: null, groupId: null, note: null, essential: null, repeating: null, time: null };

const account: Account = {
  id: BANK,
  name: 'Bank',
  icon: 'bank',
  class: 'asset',
  subtype: 'bank',
  countsAsAvailable: true,
  dueDay: null,
  isSystem: false,
  isArchived: false,
  isPrivate: true,
  sortOrder: 2,
  createdAt: AT,
  updatedAt: AT,
};

const category: Category = {
  id: FOOD,
  name: 'Food',
  icon: 'food',
  kind: 'out',
  essentialDefault: true,
  repeatingDefault: false,
  isSystem: false,
  sortOrder: 1,
  createdAt: AT,
  updatedAt: AT,
};

const payee: Payee = {
  id: PAYEE,
  name: 'Fresh Mart!',
  normalizedName: 'fresh mart',
  usualCategoryId: FOOD,
  timesUsed: 0,
  firstSeen: AT,
  lastSeen: AT,
};

const bill: Commitment = {
  id: BILL as CommitmentId,
  name: 'Rent',
  kind: 'out',
  payeeId: PAYEE,
  categoryId: FOOD,
  accountId: BANK,
  toAccountId: null,
  expected: paise(1500000),
  cadence: 'monthly',
  anchor: '2026-09-05',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
};

const cell = (columns: readonly string[], rec: CsvRecord, column: string): string => rec[columns.indexOf(column)]!;

const withCell = (columns: readonly string[], rec: CsvRecord, column: string, value: string): CsvRecord =>
  rec.map((c, i) => (i === columns.indexOf(column) ? value : c));

function value<T>(parsed: ParsedRow<T>): T {
  if ('issue' in parsed) throw new Error(`refused: ${parsed.issue}`);
  return parsed.value;
}

const issue = <T>(parsed: ParsedRow<T>): string => ('issue' in parsed ? parsed.issue : 'accepted');

const txRecord = (over: Partial<Transaction> = {}): CsvRecord => transactionRecord(tx(over), names);
const parseTx = (rec: CsvRecord, columns: readonly string[] = TRANSACTION_COLUMNS) => parseTransactionRecord(rec, columns, 3);
const txWith = (column: string, text: string) => parseTx(withCell(TRANSACTION_COLUMNS, txRecord(), column, text));

describe('column sets', () => {
  it('is doc 16 §1 with time after date (OQ7-4)', () => {
    expect(TRANSACTION_COLUMNS.join(',')).toBe(
      'id,date,time,kind,amount_paise,from_account_id,from_account_name,to_account_id,to_account_name,category_id,' +
        'category_name,payee_id,payee_name,note,essential,repeating,back_of_id,commitment_id,group_id,outside_label,' +
        'exclude_from_typical,created_at,updated_at',
    );
  });

  it('holds the v1 stored columns of each reference sheet', () => {
    expect(ACCOUNT_COLUMNS.join(',')).toBe(
      'id,name,icon,class,subtype,counts_as_available,due_day,is_system,is_archived,is_private,sort_order,created_at,updated_at',
    );
    expect(CATEGORY_COLUMNS.join(',')).toBe(
      'id,name,icon,kind,essential_default,repeating_default,is_system,sort_order,created_at,updated_at',
    );
    expect(PAYEE_COLUMNS.join(',')).toBe('id,name,usual_category_id,times_used,first_seen,last_seen');
    expect(COMMITMENT_COLUMNS.join(',')).toBe(
      'id,name,kind,payee_id,category_id,account_id,to_account_id,expected_amount_paise,cadence,cadence_days,next_due,' +
        'is_active,source,created_at,updated_at',
    );
  });
});

describe('sheetOf (PL7-7)', () => {
  it.each([
    ['transactions', TRANSACTION_COLUMNS],
    ['accounts', ACCOUNT_COLUMNS],
    ['categories', CATEGORY_COLUMNS],
    ['payees', PAYEE_COLUMNS],
    ['commitments', COMMITMENT_COLUMNS],
  ] as const)('knows %s by its column row', (sheet, columns) => {
    expect(sheetOf(columns)).toBe(sheet);
    expect(sheetOf([...columns].reverse())).toBe(sheet);
    expect(sheetOf([...columns, 'my_remark'])).toBe(sheet);
    expect(sheetOf([...columns, '', ' ', ''])).toBe(sheet);
  });

  it('does not need the informational name columns', () => {
    expect(sheetOf(TRANSACTION_COLUMNS.filter((c) => !c.endsWith('_name')))).toBe('transactions');
  });

  it.each([
    [['id', 'note']],
    [[]],
    [['']],
    [TRANSACTION_COLUMNS.filter((c) => c !== 'amount_paise')],
    [TRANSACTION_COLUMNS.filter((c) => c !== 'time')],
    [PAYEE_COLUMNS.slice(1)],
    [[...PAYEE_COLUMNS, 'id']],
  ])('refuses %j', (columns) => {
    expect(sheetOf(columns)).toBeNull();
  });
});

describe('transaction rows', () => {
  const kinds: [string, Partial<Transaction>][] = [
    ['out', {}],
    ['in', { ...bare, kind: 'in', fromAccountId: null, toAccountId: BANK }],
    ['move', { ...bare, kind: 'move', toAccountId: CASH, categoryId: null }],
    ['back', { ...bare, kind: 'back', fromAccountId: null, toAccountId: BANK, categoryId: null, backOfId: PARENT }],
    ['correction', { ...bare, kind: 'correction', categoryId: SYSTEM_IDS.notRecorded }],
    ['start', { ...bare, kind: 'start', fromAccountId: SYSTEM_IDS.startingBalance, toAccountId: BANK, categoryId: null }],
  ];

  it.each(kinds)('round-trips a %s row', (kind, over) => {
    const t = tx(over);
    expect(t.kind).toBe(kind);
    const rec = transactionRecord(t, names);
    expect(rec).toHaveLength(TRANSACTION_COLUMNS.length);
    expect(parseTx(rec)).toEqual({ row: 3, value: t });
  });

  it('writes integer paise, true or false, empty for NULL, and the names', () => {
    const rec = txRecord({ amount: paise(123456789012), time: null, excludeFromTypical: true });
    const get = (c: string) => cell(TRANSACTION_COLUMNS, rec, c);
    expect(get('amount_paise')).toBe('123456789012');
    expect([get('essential'), get('repeating'), get('exclude_from_typical')]).toEqual(['true', 'false', 'true']);
    expect([get('time'), get('to_account_id'), get('to_account_name'), get('back_of_id')]).toEqual(['', '', '', '']);
    expect([get('from_account_name'), get('category_name'), get('payee_name')]).toEqual(['Bank', 'Food & Groceries', 'Fresh Mart']);
  });

  it('keeps the label of an outside move', () => {
    const t = tx({ ...bare, kind: 'move', toAccountId: SYSTEM_IDS.outside, categoryId: null, outsideLabel: 'Gold loan' });
    expect(value(parseTx(transactionRecord(t, names)))).toEqual(t);
  });

  it('round-trips the note =cmd through the file', () => {
    const t = tx({ note: '=cmd' });
    const rec = transactionRecord(t, names);
    expect(cell(TRANSACTION_COLUMNS, rec, 'note')).toBe("'=cmd");
    const file = parseCsv(writeCsv({}, TRANSACTION_COLUMNS, [rec]));
    if (!file.ok) throw new Error('parse failed');
    expect(sheetOf(file.value.columns)).toBe('transactions');
    expect(parseTx(file.value.records[0]!, file.value.columns)).toEqual({ row: 3, value: t });
  });

  it('marks text that arrived unescaped', () => {
    expect(txWith('note', '=cmd')).toMatchObject({ row: 3, formulaText: true, value: { note: '=cmd' } });
    expect(txWith('outside_label', '+x')).toMatchObject({ formulaText: true, value: { outsideLabel: '+x' } });
    expect(txWith('payee_name', '=cmd')).not.toHaveProperty('formulaText');
  });

  it.each(['12.5', '-1', '1e3', '9007199254740993', '', '0', ' 5', '0x10', '1,000', '12345678901234567'])(
    'refuses amount_paise %j',
    (amount) => {
      expect(txWith('amount_paise', amount)).toEqual({ row: 3, issue: 'invalid_amount' });
    },
  );

  it('accepts the largest safe amount', () => {
    expect(value(txWith('amount_paise', '9007199254740991')).amount).toBe(9007199254740991);
  });

  it.each(['loan', '', 'OUT'])('refuses kind %j', (kind) => {
    expect(issue(txWith('kind', kind))).toBe('invalid_kind');
  });

  it.each(['id', 'from_account_id', 'to_account_id', 'category_id', 'payee_id', 'back_of_id', 'commitment_id', 'group_id'])(
    'refuses a %s that is not a UUID',
    (column) => {
      expect(issue(txWith(column, 'cat_food'))).toBe('invalid_id');
    },
  );

  it('takes a system ID as a reference, never as the ID of the row', () => {
    for (const id of Object.values(SYSTEM_IDS)) {
      expect(issue(txWith('category_id', id))).toBe('accepted');
      expect(issue(txWith('id', id))).toBe('invalid_id');
    }
    expect(issue(txWith('id', ''))).toBe('invalid_id');
  });

  it('reads TRUE and FALSE in any case, as a spreadsheet writes them', () => {
    expect(value(txWith('essential', 'TRUE')).essential).toBe(true);
    expect(value(txWith('repeating', 'False')).repeating).toBe(false);
    expect(value(txWith('exclude_from_typical', 'tRuE')).excludeFromTypical).toBe(true);
  });

  it('lower-cases a UUID, so the same row is found, and leaves a system ID alone', () => {
    const t = tx({ ...bare, kind: 'back', fromAccountId: null, toAccountId: BANK, categoryId: null, backOfId: PARENT, groupId: GROUP });
    const rec = transactionRecord(t, names).map((c, i) =>
      ['id', 'to_account_id', 'back_of_id', 'group_id'].includes(TRANSACTION_COLUMNS[i]!) ? c.toUpperCase() : c,
    );
    expect(value(parseTx(rec))).toEqual(t);
    expect(value(txWith('category_id', SYSTEM_IDS.interest)).categoryId).toBe(SYSTEM_IDS.interest);
    expect(issue(txWith('category_id', 'INTEREST'))).toBe('invalid_id');
  });

  it('keeps the account ID when the file has another account name (T-115)', () => {
    expect(value(txWith('from_account_name', 'Renamed bank')).fromAccountId).toBe(BANK);
  });

  it.each([
    ['date', '16-08-2026', 'invalid_date'],
    ['date', '2026-02-30', 'invalid_date'],
    ['date', '', 'invalid_date'],
    ['time', '9:30', 'invalid_time'],
    ['time', '24:00', 'invalid_time'],
    ['created_at', '2026-08-16', 'invalid_date'],
    ['updated_at', '', 'invalid_date'],
    ['essential', 'yes', 'invalid_shape'],
    ['repeating', '0', 'invalid_shape'],
    ['exclude_from_typical', '', 'invalid_shape'],
    ['note', 'a\u0000b', 'invalid_text'],
    ['payee_name', 'a\uFFFDb', 'invalid_text'],
  ])('refuses %s %j as %s', (column, text, reason) => {
    expect(issue(txWith(column, text))).toBe(reason);
  });

  it('refuses a blank, short or over-long record', () => {
    const rec = txRecord();
    expect(issue(parseTx(['']))).toBe('invalid_shape');
    expect(issue(parseTx(TRANSACTION_COLUMNS.map(() => '')))).toBe('invalid_shape');
    expect(issue(parseTx(rec.slice(0, -1)))).toBe('invalid_shape');
    expect(issue(parseTx([...rec, 'spill']))).toBe('invalid_shape');
  });

  it('ignores the trailing blank cells of a spreadsheet re-save', () => {
    const rec = txRecord();
    expect(issue(parseTx([...rec, '', ''], [...TRANSACTION_COLUMNS, '', '']))).toBe('accepted');
    expect(issue(parseTx([...rec, '', ''], TRANSACTION_COLUMNS))).toBe('accepted');
    expect(issue(parseTx(rec, [...TRANSACTION_COLUMNS, '']))).toBe('accepted');
  });

  it('reads columns by name, whatever their order, and ignores unknown ones', () => {
    const t = tx();
    const rec = transactionRecord(t, names);
    expect(value(parseTx([...rec].reverse().concat('x'), [...TRANSACTION_COLUMNS].reverse().concat('remark')))).toEqual(t);
  });
});

describe('account rows', () => {
  const parse = (rec: CsvRecord) => parseAccountRecord(rec, ACCOUNT_COLUMNS, 3);
  const withColumns = (changes: Record<string, string>) =>
    parse(Object.entries(changes).reduce((rec, [c, v]) => withCell(ACCOUNT_COLUMNS, rec, c, v), accountRecord(account)));

  it.each<[string, Account]>([
    ['a bank', account],
    ['a card with no due day, for the planner to refuse', { ...account, class: 'owed', subtype: 'card', countsAsAvailable: false }],
    ['a loan, for the planner to refuse', { ...account, class: 'owed', subtype: 'loan', countsAsAvailable: false, dueDay: 31 }],
    ['a system row', { ...account, id: SYSTEM_IDS.outside, class: 'system', subtype: 'system', isSystem: true, countsAsAvailable: false }],
  ])('round-trips %s', (_label, a) => {
    expect(parse(accountRecord(a))).toEqual({ row: 3, value: a });
  });

  it.each<[Record<string, string>, string]>([
    [{ id: 'food-1' }, 'invalid_id'],
    [{ name: '' }, 'invalid_shape'],
    [{ name: ' Bank' }, 'invalid_shape'],
    [{ name: 'x'.repeat(41) }, 'invalid_shape'],
    [{ icon: '' }, 'invalid_shape'],
    [{ class: 'debt' }, 'invalid_shape'],
    [{ subtype: 'card' }, 'invalid_shape'],
    [{ class: 'owed', subtype: 'card' }, 'invalid_shape'],
    [{ due_day: '5' }, 'invalid_shape'],
    [{ class: 'owed', subtype: 'card', counts_as_available: 'false', due_day: '32' }, 'invalid_shape'],
    [{ class: 'system', subtype: 'system', is_system: 'true', counts_as_available: 'false' }, 'invalid_shape'],
    [{ is_system: 'true' }, 'invalid_shape'],
    [{ is_private: '1' }, 'invalid_shape'],
    [{ sort_order: '-1' }, 'invalid_shape'],
    [{ created_at: 'today' }, 'invalid_date'],
  ])('refuses %j', (changes, reason) => {
    expect(issue(withColumns(changes))).toBe(reason);
  });

  it('counts characters, not UTF-16 units, in a name', () => {
    expect(issue(withColumns({ name: '\u{1F600}'.repeat(40) }))).toBe('accepted');
  });
});

describe('category and payee rows', () => {
  it('round-trips a category and a payee, with the match key rebuilt from the name', () => {
    expect(parseCategoryRecord(categoryRecord(category), CATEGORY_COLUMNS, 4)).toEqual({ row: 4, value: category });
    expect(parsePayeeRecord(payeeRecord(payee), PAYEE_COLUMNS, 5)).toEqual({ row: 5, value: payee });
  });

  it.each([
    ['kind', 'move', 'invalid_kind'],
    ['id', 'cat_food', 'invalid_id'],
    ['name', '', 'invalid_shape'],
    ['essential_default', '', 'invalid_shape'],
    ['is_system', 'true', 'invalid_shape'],
  ])('refuses category %s %j', (column, text, reason) => {
    const rec = withCell(CATEGORY_COLUMNS, categoryRecord(category), column, text);
    expect(issue(parseCategoryRecord(rec, CATEGORY_COLUMNS, 3))).toBe(reason);
  });

  it('refuses an income category marked essential', () => {
    const rec = categoryRecord({ ...category, kind: 'in' });
    expect(issue(parseCategoryRecord(rec, CATEGORY_COLUMNS, 3))).toBe('invalid_shape');
  });

  it.each([
    ['id', 'interest', 'invalid_id'],
    ['usual_category_id', 'food', 'invalid_id'],
    ['name', 'x'.repeat(61), 'invalid_shape'],
    ['times_used', '1.5', 'invalid_shape'],
    ['first_seen', '', 'invalid_date'],
  ])('refuses payee %s %j', (column, text, reason) => {
    const rec = withCell(PAYEE_COLUMNS, payeeRecord(payee), column, text);
    expect(issue(parsePayeeRecord(rec, PAYEE_COLUMNS, 3))).toBe(reason);
  });
});

describe('commitment rows', () => {
  const parse = (rec: CsvRecord) => parseCommitmentRecord(rec, COMMITMENT_COLUMNS, 3);

  it('round-trips a bill and a regular move', () => {
    const move: Commitment = { ...bill, kind: 'move', categoryId: null, toAccountId: CASH, payeeId: null, accountId: null, isActive: false };
    expect(parse(commitmentRecord(bill))).toEqual({ row: 3, value: bill });
    expect(parse(commitmentRecord(move))).toEqual({ row: 3, value: move });
  });

  it('writes the stored source and an empty cadence_days', () => {
    const rec = commitmentRecord(bill);
    expect(cell(COMMITMENT_COLUMNS, rec, 'source')).toBe('user_added');
    expect(cell(COMMITMENT_COLUMNS, rec, 'cadence_days')).toBe('');
    expect(cell(COMMITMENT_COLUMNS, rec, 'expected_amount_paise')).toBe('1500000');
  });

  it.each([
    ['id', 'outside', 'invalid_id'],
    ['kind', 'in', 'invalid_kind'],
    ['expected_amount_paise', '10.00', 'invalid_amount'],
    ['cadence', 'custom_days', 'invalid_shape'],
    ['cadence_days', '10', 'invalid_shape'],
    ['source', 'detected', 'invalid_shape'],
    ['next_due', '2026-13-01', 'invalid_date'],
    ['category_id', '', 'invalid_shape'],
    ['to_account_id', CASH, 'invalid_shape'],
    ['name', '', 'invalid_shape'],
    ['is_active', 'TRUE ', 'invalid_shape'],
  ])('refuses %s %j', (column, text, reason) => {
    expect(issue(parse(withCell(COMMITMENT_COLUMNS, commitmentRecord(bill), column, text)))).toBe(reason);
  });
});

describe('formula escaping of every text column (PL7-8)', () => {
  const F = '=1';
  const escaped = (columns: readonly string[], rec: CsvRecord) => columns.filter((_, i) => rec[i]!.startsWith("'"));
  const evil: NameLookup = {
    accounts: new Map([
      [BANK, { name: F }],
      [CASH, { name: F }],
    ]),
    categories: new Map([[FOOD, { name: F }]]),
    payees: new Map([[PAYEE, { name: F }]]),
  };

  it('escapes the names, the note and the label of a transaction, and nothing else', () => {
    const rec = transactionRecord(tx({ toAccountId: CASH, note: F, outsideLabel: F }), evil);
    expect(escaped(TRANSACTION_COLUMNS, rec)).toEqual([
      'from_account_name',
      'to_account_name',
      'category_name',
      'payee_name',
      'note',
      'outside_label',
    ]);
  });

  it('escapes the name and icon of each reference row, and reads them back', () => {
    const rows = [
      [ACCOUNT_COLUMNS, accountRecord({ ...account, name: F, icon: F }), ['name', 'icon'], parseAccountRecord],
      [CATEGORY_COLUMNS, categoryRecord({ ...category, name: F, icon: F }), ['name', 'icon'], parseCategoryRecord],
      [PAYEE_COLUMNS, payeeRecord({ ...payee, name: F }), ['name'], parsePayeeRecord],
      [COMMITMENT_COLUMNS, commitmentRecord({ ...bill, name: F }), ['name'], parseCommitmentRecord],
    ] as const;
    for (const [columns, rec, text, parse] of rows) {
      expect(escaped(columns, rec)).toEqual(text);
      const parsed = parse(rec, columns, 3);
      expect(parsed).toMatchObject({ value: { name: F } });
      expect(parsed).not.toHaveProperty('formulaText');
    }
  });

  it('never escapes a number, date, ID or other column, even in a salvaged row', () => {
    const columns = [...new Set([...TRANSACTION_COLUMNS, ...ACCOUNT_COLUMNS, ...CATEGORY_COLUMNS, ...PAYEE_COLUMNS, ...COMMITMENT_COLUMNS])];
    const rec = rawRecord(columns, Object.fromEntries(columns.map((c) => [c, '-1'])));
    expect(escaped(columns, rec)).toEqual([
      'from_account_name',
      'to_account_name',
      'category_name',
      'payee_name',
      'note',
      'outside_label',
      'name',
      'icon',
    ]);
  });
});

describe('rawRecord (salvage)', () => {
  const stored = {
    id: 'not-a-uuid',
    date: '2026-99-99',
    amount_paise: -12.5,
    note: '@evil',
    essential: 1,
    repeating: 0,
    exclude_from_typical: 7,
    kind: 'loan',
    payee_id: null,
  };

  it('writes a stored row with an invalid amount unchanged, without decoding it', () => {
    const rec = rawRecord(TRANSACTION_COLUMNS, stored);
    const get = (c: string) => cell(TRANSACTION_COLUMNS, rec, c);
    expect(rec).toHaveLength(TRANSACTION_COLUMNS.length);
    expect([get('id'), get('date'), get('kind'), get('amount_paise')]).toEqual(['not-a-uuid', '2026-99-99', 'loan', '-12.5']);
    expect([get('payee_id'), get('from_account_name')]).toEqual(['', '']);
    expect(get('note')).toBe("'@evil");
  });

  it('writes a stored 1 or 0 of a boolean column as true or false, and anything else as it is', () => {
    const rec = rawRecord(TRANSACTION_COLUMNS, stored);
    const get = (c: string) => cell(TRANSACTION_COLUMNS, rec, c);
    expect([get('essential'), get('repeating'), get('exclude_from_typical')]).toEqual(['true', 'false', '7']);
  });
});

describe('sortForExport (PL7-13)', () => {
  it('orders by date, then time with empty first, then created_at, then id, and leaves the input alone', () => {
    const later = '2026-08-16T13:00:00+05:30';
    const rows = [
      tx({ id: 'f', date: '2026-08-11', time: null }),
      tx({ id: 'e', date: '2026-08-10', time: '10:00' }),
      tx({ id: 'd', date: '2026-08-10', time: '09:00', createdAt: later }),
      tx({ id: 'c', date: '2026-08-10', time: '09:00' }),
      tx({ id: 'b', date: '2026-08-10', time: '09:00' }),
      tx({ id: 'a', date: '2026-08-10', time: null }),
    ];
    expect(sortForExport(rows).map((t) => t.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(rows.map((t) => t.id)).toEqual(['f', 'e', 'd', 'c', 'b', 'a']);
  });
});
