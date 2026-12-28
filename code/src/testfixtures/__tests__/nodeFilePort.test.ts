/** @jest-environment node */
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describeFilePortContract } from '../filePortContract';
import { nodeHasher, sha256Hex } from '../hash';
import { createNodeFilePort, type NodeFilePortOptions } from '../nodeFilePort';

const roots: string[] = [];
function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-port-'));
  roots.push(root);
  return root;
}
afterEach(() => {
  jest.restoreAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const readAll = (root: string) =>
  Object.fromEntries(fs.readdirSync(root).map((n) => [n, fs.readFileSync(path.join(root, n), 'utf8')]));

function setUp(options: Omit<NodeFilePortOptions, 'root'> = {}) {
  const root = tempRoot();
  const port = createNodeFilePort({ root, ...options });
  return { root, port, folder: { uri: root } };
}

const yes = async () => true;

describeFilePortContract(
  'nodeFilePort',
  async () => {
    const root = tempRoot();
    const options: NodeFilePortOptions = { root };
    const port = createNodeFilePort(options);
    return {
      port,
      folder: { uri: root },
      contents: async () => readAll(root),
      existingFile: async (name, text) => {
        fs.writeFileSync(path.join(root, name), text, 'utf8');
        return { uri: path.join(root, name), name };
      },
      cancelNextPick: () => port.queuePick(null),
      failNext: (step) => {
        options.failAt = step;
      },
      alterReadBack: (text) => {
        jest.spyOn(require('node:fs/promises') as typeof fsp, 'readFile').mockResolvedValueOnce(text);
      },
    };
  },
  { keepsFiles: true, cancellableFolder: true, canFail: true },
);

describe('nodeFilePort', () => {
  it('leaves no file after a fault at verify', async () => {
    const { root, port, folder } = setUp({ failAt: 'verify' });
    const written = await port.writeTextVerified(folder, 'a.json', 'application/octet-stream', 'text', yes);
    expect(written).toMatchObject({ ok: false, error: { rule: 'file_write_failed' } });
    expect(readAll(root)).toEqual({});
  });

  it('numbers further names and handles a name without an extension', async () => {
    const { root, port, folder } = setUp();
    const names: string[] = [];
    for (const name of ['a.json', 'a.json', 'a.json', 'b', 'b']) {
      const written = await port.writeTextVerified(folder, name, 'text/csv', 'x', yes);
      if (written.ok) names.push(written.value.name);
    }
    expect(names).toEqual(['a.json', 'a (1).json', 'a (2).json', 'b', 'b (1)']);
    expect(Object.keys(readAll(root)).sort()).toEqual([...names].sort());
  });

  it('refuses a name that leaves the folder', async () => {
    const { root, port, folder } = setUp();
    const written = await port.writeTextVerified(folder, '../out.csv', 'text/csv', 'x', yes);
    expect(written).toMatchObject({ ok: false, error: { rule: 'file_write_failed' } });
    expect(readAll(root)).toEqual({});
    expect(fs.existsSync(path.join(root, '..', 'out.csv'))).toBe(false);
  });

  it('reports a folder that is not there as refused', async () => {
    const { root, port } = setUp();
    const written = await port.writeTextVerified({ uri: path.join(root, 'gone') }, 'a.csv', 'text/csv', 'x', yes);
    expect(written).toMatchObject({ ok: false, error: { rule: 'folder_refused' } });
  });

  it('pauses with half the text on disk, under the final name', async () => {
    const seen: [string, Record<string, string>][] = [];
    const text = 'abcdefghij';
    const { root, port, folder } = setUp({
      pause: async (step) => {
        seen.push([step, readAll(root)]);
      },
    });
    await port.writeTextVerified(folder, 'a.json', 'application/octet-stream', text, yes);
    expect(seen).toEqual([['half_written', { 'a.json': 'abcde' }]]);
    expect(readAll(root)).toEqual({ 'a.json': text });
  });

  it('refuses a file over the limit without reading it', async () => {
    const { root, port } = setUp();
    const uri = path.join(root, 'big.csv');
    fs.writeFileSync(uri, 'x'.repeat(11));
    const read = jest.spyOn(require('node:fs/promises') as typeof fsp, 'readFile');
    const result = await port.readText({ uri, name: 'big.csv' }, 10);
    expect(result).toMatchObject({ ok: false, error: { rule: 'file_too_large' } });
    expect(read).not.toHaveBeenCalled();
    await port.readText({ uri, name: 'big.csv' }, 11);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('hands out the scripted picks in order', async () => {
    const { root, port } = setUp();
    port.queuePick(['out'], ['a.csv', 'b.csv'], ['a.csv', 'b.csv']);
    expect(await port.pickFolder()).toEqual({ ok: true, value: { uri: path.join(root, 'out') } });
    const a = { uri: path.join(root, 'a.csv'), name: 'a.csv' };
    const b = { uri: path.join(root, 'b.csv'), name: 'b.csv' };
    expect(await port.pickFiles('csv', true)).toEqual({ ok: true, value: [a, b] });
    expect(await port.pickFiles('backup', false)).toEqual({ ok: true, value: [a] });
  });

  it('fails a test that picks with nothing queued', async () => {
    const { port } = setUp();
    await expect(port.pickFolder()).rejects.toThrow('nothing queued');
  });
});

it('nodeHasher gives the SHA-256 hex of the text', async () => {
  expect(await nodeHasher.sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(await nodeHasher.sha256Hex('é')).toBe(sha256Hex('é'));
});
