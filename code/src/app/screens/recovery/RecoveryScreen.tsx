import { useEffect, useRef, useState } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RecoveryService } from '../../../application/recoveryService';
import { storageError } from '../../../domain/errors';
import type { Clock } from '../../../domain/time';
import { Button } from '../../components/Button';
import { ScreenBody, Section } from '../../components/ScreenParts';
import { useTheme } from '../../theme/ThemeProvider';
import { RecoveryRestoreSheet } from './RecoveryRestoreSheet';
import { SaveSection } from './SaveSection';
import { StartAgainSheet } from './StartAgainSheet';

const DAMAGED_FILE = 'The data file is damaged and cannot be read properly.';
const DISAGREE = 'Some saved records do not agree with each other.';
const UPDATE_UNFINISHED = 'An update to your data did not finish.';
/** The startup checks that are about records, not about reading the file. */
const RECORD_CHECK = /^(preflight:)?(foreign_key_check|balance_check_link|app_meta_row_missing|INV-\d+)/;

/** One plain line for why the app did not open (brief NC7-66 to NC7-68, NC7-141). No check code reaches the screen. */
function reasonFor(checks: readonly string[]): string {
  if (checks.includes('database_copy_unverified')) return storageError('database_copy_unverified').message;
  if (checks.some((check) => check.startsWith('migration_failed_v'))) return UPDATE_UNFINISHED;
  const structure = checks.some((check) => check.includes('integrity_check'));
  return !structure && checks.some((check) => RECORD_CHECK.test(check)) ? DISAGREE : DAMAGED_FILE;
}

type Props = {
  /** The only service this screen has: there is no services tree over a damaged database. */
  recovery: RecoveryService;
  /** Why the app did not open (`StartupOutcome.checks`). */
  checks: readonly string[];
  /** The app's clock. */
  clock: Clock;
  /** Starts the app again. */
  onReload: () => void;
};

/**
 * The recovery screen (Phase 7 brief §5.6, ND7-8; PL7-16, D-C13; doc 14 §9): three actions in order, save what can be
 * read, restore from a backup, erase and start again. Nothing runs until the person chooses it.
 */
export function RecoveryScreen({ recovery, checks, clock, onReload }: Props) {
  const { colors, type, space } = useTheme();
  const insets = useSafeAreaInsets();
  /** Restore is offered only once the service says it can run. Nothing else waits for that answer. */
  const [canRestore, setCanRestore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sheet, setSheet] = useState<'restore' | 'start' | null>(null);
  const restoreButton = useRef<HostInstance>(null);
  const startButton = useRef<HostInstance>(null);
  const retried = useRef(false);

  useEffect(() => {
    let active = true;
    const answer = (can: boolean) => {
      if (active) setCanRestore(can);
    };
    void recovery.canRestore().then(answer, () => answer(false));
    return () => {
      active = false;
    };
  }, [recovery]);

  const retry = () => {
    if (retried.current) return;
    retried.current = true;
    onReload();
  };

  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const strong = { color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const close = () => setSheet(null);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <ScreenBody>
        <View style={{ gap: space[12] }}>
          <Text
            accessibilityRole="header"
            style={{ color: colors.n900, fontSize: type.title.size, lineHeight: type.title.lineHeight, fontWeight: '600' }}
          >
            {storageError('startup_check_failed').message}
          </Text>
          <Text style={body}>Nothing has been repaired or removed. Save what you can first. Start again only as a last resort.</Text>
          <Text style={strong}>{reasonFor(checks)}</Text>
          {checks.includes('database_copy_unverified') ? <Button label="Retry" variant="secondary" disabled={saving} onPress={retry} /> : null}
        </View>

        <SaveSection recovery={recovery} onSavingChange={setSaving} />

        {canRestore ? (
          <Section title="Restore from backup">
            <Text style={body}>
              Replaces the data on this device with a backup file. The app first tries to keep a copy of the damaged data.
            </Text>
            <Button
              label="Choose a file"
              accessibilityLabel="Choose a file, restore from backup"
              variant="secondary"
              disabled={saving}
              buttonRef={restoreButton}
              onPress={() => setSheet('restore')}
            />
          </Section>
        ) : null}
        <Section title="Erase and start again">
          <Text style={body}>Removes all data in this app, including the kept copy of the damaged data.</Text>
          <Button
            label="Erase and start again"
            variant="destructive"
            disabled={saving}
            buttonRef={startButton}
            onPress={() => setSheet('start')}
          />
        </Section>
      </ScreenBody>
      <RecoveryRestoreSheet
        visible={sheet === 'restore'}
        onClose={close}
        recovery={recovery}
        clock={clock}
        onReload={onReload}
        returnFocusTo={restoreButton}
      />
      <StartAgainSheet
        visible={sheet === 'start'}
        onClose={close}
        recovery={recovery}
        onReload={onReload}
        returnFocusTo={startButton}
      />
    </View>
  );
}
