/**
 * The device file primitives behind `DatabaseFiles.moveAside` and `removeSidecars` (Phase 7 Tasks 9b and 18b, D-C6):
 * `expo-sqlite` has no byte-level file operation. This is the only file under `data/` that may use
 * `expo-file-system` (B-FILES).
 *
 * NOT WIRED (gate P7): the package is not a dependency yet, so `File` is passed in and
 * `createExpoDatabaseFiles` supplies no mover.
 */
import type { DatabaseFileMover } from './sqlDatabase';

/** The part of `expo-file-system` 58's `File` this uses. */
export interface DeviceFile {
  readonly uri: string;
  /** True only for a file the app may read. */
  readonly exists: boolean;
  /** 0 for a missing file, so read `exists` first. */
  readonly size: number;
  /** Renames within one folder. Rejects a taken destination unless `overwrite`. */
  move(destination: DeviceFile, options?: { overwrite?: boolean }): Promise<void>;
  /** Throws when it cannot delete, so read `exists` first. */
  delete(): void;
}

/** `directory` is the plain path `defaultDatabaseDirectory` of `expo-sqlite`; `File` takes a URI. */
export function createExpoFileMover(File: new (uri: string) => DeviceFile, directory: string): DatabaseFileMover {
  // `encodeURI` turns a literal "%" into "%25" (Expo Go's folder has some), but leaves "#" and "?".
  const folder = encodeURI(directory.replace(/\/+$/, '')).replace(/#/g, '%23').replace(/\?/g, '%3F');
  // A new object each time: `move` re-points the one it is called on.
  const file = (name: string) => new File(`file://${folder}/${name}`);
  return {
    async size(name) {
      const at = file(name);
      return at.exists ? at.size : null;
    },
    move: (from, to) => file(from).move(file(to), { overwrite: false }),
    async remove(name) {
      const at = file(name);
      if (at.exists) at.delete();
    },
  };
}
