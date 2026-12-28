/**
 * Import planning for the account, category, payee and bill sheets (doc 16 §2, PL7-9 to PL7-11). Pure domain code: it
 * writes nothing. Rows are only added: an ID that is already here is skipped, never updated. The transaction plan
 * builds on this one, and it also runs `keepOtherMatches` for the new bills (BD-75, PL7-11i).
 */
import {
  SYSTEM_IDS,
  type Account,
  type AccountId,
  type Category,
  type CategoryId,
  type CommitmentId,
  type PayeeId,
} from '../entities';
import type { Payee } from '../payees';
import type { AmountChange, Commitment } from '../planning';
import type { IdGenerator, IsoDate } from '../time';
import { validateNewAccount } from '../validation/accountRules';
import { validateNewCategory } from '../validation/categoryRules';
import { validateCommitment } from '../validation/commitmentRules';
import {
  ACCOUNT_COLUMNS,
  CATEGORY_COLUMNS,
  COMMITMENT_COLUMNS,
  parseAccountRecord,
  parseCategoryRecord,
  parseCommitmentRecord,
  parsePayeeRecord,
  PAYEE_COLUMNS,
  readableId,
  sheetOf,
  type ParsedRow,
} from './csvRows';
import type { CsvFile, CsvRecord, CsvSheet, ImportIssue, ImportNote, ImportReason, ImportWarning } from './types';

export interface ReferenceContext {
  accounts: readonly Account[];
  categories: readonly Category[];
  payees: readonly Payee[];
  commitments: readonly Commitment[];
  today: IsoDate;
}

export interface ReferencePlan {
  /** New rows only, in insert order: categories, payees, accounts, bills, then each bill's first history row. */
  accounts: Account[];
  categories: Category[];
  payees: Payee[];
  commitments: Commitment[];
  history: AmountChange[];
  /** IDs a transaction row can use: already here, or added by this plan. */
  resolvable: {
    accounts: ReadonlySet<AccountId>;
    categories: ReadonlySet<CategoryId>;
    payees: ReadonlySet<PayeeId>;
    commitments: ReadonlySet<CommitmentId>;
  };
  /**
   * Account and category IDs of refused rows: a row that uses one is refused with that row's reason (PL7-11a, c). A
   * refused payee or bill is only unresolved: a row that uses it loses the link and keeps the rest (PL7-11e).
   */
  refused: ReadonlySet<string>;
  /** Payee rows skipped for a name clash: uses become NULL (PL7-11c). */
  clearedPayees: ReadonlySet<PayeeId>;
  issues: ImportIssue[];
  notes: ImportNote[];
  read: number;
  skipped: number;
}

/** The `no_header` and `unknown_column` notes of one file, at the row of its column names (PL7-10). */
export function fileNotes(file: CsvFile, sheet: CsvSheet, known: readonly string[]): ImportNote[] {
  const warnings: ImportWarning[] = [];
  if (file.header === null) warnings.push('no_header');
  if (file.columns.some((c) => c.trim() !== '' && !known.includes(c))) warnings.push('unknown_column');
  return warnings.map((warning) => ({ file: sheet, row: file.firstDataRow - 1, warning }));
}

const SYSTEM_ID_SET: ReadonlySet<string> = new Set(Object.values(SYSTEM_IDS));

/** Rules of a new account with a reason of their own; every other one is a row that is not set up correctly. */
const ACCOUNT_REASONS: Readonly<Record<string, ImportReason>> = {
  loan_deferred: 'loan_row',
  due_day_required: 'card_without_due_day',
  name_taken: 'name_clash',
};

/** `validateCommitment` rules with a reason of their own; every other one is a row that is not set up correctly. */
const BILL_REASONS: Readonly<Record<string, ImportReason>> = {
  amount_too_large: 'amount_too_large',
  bill_due_day: 'invalid_date',
};

type Outcome = ImportReason | 'added' | 'skipped';

