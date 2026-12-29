/**
 * The words and the shapes of the import review screen (Phase 7 Task 23; brief §5.4 and §8, S-29, doc 16 §2). Every
 * line is the brief's. Nothing here comes from a file but a row number and two format numbers, and those are shown
 * only as safe whole numbers (brief §2, PL7-24).
 */
import { INVALID_TEXT_MESSAGE } from '../../application/csvService';
import { MAX_BALANCE_PAISE, MAX_ENTRY_PAISE } from '../../domain/amountBounds';
import { constraintViolation, type DomainError } from '../../domain/errors';
import type { CsvSheet, ImportPreview, ImportReason, ImportWarning } from '../../domain/portability/types';
import type { Line } from '../components/ExplanationSheet';
import { formatMoney } from '../format/money';

export const IMPORT_COPY = {
  firstUse: 'Choose up to five CSV files from an export. Nothing is added until you confirm.',
  choose: 'Choose files',
  reading: 'Reading the files…',
  empty: 'These files hold no rows.',
  matched: 'Rows are matched on their own id, so importing the same file twice never doubles anything.',
  leftOut: 'Rows with problems are left out. Correct them in your file, then import it again.',
  problems: 'Rows with problems',
  notes: 'Notes',
  folderHint: 'Choose or create a folder. Android may not allow some folders.',
  save: 'Save the problem list',
  saving: 'Saving the list…',
  saved: 'Problem list saved',
  nothingNew: 'Nothing new to add',
  adding: 'Adding rows…',
  finished: 'Import finished',
  done: 'Done',
} as const;

/** Brief NC7-47. "Commitments" is never shown. */
const SHEETS: Readonly<Record<CsvSheet, string>> = {
  transactions: 'Transactions',
  accounts: 'Accounts',
  categories: 'Categories',
  payees: 'Payees',
  commitments: 'Regular bills',
};

/** Brief §8.2 (NC7-132 to NC7-137). */
const WARNINGS: Readonly<Record<ImportWarning, string>> = {
  no_header: 'The version line is missing, so the file’s version could not be checked',
  unknown_column: 'A column the app does not know was ignored',
  payee_cleared: 'The payee was not found, so this is added with no payee',
  bill_cleared: 'The regular bill was not found, so this is added with no bill',
  payee_name_clash: 'A payee with this name is already here, so this one is not added',
  formula_text: 'Text starting like a spreadsheet formula is kept as plain text',
};

/** `invalid_text` holds a digit, so it is not in `errors.ts` (MT7-13). */
const reasonText = (reason: ImportReason): string =>
  reason === 'invalid_text' ? INVALID_TEXT_MESSAGE : constraintViolation(reason).message;

/** NC7-48: an issue carries no kind, so both caps are named. */
const capHint = `The most is ${formatMoney(MAX_ENTRY_PAISE)}, or ${formatMoney(MAX_BALANCE_PAISE)} for a move or a balance.`;

export const addLabel = (rows: number): string =>
  rows === 0 ? IMPORT_COPY.nothingNew : `Add ${rows} row${rows === 1 ? '' : 's'}`;

const line = (id: string, label: string, value: number): Line => ({ id, label, value: String(value) });
const alreadyHere = (skipped: number): Line => ({
  ...line('skipped', 'Already here — skipped', skipped),
  labelSpoken: 'Already here, skipped',
});

export const previewLines = ({ read, skipped, added, invalid }: ImportPreview): Line[] => [
  line('read', 'Rows read', read),
  alreadyHere(skipped),
  line('new', 'New', added),
  line('problems', 'With problems', invalid.length),
];

export const resultLines = (counts: { read: number; skipped: number; added: number }, problems: number): Line[] => [
  line('read', 'Rows read', counts.read),
  alreadyHere(counts.skipped),
  line('added', 'Added', counts.added),
  ...(problems > 0 ? [line('problems', 'With problems', problems)] : []),
];

export type ImportItem =
  | { type: 'heading'; key: string; title: string }
  | { type: 'row'; key: string; title: string; sub: string; spoken: string; first: boolean; last: boolean }
  | { type: 'hint'; key: string; text: string };

type Listed = { file: CsvSheet; row: number; text: string };

function section(key: string, title: string, listed: readonly Listed[]): ImportItem[] {
  if (listed.length === 0) return [];
  return [
    { type: 'heading', key, title },
    ...listed.map(({ file, row, text }, i): ImportItem => {
      const name = `${SHEETS[file]}, row ${row}`;
      return {
        type: 'row',
        key: `${key}-${i}`,
        title: name,
        sub: text,
        spoken: `${name}. ${text}`,
        first: i === 0,
        last: i === listed.length - 1,
      };
    }),
  ];
}

/** The two lists of a preview, as one list with section headings (brief §5.4). */
export function importItems({ invalid, warnings }: Pick<ImportPreview, 'invalid' | 'warnings'>): ImportItem[] {
  const hint: ImportItem[] = invalid.some((i) => i.reason === 'amount_too_large')
    ? [{ type: 'hint', key: 'cap', text: capHint }]
    : [];
  return [
    ...section('problem', IMPORT_COPY.problems, invalid.map((i) => ({ ...i, text: reasonText(i.reason) }))),
    ...hint,
    ...section('note', IMPORT_COPY.notes, warnings.map((w) => ({ ...w, text: WARNINGS[w.warning] }))),
  ];
}

/** The second line under a refusal (NC7-56, NC7-57). The service puts the numbers in the error's field. */
export function refusalHint(error: DomainError): string | null {
  if (error.type !== 'ValidationError') return null;
  const numbers = error.field.slice(error.field.indexOf(':') + 1).split('/').map(Number);
  if (!numbers.every(Number.isSafeInteger)) return null;
  if (error.rule === 'csv_unreadable') return `Check near row ${numbers[0]}.`;
  if (error.rule === 'csv_newer') return `The file is format ${numbers[0]}. This app reads up to format ${numbers[1]}.`;
  return null;
}
