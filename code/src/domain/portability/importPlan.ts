/**
 * Import planning for the whole of a set of CSV files (doc 16 §2, PL7-9 to PL7-11). Pure domain code: it writes
 * nothing. `planReferences` plans the reference sheets; this plans the transaction sheet on top of them, decides which
 * rows are added and why the others are not, and gives the preview and its digest. Rows are only added: an ID that is
 * already here is skipped, never updated.
 *
 * A refused row can leave another row short (its group, its money back, the zero of an archived account), so the rules
 * that need other rows run again until nothing changes.
 */
import { balanceDeltas } from '../balance';
import { keepImportMatches, type FreezePlan } from '../commitments/matching';
import type {
  Account,
  AccountId,
  Category,
  CategoryId,
  OccurrenceId,
  Transaction,
  TransactionId,
  TransactionKind,
} from '../entities';
import { validationError } from '../errors';
import { addMoney, isZero, MoneyIntegrityError, ZERO_MONEY, type Money } from '../money';
import type { Commitment, MatchCandidate, OccurrenceView, StoredOccurrence } from '../planning';
import { err, ok, type Result } from '../result';
import type { HhMm, IdGenerator, IsoDate } from '../time';
import { validateTransaction, type TransactionValidationContext } from '../validation/transactionValidator';
import { parseTransactionRecord, readableId, sheetOf, TRANSACTION_COLUMNS } from './csvRows';
import { fileNotes, planReferences, type ReferenceContext, type ReferencePlan } from './importReferences';
import type { CsvFile, CsvSheet, ImportIssue, ImportNote, ImportPreview, ImportReason, ImportWarning } from './types';

/** What the plan needs of a stored row that money came back from. */
export interface ImportParent {
  kind: TransactionKind;
  date: IsoDate;
  amount: Money;
  /** The stored `back` rows against it. */
  backsTotal: Money;
}

/** The bills as they are before the import: what `readBillState` gives. */
export interface BillStateForKeep {
  commitments: readonly Commitment[];
  stored: readonly StoredOccurrence[];
  occurrences: readonly OccurrenceView[];
  candidates: readonly MatchCandidate[];
}

export interface ImportContext extends ReferenceContext {
  /** The CSV schema version of this build; a newer file is refused. */
  schemaVersion: number;
  now: HhMm;
  /** Every stored transaction. */
  existingTxIds: ReadonlySet<TransactionId>;
  /** At least every stored transaction that a row of the files names in `back_of_id`. */
  parents: ReadonlyMap<TransactionId, ImportParent>;
  /** The `group_id` of every stored row. */
  existingGroupIds: ReadonlySet<string>;
  /** Accounts with a stored `start` row. */
  accountsWithStart: ReadonlySet<AccountId>;
  /** Every account with a balance other than zero; an absent account is at zero. */
  balances: ReadonlyMap<AccountId, Money>;
  billState: BillStateForKeep;
}

export interface ImportPlan {
  preview: Omit<ImportPreview, 'token'>;
  references: ReferencePlan;
  /** New rows only, in insert order: every other row in file order, then the money back. */
  transactions: Transaction[];
  /** Matches of the bills already here, to store so that the import does not take them away (BD-75, PL7-11i). */
  keptMatches: FreezePlan;
}

/** A new row of a transaction sheet. */
interface Row {
  row: number;
  id: TransactionId;
  groupId: string | null;
  tx: Transaction;
  warnings: ImportWarning[];
}
interface Refused {
  row: number;
  id: string | null;
  groupId: string | null;
  reason: ImportReason;
}

/** The reason for an entry rule; every other rule is a row that is not set up correctly. */
const RULE_REASONS: Readonly<Record<string, ImportReason>> = {
  amount_positive: 'invalid_amount',
  amount_too_large: 'amount_too_large',
  date_invalid: 'invalid_date',
  time_invalid: 'invalid_time',
  date_in_future: 'future_date',
  loan_deferred: 'loan_row',
  back_parent_missing: 'unknown_parent',
  back_before_parent: 'invalid_date',
  back_exceeds_parent: 'over_refund',
};

