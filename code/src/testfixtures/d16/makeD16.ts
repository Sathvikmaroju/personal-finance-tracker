/**
 * D-16 Malformed import corpus (doc 23), built from D-02 with the CSV codec and rows. The clean files are D-02's
 * export of November 2025 with the four reference sheets whole; each defect file is that transactions file with one
 * defect. What the import must report is in `manifest.json`, written by hand and never from this file.
 * Run by hand after a D-02 or format change: set D16_WRITE=1 and run `npx jest d16`.
 */
import { APP_VERSION } from '../../application/appVersion';
import { accountRepository } from '../../data/repositories/accountRepository';
import { categoryRepository } from '../../data/repositories/categoryRepository';
import { commitmentRepository } from '../../data/repositories/commitmentRepository';
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { MAX_BALANCE_PAISE, MAX_ENTRY_PAISE } from '../../domain/amountBounds';
import { SYSTEM_IDS, type Transaction } from '../../domain/entities';
import { addMoney, paise } from '../../domain/money';
import { writeCsv } from '../../domain/portability/csv';
import {
  ACCOUNT_COLUMNS,
  accountRecord,
  CATEGORY_COLUMNS,
  categoryRecord,
  COMMITMENT_COLUMNS,
  commitmentRecord,
  PAYEE_COLUMNS,
  payeeRecord,
  sortForExport,
  TRANSACTION_COLUMNS,
  transactionRecord,
} from '../../domain/portability/csvRows';
import type { CsvRecord } from '../../domain/portability/types';
import { ANCHOR_TIMESTAMP } from '../clock';
import { buildD02 } from '../d02';
import { loadDataset } from '../load';

