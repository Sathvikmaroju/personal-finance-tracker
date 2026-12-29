/**
 * CSV export, validate and import (Phase 7 Task 17; doc 16 §1-§2, PL7-6 to PL7-13, BD-75, D-C5, D-C10).
 *
 * - `exportCsv`: one consistent read → five files with one stamp, each a verified write. A filter export holds the
 *   rows the Transactions list shows for that filter, through the list's own resolver.
 * - `validate`: reads each file once, holds what it read under a token and plans the import. It writes nothing.
 * - `importCsv`: plans again from the held files inside one Writer write, and refuses `import_stale` when the plan
 *   is no longer the previewed one. A file changed on disk after the preview is not read again.
 *
 * Every file is untrusted: the plan decides what a row may do. Errors and the problem list carry rule codes, app
 * text, row numbers and IDs only, never a cell of the file (PL7-24).
 */
import { errorCode } from '../data/errorCode';
import { accountRepository, accountSnapshot } from '../data/repositories/accountRepository';
import { categoryRepository, categorySnapshot } from '../data/repositories/categoryRepository';
import {
  amountChangeSnapshot,
  commitmentRepository,
  commitmentSnapshot,
} from '../data/repositories/commitmentRepository';
import { payeeRepository, payeeSnapshot } from '../data/repositories/payeeRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import { SCHEMA_VERSION } from '../data/schema/v1';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { balanceDeltas } from '../domain/balance';
import type { RowSnapshot, SnapshotTable } from '../domain/changeSet';
import type { Transaction, TransactionId } from '../domain/entities';
import { constraintViolation, storageError, validationError, type DomainError } from '../domain/errors';
import { addDays } from '../domain/listing';
import { sumMoney, type Money } from '../domain/money';
import { parseCsv, writeCsv } from '../domain/portability/csv';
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
} from '../domain/portability/csvRows';
import { planImport, type ImportContext, type ImportPlan } from '../domain/portability/importPlan';
import type { ReferencePlan } from '../domain/portability/importReferences';
import type { CsvFile, CsvRecord, CsvSheet, ImportPreview, ImportReason } from '../domain/portability/types';
import { err, ok, type Result } from '../domain/result';
import { isValidIsoDate, type Clock, type IdGenerator, type IsoDate } from '../domain/time';
import { APP_VERSION } from './appVersion';
import { fileStamp, MAX_BACKUP_BYTES } from './backupService';
import { BILL_DAYS_AHEAD, readBillState } from './billState';
import { freezeWrites, type RowWrite } from './commitmentWrites';
import type { FilePort, FileRef, FolderRef } from './files/filePort';
import { createTransactionQueryService, searchText, type TransactionFilter } from './transactionQueryService';
import type { UndoService } from './undoService';

export type ExportScope =
  | { kind: 'all' }
  | { kind: 'filter'; filter: TransactionFilter }
  | { kind: 'period'; from: IsoDate; to: IsoDate };

export interface ImportCounts {
  read: number;
  skipped: number;
  added: number;
}

export interface CsvService {
  /** The file picker for `validate`: CSV files, more than one. Empty when the person cancels. */
  pickFiles(): Promise<Result<readonly FileRef[]>>;
  /** Five files. `rows` counts the transactions. A failed write can leave the files written before it. */
  exportCsv(scope: ExportScope, folder: FolderRef): Promise<Result<{ files: readonly FileRef[]; rows: number }>>;
  /**
   * Reads the files once and holds them under `preview.token`; a new call replaces the one held. Writes nothing.
   * A `csv_newer` refusal has the field `version:N/M`: the newest file format, and the highest this build reads.
   */
  validate(files: readonly FileRef[]): Promise<Result<ImportPreview>>;
  /** All or nothing, from the held files. The token is used up, whatever the result. No Undo (doc 16). */
  importCsv(token: string): Promise<Result<ImportCounts>>;
  /** Drops the held files (cancel, unmount). */
  discard(token: string): void;
  /** The rows the preview refused, as a CSV file: sheet, row, ID and the reason in words (doc 16 §2). */
  failuresCsv(token: string, folder: FolderRef): Promise<Result<FileRef>>;
}

/** `planned`: in `prepare`, nothing written. `written`: every row written, not committed. */
export type CsvPauseStep = 'planned' | 'written';

