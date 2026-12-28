/** Phase 7 Task 6: the backup file format and its checksum (PL7-3, PL7-4, T-118). */
import { sha256Hex } from '../../../testfixtures/hash';
import { decodeBackup, decodeHeader, encodeBackup, type BackupRefusal } from '../backupFormat';
import type { Hasher, Snapshot, TableSpec } from '../types';

const hasher: Hasher = { sha256Hex: async (text) => sha256Hex(text) };

const SPEC: readonly TableSpec[] = [
  { name: 'accounts', columns: ['id', 'name', 'subtype'] },
  { name: 'categories', columns: ['id', 'name'] },
  { name: 'transactions', columns: ['id', 'amount_paise', 'note'] },
];
const specFor = (version: number) => (version === 1 ? SPEC : null);

const ACCOUNT_ROWS = [
  ['starting_balance', 'StartingBalance', 'system'],
  ['outside', 'Somewhere else (not tracked)', 'system'],
  ['a1', 'Cash', 'cash'],
];

function snapshot(over: Snapshot = {}): Snapshot {
  return {
    accounts: { columns: ['id', 'name', 'subtype'], rows: ACCOUNT_ROWS },
    categories: { columns: ['id', 'name'], rows: [['interest', 'Interest & charges'], ['not_recorded', 'Not recorded']] },
    transactions: {
      columns: ['id', 'amount_paise', 'note'],
      rows: Array.from({ length: 12 }, (_, i) => [`t${i}`, 100 + i, i === 0 ? 'line one\nline two, "quoted"' : null]),
    },
    ...over,
  };
}

const META = {
  format: 'personal-finance-tracker-backup',
  formatVersion: 1,
  schemaVersion: 1,
  appVersion: '1.0.0',
  createdAt: '2026-08-16T12:00:00+05:30',
} as const;

const encode = (s: Snapshot = snapshot()) => encodeBackup(META, s, hasher);
const decode = (text: string, current = 1) => decodeBackup(text, current, specFor, hasher);
const lines = (text: string) => text.split('\n') as [string, string];

/** Rewrites a file's header fields and payload, with the checksum recomputed unless the header override sets one. */
function forge(text: string, payload: (p: any) => void = () => {}, header: Record<string, unknown> = {}): string {
  const [first, second] = lines(text);
  const body = JSON.parse(second);
  payload(body);
  const next = JSON.stringify(body);
  return `${JSON.stringify({ ...JSON.parse(first), checksum: sha256Hex(next), ...header })}\n${next}`;
}

/** Phase 7 brief §8 (NC7-89 to NC7-94). */
const MESSAGES: Record<BackupRefusal, string> = {
  backup_not_ours: 'This is not a backup file from this app. Choose a different file',
  backup_newer: 'This backup was created by a newer version',
  backup_corrupt: 'This backup file is damaged or incomplete. Choose a different file',
  backup_unknown_table: 'This backup holds data this app does not recognise. Choose a different file',
  backup_counts: 'Some records are missing from this backup. Choose a different file',
  backup_has_loans: 'This backup holds a kind of account this app does not support yet. Choose a different file',
};

async function expectRefusal(text: string, rule: BackupRefusal, current = 1): Promise<void> {
  const result = await decode(text, current);
  expect(result).toMatchObject({ ok: false, error: { rule } });
  if (!result.ok) expect(result.error.message).toBe(MESSAGES[rule]);
}

describe('encodeBackup and decodeBackup', () => {
  it('returns the same snapshot and header, rows in the same order', async () => {
    const result = await decode(await encode());
    expect(result).toEqual({
      ok: true,
      value: {
        header: { ...META, counts: { accounts: 3, categories: 2, transactions: 12 }, checksum: expect.any(String) },
        snapshot: snapshot(),
      },
    });
  });

  it('writes two lines: a snake_case header, then the tables', async () => {
    const text = await encode();
    expect(text.split('\n')).toHaveLength(2);
    const [first, second] = lines(text);
    expect(JSON.parse(first)).toEqual({
      format: 'personal-finance-tracker-backup',
      format_version: 1,
      schema_version: 1,
      app_version: '1.0.0',
      created_at: '2026-08-16T12:00:00+05:30',
      counts: { accounts: 3, categories: 2, transactions: 12 },
      checksum: sha256Hex(second),
    });
    expect(JSON.parse(second)).toEqual({ tables: snapshot() });
  });

  it('hashes exactly line 2, on write and on read', async () => {
    const seen: string[] = [];
    const spy: Hasher = {
      sha256Hex: async (t) => {
        seen.push(t);
        return sha256Hex(t);
      },
    };
    const text = await encodeBackup(META, snapshot(), spy);
    await decodeBackup(text, 1, specFor, spy);
    expect(seen).toEqual([lines(text)[1], lines(text)[1]]);
  });
});

