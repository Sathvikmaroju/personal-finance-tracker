/** @jest-environment node */
import { describeFilePortContract } from '../../../testfixtures/filePortContract';
import { createWebFilePort } from '../webFilePort';

// The jest-expo preset cannot run under the jsdom environment (it redefines `window`), so this file takes a real
// jsdom document into the node environment. Node gives `Blob`, `File` and `URL`.
const { window: dom } = new (require('jsdom').JSDOM)('<!doctype html><body></body>');
beforeAll(() => {
  (globalThis as { document?: unknown }).document = dom.document;
});
afterAll(() => {
  delete (globalThis as { document?: unknown }).document;
});

const yes = async () => true;
const BACKUP = 'application/octet-stream';

let blobs: Map<string, Blob>;
let downloads: { name: string; url: string }[];
let inputs: HTMLInputElement[];
let answer: File[] | null;

beforeEach(() => {
  blobs = new Map();
  downloads = [];
  inputs = [];
  answer = null;
  let next = 0;
  URL.createObjectURL = jest.fn((blob: Blob) => {
    const url = `blob:test/${next++}`;
    blobs.set(url, blob);
    return url;
  });
  URL.revokeObjectURL = jest.fn();
  jest.spyOn(dom.HTMLAnchorElement.prototype as HTMLAnchorElement, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, url: this.href });
  });
  // The browser's dialog: it answers with `answer`, or is cancelled.
  jest.spyOn(dom.HTMLInputElement.prototype as HTMLInputElement, 'click').mockImplementation(function (this: HTMLInputElement) {
    inputs.push(this);
    const files = answer;
    queueMicrotask(() => {
      if (files === null) {
        this.dispatchEvent(new dom.Event('cancel'));
        return;
      }
      Object.defineProperty(this, 'files', { value: files });
      this.dispatchEvent(new dom.Event('change'));
    });
  });
});
afterEach(() => jest.restoreAllMocks());

const downloaded = async () =>
  Object.fromEntries(await Promise.all(downloads.map(async (d) => [d.name, await blobs.get(d.url)!.text()])));

describeFilePortContract(
  'webFilePort',
  async () => {
    const port = createWebFilePort();
    return {
      port,
      folder: { uri: 'downloads:' },
      contents: downloaded,
      existingFile: async (name, text) => {
        answer = [new File([text], name)];
        const picked = await port.pickFiles('csv', false);
        answer = null;
        if (!picked.ok) throw new Error(picked.error.rule);
        return picked.value[0];
      },
      cancelNextPick: () => {
        answer = null;
      },
    };
  },
  { keepsFiles: false, cancellableFolder: false, canFail: false },
);

describe('webFilePort', () => {
  it('picks the fixed Downloads folder', async () => {
    expect(await createWebFilePort().pickFolder()).toEqual({ ok: true, value: { uri: 'downloads:' } });
  });

  it('returns every picked file, each readable by its own ref, even with the same name', async () => {
    const port = createWebFilePort();
    answer = [new File(['one'], 'a.csv'), new File(['two'], 'a.csv')];
    const picked = await port.pickFiles('csv', true);
    if (!picked.ok) throw new Error(picked.error.rule);
    expect(picked.value.map((f) => f.name)).toEqual(['a.csv', 'a.csv']);
    expect(await Promise.all(picked.value.map((f) => port.readText(f, 100)))).toEqual([
      { ok: true, value: 'one' },
      { ok: true, value: 'two' },
    ]);
  });

  it.each([
    ['csv', true, '.csv,text/csv'],
    ['backup', false, '.json,application/json,application/octet-stream'],
  ] as const)('opens a %s file dialog and removes it afterwards', async (kind, multiple, accept) => {
    answer = [new File(['x'], 'a')];
    await createWebFilePort().pickFiles(kind, multiple);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ type: 'file', accept, multiple });
    expect(document.querySelector('input')).toBeNull();
  });

  it('downloads once from a blob URL that it revokes', async () => {
    const written = await createWebFilePort().writeTextVerified({ uri: 'downloads:' }, 'b.json', BACKUP, 'text', yes);
    expect(written).toMatchObject({ ok: true, value: { name: 'b.json' } });
    expect(downloads).toEqual([{ name: 'b.json', url: 'blob:test/0' }]);
    expect(blobs.get('blob:test/0')!.type).toBe(BACKUP);
    expect(document.querySelector('a')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/0');
  });

  it('reports a download the browser refuses', async () => {
    jest.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      throw new Error('boom');
    });
    const written = await createWebFilePort().writeTextVerified({ uri: 'downloads:' }, 'b.csv', 'text/csv', 'x', yes);
    expect(written).toMatchObject({ ok: false, error: { rule: 'file_write_failed' } });
  });

  it('refuses a file over the limit without reading it', async () => {
    const port = createWebFilePort();
    answer = [new File(['x'.repeat(11)], 'big.csv')];
    const picked = await port.pickFiles('csv', false);
    if (!picked.ok) throw new Error(picked.error.rule);
    const read = jest.spyOn(Blob.prototype, 'text');
    expect(await port.readText(picked.value[0], 10)).toMatchObject({ ok: false, error: { rule: 'file_too_large' } });
    expect(read).not.toHaveBeenCalled();
  });
});
