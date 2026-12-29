/**
 * "Erase everything" (Phase 7 Task 18a; BD-05, FX-10, PL7-14, D-C4, D-C9). The typed word is checked first, then
 * the Writer erases in one transaction and takes the erased rows out of the file (ND7-12). Only after that commit are
 * the older copies removed: each holds data from before the erase. A copy that cannot be removed does not stop the
 * others and is reported as `erase_copy_remains`: the data stays erased, and erasing again tries the copies again.
 */
import { safetyCopyName } from '../data/migrations/runner';
import { DAMAGED_NAME, STAGING_NAME } from '../data/portability/snapshot';
import { SCHEMA_VERSION } from '../data/schema/v1';
import type { DatabaseFiles } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { constraintViolation, storageError } from '../domain/errors';
import { err, ok, type Result } from '../domain/result';
import type { UndoService } from './undoService';

/** BD-05: compared after trim and lower-case. */
export const ERASE_CONFIRM_WORD = 'erase everything';
/** OQ7-5: doc 11 S-27 says "and nothing else", so payees stay until the owner says otherwise. */
export const ERASE_REMOVES_PAYEES = false;

export interface EraseService {
  /** Refuses with `confirm_mismatch`, and changes nothing, unless `typed` is the confirm word. */
  erase(typed: string): Promise<Result<void>>;
}

/** `removeSidecars` is absent on web, which has no file mover. */
export type EraseFiles = Pick<DatabaseFiles, 'remove' | 'removeSidecars'>;

export function createEraseService(deps: {
  writer: Pick<Writer, 'eraseUserData'>;
  undo: Pick<UndoService, 'clear'>;
  files: EraseFiles;
  /** Tests only: production code takes the two defaults. */
  removePayees?: boolean;
  schemaVersion?: number;
}): EraseService {
  const { writer, undo, files, removePayees = ERASE_REMOVES_PAYEES, schemaVersion = SCHEMA_VERSION } = deps;

  /** D-C4. `expo-sqlite` cannot list files, so the names are probed; a missing one is done. */
  async function removeOlderCopies(): Promise<Result<void>> {
    const safetyCopies = Array.from({ length: schemaVersion - 1 }, (_, i) => safetyCopyName(i + 2));
    let complete = true;
    /** A refusal and a throw both leave a copy behind; neither stops the other removals. */
    const attempt = async (removal: () => Promise<Result<void>>) => {
      try {
        if (!(await removal()).ok) complete = false;
      } catch {
        complete = false;
      }
    };
    for (const name of [DAMAGED_NAME, STAGING_NAME, ...safetyCopies]) {
      await attempt(async () => ok(await files.remove(name)));
    }
    // D-C9: a lone aside sidecar holds damaged data, and `remove` of a missing main file leaves it on the device.
    if (files.removeSidecars) await attempt(() => files.removeSidecars!(DAMAGED_NAME));
    return complete ? ok(undefined) : err(storageError('erase_copy_remains'));
  }

  return {
    async erase(typed) {
      if (typed.trim().toLowerCase() !== ERASE_CONFIRM_WORD) return err(constraintViolation('confirm_mismatch'));
      const erased = await writer.eraseUserData({ removePayees });
      if (!erased.ok) return err(erased.error);
      undo.clear();
      return removeOlderCopies();
    },
  };
}
