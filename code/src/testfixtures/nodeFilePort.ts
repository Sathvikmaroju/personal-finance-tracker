/**
 * The `FilePort` over `node:fs`, for tests (Phase 7 Task 11, PL7-2). A ref's `uri` is a plain path. The picker is
 * scripted with `queuePick`; `failAt` and `pause` are the test seams for faults (T-121) and killed writes (T-127).
 */
import { mkdir, open, readFile, rm, stat, type FileHandle } from 'node:fs/promises';
import * as path from 'node:path';
import type { FilePort, FileRef } from '../application/files/filePort';
import { ERROR_MESSAGES, type StorageError } from '../domain/errors';
import { err, ok } from '../domain/result';

export interface NodeFilePortOptions {
  /** Where relative picks resolve. */
  root: string;
  /** The step of `writeTextVerified` that fails. Read on each call. */
  failAt?: 'write' | 'readBack' | 'verify' | null;
  /** Runs when half the text is on disk, so a child process can signal its parent and be killed. */
  pause?: (step: 'half_written') => Promise<void>;
}

export interface NodeFilePort extends FilePort {
  /** One entry per later pick, in order: paths under the root, or null to cancel. */
  queuePick(...picks: (readonly string[] | null)[]): void;
}

/** `rule` names a line of the Phase 7 brief §8; the fallback covers the lines `errors.ts` does not hold yet. */
function fileError(rule: string, cause?: unknown): { ok: false; error: StorageError } {
  const code = (cause as NodeJS.ErrnoException | undefined)?.code;
  return err({ type: 'StorageError', rule, cause: code ?? rule, message: ERROR_MESSAGES[rule] ?? ERROR_MESSAGES.write_failed });
}

function writeRule(cause: unknown): string {
  const code = (cause as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOSPC') return 'storage_full';
  if (code === 'EACCES' || code === 'EPERM') return 'folder_refused';
  return 'file_write_failed';
}

/** Creates a new file and never overwrites: an existing name gets ` (1)`, as Android can give it. */
async function createNew(folder: string, name: string): Promise<{ handle: FileHandle; ref: FileRef }> {
  const { name: stem, ext } = path.parse(name);
  for (let n = 0; ; n++) {
    const candidate = n === 0 ? name : `${stem} (${n})${ext}`;
    const uri = path.join(folder, candidate);
    try {
      return { handle: await open(uri, 'wx'), ref: { uri, name: candidate } };
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause;
    }
  }
}

export function createNodeFilePort(options: NodeFilePortOptions): NodeFilePort {
  const picks: (readonly string[] | null)[] = [];

  function nextPick(): string[] | null {
    const pick = picks.shift();
    if (pick === undefined) throw new Error('nodeFilePort: a pick with nothing queued');
    return pick === null ? null : pick.map((p) => path.resolve(options.root, p));
  }

  function fail(step: 'write' | 'readBack' | 'verify'): void {
    if (options.failAt === step) throw new Error(`nodeFilePort: injected fault at ${step}`);
  }

  return {
    queuePick(...next) {
      picks.push(...next);
    },

    async pickFolder() {
      const paths = nextPick();
      if (paths === null) return ok(null);
      await mkdir(paths[0], { recursive: true });
      return ok({ uri: paths[0] });
    },

    async pickFiles(_kind, multiple) {
      const refs = (nextPick() ?? []).map((uri) => ({ uri, name: path.basename(uri) }));
      return ok(multiple ? refs : refs.slice(0, 1));
    },

    async writeTextVerified(folder, name, mime, text, verify) {
      if (path.basename(name) !== name) return fileError('file_write_failed');
      let file: Awaited<ReturnType<typeof createNew>>;
      try {
        file = await createNew(folder.uri, name);
      } catch (cause) {
        return fileError((cause as NodeJS.ErrnoException).code === 'ENOENT' ? 'folder_refused' : writeRule(cause), cause);
      }
      const { handle, ref } = file;
      try {
        try {
          const bytes = Buffer.from(text, 'utf8');
          const half = Math.floor(bytes.length / 2);
          await handle.writeFile(bytes.subarray(0, half));
          await options.pause?.('half_written');
          fail('write');
          await handle.writeFile(bytes.subarray(half));
        } finally {
          await handle.close();
        }
        fail('readBack');
        const readBack = await readFile(ref.uri, 'utf8');
        fail('verify');
        if (await verify(readBack)) return ok(ref);
        await rm(ref.uri, { force: true });
        return fileError(mime === 'text/csv' ? 'file_write_failed' : 'backup_verify_failed');
      } catch (cause) {
        // A failed delete must not replace the first error; `inspect` refuses a partial backup by its checksum.
        await rm(ref.uri, { force: true }).catch(() => undefined);
        return fileError(writeRule(cause), cause);
      }
    },

    async readText(file, maxBytes) {
      try {
        if ((await stat(file.uri)).size > maxBytes) return fileError('file_too_large');
        return ok(await readFile(file.uri, 'utf8'));
      } catch (cause) {
        return fileError('file_read_failed', cause);
      }
    },

    async remove(file) {
      try {
        await rm(file.uri, { force: true });
        return ok(undefined);
      } catch (cause) {
        return fileError(writeRule(cause), cause);
      }
    },
  };
}
