import type { BackupDetails } from '../../application/recoveryService';
import type { IsoDate } from '../../domain/time';
import { formatDate, formatTime } from '../format/dates';
import { PanelBox } from './ExplanationSheet';

/**
 * What a chosen backup file holds, shown before it replaces anything (Phase 7 brief §5.2, NC7-14 to NC7-16; S-27):
 * when it was made, how many transactions, and its data format.
 */
export function BackupDetailsPanel({ details, today }: { details: BackupDetails; today: IsoDate }) {
  // The first 16 characters of a timestamp are the local date and time it was made at.
  const made = `${formatDate(details.createdAt.slice(0, 10), today, { relative: false })}, ${formatTime(details.createdAt.slice(11, 16))}`;
  return (
    <PanelBox
      lines={[
        { id: 'made', label: 'Made on', value: made },
        { id: 'transactions', label: 'Transactions', value: String(details.transactions) },
        { id: 'format', label: 'Data format', value: String(details.schemaVersion) },
      ]}
    />
  );
}