/** The file as a whole: the first refusal, or null. A newer file is checked first: its columns may differ. */
function fileRefusal(files: readonly CsvFile[], schemaVersion: number): string | null {
  if (files.some((f) => Number(f.header?.schema_version) > schemaVersion)) return 'csv_newer';
  const seen = new Set<CsvSheet>();
  for (const file of files) {
    const sheet = sheetOf(file.columns);
    // With the header line of this app, the file is an export that has lost a column.
    if (sheet === null) return file.header === null ? 'csv_unknown_sheet' : 'csv_missing_column';
    if (seen.has(sheet)) return 'csv_duplicate_sheet';
    seen.add(sheet);
  }
  return null;
}

const sides = (t: Transaction): (AccountId | null)[] => [t.fromAccountId, t.toAccountId];

/** The transaction sheet, each row judged by itself against the database and the reference sheets. */
interface SheetRows {
  rows: Row[];
  refused: Refused[];
  notes: ImportNote[];
  read: number;
  skipped: number;
}

/** Money back is not checked here: it needs its purchase. */
function readRows(
  files: readonly CsvFile[],
  ctx: ImportContext,
  references: ReferencePlan,
  validation: TransactionValidationContext,
): SheetRows {
  const { accounts, categories } = validation;
  const accountsWithStart = new Set(ctx.accountsWithStart);
  /** Why the sheet refused the account or category `id`, else `unknown`. */
  const whyMissing = (sheet: CsvSheet, id: string, unknown: ImportReason): ImportReason =>
    (references.refused.has(id) ? references.issues.find((i) => i.file === sheet && i.id === id)?.reason : undefined) ??
    unknown;

  const rows: Row[] = [];
  const refused: Refused[] = [];
  const notes: ImportNote[] = [];
  const seen = new Set<string>();
  let read = 0;
  let skipped = 0;

  for (const file of files) {
    if (sheetOf(file.columns) !== 'transactions') continue;
    notes.push(...fileNotes(file, 'transactions', TRANSACTION_COLUMNS));
    file.records.forEach((rec, index) => {
      const row = file.firstDataRow + index;
      const id = readableId(rec, file.columns);
      const repeated = id !== null && seen.has(id);
      if (id !== null) seen.add(id);
      read += 1;

      const parsed = parseTransactionRecord(rec, file.columns, row);
      if ('issue' in parsed) {
        refused.push({ row, id, groupId: readableId(rec, file.columns, 'group_id'), reason: parsed.issue });
        return;
      }
      const { value } = parsed;
      const refuse = (reason: ImportReason) => refused.push({ row, id, groupId: value.groupId, reason });
      if (ctx.existingTxIds.has(value.id)) {
        skipped += 1;
        return;
      }
      if (repeated) return refuse('duplicate_in_file');

      for (const accountId of sides(value)) {
        if (accountId !== null && !accounts.has(accountId)) {
          return refuse(whyMissing('accounts', accountId, 'unknown_account'));
        }
      }
      if (value.categoryId !== null && !categories.has(value.categoryId)) {
        return refuse(whyMissing('categories', value.categoryId, 'unknown_category'));
      }

      // A payee or a bill moves no money: a row keeps its place without the link (doc 16 §7).
      const warnings: ImportWarning[] = [];
      const tx = { ...value };
      if (tx.payeeId !== null && !references.resolvable.payees.has(tx.payeeId)) {
        tx.payeeId = null;
        warnings.push('payee_cleared');
      }
      if (tx.commitmentId !== null && !(references.resolvable.commitments as ReadonlySet<string>).has(tx.commitmentId)) {
        tx.commitmentId = null;
        warnings.push('bill_cleared');
      }
      if (parsed.formulaText) warnings.push('formula_text');

      if (tx.kind !== 'back') {
        const checked = validateTransaction(tx, { ...validation, accountsWithStart });
        if (!checked.ok) return refuse(RULE_REASONS[checked.error.rule] ?? 'invalid_shape');
        if (tx.kind === 'start') {
          for (const accountId of sides(tx)) if (accountId !== null) accountsWithStart.add(accountId);
        }
      }
      rows.push({ row, id: tx.id, groupId: tx.groupId, tx, warnings });
    });
  }
  return { rows, refused, notes, read, skipped };
}

