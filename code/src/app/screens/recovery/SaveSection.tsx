import { useEffect, useRef, useState } from 'react';
import { BackHandler, Text } from 'react-native';
import { SHEET_NAMES } from '../../../application/csvService';
import type { RecoveryService, SalvageResult } from '../../../application/recoveryService';
import { storageError, type DomainError } from '../../../domain/errors';
import type { CsvSheet } from '../../../domain/portability/types';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { Progress } from '../../components/Progress';
import { Section } from '../../components/ScreenParts';
import { useTheme } from '../../theme/ThemeProvider';

type Props = {
  recovery: RecoveryService;
  /** True while the files are written: the rest of the screen waits then (ND7-1). */
  onSavingChange: (saving: boolean) => void;
};

/**
 * "Save what can be read" (Phase 7 brief §5.6; doc 14 §9): CSV files of the records to a folder the person picks, then
 * what was saved and what could not be read. It writes nothing into the database.
 */
export function SaveSection({ recovery, onSavingChange }: Props) {
  const { colors, type } = useTheme();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SalvageResult | null>(null);
  const [refusal, setRefusal] = useState<DomainError | null>(null);
  /** A second press must not open a second picker or start a second save. */
  const pending = useRef(false);

  // While the files are written, Android back does nothing (ND7-1).
  useEffect(() => {
    if (!saving) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => back.remove();
  }, [saving]);

  const busy = (next: boolean) => {
    setSaving(next);
    onSavingChange(next);
  };

  const save = async () => {
    if (pending.current) return;
    pending.current = true;
    try {
      const folder = await recovery.pickFolder();
      if (!folder.ok) {
        setSaved(null);
        setRefusal(folder.error);
        return;
      }
      // A cancelled picker leaves the screen as it was (ND7-2).
      if (folder.value === null) return;
      setSaved(null);
      setRefusal(null);
      busy(true);
      const result = await recovery.salvageCsv(folder.value);
      if (result.ok) setSaved(result.value);
      else setRefusal(result.error);
    } catch {
      // Plain words, never the cause (doc 20 §3).
      setRefusal(storageError('file_write_failed'));
    } finally {
      busy(false);
      pending.current = false;
    }
  };

  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const result = { color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const files = saved?.files.length ?? 0;

  return (
    <Section title="Save what can be read">
      <Text style={body}>Writes CSV files of your records to a folder you choose. Your data is not changed.</Text>
      <Text style={caption}>Choose or create a folder. Android may not allow some folders.</Text>
      <Button
        label="Choose a folder"
        accessibilityLabel="Choose a folder, save what can be read"
        disabled={saving}
        onPress={() => void save()}
      />
      <Progress line={saving ? 'Saving what can be read…' : null}>
        {saved !== null ? (
          <>
            {files > 0 ? (
              <Text style={result}>
                {files === 1 ? 'Saved 1 CSV file. Keep it somewhere private.' : `Saved ${files} CSV files. Keep them somewhere private.`}
              </Text>
            ) : null}
            {saved.unreadTables.length > 0 ? (
              <Text style={result}>
                {`Could not read: ${saved.unreadTables.map((table) => SHEET_NAMES[table as CsvSheet]).join(', ')}.`}
              </Text>
            ) : null}
            {saved.skippedRows > 0 ? (
              <Text style={result}>{`Rows left out because they could not be read: ${saved.skippedRows}`}</Text>
            ) : null}
            {files > 0 ? (
              <Text style={caption}>Spending limits, balance checks, bill history and settings are not in these files.</Text>
            ) : null}
          </>
        ) : null}
      </Progress>
      {refusal !== null ? <InlineAlert>{refusal.message}</InlineAlert> : null}
    </Section>
  );
}
