/** @jest-environment node */
/// <reference types="node" />
/**
 * The D-16 corpus through the import plan (doc 23, doc 22 T-114 to T-117): each defect file with the four clean
 * reference sheets, into an empty database and into D-02. `d16/manifest.json` is written by hand from each defect and
 * is the oracle.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BILL_DAYS_AHEAD, readBillState } from '../../../application/billState';
import { initializeDatabase } from '../../../data/bootstrap';
import { accountRepository } from '../../../data/repositories/accountRepository';
import { categoryRepository } from '../../../data/repositories/categoryRepository';
import { commitmentRepository } from '../../../data/repositories/commitmentRepository';
import { payeeRepository } from '../../../data/repositories/payeeRepository';
import { transactionRepository } from '../../../data/repositories/transactionRepository';
import { SCHEMA_VERSION } from '../../../data/schema/v1';
import { openNodeSqliteDatabase } from '../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../data/sqlite/sqlDatabase';
import { testClock } from '../../../testfixtures/clock';
import { buildD02 } from '../../../testfixtures/d02';
import { seededIdGenerator } from '../../../testfixtures/ids';
import { loadDataset } from '../../../testfixtures/load';
import { balanceDeltas } from '../../balance';
import { addMoney, ZERO_MONEY } from '../../money';
import { addDays } from '../../listing';
import { parseCsv } from '../csv';
import { planImport, type ImportContext, type ImportParent } from '../importPlan';
import type { CsvFile, CsvSheet, ImportReason, ImportWarning } from '../types';

jest.setTimeout(120000);

const DIR = path.join(__dirname, '..', '..', '..', 'testfixtures', 'd16');
const AT = '2026-08-16T12:00:00+05:30';

interface Counts {
  read: number;
  added: number;
  skipped: number;
}
interface Defect {
  file: string;
  refused: string | null;
  intoEmpty: Counts | null;
  intoD02: Counts | null;
  issues: { file: CsvSheet; row: number; id: string | null; reason: ImportReason }[];
  warnings: { file: CsvSheet; row: number | null; warning: ImportWarning }[];
}
const MANIFEST = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as {
  cleanRows: number;
  references: Record<string, number>;
  defects: Defect[];
};
const REFERENCE_ROWS = Object.values(MANIFEST.references).reduce((a, b) => a + b, 0);

const parsed = (name: string): CsvFile => {
  const result = parseCsv(fs.readFileSync(path.join(DIR, name), 'utf8'));
  if (!result.ok) throw new Error(`${name} does not parse`);
  return result.value;
};
const SHEETS = ['accounts', 'categories', 'payees', 'commitments'].map((s) => parsed(`clean/${s}.csv`));

/** What the service reads before it plans. */
async function contextOf(db: SqlDatabase): Promise<ImportContext> {
  const clock = testClock(AT);
  const transactions = await transactionRepository(db).listAll();
  const parents = new Map<string, ImportParent>(
    transactions.map((t) => [t.id, { kind: t.kind, date: t.date, amount: t.amount, backsTotal: ZERO_MONEY }]),
  );
  for (const t of transactions) {
    const parent = t.backOfId === null ? undefined : parents.get(t.backOfId);
    if (parent) parents.set(t.backOfId!, { ...parent, backsTotal: addMoney(parent.backsTotal, t.amount) });
  }
  const payeeIds = await db.all<{ id: string }>('SELECT id FROM payees');
  return {
    schemaVersion: SCHEMA_VERSION,
    today: clock.today(),
    now: clock.nowTime(),
    accounts: await accountRepository(db).listAll(),
    categories: await categoryRepository(db).list({ includeSystem: true }),
    payees: await payeeRepository(db).getByIds(payeeIds.map((p) => p.id)),
    commitments: await commitmentRepository(db).list(),
    existingTxIds: new Set(transactions.map((t) => t.id)),
    parents,
    existingGroupIds: new Set(transactions.flatMap((t) => t.groupId ?? [])),
    accountsWithStart: await transactionRepository(db).accountIdsWithStart(),
    balances: balanceDeltas(transactions),
    billState: await readBillState(db, { clock, monthStartDay: 1 }, { to: addDays(clock.today(), BILL_DAYS_AHEAD) }),
  };
}

const contexts = {} as Record<'intoEmpty' | 'intoD02', ImportContext>;

beforeAll(async () => {
  const empty = openNodeSqliteDatabase(':memory:');
  const made = await initializeDatabase(empty, { clock: testClock(AT), newId: seededIdGenerator('d16:empty'), seedDefaults: false });
  if (!made.ok) throw new Error('no empty database');
  contexts.intoEmpty = await contextOf(empty);
  contexts.intoD02 = await contextOf((await loadDataset(buildD02())).db);
});

const cases = MANIFEST.defects.flatMap((d) => (['intoEmpty', 'intoD02'] as const).map((target) => [d.file, target, d] as const));

test.each(cases)('%s %s', (name, target, defect) => {
  const result = planImport([parsed(name), ...SHEETS], contexts[target], seededIdGenerator('d16:plan'));

  if (defect.refused !== null) {
    expect(result.ok ? null : result.error.rule).toBe(defect.refused);
    return;
  }
  if (!result.ok) throw new Error(`refused: ${result.error.rule}`);
  const plan = result.value;

  // The reference sheets: every row is new into an empty database, and already here in D-02.
  expect([plan.references.read, plan.references.skipped]).toEqual([REFERENCE_ROWS, target === 'intoEmpty' ? 0 : REFERENCE_ROWS]);
  expect(plan.references.issues).toEqual([]);
  const referencesAdded = target === 'intoEmpty' ? REFERENCE_ROWS : 0;

  const counts = defect[target]!;
  expect({
    read: plan.preview.read - plan.references.read,
    added: plan.transactions.length,
    skipped: plan.preview.skipped - plan.references.skipped,
  }).toEqual(counts);
  expect(plan.preview.added).toBe(referencesAdded + counts.added);
  expect(plan.preview.invalid).toEqual(defect.issues);
  // A warning with no row in the manifest does not pin one.
  expect(plan.preview.warnings.map((w) => ({ ...w, row: defect.warnings.some((d) => d.row === null) ? null : w.row }))).toEqual(
    defect.warnings,
  );
});

test('the corpus ran whole', () => {
  expect(cases).toHaveLength(40);
});