/** The money back that does not fit its purchase, taken in file order: each one uses up room. */
function checkBacks(
  live: readonly Row[],
  refusedIds: ReadonlySet<string | null>,
  parents: ImportContext['parents'],
  validation: TransactionValidationContext,
): Map<Row, ImportReason> {
  const byId = new Map(live.map((r) => [r.id, r.tx]));
  const refunded = new Map<TransactionId, Money>();
  const refusals = new Map<Row, ImportReason>();
  for (const r of live) {
    if (r.tx.kind !== 'back') continue;
    // Money back that names no purchase is one whose purchase is not found.
    const parentId = r.tx.backOfId ?? '';
    const here = parents.get(parentId);
    const parent = here ? { id: parentId, ...here } : (byId.get(parentId) ?? null);
    const before = refunded.get(parentId) ?? here?.backsTotal ?? ZERO_MONEY;
    const checked = validateTransaction(r.tx, { ...validation, backParent: parent, refundedSoFar: before });
    if (checked.ok) {
      refunded.set(parentId, addMoney(before, r.tx.amount));
      continue;
    }
    const reason = RULE_REASONS[checked.error.rule] ?? 'invalid_shape';
    refusals.set(r, reason === 'unknown_parent' && refusedIds.has(parentId) ? 'parent_invalid' : reason);
  }
  return refusals;
}

/**
 * The rows of every group that is short: fewer than two rows across the files and the database, or a member refused
 * (EX-03). A CSV carries no group size, so a group of three with one row deleted from the file cannot be seen.
 */
function shortGroupRows(
  accepted: readonly Row[],
  refused: readonly { id: string | null; groupId: string | null }[],
  ctx: ImportContext,
): Row[] {
  const groupOf = new Map<string, string | null>(accepted.map((r) => [r.id, r.groupId]));
  const short = new Set<string>();
  for (const { id, groupId } of refused) {
    if (groupId === null) continue;
    // A second use of an ID is not a missing member when the row itself is added to this group, or is here already.
    if (id === null || !(ctx.existingTxIds.has(id) || groupOf.get(id) === groupId)) short.add(groupId);
  }
  const members = new Map<string, Row[]>();
  for (const r of accepted) {
    if (r.groupId !== null) members.set(r.groupId, [...(members.get(r.groupId) ?? []), r]);
  }
  return [...members].flatMap(([groupId, group]) =>
    short.has(groupId) || group.length + (ctx.existingGroupIds.has(groupId) ? 1 : 0) < 2 ? group : [],
  );
}

/** The rows of the first archived account that would not end at zero (PL7-11d, EX-01). */
function openArchivedRows(
  accepted: readonly Row[],
  archived: readonly Account[],
  balances: ImportContext['balances'],
): Row[] {
  const deltas = balanceDeltas(accepted.map((r) => r.tx));
  const open = archived.find((a) => {
    const delta = deltas.get(a.id);
    return delta !== undefined && !isZero(addMoney(balances.get(a.id) ?? ZERO_MONEY, delta));
  });
  return open === undefined ? [] : accepted.filter((r) => sides(r.tx).includes(open.id));
}

/** The rows that are added, and why each other row of `sheet.rows` is not. */
function settle(
  sheet: SheetRows,
  ctx: ImportContext,
  validation: TransactionValidationContext,
): { accepted: Row[]; refusals: Map<Row, ImportReason> } {
  const archived = [...validation.accounts.values()].filter((a) => a.isArchived);
  /** Rows that a group or an archived account takes out. It only grows, so the passes end. */
  const excluded = new Map<Row, ImportReason>();
  for (;;) {
    const live = sheet.rows.filter((r) => !excluded.has(r));
    const refusedIds = new Set([...sheet.refused, ...excluded.keys()].map((r) => r.id));
    const backRefusals = checkBacks(live, refusedIds, ctx.parents, validation);
    const accepted = live.filter((r) => !backRefusals.has(r));

    const short = shortGroupRows(accepted, [...sheet.refused, ...excluded.keys(), ...backRefusals.keys()], ctx);
    if (short.length > 0) {
      for (const r of short) excluded.set(r, 'partial_group');
      continue;
    }
    // One account a pass: its rows may be what another one needs.
    const open = openArchivedRows(accepted, archived, ctx.balances);
    if (open.length === 0) return { accepted, refusals: new Map([...excluded, ...backRefusals]) };
    for (const r of open) excluded.set(r, 'archived_not_zero');
  }
}

