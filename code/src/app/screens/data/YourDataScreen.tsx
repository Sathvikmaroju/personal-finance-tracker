import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { HostInstance } from 'react-native';
import type { IsoTimestamp } from '../../../domain/time';
import { EmptyState } from '../../components/EmptyState';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { toastAfterReload } from '../../components/ToastHost';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { backupRow } from '../../viewmodels/yourDataModel';
import { BackupSheet } from './BackupSheet';
import { EraseSheet } from './EraseSheet';
import { ExportSheet } from './ExportSheet';
import { RestoreSheet } from './RestoreSheet';

type Props = NativeStackScreenProps<SettingsStackParamList, 'YourData'>;

type Sheet = 'backup' | 'export' | 'restore' | 'erase';

/**
 * Your data (brief §5.1, S-27; prototype `scr_data`): the rows that open backup, export, restore, import and erase.
 * No PDF row (BD-06). Hide all changes nothing here (D-05d). The one stored value is the time of the last backup: it
 * is read at mount and after each write, so a backup made from the erase prompt moves it too.
 */
export function YourDataScreen({ navigation }: Props) {
  const { preferences, clock } = useServices();
  const { colors } = useTheme();
  /** Null until the first read has worked. */
  const [stored, setStored] = useState<{ lastBackupAt: IsoTimestamp | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Sheet | null>(null);
  /** The row that opened each sheet: focus goes back to it (doc 25 §8). */
  const rows: Record<Sheet, RefObject<HostInstance | null>> = {
    backup: useRef(null),
    export: useRef(null),
    restore: useRef(null),
    erase: useRef(null),
  };

  const load = useCallback(async () => {
    try {
      const { lastBackupAt } = await preferences.get();
      setStored({ lastBackupAt });
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      setFailed(true);
    }
  }, [preferences]);

  useEffect(() => {
    void load();
  }, [load]);
  useReloadOnWrite(navigation, () => void load());

  // A later read that fails keeps the screen, and with it the sheet that is open.
  if (failed && stored === null) {
    return (
      <ScreenBody>
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </ScreenBody>
    );
  }
  if (stored === null) return <LoadingSkeleton bars={[['20%', 18], ['100%', 224], ['20%', 18], ['100%', 56]]} />;

  const backup = backupRow(stored.lastBackupAt, clock.today());
  const close = () => setOpen(null);

  return (
    <>
      <ScreenBody>
        <Section title="Backup">
          <RowGroup>
            <Row
              title="Export a backup file"
              sub={backup.sub}
              accessibilityLabel={backup.spoken}
              chevron
              rowRef={rows.backup}
              onPress={() => setOpen('backup')}
            />
            <Row
              title="Export a spreadsheet"
              sub="CSV of transactions in the current filter, or everything"
              chevron
              rowRef={rows.export}
              onPress={() => setOpen('export')}
            />
            <Row
              title="Restore from backup"
              sub="Replaces everything on this device"
              chevron
              rowRef={rows.restore}
              onPress={() => setOpen('restore')}
            />
            <Row
              title="Import a spreadsheet"
              sub="Adds rows, skips ones you already have"
              chevron
              onPress={() => navigation.navigate('ImportReview')}
            />
          </RowGroup>
        </Section>
        <Section title="Danger">
          <RowGroup>
            <Row
              title="Erase everything"
              titleColor={colors.crit}
              sub="Cannot be undone"
              rowRef={rows.erase}
              onPress={() => setOpen('erase')}
            />
          </RowGroup>
        </Section>
      </ScreenBody>
      <BackupSheet visible={open === 'backup'} onClose={close} returnFocusTo={rows.backup} />
      <ExportSheet visible={open === 'export'} onClose={close} returnFocusTo={rows.export} />
      <RestoreSheet visible={open === 'restore'} onClose={close} returnFocusTo={rows.restore} />
      <EraseSheet
        visible={open === 'erase'}
        onClose={close}
        returnFocusTo={rows.erase}
        BackupSheet={BackupSheet}
        toastAfterReload={toastAfterReload}
      />
    </>
  );
}