export interface CsvServiceDeps {
  db: SqlDatabase;
  writer: Writer;
  undo: UndoService;
  filePort: FilePort;
  clock: Clock;
  newId: IdGenerator;
  /** Test seam (plan "Test seams": a child process signals and is killed, T-127); production passes none. */
  pause?: (step: CsvPauseStep) => Promise<void>;
}

/** Brief NC7-130. Its digit keeps it out of `errors.ts` (MT7-13). */
export const INVALID_TEXT_MESSAGE = 'The text has characters the app cannot read. Save the file as CSV UTF-8 and try again';

/** One file for each sheet (PL7-13). */
const MAX_FILES = 5;
/** Brief NC7-47. */
export const SHEET_NAMES: Readonly<Record<CsvSheet, string>> = {
  transactions: 'Transactions',
  accounts: 'Accounts',
  categories: 'Categories',
  payees: 'Payees',
  commitments: 'Regular bills',
};

/** Throws for a reason with no line, so that the problem list never holds a blank one. */
const reasonText = (reason: ImportReason): string =>
  reason === 'invalid_text' ? INVALID_TEXT_MESSAGE : constraintViolation(reason).message;

/** The Writer bumps `canonical_version` on every write, so an import that adds nothing does not reach it. */
const NOTHING_TO_WRITE: DomainError = constraintViolation('import_stale');

/** A decoder may drop the byte order mark. */
const withoutMark = (text: string): string => (text.startsWith('\uFEFF') ? text.slice(1) : text);

function periodRefusal(from: IsoDate, to: IsoDate, today: IsoDate): DomainError | null {
  if (!isValidIsoDate(from)) return validationError('from', 'date_invalid');
  if (!isValidIsoDate(to) || to < from) return validationError('to', 'date_invalid');
  return to > today ? validationError('to', 'date_in_future') : null;
}

/** No narrowing at all. The list itself reads a missing period as this month, so this is not asked of it (PL7-13). */
function isEmptyFilter(f: TransactionFilter): boolean {
  const narrowed = [f.period, f.kind, f.accountId, f.categoryId, f.payeeId].some((value) => value !== undefined);
  return !narrowed && searchText(f.query) === undefined;
}

/** The reference rows of a plan, in insert order: each row's foreign keys are written before it. */
function referenceWrites(plan: ReferencePlan): RowWrite[] {
  const insert = (table: SnapshotTable, id: string, after: RowSnapshot, write: RowWrite['write']): RowWrite => ({
    change: { table, id, before: null, after },
    write,
  });
  return [
    ...plan.categories.map((c) => insert('categories', c.id, categorySnapshot(c), (ex) => categoryRepository(ex).insert(c))),
    ...plan.payees.map((p) => insert('payees', p.id, payeeSnapshot(p), (ex) => payeeRepository(ex).insert(p))),
    ...plan.accounts.map((a) => insert('accounts', a.id, accountSnapshot(a), (ex) => accountRepository(ex).insert(a))),
    ...plan.commitments.map((c) =>
      insert('commitments', c.id, commitmentSnapshot(c), (ex) => commitmentRepository(ex).insert(c)),
    ),
    ...plan.history.map((h) =>
      insert('commitment_amount_history', h.id, amountChangeSnapshot(h), (ex) => commitmentRepository(ex).insertHistory(h)),
    ),
  ];
}

interface Pending {
  token: string;
  files: readonly CsvFile[];
  preview: ImportPlan['preview'];
}

