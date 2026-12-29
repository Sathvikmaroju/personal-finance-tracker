/**
 * The `FilePort` over `expo-file-system` 58 and the Android system picker (Phase 7 Task 14, gate P7). This is the one
 * module that imports the package (B-FILES), so it also hands the database file mover its `File`. Only local `file://`
 * and `content://` URIs are used; the package's transfer calls are not.
 */
import { Directory, File } from 'expo-file-system';
import { createExpoFileMover } from '../../data/sqlite/expoDatabaseFileMove';
import type { DatabaseFileMover } from '../../data/sqlite/sqlDatabase';
import { storageError } from '../../domain/errors';
import { err, ok } from '../../domain/result';
import type { FilePort, FileRef, PickKind } from './filePort';

const MIME_TYPES: Record<PickKind, string[]> = {
  backup: ['application/json', 'application/octet-stream'],
  // Providers name CSV differently, and some know it only as plain text.
  csv: ['text/csv', 'text/comma-separated-values', 'text/plain'],
};

const isLocal = (uri: string): boolean => uri.startsWith('file://') || uri.startsWith('content://');

/** A native error's code. Never its message, which can hold a URI (doc 20 §3). */
function codeOf(e: unknown): string | undefined {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === 'string') return code;
  return e instanceof Error ? e.name : undefined;
}

const fail = (rule: string, cause?: unknown) => err(storageError(rule, codeOf(cause)));

/** The message is read for its error number only; it is never kept. */
function writeRule(e: unknown, otherwise = 'file_write_failed'): string {
  if (e instanceof Error && /ENOSPC|No space left/i.test(e.message)) return 'storage_full';
  return codeOf(e) === 'ERR_INVALID_PERMISSION' ? 'folder_refused' : otherwise;
}

/**
 * `File.name` is the last part of the URI, not the provider's display name. The storage provider puts the document id
 * there ("primary:a.json" at the root of a volume); other providers put an opaque id.
 */
function uriName(file: File): string {
  try {
    return file.name.slice(file.name.lastIndexOf(':') + 1);
  } catch {
    return ''; // a URI that does not decode
  }
}

/** The name the system gave, when the URI holds it; else the requested one. */
function createdName(file: File, requested: string): string {
  const own = uriName(file);
  return own.endsWith(requested.slice(requested.lastIndexOf('.'))) ? own : requested;
}

function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Best effort: a failed delete must not replace the first error, and a partial backup fails its checksum (EX-13). */
function discard(file: File): void {
  try {
    file.delete();
  } catch {
    // nothing more to do
  }
}

export function createExpoFilePort(): FilePort {
  return {
    async pickFolder() {
      try {
        return ok({ uri: (await Directory.pickDirectoryAsync()).uri });
      } catch (e) {
        return codeOf(e) === 'ERR_PICKER_CANCELLED' ? ok(null) : fail('folder_refused', e);
      }
    },

    // The package reports every file picker error as a cancel.
    async pickFiles(kind, multiple) {
      try {
        const mimeTypes = MIME_TYPES[kind];
        const picked = multiple
          ? await File.pickFileAsync({ mimeTypes, multipleFiles: true })
          : await File.pickFileAsync({ mimeTypes, multipleFiles: false });
        if (picked.canceled) return ok([]);
        const refs: FileRef[] = [picked.result].flat().map((file) => ({ uri: file.uri, name: uriName(file) }));
        return ok(refs);
      } catch (e) {
        return fail('file_read_failed', e);
      }
    },

    // The final name is written in place: a picked folder has no rename (PL7-6).
    async writeTextVerified(folder, name, mime, text, verify) {
      if (!isLocal(folder.uri)) return fail('folder_refused');
      let file: File;
      try {
        // With no type, Android takes `text/plain` and may add ".txt".
        file = new Directory(folder.uri).createFile(name, mime);
      } catch (e) {
        return fail(writeRule(e, 'folder_refused'), e);
      }
      try {
        await file.write(text);
        if (await verify(await file.text())) return ok({ uri: file.uri, name: createdName(file, name) });
        discard(file);
        return fail(mime === 'text/csv' ? 'file_write_failed' : 'backup_verify_failed');
      } catch (e) {
        discard(file);
        return fail(writeRule(e), e);
      }
    },

    async readText(ref, maxBytes) {
      if (!isLocal(ref.uri)) return fail('file_read_failed');
      try {
        const file = new File(ref.uri);
        const { size } = file;
        if (size > maxBytes) return fail('file_too_large');
        const text = await file.text();
        // 0 also means the provider does not give a size, so measure what was read.
        if (!size && utf8Length(text) > maxBytes) return fail('file_too_large');
        return ok(text);
      } catch (e) {
        return fail('file_read_failed', e);
      }
    },

    async remove(ref) {
      if (!isLocal(ref.uri)) return fail('file_write_failed');
      try {
        const file = new File(ref.uri);
        try {
          file.delete();
        } catch (e) {
          // `delete` throws for a file that is not there.
          if (file.exists) throw e;
        }
        return ok(undefined);
      } catch (e) {
        return fail(writeRule(e), e);
      }
    },
  };
}

/** The mover behind `moveAside` and `removeSidecars`; `directory` is `expo-sqlite`'s `defaultDatabaseDirectory`. */
export const createDeviceFileMover = (directory: string): DatabaseFileMover => createExpoFileMover(File, directory);
