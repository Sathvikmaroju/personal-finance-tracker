/**
 * The CSV codec (doc 16 §1, PL7-7, PL7-8, PL7-10): RFC 4180 with a BOM and CRLF, one header comment line, and a
 * reversible escape against spreadsheet formulas. It knows nothing about columns; `csvRows.ts` maps them.
 */
import { validationError } from '../errors';
import { err, ok, type Result } from '../result';
import type { CsvFile, CsvRecord } from './types';

export const CSV_FORMAT = 'personal-finance-tracker';

const HEADER_MARK = `# ${CSV_FORMAT}`;
const BOM = '\uFEFF';

/** A spreadsheet runs a cell that begins with one of these (doc 20 §6, and OWASP for tab and CR). */
const FORMULA_STARTS = '=+-@\t\r';

const startsFormula = (s: string, at: number): boolean => s.length > at && FORMULA_STARTS.includes(s.charAt(at));

/** For free-text columns only. A leading quote is escaped too, so that `unescapeText` gives back every string. */
export function escapeText(s: string): string {
  return startsFormula(s, 0) || s.startsWith("'") ? `'${s}` : s;
}

/** `formula` marks text that arrived unescaped and would run in a spreadsheet; it is still plain text here. */
export function unescapeText(s: string): { text: string; formula: boolean } {
  if (s.startsWith("'") && (s.charAt(1) === "'" || startsFormula(s, 1))) return { text: s.slice(1), formula: false };
  return { text: s, formula: startsFormula(s, 0) };
}

/** Keys and values are the app's own; one that would break the line is a programming error. */
export function headerLine(fields: Readonly<Record<string, string>>): string {
  const cells = Object.entries(fields).map(([key, value]) => {
    if (/[=,"\r\n]/.test(key) || /[,"\r\n]/.test(value)) throw new Error(`Invalid CSV header field "${key}"`);
    return `${key}=${value}`;
  });
  return [HEADER_MARK, ...cells].join(',');
}

const quote = (field: string): string => (/[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field);

export function writeCsv(
  header: Readonly<Record<string, string>>,
  columns: readonly string[],
  records: readonly CsvRecord[],
): string {
  const lines = [headerLine(header)];
  for (const record of [columns, ...records]) lines.push(record.map(quote).join(','));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

/** The field carries the row a spreadsheet shows, for example `row:4` (PL7-10). */
const malformed = (row: number) => err(validationError(`row:${row}`, 'shape'));

/** One pass. A NUL stays in its field, so that the import can refuse that row by number (PL7-11f). */
function splitRecords(text: string): Result<string[][]> {
  const records: string[][] = [];
  const end = text.length;
  let record: string[] = [];
  let at = text.startsWith(BOM) ? BOM.length : 0;
  let pending = at < end;
  while (pending) {
    let field = '';
    if (text[at] === '"') {
      for (;;) {
        const close = text.indexOf('"', at + 1);
        if (close === -1) return malformed(records.length + 1);
        field += text.slice(at + 1, close);
        at = close + 1;
        if (text[at] !== '"') break;
        field += '"';
      }
      if (at < end && text[at] !== ',' && text[at] !== '\n' && !text.startsWith('\r\n', at)) {
        return malformed(records.length + 1);
      }
    } else {
      const start = at;
      while (at < end && text[at] !== ',' && text[at] !== '\n' && !(text[at] === '\r' && text[at + 1] === '\n')) at++;
      field = text.slice(start, at);
    }
    record.push(field);
    if (text[at] === ',') {
      at++;
      continue;
    }
    records.push(record);
    record = [];
    at += text[at] === '\r' ? 2 : 1;
    pending = at < end;
  }
  return ok(records);
}

export function parseCsv(text: string): Result<CsvFile> {
  const split = splitRecords(text);
  if (!split.ok) return split;
  const [first, ...rest] = split.value;
  const mark = first?.[0] === HEADER_MARK ? first : null;
  const columns = mark ? rest.shift() : first;
  if (!columns) return malformed(mark ? 2 : 1);
  let header: Record<string, string> | null = null;
  if (mark) {
    header = Object.fromEntries(
      mark.slice(1).flatMap((cell) => {
        const eq = cell.indexOf('=');
        return eq > 0 ? [[cell.slice(0, eq), cell.slice(eq + 1)]] : [];
      }),
    );
  }
  return ok({ header, columns, records: rest, firstDataRow: mark ? 3 : 2 });
}
