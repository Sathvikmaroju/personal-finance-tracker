/**
 * The behaviour every `FilePort` adapter shares (PL7-2, PL7-6, PL7-12), for the Node (Task 11), device (Task 14) and
 * web (Task 15) test files. It lives outside `__tests__/` so Jest does not run it alone, and it imports nothing from
 * Node, so it also runs under jsdom.
 */
import type { FilePort, FileRef, FolderRef } from '../application/files/filePort';

export interface FilePortHarness {
  port: FilePort;
  folder: FolderRef;
  /** The files the person ends up with (for the web port, the downloads), by name. */
  contents(): Promise<Record<string, string>>;
  /** A file that is already there, as the picker would return it. */
  existingFile(name: string, text: string): Promise<FileRef>;
  /** Makes the next file pick, and the next folder pick where it can be cancelled, a cancel. */
  cancelNextPick(): void;
  /** Makes the next write fail at this step. Needed when `canFail` is true. */
  failNext?(step: 'write' | 'readBack'): void;
  /** Makes the next read-back give `text`, whatever was written. Needed when `canFail` is true. */
  alterReadBack?(text: string): void;
}

export interface FilePortCapabilities {
  /** Files stay where they are written, so names can clash and `remove` deletes. False for the web download. */
  keepsFiles: boolean;
  /** The folder pick can be cancelled. False for the web port's fixed folder. */
  cancellableFolder: boolean;
  /** The harness can inject write and read-back faults, and alter what is read back. */
  canFail: boolean;
}

const BACKUP = 'application/octet-stream';
const CSV = 'text/csv';
const TEXT = 'line one\r\n{"note":"café, \\"quoted\\""}\nlast';
const LIMIT = 1024;

export function describeFilePortContract(
  label: string,
  makeHarness: () => Promise<FilePortHarness>,
  can: FilePortCapabilities,
): void {
  const yes = async () => true;
  const ruleOf = (r: { ok: boolean; error?: { rule: string } }) => (r.ok ? 'ok' : r.error?.rule);

  describe(`${label}: FilePort contract`, () => {
    let h: FilePortHarness;
    beforeEach(async () => {
      h = await makeHarness();
    });

    it('writes one file, verifies the text read back and returns its name', async () => {
      const verify = jest.fn(yes);
      const written = await h.port.writeTextVerified(h.folder, 'a.json', BACKUP, TEXT, verify);
      expect(written).toMatchObject({ ok: true, value: { name: 'a.json' } });
      expect(verify.mock.calls).toEqual([[TEXT]]);
      expect(await h.contents()).toEqual({ 'a.json': TEXT });
    });

    it.each([
      [BACKUP, 'backup_verify_failed'],
      [CSV, 'file_write_failed'],
    ] as const)('leaves no file when verify returns false (%s)', async (mime, rule) => {
      const written = await h.port.writeTextVerified(h.folder, 'a.json', mime, TEXT, async () => false);
      expect(ruleOf(written)).toBe(rule);
      expect(await h.contents()).toEqual({});
    });

    it('leaves no file when verify throws, and returns an error', async () => {
      const written = await h.port.writeTextVerified(h.folder, 'a.json', BACKUP, TEXT, async () => {
        throw new Error('boom');
      });
      expect(ruleOf(written)).toBe('file_write_failed');
      expect(await h.contents()).toEqual({});
    });

    it('reads a file of exactly the limit', async () => {
      const file = await h.existingFile('a.csv', 'é'.repeat(LIMIT / 2));
      expect(await h.port.readText(file, LIMIT)).toEqual({ ok: true, value: 'é'.repeat(LIMIT / 2) });
    });

    it('refuses a file over the limit, counted in bytes', async () => {
      const file = await h.existingFile('a.csv', 'é'.repeat(LIMIT / 2) + 'x');
      expect(ruleOf(await h.port.readText(file, LIMIT))).toBe('file_too_large');
    });

    it('returns no files when the file pick is cancelled', async () => {
      h.cancelNextPick();
      expect(await h.port.pickFiles('csv', true)).toEqual({ ok: true, value: [] });
    });

    if (can.cancellableFolder) {
      it('returns null when the folder pick is cancelled', async () => {
        h.cancelNextPick();
        expect(await h.port.pickFolder()).toEqual({ ok: true, value: null });
      });
    }

    it('does not treat removing a missing file as an error', async () => {
      const file = await h.existingFile('a.csv', 'x');
      await h.port.remove(file);
      expect(await h.port.remove(file)).toEqual({ ok: true, value: undefined });
    });

    if (can.keepsFiles) {
      it.each([
        ['returns false', async () => false],
        [
          'throws',
          async () => {
            throw new Error('boom');
          },
        ],
      ])('deletes only the new file when the name exists and verify %s', async (_label, verify) => {
        await h.existingFile('a.json', 'old');
        const written = await h.port.writeTextVerified(h.folder, 'a.json', BACKUP, 'new', verify);
        expect(written.ok).toBe(false);
        expect(await h.contents()).toEqual({ 'a.json': 'old' });
      });

      it('keeps the old file and returns a new name when the name exists', async () => {
        await h.existingFile('a.json', 'old');
        const written = await h.port.writeTextVerified(h.folder, 'a.json', BACKUP, 'new', yes);
        expect(written).toMatchObject({ ok: true, value: { name: 'a (1).json' } });
        expect(await h.contents()).toEqual({ 'a.json': 'old', 'a (1).json': 'new' });
      });

      it('removes a written file, and its ref reads back', async () => {
        const written = await h.port.writeTextVerified(h.folder, 'a.csv', CSV, TEXT, yes);
        if (!written.ok) throw new Error(written.error.rule);
        expect(await h.port.readText(written.value, LIMIT)).toEqual({ ok: true, value: TEXT });
        expect(await h.port.remove(written.value)).toEqual({ ok: true, value: undefined });
        expect(await h.contents()).toEqual({});
      });

      it('reports a missing file as unreadable', async () => {
        const file = await h.existingFile('a.csv', 'x');
        await h.port.remove(file);
        expect(ruleOf(await h.port.readText(file, LIMIT))).toBe('file_read_failed');
      });
    }

    if (can.canFail) {
      it('gives verify the text read back, not the text passed in', async () => {
        h.alterReadBack?.('altered');
        const verify = jest.fn(async (readBack: string) => readBack === TEXT);
        const written = await h.port.writeTextVerified(h.folder, 'a.json', BACKUP, TEXT, verify);
        expect(verify.mock.calls).toEqual([['altered']]);
        expect(ruleOf(written)).toBe('backup_verify_failed');
        expect(await h.contents()).toEqual({});
      });

      it.each(['write', 'readBack'] as const)('leaves no file after a fault at %s', async (step) => {
        await h.existingFile('old.json', 'old');
        h.failNext?.(step);
        const verify = jest.fn(yes);
        const written = await h.port.writeTextVerified(h.folder, 'a.json', BACKUP, TEXT, verify);
        expect(ruleOf(written)).toBe('file_write_failed');
        expect(verify).not.toHaveBeenCalled();
        expect(await h.contents()).toEqual({ 'old.json': 'old' });
      });
    }
  });
}
