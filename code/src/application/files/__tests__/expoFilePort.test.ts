/** @jest-environment node */
/// <reference types="node" />
/**
 * The device `FilePort` and the device file mover (Phase 7 Task 14). The fake below replaces only the native module of
 * `expo-file-system` 58, so the package's own `File` and `Directory` classes run: their URI joining, their `name`, and
 * `pickFileAsync`, which turns every picker error into a cancel. The fake follows the package's Android code: a created
 * document gets a free name, a picked folder is a `content://` tree, `size` reads 0 when unknown, and `delete` throws
 * for a missing file. The package's `mocks/` are not used: they have no `content://` folder, no cancel and no free name.
 */
import { createExpoDatabaseFiles } from '../../../data/sqlite/expoSqliteDatabase';
import { describeFilePortContract } from '../../../testfixtures/filePortContract';
import { createDeviceFileMover, createExpoFilePort } from '../expoFilePort';

jest.mock('expo-sqlite', () => ({}));
// Metro finds this package inside `expo`; Jest does not. The wrapper classes take nothing from it that these tests use.
jest.mock('expo-modules-core', () => ({}), { virtual: true });

interface MockEntry {
  data: Buffer;
  name: string;
  folder: string;
  mime: string | null;
}

const mockFs = {
  entries: new Map<string, MockEntry>(),
  folders: new Set<string>(),
  /** Native calls, in order. */
  calls: [] as string[],
  /** Scripted picker answers, in order; null cancels. */
  picks: [] as (string[] | null)[],
  pickOptions: [] as unknown[],
  faults: {} as Partial<Record<'createFile' | 'write' | 'text' | 'delete' | 'pickDirectory', Error>>,
  readBack: null as string | null,
  /** The provider does not say how large a file is. */
  unreportedSize: false,
  /** The provider's document ids are numbers, not paths (Downloads, Drive). */
  opaqueIds: false,
};

