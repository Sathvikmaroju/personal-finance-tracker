import { rngFromSeed } from '../../../testfixtures/prng';
import { CSV_FORMAT, escapeText, headerLine, parseCsv, unescapeText, writeCsv } from '../csv';
import type { CsvFile } from '../types';

const BOM = '\uFEFF';

function parsed(text: string): CsvFile {
  const result = parseCsv(text);
  if (!result.ok) throw new Error(`parse failed: ${result.error.rule}`);
  return result.value;
}

function failedRow(text: string): string {
  const result = parseCsv(text);
  if (result.ok) throw new Error('expected a parse failure');
  if (result.error.type !== 'ValidationError') throw new Error(result.error.type);
  return result.error.field;
}

describe('escapeText (T-123, PL7-8)', () => {
  it.each(['=SUM(A1)', '+1', '-1', '@x', '\tx', '\rx', "'abc"])('adds one quote to %j', (s) => {
    expect(escapeText(s)).toBe(`'${s}`);
  });

  it('writes =SUM(A1) as a literal', () => {
    expect(escapeText('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeText("'abc")).toBe("''abc");
  });

  it.each(['', 'abc', 'a=b', ' =1', '1-2', 'चाय'])('leaves %j alone', (s) => {
    expect(escapeText(s)).toBe(s);
    expect(unescapeText(s)).toEqual({ text: s, formula: false });
  });

  it.each(['=1', '+1', '-1', '@x', '\tx', '\rx'])('keeps an unescaped %j as text and marks it', (s) => {
    expect(unescapeText(s)).toEqual({ text: s, formula: true });
  });

  it('keeps a quote that does not escape anything', () => {
    expect(unescapeText("'abc")).toEqual({ text: "'abc", formula: false });
    expect(unescapeText("'")).toEqual({ text: "'", formula: false });
  });

  it('round-trips 500 seeded strings through escape, write and parse', () => {
    const rng = rngFromSeed('pf-tracker-v1:csv');
    const alphabet = ['a', ' ', ',', '"', "'", '\r', '\n', '\t', '=', '+', '-', '@', '#', 'न', 'म', 'स', '्', 'ते'];
    const values = Array.from({ length: 500 }, () =>
      Array.from({ length: Math.floor(rng() * 12) }, () => alphabet[Math.floor(rng() * alphabet.length)]).join(''),
    );
    for (const s of values) expect(unescapeText(escapeText(s))).toEqual({ text: s, formula: false });
    const file = parsed(writeCsv({}, ['a', 'b'], values.map((s) => [escapeText(s), 'z'])));
    expect(file.records.map((r) => unescapeText(r[0]!).text)).toEqual(values);
    expect(file.records.every((r) => r.length === 2 && r[1] === 'z')).toBe(true);
  });
});

describe('writeCsv', () => {
  it('starts with the BOM and ends every line with CRLF', () => {
    expect(writeCsv({ rows: '1' }, ['id', 'note'], [['1', 'tea']])).toBe(
      `${BOM}# personal-finance-tracker,rows=1\r\nid,note\r\n1,tea\r\n`,
    );
  });

  it('quotes a comma, quote, CR or LF and doubles an inner quote', () => {
    const text = writeCsv({}, ['a', 'b', 'c', 'd', 'e'], [['x,y', 'say "hi"', 'l1\nl2', 'r\rs', ' plain ']]);
    expect(text).toContain('\r\n"x,y","say ""hi""","l1\nl2","r\rs", plain \r\n');
  });
});

describe('headerLine', () => {
  const fields = { schema_version: '1', app_version: '1.0.0', exported_at: '2026-08-16T12:00:00.000Z', scope: 'all' };

  it('names the format and the fields in order', () => {
    expect(CSV_FORMAT).toBe('personal-finance-tracker');
    expect(headerLine(fields)).toBe(
      '# personal-finance-tracker,schema_version=1,app_version=1.0.0,exported_at=2026-08-16T12:00:00.000Z,scope=all',
    );
  });

  it('round-trips', () => {
    expect(parsed(writeCsv(fields, ['id'], [['1']])).header).toEqual(fields);
  });

  it('ignores the empty cells a spreadsheet adds to the header line', () => {
    expect(parsed('# personal-finance-tracker,rows=1,,,\r\nid,a,b,c\r\n1,2,3,4\r\n').header).toEqual({ rows: '1' });
  });

  it.each<Record<string, string>>([{ a: 'x,y' }, { a: 'x\ny' }, { a: 'x"y' }, { 'a=b': '1' }])('throws for %j', (bad) => {
    expect(() => headerLine(bad)).toThrow('header');
  });
});

describe('parseCsv', () => {
  it('gives firstDataRow 3 with a header (PL7-10)', () => {
    const file = parsed(`${BOM}# personal-finance-tracker,rows=1\r\nid,note\r\n1,tea\r\n`);
    expect(file).toEqual({ header: { rows: '1' }, columns: ['id', 'note'], records: [['1', 'tea']], firstDataRow: 3 });
  });

  it('gives a null header and firstDataRow 2 without one', () => {
    expect(parsed('id,note\r\n1,tea\r\n')).toEqual({ header: null, columns: ['id', 'note'], records: [['1', 'tea']], firstDataRow: 2 });
  });

  it('reads LF line ends, no BOM and no final line end', () => {
    expect(parsed('id,note\n1,tea\n2,\n,x').records).toEqual([['1', 'tea'], ['2', ''], ['', 'x']]);
  });

  it('keeps a blank line as a record so that row numbers match a spreadsheet', () => {
    expect(parsed('id,note\r\n\r\n1,tea\r\n').records).toEqual([[''], ['1', 'tea']]);
  });

  it('keeps a NUL in the field', () => {
    expect(parsed('id,note\r\n1,a\u0000b\r\n2,"\u0000"\r\n').records).toEqual([['1', 'a\u0000b'], ['2', '\u0000']]);
  });

  it('counts records, not lines, in the row of an unterminated quote', () => {
    expect(failedRow('# personal-finance-tracker\r\nid,note\r\n1,"a\nb"\r\n2,"open\r\n3,x\r\n')).toBe('row:4');
    expect(failedRow('id,note\n1,"open')).toBe('row:2');
  });

  it('refuses text after a closing quote', () => {
    expect(failedRow('id,note\r\n1,"a"b\r\n')).toBe('row:2');
  });

  it('reads a quote inside an unquoted field as text', () => {
    expect(parsed('id,note\r\n1,6" pipe\r\n').records).toEqual([['1', '6" pipe']]);
  });

  it.each(['', BOM, '# personal-finance-tracker,rows=0\r\n'])('refuses %j, which has no column row', (text) => {
    expect(parseCsv(text).ok).toBe(false);
  });
});
