import { useEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { ERASE_CONFIRM_WORD } from '../../../application/eraseService';
import { storageError, type DomainError } from '../../../domain/errors';
import { err, type Result } from '../../../domain/result';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { TextField } from '../../components/TextField';
import { useReload, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';

/** Prototype 2523, then the added sentence of S-27 (NC7-62). */
const BODY =
  'Every transaction, account, bill and limit on this device is removed. There is no cloud copy. Export a backup first if you might want it back. There is no undo.';
const PROMPT_BODY = 'There is no cloud copy. After erasing, only a backup file can bring your records back.';
/** It quotes `ERASE_CONFIRM_WORD`. */
const FIELD = 'Type "erase everything" to confirm';

/** What the flow needs of the backup sheet (Task 20b's `BackupSheet`). */
export type EraseBackupProps = {
  visible: boolean;
  /** The backup sheet is done with, with or without a backup. */
  onClose: () => void;
  /** A backup file was written and verified: the name the system gave it. */
  onSaved: (name: string) => void;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  BackupSheet: ComponentType<EraseBackupProps>;
  /** `toastAfterReload` of `ToastHost` (Task 21): the toast the started-again app shows. */
  toastAfterReload: (message: string, options?: { untimed?: boolean }) => void;
  /** The row that opened the sheet: focus goes back to it. */
  returnFocusTo?: RefObject<HostInstance | null>;
};

type Step = { name: 'prompt' } | { name: 'backup' } | { name: 'confirm'; saved?: string };

const PROMPT: Step = { name: 'prompt' };

const noop = () => {};

/**
 * The erase flow (Phase 7 brief §5.5, ND7-7; BD-05, FX-10, P1-54, S-27): first the backup prompt, then the prototype's
 * sheet with the typed words. Only "Erase everything", pressed with the words typed, erases. After an erase the app
 * starts again, on Home.
 */
export function EraseSheet({ visible, onClose, BackupSheet, toastAfterReload, returnFocusTo }: Props) {
  const { portability } = useServices();
  const reload = useReload();
  const { colors, type, space } = useTheme();
  const [step, setStep] = useState<Step>(PROMPT);
  const [typed, setTyped] = useState('');
  const [erasing, setErasing] = useState(false);
  const [refusal, setRefusal] = useState<DomainError | null>(null);
  /** A second press must not start a second erase. */
  const pending = useRef(false);
  /** The backup line to say. It is filled after the confirm step is on screen, so its live region is there first. */
  const [savedLine, setSavedLine] = useState<string | null>(null);
  const savedName = step.name === 'confirm' ? step.saved : undefined;

  useEffect(() => {
    if (savedName === undefined) return setSavedLine(null);
    const timer = setTimeout(() => setSavedLine(`Backup saved as ${savedName}`), 0);
    return () => clearTimeout(timer);
  }, [savedName]);

  // Each opening starts at the prompt, with nothing typed.
  useEffect(() => {
    if (visible) return;
    setStep(PROMPT);
    setTyped('');
    setRefusal(null);
  }, [visible]);

  /** The rule the service applies (BD-05). */
  const matches = typed.trim().toLowerCase() === ERASE_CONFIRM_WORD;

  const erase = async () => {
    if (pending.current) return;
    pending.current = true;
    setErasing(true);
    setRefusal(null);
    let result: Result<void>;
    try {
      result = await portability!.erase.erase(typed);
    } catch {
      // Plain words, never the cause (doc 20 §3).
      result = err(storageError('write_failed'));
    }
    // `erase_copy_remains`: the records are erased and only an older copy is left. Start again and say that.
    if (result.ok || result.error.rule === 'erase_copy_remains') {
      // `pending` stays set: the app starts again on the erased data.
      // The notice asks the person to act, so it is not timed (D-C14).
      if (result.ok) toastAfterReload('Everything erased');
      else toastAfterReload(result.error.message, { untimed: true });
      reload();
      return;
    }
    setRefusal(result.error);
    setErasing(false);
    pending.current = false;
  };

  const confirming = step.name === 'confirm';
  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;

  return (
    <>
      <BottomSheet
        // One sheet at a time: the backup sheet takes this one's place.
        visible={visible && step.name !== 'backup'}
        title={confirming ? 'Erase everything?' : 'Back up first'}
        onRequestClose={erasing ? noop : onClose}
        // Not while the flow is open: the opener must not take focus when the backup sheet comes up.
        returnFocusTo={visible ? undefined : returnFocusTo}
        footer={
          <View style={{ gap: space[8] }}>
            {confirming ? (
              <Button label="Erase everything" variant="destructive" disabled={!matches || erasing} onPress={() => void erase()} />
            ) : (
              <>
                <Button label="Back up now" onPress={() => setStep({ name: 'backup' })} />
                <Button label="Continue without a backup" variant="secondary" onPress={() => setStep({ name: 'confirm' })} />
              </>
            )}
            <Button label="Keep it" variant="secondary" disabled={erasing} onPress={onClose} />
          </View>
        }
      >
        <View>
          {/* Mounted at both steps, so the backup line is announced when it is filled in. */}
          <View accessibilityLiveRegion="polite">
            {savedLine !== null ? <Text style={[body, { marginBottom: space[16] }]}>{savedLine}</Text> : null}
          </View>
          {step.name === 'confirm' ? (
            <View style={{ gap: space[16] }}>
              <Text style={body}>{BODY}</Text>
              <View style={{ gap: space[8] }}>
                {/* The field below carries the same words as its accessible name. */}
                <Text
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{ color: colors.n900, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}
                >
                  {FIELD}
                </Text>
                <TextField
                  label={FIELD}
                  value={typed}
                  onChangeText={setTyped}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!erasing}
                />
              </View>
            </View>
          ) : (
            <Text style={body}>{PROMPT_BODY}</Text>
          )}
        </View>
        {/* Always mounted, so a screen reader announces the line when it appears. */}
        <View accessibilityLiveRegion="polite">
          {erasing ? (
            <View style={[styles.progress, { gap: space[12] }]}>
              <ActivityIndicator color={colors.acc600} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <Text style={body}>Erasing…</Text>
            </View>
          ) : null}
        </View>
        {refusal !== null ? <InlineAlert>{refusal.message}</InlineAlert> : null}
      </BottomSheet>
      <BackupSheet
        visible={visible && step.name === 'backup'}
        // After `onSaved` the step is already the confirm, and stays it.
        onClose={() => setStep((s) => (s.name === 'backup' ? PROMPT : s))}
        onSaved={(name) => setStep((s) => (s.name === 'backup' ? { name: 'confirm', saved: name } : s))}
      />
    </>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', alignItems: 'center' },
});
