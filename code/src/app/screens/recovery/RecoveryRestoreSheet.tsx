import { useEffect, useRef, useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import type { FileRef } from '../../../application/files/filePort';
import type { BackupDetails, RecoveryService } from '../../../application/recoveryService';
import { storageError, type DomainError } from '../../../domain/errors';
import type { Clock, IsoDate } from '../../../domain/time';
import { BackupDetailsPanel } from '../../components/BackupDetailsPanel';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { Progress } from '../../components/Progress';
import { toastAfterReload } from '../../components/ToastHost';
import { useTheme } from '../../theme/ThemeProvider';
import { useArmed } from '../../useArmed';

/** Brief NC7-81: prototype 2724 without its advice to export first, which recovery cannot do. */
const BODY =
  'The data on this device is replaced by the contents of the backup file. There is no merge and no undo. The app first tries to keep a copy of the damaged data.';

/**
 * The refusals that no other file can change, with their own lines (plan Task 18b, D-C8).
 * Owner approved 2026-12-29 (BD-80).
 */
const CANNOT_RESTORE: Readonly<Record<string, string>> = {
  move_target_exists:
    'A saved copy of earlier damaged data is already on this phone, so the app cannot put this one aside. Start again to clear it.',
  move_partial:
    'The app could not finish putting the damaged data aside. Nothing was restored. Close the app and open it again before you choose Start again.',
  recovery_restore_unavailable: 'This version of the app cannot restore here. You can save what can be read, or start again.',
};

/** The move faults of the database layer: they are about the files on the device, not the file chosen. */
const MOVE_FAULTS: ReadonlySet<string> = new Set(['move_failed', 'move_size_mismatch', 'move_database_open']);

type Props = {
  visible: boolean;
  onClose: () => void;
  recovery: RecoveryService;
  /** Gives "today" for the date of the file: there is no services tree to take a clock from. */
  clock: Clock;
  /** Starts the app again, on the restored data. */
  onReload: () => void;
  /** The button that opened the sheet: focus goes back to it. */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/** `today` is read with the details, so the render reads no clock. */
type Chosen = { file: FileRef; details: BackupDetails; today: IsoDate };
type Work = 'idle' | 'checking' | 'restoring';

const noop = () => {};

/**
 * The restore sheet of recovery (Phase 7 brief §5.2 and §5.6, ND7-4; P1-37, S-27): the warning, then the file, then
 * its date, transaction count and data format, and only then "Replace and restore". It needs no services tree.
 */
export function RecoveryRestoreSheet({ visible, onClose, recovery, clock, onReload, returnFocusTo }: Props) {
  const { colors, type, space } = useTheme();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [work, setWork] = useState<Work>('idle');
  const [refusal, setRefusal] = useState<DomainError | null>(null);
  /** Goes up when the sheet closes: a late answer belongs to an opening that is gone. */
  const opening = useRef(0);
  /** A second press must not open a second picker or start a second restore. */
  const pending = useRef(false);
  const armed = useArmed(chosen);

  useEffect(() => {
    if (visible) return;
    opening.current += 1;
    pending.current = false;
    setChosen(null);
    setWork('idle');
    setRefusal(null);
  }, [visible]);

  /** Picks a file and reads its details. A cancelled picker leaves the sheet as it was (ND7-2). */
  const choose = async () => {
    if (pending.current) return;
    pending.current = true;
    const mine = opening.current;
    const stillOpen = () => mine === opening.current;
    try {
      const picked = await recovery.pickBackup();
      if (!stillOpen()) return;
      if (!picked.ok) {
        setRefusal(picked.error);
        return;
      }
      if (picked.value === null) return;
      setChosen(null);
      setRefusal(null);
      setWork('checking');
      const inspected = await recovery.inspect(picked.value);
      if (!stillOpen()) return;
      if (inspected.ok) setChosen({ file: picked.value, details: inspected.value, today: clock.today() });
      else setRefusal(inspected.error);
    } catch {
      // Plain words, never the cause (doc 20 §3).
      if (stillOpen()) setRefusal(storageError('file_read_failed'));
    } finally {
      if (stillOpen()) {
        pending.current = false;
        setWork('idle');
      }
    }
  };

  const restore = async ({ file, details }: Chosen) => {
    if (pending.current) return;
    pending.current = true;
    setWork('restoring');
    let failure: DomainError;
    try {
      const result = await recovery.restoreFromBackup(file, { checksum: details.checksum });
      if (result.ok) {
        // `pending` stays set: the app starts again on the restored data. When the service could not check that data,
        // nothing is claimed: the startup checks decide what the person sees.
        if (result.value !== 'unchecked') toastAfterReload('Backup restored');
        onReload();
        return;
      }
      failure = result.error;
    } catch {
      failure = storageError('recovery_copy_failed');
    }
    setRefusal(failure);
    setWork('idle');
    pending.current = false;
  };

  const restoring = work === 'restoring';
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const cannot = refusal === null ? undefined : CANNOT_RESTORE[refusal.rule];

  let primary = null;
  if (refusal === null && chosen !== null) {
    primary = <Button label="Replace and restore" variant="destructive" disabled={!armed || restoring} onPress={() => void restore(chosen)} />;
  } else if (refusal === null) {
    primary = <Button label="Choose a file" disabled={work === 'checking'} onPress={() => void choose()} />;
  } else if (cannot === undefined && !MOVE_FAULTS.has(refusal.rule)) {
    primary = <Button label="Choose a different file" onPress={() => void choose()} />;
  }

  return (
    <BottomSheet
      visible={visible}
      title="Restore from a backup?"
      onRequestClose={restoring ? noop : onClose}
      returnFocusTo={returnFocusTo}
      footer={
        <View style={{ gap: space[8] }}>
          {primary}
          <Button label="Keep it" variant="secondary" disabled={restoring} onPress={onClose} />
        </View>
      }
    >
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{BODY}</Text>
      {chosen !== null ? <BackupDetailsPanel details={chosen.details} today={chosen.today} /> : null}
      <Progress line={work === 'checking' ? 'Checking the file…' : restoring ? 'Restoring…' : null} />
      {refusal !== null ? (
        <View style={{ gap: space[8] }}>
          <InlineAlert>{cannot ?? refusal.message}</InlineAlert>
          {refusal.rule === 'backup_newer' ? <Text style={caption}>Update the app, then try again. Your data was not changed.</Text> : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}