interface SheetPlan<T> {
  sheet: CsvSheet;
  columns: readonly string[];
  parse: (rec: CsvRecord, columns: readonly string[], row: number) => ParsedRow<T>;
  /** IDs in the database. */
  here: ReadonlySet<string>;
  /** Called once for each new row that parses. */
  add: (value: T, row: number) => Outcome;
  onIssue?: (id: string, reason: ImportReason) => void;
}

export function planReferences(files: readonly CsvFile[], ctx: ReferenceContext, newId: IdGenerator): ReferencePlan {
  const accounts: Account[] = [];
  const categories: Category[] = [];
  const payees: Payee[] = [];
  const commitments: Commitment[] = [];
  const history: AmountChange[] = [];
  const issues: ImportIssue[] = [];
  const notes: ImportNote[] = [];
  let read = 0;
  let skipped = 0;

  const here = {
    accounts: new Set<AccountId>(ctx.accounts.map((a) => a.id)),
    categories: new Set<CategoryId>(ctx.categories.map((c) => c.id)),
    payees: new Set<PayeeId>(ctx.payees.map((p) => p.id)),
    commitments: new Set<CommitmentId>(ctx.commitments.map((c) => c.id)),
  };
  const resolvable = {
    accounts: new Set<AccountId>([SYSTEM_IDS.startingBalance, SYSTEM_IDS.outside, ...here.accounts]),
    categories: new Set<CategoryId>([SYSTEM_IDS.interest, SYSTEM_IDS.notRecorded, ...here.categories]),
    payees: new Set(here.payees),
    commitments: new Set(here.commitments),
  };
  const refusals = new Map<string, ImportReason>();
  const refuseId = (id: string, reason: ImportReason) => {
    if (!refusals.has(id)) refusals.set(id, reason);
  };
  const clearedPayees = new Set<PayeeId>();

  function planSheet<T extends { readonly id: string }>({ sheet, columns, parse, here: stored, add, onIssue }: SheetPlan<T>) {
    const seen = new Set<string>();
    for (const file of files) {
      if (sheetOf(file.columns) !== sheet) continue;
      notes.push(...fileNotes(file, sheet, columns));
      file.records.forEach((rec, index) => {
        const row = file.firstDataRow + index;
        const id = readableId(rec, file.columns);
        const repeated = id !== null && seen.has(id);
        if (id !== null) seen.add(id);
        read += 1;

        const refuse = (reason: ImportReason) => {
          issues.push({ file: sheet, row, id, reason });
          if (id !== null) onIssue?.(id, reason);
        };
        const parsed = parse(rec, file.columns, row);
        if ('issue' in parsed) return refuse(parsed.issue);
        const { value } = parsed;
        if (stored.has(value.id) || SYSTEM_ID_SET.has(value.id)) {
          skipped += 1;
          return;
        }
        if (repeated) return refuse('duplicate_in_file');
        const outcome = add(value, row);
        if (outcome === 'skipped') skipped += 1;
        else if (outcome !== 'added') refuse(outcome);
        else if (parsed.formulaText) notes.push({ file: sheet, row, warning: 'formula_text' });
      });
    }
  }

  // The app's own rules for a new name, so that a row cannot clash with one that the edit screen would then refuse.
  // `uq_categories_name` covers every row; `uq_accounts_name_active` the accounts that are not archived.
  const categoryNames = ctx.categories.map((c) => c.name);
  planSheet({
    sheet: 'categories',
    columns: CATEGORY_COLUMNS,
    parse: parseCategoryRecord,
    here: here.categories,
    onIssue: refuseId,
    add: (category) => {
      const checked = validateNewCategory(category, categoryNames);
      if (!checked.ok) return checked.error.rule === 'category_name_used' ? 'name_clash' : 'invalid_shape';
      const { name } = checked.value;
      categoryNames.push(name);
      categories.push({ ...category, name });
      resolvable.categories.add(category.id);
      return 'added';
    },
  });

  const payeeKeys = new Set(ctx.payees.map((p) => p.normalizedName));
  planSheet({
    sheet: 'payees',
    columns: PAYEE_COLUMNS,
    parse: parsePayeeRecord,
    here: here.payees,
    add: (payee, row) => {
      if (payeeKeys.has(payee.normalizedName)) {
        clearedPayees.add(payee.id);
        notes.push({ file: 'payees', row, warning: 'payee_name_clash' });
        return 'skipped';
      }
      payeeKeys.add(payee.normalizedName);
      const usual = payee.usualCategoryId;
      // The name is trimmed, as entry stores it. The usual category is only a hint: one that does not resolve is
      // dropped, and the payee is kept.
      payees.push({ ...payee, name: payee.name.trim(), usualCategoryId: usual !== null && resolvable.categories.has(usual) ? usual : null });
      resolvable.payees.add(payee.id);
      return 'added';
    },
  });

  const activeNames = ctx.accounts.filter((a) => !a.isArchived).map((a) => a.name);
  planSheet({
    sheet: 'accounts',
    columns: ACCOUNT_COLUMNS,
    parse: parseAccountRecord,
    here: here.accounts,
    onIssue: refuseId,
    add: (account) => {
      const checked = validateNewAccount(account, account.isArchived ? [] : activeNames);
      if (!checked.ok) return ACCOUNT_REASONS[checked.error.rule] ?? 'invalid_shape';
      const { name } = checked.value;
      if (!account.isArchived) activeNames.push(name);
      accounts.push({ ...account, name });
      resolvable.accounts.add(account.id);
      return 'added';
    },
  });

  const accountsById = new Map([...ctx.accounts, ...accounts].map((a) => [a.id, a]));
  // A paused bill may name an archived account: archiving refuses only while an active bill uses it (P5-11).
  const forPausedBill = new Map([...accountsById].map(([id, a]) => [id, { ...a, isArchived: false }]));
  const categoriesById = new Map([...ctx.categories, ...categories].map((c) => [c.id, c]));
  const missing = (id: string | null, found: ReadonlyMap<string, unknown>, unknown: ImportReason): ImportReason | null =>
    id === null || found.has(id) ? null : (refusals.get(id) ?? unknown);

  planSheet({
    sheet: 'commitments',
    columns: COMMITMENT_COLUMNS,
    parse: parseCommitmentRecord,
    here: here.commitments,
    add: (bill, row) => {
      const unresolved =
        missing(bill.accountId, accountsById, 'unknown_account') ??
        missing(bill.toAccountId, accountsById, 'unknown_account') ??
        missing(bill.categoryId, categoriesById, 'unknown_category');
      if (unresolved !== null) return unresolved;
      const payeeId = bill.payeeId !== null && resolvable.payees.has(bill.payeeId) ? bill.payeeId : null;
      // The rules of a new bill, without the date range of the form: a stored next due date may be in the past.
      const checked = validateCommitment(
        { ...bill, payeeId, nextDue: bill.anchor },
        {
          nextDueMin: '0000-01-01',
          nextDueMax: '9999-12-31',
          settledUntil: null,
          accountsById: bill.isActive ? accountsById : forPausedBill,
          categoriesById,
        },
      );
      if (!checked.ok) return BILL_REASONS[checked.error.rule] ?? 'invalid_shape';
      if (payeeId !== bill.payeeId) notes.push({ file: 'commitments', row, warning: 'payee_cleared' });
      commitments.push({ ...bill, name: checked.value.name, payeeId });
      // The first history row, as `CommitmentService.create` writes it.
      history.push({
        id: newId(),
        commitmentId: bill.id,
        amount: bill.expected,
        effectiveFrom: ctx.today,
        createdAt: bill.createdAt,
      });
      resolvable.commitments.add(bill.id);
      return 'added';
    },
  });

  const refused = new Set(
    [...refusals.keys()].filter((id) => !resolvable.accounts.has(id) && !resolvable.categories.has(id)),
  );
  return {
    accounts,
    categories,
    payees,
    commitments,
    history,
    resolvable,
    refused,
    clearedPayees,
    issues,
    notes,
    read,
    skipped,
  };
}