/** The IDs of rows that D-02 does not have. */
const newId = (n: number): string => `d1600000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Column name to cell text, written over a record as it stands: no escaping and no money check. */
type Cells = Readonly<Record<string, string>>;
const withCells = (record: CsvRecord, cells: Cells): CsvRecord =>
  TRANSACTION_COLUMNS.map((column, i) => cells[column] ?? record[i]!);

/** The row number a spreadsheet shows for record `i` of a file with a header line. */
const FIRST_ROW = 3;
const insert = (records: readonly CsvRecord[], row: number, ...added: CsvRecord[]): CsvRecord[] => {
  const at = row - FIRST_ROW;
  return [...records.slice(0, at), ...added, ...records.slice(at)];
};

/** By file name, relative to this folder. */
export async function buildD16(): Promise<Record<string, string>> {
  const { db } = await loadDataset(buildD02());
  const transactions = await transactionRepository(db).listAll();
  const accounts = (await accountRepository(db).listAll()).filter((a) => !a.isSystem);
  const categories = (await categoryRepository(db).listAll()).filter((c) => !c.isSystem);
  const payeeIds = [...new Set(transactions.flatMap((t) => t.payeeId ?? []))].sort();
  const payees = await payeeRepository(db).getByIds(payeeIds);
  const commitments = await commitmentRepository(db).list();
  payees.sort((a, b) => (a.id < b.id ? -1 : 1));

  const names = {
    accounts: new Map(accounts.map((a) => [a.id, a])),
    categories: new Map(categories.map((c) => [c.id, c])),
    payees: new Map(payees.map((p) => [p.id, p])),
  };
  const header = (rows: number) => ({
    schema_version: '1',
    app_version: APP_VERSION,
    exported_at: ANCHOR_TIMESTAMP,
    scope: 'period',
    rows: String(rows),
    from: '2025-11-01',
    to: '2025-11-30',
  });

  const month = sortForExport(transactions.filter((t) => t.date.startsWith('2025-11')));
  const records = month.map((t) => transactionRecord(t, names));
  const file = (body: readonly CsvRecord[], fields: Cells = header(records.length)) =>
    writeCsv(fields, TRANSACTION_COLUMNS, body);
  const clean = file(records);

  const accountId = (name: string): string => accounts.find((a) => a.name === name)!.id;
  const categoryId = (name: string): string => categories.find((c) => c.name === name)!.id;
  const bank = accountId('Bank');

  /** A new `out` row from Bank, valid as it stands. */
  const spend = (n: number, over: Partial<Transaction> = {}): CsvRecord =>
    transactionRecord(
      {
        id: newId(n),
        kind: 'out',
        amount: paise(25000),
        date: '2025-11-15',
        time: null,
        fromAccountId: bank,
        toAccountId: null,
        categoryId: categoryId('Food & Groceries'),
        payeeId: null,
        note: null,
        essential: true,
        repeating: false,
        backOfId: null,
        commitmentId: null,
        groupId: null,
        outsideLabel: null,
        excludeFromTypical: false,
        createdAt: ANCHOR_TIMESTAMP,
        updatedAt: ANCHOR_TIMESTAMP,
        ...over,
      },
      names,
    );
  const moveFromBank = (n: number, to: string, over: Partial<Transaction> = {}): CsvRecord =>
    spend(n, { kind: 'move', toAccountId: accountId(to), categoryId: null, essential: null, repeating: null, ...over });
  const moneyBack = (n: number, parentId: string, to: string, over: Partial<Transaction> = {}): CsvRecord =>
    spend(n, {
      kind: 'back',
      fromAccountId: null,
      toAccountId: to,
      categoryId: null,
      essential: null,
      repeating: null,
      backOfId: parentId,
      ...over,
    });

  /** One existing record, changed in place. */
  const change = (find: (t: Transaction) => boolean, cells: (record: CsvRecord) => Cells): string => {
    const at = month.findIndex(find);
    return file(records.map((r, i) => (i === at ? withCells(r, cells(r)) : r)));
  };
  const cellOf = (record: CsvRecord, column: string): string => record[TRANSACTION_COLUMNS.indexOf(column)]!;

  /** A copy of `body` with the cells of one spreadsheet row changed. */
  const atRow = (body: readonly CsvRecord[], row: number, cells: (record: CsvRecord) => Cells): CsvRecord[] =>
    body.map((r, i) => (i === row - FIRST_ROW ? withCells(r, cells(r)) : r));
  const upper = (record: CsvRecord, ...columns: string[]): Cells =>
    Object.fromEntries(columns.map((column) => [column, cellOf(record, column).toUpperCase()]));
  /** Row 8 has false in all three flags; row 42 has essential true. */
  const upperFalse = (body: readonly CsvRecord[]) =>
    atRow(body, 8, (r) => upper(r, 'essential', 'repeating', 'exclude_from_typical'));
  const upperTrue = (body: readonly CsvRecord[]) => atRow(body, 42, (r) => upper(r, 'essential'));

  const refunded = new Set(month.flatMap((t) => t.backOfId ?? []));
  const parent = month.find(
    (t) => t.kind === 'out' && t.categoryId === categoryId('Shopping') && !refunded.has(t.id),
  )!;
  const firstBack = month.findIndex((t) => t.kind === 'back');
  const backMoved = records.filter((_, i) => i !== firstBack);
  const padded = clean
    .split('\r\n')
    .map((line, i, all) => (i === all.length - 1 ? line : line + ','.repeat(i === 0 ? 17 : 2)))
    .join('\r\n');

  return {
    'clean/transactions.csv': clean,
    'clean/accounts.csv': writeCsv(header(accounts.length), ACCOUNT_COLUMNS, accounts.map(accountRecord)),
    'clean/categories.csv': writeCsv(header(categories.length), CATEGORY_COLUMNS, categories.map(categoryRecord)),
    'clean/payees.csv': writeCsv(header(payees.length), PAYEE_COLUMNS, payees.map(payeeRecord)),
    'clean/commitments.csv': writeCsv(header(commitments.length), COMMITMENT_COLUMNS, commitments.map(commitmentRecord)),

    '01-unknown-account.csv': file(
      insert(records, 7, withCells(spend(1), { from_account_id: newId(901), from_account_name: 'Old bank' })),
    ),
    '02-renamed-account.csv': change(
      (t) => t.kind === 'out' && t.fromAccountId === bank,
      () => ({ from_account_name: 'Salary account' }),
    ),
    // One row of a group of two, as when its partner was deleted from the file (doc 26: a group is two rows).
    '03-partial-group.csv': file(insert(records, 8, moveFromBank(3, 'Card', { groupId: newId(940) }))),
    '04-refund-over-parent.csv': file(
      insert(
        records,
        12,
        moneyBack(4, parent.id, parent.fromAccountId!, {
          amount: addMoney(parent.amount, paise(100)),
          date: parent.date,
        }),
      ),
    ),
    '05-refund-before-parent.csv': file(insert(backMoved, 6, records[firstBack]!)),
    '06-invalid-kind.csv': file(insert(records, 9, withCells(spend(6), { kind: 'transfer' }))),
    '07-negative-amount.csv': file(insert(records, 10, withCells(spend(7), { amount_paise: '-25000' }))),
    '08-future-date.csv': file(insert(records, 11, spend(8, { date: '2026-08-17' }))),
    '09-missing-header.csv': clean.replace(/# [^\r]*\r\n/, ''),
    '10-newer-schema.csv': file(records, { ...header(records.length), schema_version: '2' }),
    // Raw, as another tool would write it: this app's export puts a quote in front.
    '11-formula-text.csv': file(insert(records, 13, withCells(spend(11), { note: '=SUM(A1:A9)' }))),
    '12-nul-in-field.csv': file(insert(records, 14, withCells(spend(12), { note: 'milk\u0000bread' }))),
    '13-blank-line.csv': file(insert(records, 15, [])),
    '14-over-cap-entry.csv': file(insert(records, 16, spend(14, { amount: addMoney(MAX_ENTRY_PAISE, paise(1)) }))),
    '15-over-cap-balance.csv': file(
      insert(records, 17, moveFromBank(15, 'Cash', { amount: addMoney(MAX_BALANCE_PAISE, paise(1)) })),
    ),
    '16-uppercase-uuid.csv': change(
      (t) => t.kind === 'out' && t.fromAccountId === accountId('Card'),
      (r) => ({
        id: cellOf(r, 'id').toUpperCase(),
        from_account_id: cellOf(r, 'from_account_id').toUpperCase(),
      }),
    ),
    '17-uppercase-booleans.csv': file(upperTrue(upperFalse(records))),
    '18-trailing-blank-cells.csv': padded,
    '19-invalid-parent.csv': file(
      insert(
        records,
        18,
        withCells(spend(191), { amount_paise: '-10000' }),
        moneyBack(192, newId(191), bank, { amount: paise(5000) }),
      ),
    ),
    '20-partial-group-refused-member.csv': file(
      insert(
        records,
        8,
        moveFromBank(31, 'Card', { groupId: newId(930) }),
        withCells(spend(32, { categoryId: SYSTEM_IDS.interest, groupId: newId(930) }), {
          from_account_id: newId(901),
          from_account_name: 'Old bank',
          category_name: 'Interest & charges',
        }),
      ),
    ),
  };
}
