/**
 * The one port through which the app touches user files (PL7-2). Adapters live beside it, and the Node one in
 * testfixtures/. Types only.
 */
import type { Result } from '../../domain/result';

export interface FolderRef {
  readonly uri: string;
}

export interface FileRef {
  readonly uri: string;
  readonly name: string;
}

export type PickKind = 'backup' | 'csv';

export interface FilePort {
  /** null when the person cancels. */
  pickFolder(): Promise<Result<FolderRef | null>>;
  /** Empty when the person cancels. */
  pickFiles(kind: PickKind, multiple: boolean): Promise<Result<readonly FileRef[]>>;
  /**
   * Writes the final name, reads it back, and deletes the file if `verify` or any step fails (PL7-6). The returned
   * name is the one the system gave, which can differ from `name`.
   */
  writeTextVerified(
    folder: FolderRef,
    name: string,
    mime: 'application/octet-stream' | 'text/csv',
    text: string,
    verify: (readBack: string) => Promise<boolean>,
  ): Promise<Result<FileRef>>;
  /** Refuses a file over `maxBytes` (PL7-12). */
  readText(file: FileRef, maxBytes: number): Promise<Result<string>>;
  remove(file: FileRef): Promise<Result<void>>;
}
