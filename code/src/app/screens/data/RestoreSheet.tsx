import { useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type HostInstance } from 'react-native';
import type { FileRef } from '../../../application/files/filePort';
import type { BackupDetails } from '../../../application/recoveryService';
import { storageError, type DomainError } from '../../../domain/errors';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { PanelBox } from '../../components/ExplanationSheet';
import { InlineAlert } from '../../components/InlineAlert';
import { toastAfterReload } from '../../components/ToastHost';
import { formatDate, formatTime } from '../../format/dates';
import { useReload, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useArmed } from '../../useArmed';

/** Prototype 2724. */
const BODY =
  'Everything currently on this device is replaced by the contents of the backup file. There is no merge and no undo. Export a backup of what is here first if you are unsure.';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The row that opened the sheet: focus goes back to it. */
  returnFocusTo?: RefObject<HostInstance | null>;
};

type Chosen = { file: FileRef; details: BackupDetails };
type Work = 'idle' | 'checking' | 'restoring';

const noop = () => {};

/**
 * The restore sheet (Phase 7 brief §5.2, ND7-4; F-22, P1-37, S-27): the warning, then the file, then its date,
 * transaction count and data format, and only then "Replace and restore". A refusal keeps the sheet where it was,
 * with its reason and "Choose a different file". After a restore the app starts again, on Home.
 */
export function RestoreSheet({ visible, onClose, returnFocusTo }: Props) {
  const { portability, recovery, clock } = useServices();
  const reload = useReload();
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
      const picked = await recovery!.pickBackup();
      if (!stillOpen()) return;
      if (!picked.ok) {
        setRefusal(picked.error);
        return;
      }
      if (picked.value === null) return;
      setChosen(null);
      setRefusal(null);
      setWork('checking');
      const inspected = await portability!.backup.inspect(picked.value);
      if (!stillOpen()) return;
      if (inspected.ok) setChosen({ file: picked.value, details: inspected.value });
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
      const result = await portability!.backup.restore(file, { checksum: details.checksum });
      if (result.ok) {
        // `pending` stays set: the app starts again on the restored data.
        toastAfterReload('Backup restored');
        reload();
        return;
      }
      failure = result.error;
    } catch {
      failure = storageError('write_failed');
    }
    setRefusal(failure);
    setWork('idle');
    pending.current = false;
  };

  const restoring = work === 'restoring';
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const progress = work === 'checking' ? 'Checking the file…' : restoring ? 'Restoring…' : null;

  return (
    <BottomSheet
      visible={visible}
      title="Restore from a backup?"
      onRequestClose={restoring ? noop : onClose}
      returnFocusTo={returnFocusTo}
      footer={
        <View style={{ gap: space[8] }}>
          {refusal !== null ? (
            <Button label="Choose a different file" onPress={() => void choose()} />
          ) : chosen !== null ? (
            <Button label="Replace and restore" variant="destructive" disabled={!armed || restoring} onPress={() => void restore(chosen)} />
          ) : (
            <Button label="Choose a file" disabled={work === 'checking'} onPress={() => void choose()} />
          )}
          <Button label="Keep it" variant="secondary" disabled={restoring} onPress={onClose} />
        </View>
      }
    >
      <Text style={body}>{BODY}</Text>
      {chosen !== null ? (
        <PanelBox
          lines={[
            {
              id: 'made',
              label: 'Made on',
              // The first 16 characters of a timestamp are the local date and time it was made at.
              value: `${formatDate(chosen.details.createdAt.slice(0, 10), clock.today(), { relative: false })}, ${formatTime(chosen.details.createdAt.slice(11, 16))}`,
            },
            { id: 'transactions', label: 'Transactions', value: String(chosen.details.transactions) },
            { id: 'format', label: 'Data format', value: String(chosen.details.schemaVersion) },
          ]}
        />
      ) : null}
      {/* Always mounted, so a screen reader announces the line when it appears. */}
      <View accessibilityLiveRegion="polite">
        {progress !== null ? (
          <View style={[styles.progress, { gap: space[12] }]}>
            <ActivityIndicator color={colors.acc600} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={body}>{progress}</Text>
          </View>
        ) : null}
      </View>
      {refusal !== null ? (
        <View style={{ gap: space[8] }}>
          <InlineAlert>{refusal.message}</InlineAlert>
          {refusal.rule === 'backup_newer' ? <Text style={caption}>Update the app, then try again. Your data was not changed.</Text> : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', alignItems: 'center' },
});
