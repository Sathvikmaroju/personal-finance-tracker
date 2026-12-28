/**
 * The `FilePort` over the browser's file APIs, for the browser check only (Expo web is a test tool; Phase 7 Task 15).
 * A write is one download and a pick is a hidden file input. Nothing leaves the browser.
 */
import { storageError } from '../../domain/errors';
import { err, ok } from '../../domain/result';
import type { FilePort, FileRef, PickKind } from './filePort';

const ACCEPT: Record<PickKind, string> = {
  backup: '.json,application/json,application/octet-stream',
  csv: '.csv,text/csv',
};

/** The browser saves every download to one place, which the app cannot choose or read. */
const DOWNLOADS = { uri: 'downloads:' };

/** Resolves with what the person chose, or nothing when the dialog is cancelled. */
function chooseFiles(kind: PickKind, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT[kind];
    input.multiple = multiple;
    input.style.display = 'none';
    const done = () => {
      input.remove();
      resolve(Array.from(input.files ?? []));
    };
    input.addEventListener('change', done);
    input.addEventListener('cancel', done);
    document.body.appendChild(input);
    input.click();
  });
}

function download(name: string, mime: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // After the click has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function createWebFilePort(): FilePort {
  // A ref's `uri` is a key into this map: the browser gives a file, not a path.
  const picked = new Map<string, File>();
  let next = 0;

  return {
    async pickFolder() {
      return ok(DOWNLOADS);
    },

    async pickFiles(kind, multiple) {
      const refs: FileRef[] = (await chooseFiles(kind, multiple)).map((file) => {
        const uri = `picked:${next++}`;
        picked.set(uri, file);
        return { uri, name: file.name };
      });
      return ok(refs);
    },

    // A download cannot be read back or deleted, so the text is verified before there is a file.
    async writeTextVerified(_folder, name, mime, text, verify) {
      try {
        if (!(await verify(text))) {
          return err(storageError(mime === 'text/csv' ? 'file_write_failed' : 'backup_verify_failed'));
        }
        download(name, mime, text);
        return ok({ uri: `download:${next++}`, name });
      } catch (cause) {
        return err(storageError('file_write_failed', cause instanceof Error ? cause.name : undefined));
      }
    },

    async readText(file, maxBytes) {
      const source = picked.get(file.uri);
      if (!source) return err(storageError('file_read_failed'));
      if (source.size > maxBytes) return err(storageError('file_too_large'));
      try {
        return ok(await source.text());
      } catch (cause) {
        return err(storageError('file_read_failed', cause instanceof Error ? cause.name : undefined));
      }
    },

    async remove() {
      return ok(undefined);
    },
  };
}