function previewOf(
  references: ReferencePlan,
  sheet: SheetRows,
  accepted: readonly Row[],
  refusals: ReadonlyMap<Row, ImportReason>,
): ImportPlan['preview'] {
  const refusedRows = [
    ...sheet.refused,
    ...[...refusals].map(([r, reason]) => ({ row: r.row, id: r.id, reason })),
  ].sort((a, b) => a.row - b.row);
  const invalid: ImportIssue[] = [
    ...references.issues,
    ...refusedRows.map(({ row, id, reason }) => ({ file: 'transactions' as const, row, id, reason })),
  ];
  const warnings: ImportNote[] = [
    ...references.notes,
    ...sheet.notes,
    ...accepted.flatMap((r) => r.warnings.map((warning) => ({ file: 'transactions' as const, row: r.row, warning }))),
  ];
  const added =
    references.accounts.length +
    references.categories.length +
    references.payees.length +
    references.commitments.length +
    accepted.length;
  return {
    read: references.read + sheet.read,
    added,
    skipped: references.skipped + sheet.skipped,
    invalid,
    warnings,
    digest: '',
  };
}

export function planImport(files: readonly CsvFile[], ctx: ImportContext, newId: IdGenerator): Result<ImportPlan> {
  const refusal = fileRefusal(files, ctx.schemaVersion);
  if (refusal !== null) return err(validationError('files', refusal));

  const references = planReferences(files, ctx, newId);
  const accounts = new Map<AccountId, Account>([...ctx.accounts, ...references.accounts].map((a) => [a.id, a]));
  const validation: TransactionValidationContext = {
    today: ctx.today,
    nowTime: ctx.now,
    accounts,
    categories: new Map<CategoryId, Category>([...ctx.categories, ...references.categories].map((c) => [c.id, c])),
    backParent: null,
    refundedSoFar: ZERO_MONEY,
    accountsWithStart: ctx.accountsWithStart,
    importing: true,
  };
  const sheet = readRows(files, ctx, references, validation);
  let settled: ReturnType<typeof settle>;
  try {
    settled = settle(sheet, ctx, validation);
    // The stored balance and the new rows together must stay a safe whole number, as the Writer computes them.
    for (const [id, delta] of balanceDeltas(settled.accepted.map((r) => r.tx))) addMoney(ctx.balances.get(id) ?? ZERO_MONEY, delta);
  } catch (e) {
    // Only a crafted file reaches this: its amounts, each within its cap, add up past the safe range of paise.
    if (!(e instanceof MoneyIntegrityError)) throw e;
    return err(validationError('files', 'csv_total_too_large'));
  }
  const { accepted, refusals } = settled;

  const transactions = [
    ...accepted.filter((r) => r.tx.kind !== 'back'),
    ...accepted.filter((r) => r.tx.kind === 'back'),
  ].map((r) => r.tx);
  const plan: ImportPlan = {
    preview: previewOf(references, sheet, accepted, refusals),
    references,
    transactions,
    keptMatches: keepImportMatches({
      ...ctx.billState,
      addedBills: references.commitments,
      addsRows: transactions.length > 0,
      accountsById: accounts,
      newId: () => newId() as OccurrenceId,
    }),
  };
  plan.preview.digest = planDigest(plan);
  return ok(plan);
}

/**
 * What must still hold when the preview is confirmed: the same new rows, the same refused rows and warnings, and the
 * same matches to store. It leaves out the IDs that are drawn anew at each plan (bill history, stored matches).
 */
export function planDigest(plan: ImportPlan): string {
  const { references, keptMatches, preview } = plan;
  const sorted = (lines: string[]) => lines.sort();
  return JSON.stringify([
    sorted(
      [
        ...references.accounts,
        ...references.categories,
        ...references.payees,
        ...references.commitments,
        ...plan.transactions,
      ].map((r) => r.id),
    ),
    sorted(preview.invalid.map((i) => `${i.file}|${i.row}|${i.id}|${i.reason}`)),
    sorted(preview.warnings.map((w) => `${w.file}|${w.row}|${w.warning}`)),
    sorted([...keptMatches.insert, ...keptMatches.update].map((r) => `${r.commitmentId}|${r.dueDate}|${r.transactionId}`)),
  ]);
}
