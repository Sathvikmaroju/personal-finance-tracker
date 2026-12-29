/** What the Your data screen derives from stored data (Phase 7 Task 20a; brief §5.1). */
import type { IsoDate, IsoTimestamp } from '../../domain/time';
import { formatDate } from '../format/dates';

/**
 * The second line of "Export a backup file" and what a screen reader says for the row (NC7-1, NC7-2). The date is the
 * first 10 characters of the stored time: the local date the backup was made on. It is never "Today".
 */
export function backupRow(lastBackupAt: IsoTimestamp | null, today: IsoDate): { sub: string; spoken: string } {
  const last = lastBackupAt === null ? 'never' : formatDate(lastBackupAt.slice(0, 10), today, { relative: false });
  return {
    sub: `Last one: ${last} · everything, restorable into this app`,
    spoken: `Export a backup file. Last one: ${last}. Everything, restorable into this app.`,
  };
}
