import { useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { storageError, type DomainError } from '../../../domain/errors';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { useToast } from '../../components/ToastHost';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';

/** The copy of brief §5.1 (NC7-4, NC7-5). */
const DISCLOSURE = 'This file contains all your financial data in readable form. Keep it somewhere private.';
const FOLDER_HINT = 'Choose or create a folder. Android may not allow some folders.';

const noop = () => {};

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Runs once, after a verified write (PL7-6), with the name the system gave. It runs before `onClose`. */
  onSaved?: (name: string) => void;
  /** The row that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * "Export a backup file" (brief §5.1, ND7-3, F-21; doc 20 §5): what the file holds and the folder hint, then the
 * folder picker, then the verified write. A saved backup closes the sheet with a toast that names the file. A refusal
 * stays on the sheet. While the write runs, nothing on the sheet acts (ND7-1).
 */
export function BackupSheet({ visible, onClose, onSaved, returnFocusTo }: Props) {
  const { portability, recovery } = useServices();
  const toast = useToast();
  const { colors, type, space } = useTheme();
  const [busy, setBusy] = useState(false);
  /** True while the folder picker is open: the sheet must not close before the picker covers it (ND7-1). */
  const [choosing, setChoosing] = useState(false);
  const [refusal, setRefusal] = useState<DomainError | null>(null);
  /** True from the press to the end of the backup, the picker included: a second press does nothing. */
  const running = useRef(false);

  useEffect(() => {
    if (!visible) setRefusal(null);
  }, [visible]);

  async function run() {
    if (running.current) return;
    running.current = true;
    setChoosing(true);
    try {
      const folder = await recovery!.pickFolder();
      if (!folder.ok) return setRefusal(folder.error);
      // Cancelled: the sheet stays as it was (ND7-2).
      if (folder.value === null) return;
      setRefusal(null);
      setBusy(true);
      const saved = await portability!.backup.backup(folder.value);
      if (!saved.ok) return setRefusal(saved.error);
      const { name } = saved.value.file;
      // The file is written and verified. A fault in the listener must not report it as a failed write.
      try {
        onSaved?.(name);
      } catch {
        // Nothing to say: the backup the person asked for is saved.
      }
      toast.show(`Backup saved as ${name}`);
      onClose();
    } catch {
      // Plain words, never the cause (doc 20 §3).
      setRefusal(storageError('write_failed'));
    } finally {
      running.current = false;
      setChoosing(false);
      setBusy(false);
    }
  }

  const body = { color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;

  return (
    <BottomSheet
      visible={visible}
      title="Export a backup file"
      onRequestClose={choosing || busy ? noop : onClose}
      returnFocusTo={returnFocusTo}
      footer={<Button label="Choose a folder" disabled={busy} onPress={() => void run()} />}
    >
      <Text style={body}>{DISCLOSURE}</Text>
      <Text style={caption}>{FOLDER_HINT}</Text>
      {/* Always mounted, so a screen reader announces the line when it appears. */}
      <View accessibilityLiveRegion="polite">
        {busy ? (
          <View style={[styles.progress, { gap: space[12] }]}>
            <ActivityIndicator color={colors.acc600} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={body}>Saving the backup…</Text>
          </View>
        ) : null}
      </View>
      {refusal !== null ? <InlineAlert>{refusal.message}</InlineAlert> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', alignItems: 'center' },
});
