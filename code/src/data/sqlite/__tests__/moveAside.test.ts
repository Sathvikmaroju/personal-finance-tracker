/** @jest-environment node */
/// <reference types="node" />
/**
 * `DatabaseFiles.moveAside` (Phase 7 Task 9b, D-C6): the bytes of a database that cannot be read are
 * moved, never deleted. One contract runs on both movers: `node:fs`, and the device module over a
 * hand mock of `expo-file-system` 58's `File` (`expoFilePort.test.ts` runs it over the package's own class).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createExpoFileMover, type DeviceFile } from '../expoDatabaseFileMove';
import { createExpoDatabaseFiles } from '../expoSqliteDatabase';
import { createNodeDatabaseFiles, openNodeSqliteDatabase } from '../nodeSqliteDatabase';
import { createDatabaseFiles, type DatabaseFiles } from '../sqlDatabase';

jest.mock('expo-sqlite', () => ({}));

/** Every rename of both movers goes through here, to record the order and to inject a fault. */
const mockRename = {
  calls: [] as [string, string][],
  /** Source names whose rename throws with nothing done. */
  failOn: [] as string[],
  /** A copy-and-delete fallback that dies half way: a short copy at the target, the source kept. */
  halfOn: '',
  truncateOn: '',
};

jest.mock('node:fs', () => {
  const fs = jest.requireActual('node:fs');
  const { basename } = jest.requireActual('node:path');
  return {
    ...fs,
    renameSync(from: string, to: string) {
      mockRename.calls.push([basename(from), basename(to)]);
      const fault = () => Object.assign(new Error('injected'), { code: 'EIO' });
      if (mockRename.failOn.includes(basename(from))) throw fault();
      if (mockRename.halfOn === basename(from)) {
        fs.copyFileSync(from, to);
        fs.truncateSync(to, 1);
        throw fault();
      }
      fs.renameSync(from, to);
      if (mockRename.truncateOn === basename(from)) fs.truncateSync(to, 1);
    },
  };
});

/** Every backend `open` and `exists`, on both adapters: recovery must never reach SQLite (D-C8). */
const mockProbes: string[] = [];

jest.mock('../sqlDatabase', () => {
  const actual = jest.requireActual('../sqlDatabase');
  return {
    ...actual,
    createDatabaseFiles: (backend: import('../sqlDatabase').DatabaseFileBackend, liveName: string) =>
      actual.createDatabaseFiles(
        {
          ...backend,
          open: (name: string) => {
            mockProbes.push(`open ${name}`);
            return backend.open(name);
          },
          exists: (name: string) => {
            mockProbes.push(`exists ${name}`);
            return backend.exists(name);
          },
        },
        liveName,
      ),
  };
});

/** The device `File`: `size` reads 0 for a missing file, `move` refuses a taken name and re-points itself. */
const deviceCalls: { from: string; to: string; overwrite: boolean | undefined }[] = [];

class MockFile implements DeviceFile {
  delete() {
    (require('node:fs') as typeof import('node:fs')).rmSync(this.path);
  }

  constructor(public uri: string) {}
  private get path() {
    return decodeURIComponent(this.uri.slice('file://'.length));
  }
  get exists() {
    return existsSync(this.path);
  }
  get size() {
    return existsSync(this.path) ? statSync(this.path).size : 0;
  }
  async move(destination: DeviceFile, options?: { overwrite?: boolean }) {
    const to = (destination as MockFile).path;
    deviceCalls.push({ from: basename(this.path), to: basename(to), overwrite: options?.overwrite });
    if (existsSync(to) && !options?.overwrite) throw new Error('DestinationAlreadyExists');
    (require('node:fs') as typeof import('node:fs')).renameSync(this.path, to);
    this.uri = destination.uri;
  }
}

const LIVE = 'live.db';
const ASIDE = 'recovery-damaged.db';

const createDeviceFiles = (directory: string): DatabaseFiles =>
  createDatabaseFiles(
    {
      open: async (name) => openNodeSqliteDatabase(join(directory, name)),
      copy: async () => undefined,
      exists: async (name) => existsSync(join(directory, name)),
      delete: async () => undefined,
      mover: createExpoFileMover(MockFile, directory),
    },
    LIVE,
  );

const adapters: [string, (directory: string) => DatabaseFiles][] = [
  ['node:fs', (directory) => createNodeDatabaseFiles(directory, LIVE)],
  ['the device module', createDeviceFiles],
];