jest.mock('../../../../node_modules/expo-file-system/build/ExpoFileSystem', () => {
  const coded = (code: string) => Object.assign(new Error(code), { code });
  const key = (uri: string) =>
    uri.startsWith('file:') ? `file:${decodeURIComponent(new URL(uri).pathname)}` : uri.replace(/\/$/, '');
  const take = () => {
    const pick = mockFs.picks.shift();
    if (pick === undefined) throw new Error('fake: a pick with nothing queued');
    if (pick === null) throw coded('ERR_PICKER_CANCELLED');
    return pick.map((uri) => ({ uri }));
  };

  class FileSystemFile {
    uri: string;
    constructor(at: string) {
      this.uri = at;
    }
    validatePath() {}
    get exists() {
      return mockFs.entries.has(key(this.uri));
    }
    get size() {
      return mockFs.unreportedSize ? 0 : (mockFs.entries.get(key(this.uri))?.data.length ?? 0);
    }
    async text() {
      mockFs.calls.push('text');
      if (mockFs.faults.text) throw mockFs.faults.text;
      const entry = mockFs.entries.get(key(this.uri));
      if (!entry) throw coded('ERR_UNEXPECTED');
      const altered = mockFs.readBack;
      mockFs.readBack = null;
      return altered ?? entry.data.toString('utf8');
    }
    async write(content: string) {
      mockFs.calls.push('write');
      const entry = mockFs.entries.get(key(this.uri));
      if (!entry) throw coded('ERR_UNABLE_TO_CREATE');
      const bytes = Buffer.from(content, 'utf8');
      if (mockFs.faults.write) {
        entry.data = bytes.subarray(0, Math.floor(bytes.length / 2));
        throw mockFs.faults.write;
      }
      entry.data = bytes;
    }
    delete() {
      mockFs.calls.push('delete');
      if (mockFs.faults.delete) throw mockFs.faults.delete;
      if (!mockFs.entries.delete(key(this.uri))) throw coded('ERR_UNABLE_TO_DELETE');
    }
    async move(destination: { uri: string }, options?: { overwrite?: boolean }) {
      mockFs.calls.push('move');
      const entry = mockFs.entries.get(key(this.uri));
      if (!entry) throw coded('ERR_UNABLE_TO_MOVE');
      if (mockFs.entries.has(key(destination.uri)) && !options?.overwrite) throw coded('ERR_DESTINATION_ALREADY_EXISTS');
      mockFs.entries.delete(key(this.uri));
      mockFs.entries.set(key(destination.uri), entry);
      this.uri = destination.uri;
    }
    rename() {
      mockFs.calls.push('rename');
    }
  }

  class FileSystemDirectory {
    uri: string;
    constructor(at: string) {
      this.uri = at;
    }
    validatePath() {}
    createFile(name: string, mime: string | null) {
      mockFs.calls.push('createFile');
      if (mockFs.faults.createFile) throw mockFs.faults.createFile;
      const folder = key(this.uri);
      if (!mockFs.folders.has(folder) || /[\\/]/.test(name)) throw coded('ERR_UNABLE_TO_CREATE');
      const dot = name.lastIndexOf('.');
      const taken = (candidate: string) =>
        [...mockFs.entries.values()].some((e) => e.folder === folder && e.name === candidate);
      let display = name;
      for (let n = 1; taken(display); n++) display = `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
      const folderId = decodeURIComponent(folder.slice(folder.lastIndexOf('/') + 1));
      const id = mockFs.opaqueIds
        ? `msf:${mockFs.entries.size + 1}`
        : `${folderId}${folderId.endsWith(':') ? '' : '/'}${display}`;
      const uri = `${folder}/document/${encodeURIComponent(id)}`;
      mockFs.entries.set(uri, { data: Buffer.alloc(0), name: display, folder, mime });
      return { uri };
    }
  }

  return {
    __esModule: true,
    default: {
      FileSystemFile,
      FileSystemDirectory,
      async pickDirectoryAsync() {
        if (mockFs.faults.pickDirectory) throw mockFs.faults.pickDirectory;
        return take()[0];
      },
      async pickFileAsync(options: { multipleFiles?: boolean }) {
        mockFs.pickOptions.push(options);
        const picked = take();
        return options.multipleFiles ? picked : picked[0];
      },
    },
  };
});

const AUTHORITY = 'content://com.android.externalstorage.documents';
/** As `Directory.uri` gives it: with a trailing slash. */
const FOLDER = `${AUTHORITY}/tree/primary%3ABackups/`;
const BACKUP = 'application/octet-stream';
const coded = (code: string, message: string = code) => Object.assign(new Error(message), { code });
const yes = async () => true;
const folder = { uri: FOLDER };
const inFolder = () =>
  Object.fromEntries(
    [...mockFs.entries.values()]
      .filter((e) => e.folder === FOLDER.replace(/\/$/, ''))
      .map((e) => [e.name, e.data.toString('utf8')]),
  );

/** A file the person picked from somewhere else. */
function put(name: string, text: string) {
  const uri = `${AUTHORITY}/document/${encodeURIComponent(`primary:Backups/${name}`)}`;
  const home = FOLDER.replace(/\/$/, '');
  mockFs.entries.set(uri, { data: Buffer.from(text, 'utf8'), name, folder: home, mime: null });
  return { uri, name };
}

beforeEach(() => {
  mockFs.entries.clear();
  mockFs.folders = new Set([FOLDER.replace(/\/$/, '')]);
  mockFs.calls = [];
  mockFs.picks = [];
  mockFs.pickOptions = [];
  mockFs.faults = {};
  mockFs.readBack = null;
  mockFs.unreportedSize = false;
  mockFs.opaqueIds = false;
});

describeFilePortContract(
  'expoFilePort',
  async () => ({
    port: createExpoFilePort(),
    folder,
    contents: async () => inFolder(),
    existingFile: async (name, text) => put(name, text),
    cancelNextPick: () => {
      mockFs.picks.push(null);
    },
    failNext: (step) => {
      if (step === 'write') mockFs.faults.write = coded('ERR_UNEXPECTED');
      else mockFs.faults.text = coded('ERR_UNEXPECTED');
    },
    alterReadBack: (text) => {
      mockFs.readBack = text;
    },
  }),
  { keepsFiles: true, cancellableFolder: true, canFail: true },
);

describe('expoFilePort: writes', () => {
  const port = createExpoFilePort();

  it.each([BACKUP, 'text/csv'] as const)('creates the file with the MIME type %s', async (mime) => {
    await port.writeTextVerified(folder, 'a.x', mime, 'text', yes);
    expect([...mockFs.entries.values()].map((e) => e.mime)).toEqual([mime]);
  });

  it('writes the final name in place: create, write, read back, and never a rename or move', async () => {
    await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', yes);
    expect(mockFs.calls).toEqual(['createFile', 'write', 'text']);
    mockFs.calls = [];
    await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', async () => false);
    expect(mockFs.calls).toEqual(['createFile', 'write', 'text', 'delete']);
    mockFs.calls = [];
    mockFs.faults.write = coded('ERR_UNEXPECTED');
    await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', yes);
    expect(mockFs.calls).toEqual(['createFile', 'write', 'delete']);
  });

  it('returns a ref that reads back and is removed', async () => {
    const written = await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', yes);
    if (!written.ok) throw new Error(written.error.rule);
    expect(written.value.uri).toBe(`${AUTHORITY}/tree/primary%3ABackups/document/primary%3ABackups%2Fa.json`);
    expect(await port.readText(written.value, 100)).toEqual({ ok: true, value: 'text' });
  });

  it('drops the storage volume from the name at its root', async () => {
    const root = `${AUTHORITY}/tree/1A2B-3C4D%3A`;
    mockFs.folders.add(root);
    const written = await port.writeTextVerified({ uri: `${root}/` }, 'a.json', BACKUP, 'text', yes);
    expect(written).toMatchObject({ ok: true, value: { name: 'a.json' } });
  });

  it('returns the requested name when the URI holds an opaque id', async () => {
    mockFs.opaqueIds = true;
    const written = await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', yes);
    expect(written).toMatchObject({ ok: true, value: { name: 'a.json' } });
  });

  it.each([
    ['createFile', coded('ERR_UNABLE_TO_CREATE'), 'folder_refused'],
    ['createFile', coded('ERR_INVALID_PERMISSION'), 'folder_refused'],
    ['createFile', coded('ERR_UNEXPECTED', 'write failed: ENOSPC'), 'storage_full'],
    ['write', coded('ERR_UNEXPECTED', 'java.io.IOException: No space left on device'), 'storage_full'],
    ['write', coded('ERR_INVALID_PERMISSION'), 'folder_refused'],
    ['write', coded('ERR_UNEXPECTED', 'content://secret/name'), 'file_write_failed'],
    ['text', coded('ERR_UNEXPECTED'), 'file_write_failed'],
  ] as const)('maps a %s fault (%s) to %s, with the code only', async (step, fault, rule) => {
    mockFs.faults[step] = fault;
    const written = await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', yes);
    expect(written).toEqual({ ok: false, error: expect.objectContaining({ rule, cause: fault.code }) });
    expect(inFolder()).toEqual({});
  });

  it('keeps the first error when the delete also fails', async () => {
    mockFs.faults.write = coded('ERR_UNEXPECTED', 'ENOSPC');
    mockFs.faults.delete = coded('ERR_UNABLE_TO_DELETE');
    const written = await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', yes);
    expect(written).toMatchObject({ ok: false, error: { rule: 'storage_full' } });
  });

  it('reports a failed verify when the delete also fails', async () => {
    mockFs.faults.delete = coded('ERR_UNABLE_TO_DELETE');
    const written = await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', async () => false);
    expect(written).toMatchObject({ ok: false, error: { rule: 'backup_verify_failed' } });
  });

  it('reports a folder that is gone as refused', async () => {
    mockFs.folders.clear();
    const written = await port.writeTextVerified(folder, 'a.json', BACKUP, 'text', yes);
    expect(written).toMatchObject({ ok: false, error: { rule: 'folder_refused' } });
  });
});

describe('expoFilePort: reads and removes', () => {
  const port = createExpoFilePort();

  it('checks the size before reading', async () => {
    const file = put('big.csv', 'x'.repeat(11));
    expect(await port.readText(file, 10)).toMatchObject({ ok: false, error: { rule: 'file_too_large' } });
    expect(mockFs.calls).toEqual([]);
    expect(await port.readText(file, 11)).toEqual({ ok: true, value: 'x'.repeat(11) });
  });

  // 2 + 3 + 4 bytes (the last is one surrogate pair) + 1.
  it.each([
    [9, { ok: false, error: expect.objectContaining({ rule: 'file_too_large' }) }],
    [10, { ok: true, value: 'é€😀a' }],
  ])('measures the text when the provider gives no size (limit %i)', async (limit, expected) => {
    mockFs.unreportedSize = true;
    expect(await port.readText(put('a.csv', 'é€😀a'), limit)).toEqual(expected);
  });

  it('reports a read failure with its code only', async () => {
    mockFs.faults.text = coded('ERR_UNEXPECTED', 'content://secret/name');
    const result = await port.readText(put('a.csv', 'x'), 10);
    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ rule: 'file_read_failed', cause: 'ERR_UNEXPECTED' }),
    });
  });

  it('reports a delete that leaves the file in place', async () => {
    const file = put('a.csv', 'x');
    mockFs.faults.delete = coded('ERR_UNABLE_TO_DELETE');
    expect(await port.remove(file)).toEqual({
      ok: false,
      error: expect.objectContaining({ rule: 'file_write_failed', cause: 'ERR_UNABLE_TO_DELETE' }),
    });
  });

  it.each(['http://example.com/a.csv', 'https://example.com/a.csv', 'ftp://x/a.csv', 'data:text/plain,x', '/a.csv'])(
    'refuses %s without a native call',
    async (uri) => {
      const file = { uri, name: 'a.csv' };
      put('a.csv', 'x');
      mockFs.folders.add(uri.replace(/\/$/, ''));
      expect(await port.readText(file, 10)).toMatchObject({ ok: false, error: { rule: 'file_read_failed' } });
      expect(await port.remove(file)).toMatchObject({ ok: false, error: { rule: 'file_write_failed' } });
      expect(await port.writeTextVerified({ uri }, 'a.csv', 'text/csv', 'x', yes)).toMatchObject({
        ok: false,
        error: { rule: 'folder_refused' },
      });
      expect(mockFs.calls).toEqual([]);
    },
  );
});

describe('expoFilePort: pickers', () => {
  const port = createExpoFilePort();

  it('returns the picked folder', async () => {
    mockFs.picks.push([FOLDER]);
    expect(await port.pickFolder()).toEqual({ ok: true, value: { uri: FOLDER } });
  });

  it('reports a folder picker failure that is not a cancel', async () => {
    mockFs.faults.pickDirectory = coded('ERR_UNEXPECTED');
    expect(await port.pickFolder()).toMatchObject({ ok: false, error: { rule: 'folder_refused' } });
  });

  it.each([
    ['csv', true, ['text/csv', 'text/comma-separated-values', 'text/plain']],
    ['backup', false, ['application/json', 'application/octet-stream']],
  ] as const)('asks for %s files by MIME type', async (kind, multiple, mimeTypes) => {
    const a = put('a', '1');
    const b = put('b', '2');
    mockFs.picks.push([a.uri, b.uri]);
    const picked = await port.pickFiles(kind, multiple);
    expect(mockFs.pickOptions).toEqual([{ mimeTypes, multipleFiles: multiple }]);
    expect(picked).toEqual({ ok: true, value: multiple ? [a, b] : [a] });
  });
});

describe('the device file mover', () => {
  // Expo Go's database folder holds literal "%" characters; "#" and "?" would end a URI path.
  const DIRECTORY = '/data/user/0/host.exp.exponent/files/%40me%2Fapp #1?/SQLite';
  const at = (name: string) => `file:${DIRECTORY}/${name}`;
  const file = (name: string, text: string) =>
    mockFs.entries.set(at(name), { data: Buffer.from(text), name, folder: DIRECTORY, mime: null });
  const names = () => [...mockFs.entries.keys()].map((k) => k.slice(at('').length)).sort();

  it('reads sizes, and null for a missing file', async () => {
    const mover = createDeviceFileMover(DIRECTORY);
    file('a.db', 'abc');
    expect(await mover.size('a.db')).toBe(3);
    expect(await mover.size('b.db')).toBeNull();
  });

  it('moves a file, and never onto a taken name', async () => {
    const mover = createDeviceFileMover(`${DIRECTORY}/`);
    file('a.db', 'abc');
    file('taken.db', 'x');
    await expect(mover.move('a.db', 'taken.db')).rejects.toThrow('ERR_DESTINATION_ALREADY_EXISTS');
    await mover.move('a.db', 'b.db');
    expect(names()).toEqual(['b.db', 'taken.db']);
  });

  it('removes a file, and a missing one is done', async () => {
    const mover = createDeviceFileMover(DIRECTORY);
    file('a.db', 'abc');
    await mover.remove('a.db');
    await mover.remove('a.db');
    expect(names()).toEqual([]);
  });

  it('gives the device database files the move and sidecar operations', async () => {
    const files = createExpoDatabaseFiles('live.db', createDeviceFileMover(DIRECTORY));
    file('live.db', 'main');
    file('live.db-wal', 'wal');
    expect(await files.moveAside!('live.db', 'aside.db')).toMatchObject({ ok: true });
    expect(names()).toEqual(['aside.db', 'aside.db-wal']);
    file('aside.db-journal', 'j');
    expect(await files.removeSidecars!('aside.db')).toEqual({ ok: true, value: undefined });
    expect(names()).toEqual(['aside.db']);
  });
});