describe('decodeHeader', () => {
  it('reads line 1 only', async () => {
    const [first] = lines(await encode());
    expect(decodeHeader(`${first}\nnot json at all`)).toMatchObject({ ok: true, value: { schemaVersion: 1, createdAt: META.createdAt } });
  });

  it.each([
    ['created_at', 'yesterday'],
    ['app_version', '<b>1</b>'],
    ['schema_version', 1.5],
    ['counts', { accounts: -1 }],
    ['checksum', 'abc'],
  ])('refuses a bad %s', async (field, value) => {
    const text = forge(await encode(), undefined, { [field]: value });
    expect(decodeHeader(text)).toMatchObject({ ok: false, error: { rule: 'backup_corrupt' } });
  });
});

describe('decodeBackup refusals', () => {
  it.each([
    ['a CSV file', 'id,date,amount_paise\r\nt1,2026-08-16,100\r\n'],
    ['other JSON', '{"format":"something-else"}\n{}'],
    ['an empty file', ''],
  ])('backup_not_ours: %s', async (_name, text) => {
    await expectRefusal(text, 'backup_not_ours');
  });

  it('backup_newer: schema 2 against current 1, before the checksum is read', async () => {
    await expectRefusal(forge(await encode(), undefined, { schema_version: 2, checksum: '0'.repeat(64) }), 'backup_newer');
  });

  it('backup_newer: a newer format version', async () => {
    await expectRefusal(forge(await encode(), undefined, { format_version: 2 }), 'backup_newer');
  });

  it('backup_corrupt: one changed character in the payload', async () => {
    const text = await encode();
    const changed = text.replace('"Cash"', '"Casj"');
    expect(changed).not.toBe(text);
    await expectRefusal(changed, 'backup_corrupt');
  });

  it('backup_corrupt: a file cut in half', async () => {
    const text = await encode();
    const half = text.slice(0, Math.floor(text.length / 2));
    expect(half).toContain('\n');
    await expectRefusal(half, 'backup_corrupt');
  });

  it('backup_corrupt: the header line alone', async () => {
    await expectRefusal(lines(await encode())[0], 'backup_corrupt');
  });

  it('backup_corrupt: a payload that is not the expected shape', async () => {
    await expectRefusal(forge(await encode(), (p) => (p.tables.accounts = { columns: 'id', rows: [] })), 'backup_corrupt');
  });

  it.each(['sqlite_master', 'diagnostics_log', '__proto__'])('backup_unknown_table: a %s table', async (name) => {
    const text = forge(await encode(), (p) => {
      Object.defineProperty(p.tables, name, { value: { columns: ['id'], rows: [] }, enumerable: true });
    });
    await expectRefusal(text, 'backup_unknown_table');
  });

  it('backup_unknown_table: an unknown column', async () => {
    const text = forge(await encode(), (p) => (p.tables.categories.columns[1] = 'name); DROP TABLE accounts;--'));
    await expectRefusal(text, 'backup_unknown_table');
  });

  it.each([
    ['a table', (p: any) => delete p.tables.transactions],
    ['a column', (p: any) => (p.tables.categories = { columns: ['id'], rows: [['interest'], ['not_recorded']] })],
    ['a doubled column', (p: any) => (p.tables.categories.columns = ['id', 'id'])],
    ['a value in one row', (p: any) => p.tables.transactions.rows[3].pop()],
  ])('backup_corrupt: the file lacks %s', async (_name, change) => {
    await expectRefusal(forge(await encode(), change), 'backup_corrupt');
  });

  it.each([
    ['a float amount', 12.5],
    ['an unsafe integer', 2 ** 53],
    ['a boolean', true],
    ['an object', { paise: 1 }],
    ['an array', [1]],
  ])('backup_corrupt: %s', async (_name, value) => {
    const text = forge(await encode(), (p) => (p.tables.transactions.rows[1][1] = value));
    await expectRefusal(text, 'backup_corrupt');
  });

  it('backup_counts: a missing row', async () => {
    await expectRefusal(forge(await encode(), (p) => p.tables.transactions.rows.pop()), 'backup_counts');
  });

  it('backup_counts: a count for a table the file does not hold', async () => {
    const counts = { accounts: 3, categories: 2, transactions: 12, payees: 0 };
    await expectRefusal(forge(await encode(), undefined, { counts }), 'backup_counts');
  });

  it.each(['starting_balance', 'outside', 'interest', 'not_recorded'])('backup_corrupt: no %s system row', async (id) => {
    const s = snapshot();
    const without = Object.fromEntries(
      Object.entries(s).map(([name, t]) => [name, { columns: t.columns, rows: t.rows.filter((r) => r[0] !== id) }]),
    );
    await expectRefusal(await encode(without), 'backup_corrupt');
  });

  it('backup_has_loans: an account with subtype loan', async () => {
    const accounts = { columns: ['id', 'name', 'subtype'], rows: [...ACCOUNT_ROWS, ['a2', 'Car', 'loan']] };
    await expectRefusal(await encode(snapshot({ accounts })), 'backup_has_loans');
  });
});