beforeEach(() => {
  Object.assign(mockRename, { calls: [], failOn: [], halfOn: '', truncateOn: '' });
  deviceCalls.length = 0;
});

describe.each(adapters)('moveAside on %s', (_adapter, create) => {
  let directory: string;
  let files: DatabaseFiles;

  /** Bytes SQLite cannot read, of a different length for each name. */
  const bytesFor = (name: string) => Buffer.from(`not a database: ${name}|`.repeat(50 + name.length));
  const put = (...names: string[]) => names.forEach((name) => writeFileSync(join(directory, name), bytesFor(name)));
  const read = (name: string) => readFileSync(join(directory, name));
  const listing = () => readdirSync(directory).sort();
  const unprobed = async <T>(task: () => Promise<T>) => {
    mockProbes.length = 0;
    const result = await task();
    expect(mockProbes).toEqual([]);
    return result;
  };
  const move = () => unprobed(() => files.moveAside!(LIVE, ASIDE));
  const state = () => unprobed(() => files.asideState!(LIVE, ASIDE));
  const undo = () => unprobed(() => files.undoMoveAside!(LIVE, ASIDE));
  const refusal = (rule: string, cause = rule) => ({
    ok: false,
    error: expect.objectContaining({ type: 'StorageError', rule, cause }),
  });
  const ALL = [LIVE, `${LIVE}-wal`, `${LIVE}-journal`];
  const untouched = () => {
    expect(listing()).toEqual([...ALL].sort());
    for (const name of ALL) expect(read(name).equals(bytesFor(name))).toBe(true);
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pf-aside-'));
    files = create(directory);
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it('moves the -wal, then the -journal, then the database, with every byte', async () => {
    put(LIVE, `${LIVE}-wal`, `${LIVE}-journal`);

    expect(await move()).toEqual({ ok: true, value: { moved: [`${LIVE}-wal`, `${LIVE}-journal`, LIVE] } });

    expect(mockRename.calls).toEqual([
      [`${LIVE}-wal`, `${ASIDE}-wal`],
      [`${LIVE}-journal`, `${ASIDE}-journal`],
      [LIVE, ASIDE],
    ]);
    expect(listing()).toEqual([ASIDE, `${ASIDE}-journal`, `${ASIDE}-wal`]);
    expect(read(ASIDE).equals(bytesFor(LIVE))).toBe(true);
    expect(read(`${ASIDE}-wal`).equals(bytesFor(`${LIVE}-wal`))).toBe(true);
    expect(read(`${ASIDE}-journal`).equals(bytesFor(`${LIVE}-journal`))).toBe(true);
  });

  it('moves only the files that are there, an empty one included', async () => {
    put(LIVE);
    writeFileSync(join(directory, `${LIVE}-wal`), '');

    expect(await move()).toEqual({ ok: true, value: { moved: [`${LIVE}-wal`, LIVE] } });
    expect(listing()).toEqual([ASIDE, `${ASIDE}-wal`]);
  });

  it.each(['', '-wal', '-journal'])('refuses before any move when the target "%s" is taken', async (suffix) => {
    put(LIVE, `${LIVE}-wal`, `${LIVE}-journal`);
    writeFileSync(join(directory, ASIDE + suffix), '');

    expect(await move()).toEqual(refusal('move_target_exists'));

    expect(mockRename.calls).toEqual([]);
    expect(listing()).toEqual([LIVE, `${LIVE}-journal`, `${LIVE}-wal`, ASIDE + suffix].sort());
    expect(read(ASIDE + suffix)).toHaveLength(0);
  });

  it('puts the sidecars back, in reverse order, when the database will not move', async () => {
    put(...ALL);
    mockRename.failOn = [LIVE];

    expect(await move()).toEqual(refusal('move_failed', 'move_failed:EIO'));

    untouched();
    expect(mockRename.calls).toEqual([
      [`${LIVE}-wal`, `${ASIDE}-wal`],
      [`${LIVE}-journal`, `${ASIDE}-journal`],
      [LIVE, ASIDE],
      [`${ASIDE}-journal`, `${LIVE}-journal`],
      [`${ASIDE}-wal`, `${LIVE}-wal`],
    ]);
  });

  it('puts the -wal back when the -journal will not move', async () => {
    put(...ALL);
    mockRename.failOn = [`${LIVE}-journal`];

    expect(await move()).toEqual(refusal('move_failed', 'move_failed:EIO'));
    untouched();
  });

  it.each([`${LIVE}-wal`, LIVE])('puts every file back when the moved size of %s differs', async (short) => {
    put(...ALL);
    mockRename.truncateOn = short;

    expect(await move()).toEqual(refusal('move_size_mismatch'));

    expect(listing()).toEqual([...ALL].sort());
  });

  it('says which file stayed aside when one cannot come back, and still returns the others', async () => {
    put(...ALL);
    mockRename.failOn = [LIVE, `${ASIDE}-journal`];

    expect(await move()).toEqual(refusal('move_partial', 'move_partial:-journal'));

    expect(listing()).toEqual([LIVE, `${LIVE}-wal`, `${ASIDE}-journal`]);
  });

  it('keeps the sidecars with a database that cannot come back', async () => {
    put(...ALL);
    mockRename.truncateOn = LIVE;
    mockRename.failOn = [ASIDE];

    expect(await move()).toEqual(refusal('move_partial', 'move_partial:main,-journal,-wal'));

    expect(listing()).toEqual([ASIDE, `${ASIDE}-journal`, `${ASIDE}-wal`]);
  });

  it('never renames a half-made copy back over the database', async () => {
    put(...ALL);
    mockRename.halfOn = LIVE;

    expect(await move()).toEqual(refusal('move_partial', 'move_partial:main'));

    expect(listing()).toEqual([...ALL, ASIDE].sort());
    for (const name of ALL) expect(read(name).equals(bytesFor(name))).toBe(true);
  });

  /** What a process killed between two renames leaves: the first `count` files under the other name. */
  const killedAfter = (count: number) => {
    put(...ALL);
    for (const suffix of ['-wal', '-journal', ''].slice(0, count)) {
      renameSync(join(directory, LIVE + suffix), join(directory, ASIDE + suffix));
    }
    mockRename.calls.length = 0;
    files = create(directory);
  };

  it.each([
    [1, ['-journal', 'main'], ['-wal']],
    [2, ['main'], ['-wal', '-journal']],
    [3, [], ['-wal', '-journal', 'main']],
  ])('reports and undoes a move killed after %i file(s)', async (count, home, aside) => {
    killedAfter(count);

    expect(await state()).toEqual({ name: home, toName: aside });
    expect(mockRename.calls).toEqual([]);

    expect(await undo()).toEqual({ ok: true, value: undefined });
    untouched();
    expect(await state()).toEqual({ name: ['-wal', '-journal', 'main'], toName: [] });
  });

  it('reports nothing, and undoes nothing, where there are no files', async () => {
    expect(await state()).toEqual({ name: [], toName: [] });
    expect(await undo()).toEqual({ ok: true, value: undefined });
    expect(mockRename.calls).toEqual([]);
  });

  it('moves nothing back when there is a database under both names', async () => {
    put(...ALL.map((file) => file.replace(LIVE, ASIDE)), LIVE);
    const before = listing();

    expect(await undo()).toEqual(refusal('move_partial', 'move_partial:main,-journal,-wal'));
    expect(mockRename.calls).toEqual([]);
    expect(listing()).toEqual(before);
  });

  it('never renames a sidecar back onto a newer one', async () => {
    killedAfter(1);
    writeFileSync(join(directory, `${LIVE}-wal`), 'newer');

    expect(await undo()).toEqual(refusal('move_partial', 'move_partial:-wal'));
    expect(read(`${LIVE}-wal`).toString()).toBe('newer');
    expect(read(`${ASIDE}-wal`).equals(bytesFor(`${LIVE}-wal`))).toBe(true);
  });

  it('says what stayed aside when the undo fails, and keeps the sidecars with their database', async () => {
    killedAfter(3);
    mockRename.failOn = [ASIDE];

    expect(await undo()).toEqual(refusal('move_partial', 'move_partial:main,-journal,-wal'));
    expect(listing()).toEqual([ASIDE, `${ASIDE}-journal`, `${ASIDE}-wal`]);
  });

  it.each([LIVE, ASIDE])('does not undo while a handle on %s is open', async (name) => {
    await files.open(name);

    expect(await undo()).toEqual(refusal('move_database_open'));
    expect(mockRename.calls).toEqual([]);
    await (await files.open(name)).close();
  });

  it('refuses while a handle on the name is open', async () => {
    const db = await files.open(LIVE);
    await db.exec('CREATE TABLE t (v INTEGER)');
    const before = listing();

    expect(await move()).toEqual(refusal('move_database_open'));
    expect(mockRename.calls).toEqual([]);
    expect(listing()).toEqual(before);

    await db.close();
    expect((await move()).ok).toBe(true);
  });

  it.each([
    [[LIVE, `${LIVE}-wal`, `${LIVE}-journal`], [LIVE]],
    [[`${LIVE}-wal`], []],
    [[LIVE], [LIVE]],
  ])('removes the sidecars and never the database: %j', async (before, after) => {
    put(...before);

    expect(await unprobed(() => files.removeSidecars!(LIVE))).toEqual({ ok: true, value: undefined });

    expect(listing()).toEqual(after);
    if (after.length > 0) expect(read(LIVE).equals(bytesFor(LIVE))).toBe(true);
  });

  it('does not remove sidecars while a handle on the name is open', async () => {
    const db = await files.open(LIVE);
    await db.exec('CREATE TABLE t (v INTEGER)');
    const before = listing();

    expect(await files.removeSidecars!(LIVE)).toEqual(refusal('move_database_open'));

    expect(listing()).toEqual(before);
    await db.close();
  });

  it('frees the name for a new, empty database, a leftover -shm included', async () => {
    put(LIVE, `${LIVE}-wal`, `${LIVE}-shm`);
    expect((await move()).ok).toBe(true);

    const fresh = await files.open(LIVE);
    expect(await fresh.all('SELECT name FROM sqlite_master')).toEqual([]);
    await fresh.close();
    expect(read(ASIDE).equals(bytesFor(LIVE))).toBe(true);
    expect(read(`${ASIDE}-wal`).equals(bytesFor(`${LIVE}-wal`))).toBe(true);
  });
});

it('reports a sidecar that cannot be removed, by its code', async () => {
  const files = createDatabaseFiles(
    {
      open: async () => {
        throw new Error('not used');
      },
      copy: async () => undefined,
      exists: async () => false,
      delete: async () => undefined,
      mover: {
        size: async () => null,
        move: async () => undefined,
        remove: async () => {
          throw Object.assign(new Error('injected'), { code: 'EIO' });
        },
      },
    },
    LIVE,
  );

  expect(await files.removeSidecars!(ASIDE)).toEqual({
    ok: false,
    error: expect.objectContaining({ rule: 'move_failed', cause: 'move_failed:EIO' }),
  });
});

describe('the device module', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pf-aside-'));
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it('moves in the sidecars-first order and never asks to overwrite', async () => {
    for (const name of [LIVE, `${LIVE}-wal`, `${LIVE}-journal`]) writeFileSync(join(directory, name), name);

    await createDeviceFiles(directory).moveAside!(LIVE, ASIDE);

    expect(deviceCalls).toEqual([
      { from: `${LIVE}-wal`, to: `${ASIDE}-wal`, overwrite: false },
      { from: `${LIVE}-journal`, to: `${ASIDE}-journal`, overwrite: false },
      { from: LIVE, to: ASIDE, overwrite: false },
    ]);
  });

  it('gives File a file:// URI that decodes back to the SQLite folder, percent signs included', async () => {
    // Expo Go scopes the files folder with literal "%40" and "%2F" in its name.
    const folder = '/data/files/ExperienceData/%40anonymous%2Fapp #1?/SQLite';
    const uris: string[] = [];
    class Recording {
      exists = false;
      size = 0;
      constructor(public uri: string) {
        uris.push(uri);
      }
      async move() {}
      delete() {}
    }

    expect(await createExpoFileMover(Recording, `${folder}/`).size('a.db')).toBeNull();

    expect(uris).toEqual(['file:///data/files/ExperienceData/%2540anonymous%252Fapp%20%231%3F/SQLite/a.db']);
    expect(decodeURIComponent(new URL(uris[0]!).pathname)).toBe(`${folder}/a.db`);
  });

  it('is absent from the device adapter without a mover', () => {
    const device = createExpoDatabaseFiles(LIVE);
    expect([device.moveAside, device.asideState, device.undoMoveAside, device.removeSidecars]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