export function createCsvService(deps: CsvServiceDeps): CsvService {
  const { db, writer, undo, filePort, clock, newId, pause } = deps;
  let pending: Pending | null = null;
  /** The last `validate` wins, even when an earlier one finishes after it. */
  let latest = 0;

  /** What a plan is judged against, read through `ex`: one transaction, so every read is of the same data. */
  async function importContext(ex: SqlExecutor): Promise<ImportContext> {
    const transactions = transactionRepository(ex);
    const stored = await transactions.listAll();
    const backs = new Map<TransactionId, Money[]>();
    for (const t of stored) {
      if (t.backOfId === null) continue;
      const amounts = backs.get(t.backOfId);
      if (amounts === undefined) backs.set(t.backOfId, [t.amount]);
      else amounts.push(t.amount);
    }
    const { monthStartDay } = await preferencesRepository(ex).get();
    const today = clock.today();
    return {
      schemaVersion: SCHEMA_VERSION,
      today,
      now: clock.nowTime(),
      accounts: await accountRepository(ex).listAll(),
      categories: await categoryRepository(ex).listAll(),
      payees: await payeeRepository(ex).listAll(),
      commitments: await commitmentRepository(ex).list(),
      existingTxIds: new Set(stored.map((t) => t.id)),
      parents: new Map(
        stored.map((t) => [t.id, { kind: t.kind, date: t.date, amount: t.amount, backsTotal: sumMoney(backs.get(t.id) ?? []) }]),
      ),
      existingGroupIds: new Set(stored.flatMap((t) => t.groupId ?? [])),
      accountsWithStart: await transactions.accountIdsWithStart(),
      balances: balanceDeltas(stored),
      billState: await readBillState(
        ex,
        { clock, monthStartDay },
        { to: addDays(today, BILL_DAYS_AHEAD), outerSnapshot: true },
      ),
    };
  }

  /** The transactions of `scope`, in no set order. */
  async function scoped(tx: SqlExecutor, scope: ExportScope): Promise<Transaction[]> {
    if (scope.kind === 'filter' && !isEmptyFilter(scope.filter)) {
      const list = createTransactionQueryService({ db: tx, clock });
      let page = await list.list(scope.filter);
      const rows = [...page.rows];
      while (page.nextCursor !== null) {
        page = await list.list(scope.filter, page.nextCursor);
        rows.push(...page.rows);
      }
      return rows;
    }
    const all = await transactionRepository(tx).listAll();
    return scope.kind === 'period' ? all.filter((t) => t.date >= scope.from && t.date <= scope.to) : all;
  }

  /** Every sheet of one export, from one read. System rows are in every install, so no reference sheet holds them. */
  async function readSheets(tx: SqlExecutor, scope: ExportScope) {
    const accounts = await accountRepository(tx).listAll();
    const categories = await categoryRepository(tx).listAll();
    const payees = await payeeRepository(tx).listAll();
    const commitments = await commitmentRepository(tx).list();
    const names = {
      accounts: new Map(accounts.map((a) => [a.id, a])),
      categories: new Map(categories.map((c) => [c.id, c])),
      payees: new Map(payees.map((p) => [p.id, p])),
    };
    const sheets: (readonly [CsvSheet, readonly string[], CsvRecord[]])[] = [
      ['transactions', TRANSACTION_COLUMNS, sortForExport(await scoped(tx, scope)).map((t) => transactionRecord(t, names))],
      ['accounts', ACCOUNT_COLUMNS, accounts.filter((a) => !a.isSystem).map(accountRecord)],
      ['categories', CATEGORY_COLUMNS, categories.filter((c) => !c.isSystem).map(categoryRecord)],
      ['payees', PAYEE_COLUMNS, payees.map(payeeRecord)],
      ['commitments', COMMITMENT_COLUMNS, commitments.map(commitmentRecord)],
    ];
    return sheets;
  }

  /** PL7-6: the final name is written, read back and compared; a file that differs is deleted by the port. */
  const writeVerified = (folder: FolderRef, name: string, text: string): Promise<Result<FileRef>> =>
    filePort.writeTextVerified(
      folder,
      name,
      'text/csv',
      text,
      async (readBack) => parseCsv(readBack).ok && withoutMark(readBack) === withoutMark(text),
    );

  const headerOf = (at: string) => ({ schema_version: String(SCHEMA_VERSION), app_version: APP_VERSION, exported_at: at });

  /** The domain refusal does not say which format a newer file has; the screen's hint needs it (brief NC7-57). */
  const newerVersion = (held: readonly CsvFile[]): DomainError => {
    const versions = held.map((f) => Number(f.header?.schema_version)).filter((v) => v > SCHEMA_VERSION);
    return validationError(`version:${Math.max(...versions)}/${SCHEMA_VERSION}`, 'csv_newer');
  };

  return {
    pickFiles: () => filePort.pickFiles('csv', true),

    async exportCsv(scope, folder) {
      if (scope.kind === 'period') {
        const refused = periodRefusal(scope.from, scope.to, clock.today());
        if (refused !== null) return err(refused);
      }
      let sheets: Awaited<ReturnType<typeof readSheets>>;
      try {
        sheets = await db.transaction((tx) => readSheets(tx, scope));
      } catch (e) {
        return err(storageError('snapshot_invalid', errorCode(e)));
      }
      const at = clock.nowTimestamp();
      const files: FileRef[] = [];
      for (const [sheet, columns, records] of sheets) {
        const header = {
          ...headerOf(at),
          scope: scope.kind,
          rows: String(records.length),
          ...(scope.kind === 'period' ? { from: scope.from, to: scope.to } : {}),
        };
        const written = await writeVerified(folder, `pf-export-${fileStamp(at)}-${sheet}.csv`, writeCsv(header, columns, records));
        if (!written.ok) return written;
        files.push(written.value);
      }
      return ok({ files, rows: sheets[0]![2].length });
    },

    async validate(files) {
      const mine = ++latest;
      pending = null;
      if (files.length > MAX_FILES) return err(constraintViolation('csv_too_many_files'));
      const held: CsvFile[] = [];
      for (const file of files) {
        const text = await filePort.readText(file, MAX_BACKUP_BYTES);
        if (!text.ok) return text;
        const csv = parseCsv(text.value);
        // The field keeps the row, for example `row:4`.
        if (!csv.ok) return err(validationError(csv.error.type === 'ValidationError' ? csv.error.field : 'files', 'csv_unreadable'));
        held.push(csv.value);
      }
      try {
        const planned = await db.transaction(async (tx) => planImport(held, await importContext(tx), newId));
        if (!planned.ok) return planned.error.rule === 'csv_newer' ? err(newerVersion(held)) : planned;
        const { preview } = planned.value;
        const token = newId();
        if (mine === latest) pending = { token, files: held, preview };
        return ok({ token, ...preview });
      } catch (e) {
        return err(storageError('write_failed', errorCode(e)));
      }
    },

    async importCsv(token) {
      const held = pending;
      if (held === null || held.token !== token) return err(constraintViolation('import_stale'));
      // Taken before the write, so a second tap finds nothing and no file is imported twice.
      pending = null;
      const { read, skipped, added } = held.preview;
      const written = await writer.run(async (tx) => {
        const context = await importContext(tx);
        const planned = planImport(held.files, context, newId);
        if (!planned.ok) return planned;
        const plan = planned.value;
        // The same digest means the same new rows, refusals and warnings, so the previewed counts still hold.
        if (plan.preview.digest !== held.preview.digest) return err(constraintViolation('import_stale'));
        if (plan.preview.added === 0) return err(NOTHING_TO_WRITE);
        await pause?.('planned');
        const rows = [...referenceWrites(plan.references), ...freezeWrites(plan.keptMatches, context.billState.stored)];
        return ok({
          plan: { touchedAccountIds: [], insertedTransactions: plan.transactions, otherRows: rows.map((r) => r.change) },
          run: async (ex: SqlExecutor) => {
            for (const row of rows) await row.write(ex);
            const transactions = transactionRepository(ex);
            for (const t of plan.transactions) await transactions.insert(t);
            await pause?.('written');
          },
        });
      });
      if (!written.ok) return written.error === NOTHING_TO_WRITE ? ok({ read, skipped, added }) : written;
      // The imported rows are not the ones a pending Undo names, and the preview was the safeguard (PL7-9).
      undo.clear();
      return ok({ read, skipped, added });
    },

    discard(token) {
      if (pending?.token === token) pending = null;
    },

    async failuresCsv(token, folder) {
      if (pending === null || pending.token !== token) return err(constraintViolation('import_stale'));
      const at = clock.nowTimestamp();
      const records = pending.preview.invalid.map((issue) => [
        SHEET_NAMES[issue.file],
        String(issue.row),
        issue.id ?? '',
        reasonText(issue.reason),
      ]);
      const text = writeCsv({ ...headerOf(at), rows: String(records.length) }, ['sheet', 'row', 'id', 'reason'], records);
      return writeVerified(folder, `pf-import-problems-${fileStamp(at)}.csv`, text);
    },
  };
}
