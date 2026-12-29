import { useEffect, useRef, useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import { RESET_CONFIRM_WORD, type RecoveryService } from '../../../application/recoveryService';
import { storageError, type DomainError } from '../../../domain/errors';
import { err, type Result } from '../../../domain/result';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { Progress } from '../../components/Progress';
import { TextField } from '../../components/TextField';
import { useTheme } from '../../theme/ThemeProvider';

const BODY = 'All data in this app is removed, including the copy of the damaged data. There is no cloud copy and no undo.';
/** It quotes `RESET_CONFIRM_WORD`. */
const FIELD = 'Type "start again" to confirm';

type Props = {
  visible: boolean;
  onClose: () => void;
  recovery: RecoveryService;
  /** Starts the app again, on the new, empty database. */
  onReload: () => void;
  /** The button that opened the sheet: focus goes back to it. */
  returnFocusTo?: RefObject<HostInstance | null>;
};

const noop = () => {};

/**
 * "Start again" (Phase 7 brief §5.6; PL7-16 (3)): it removes every copy of the data, so only its button, pressed with
 * the words typed, runs it. The keyboard's submit key does not. Closing the sheet forgets what was typed.
 */
export function StartAgainSheet({ visible, onClose, recovery, onReload, returnFocusTo }: Props) {
  const { colors, type, space } = useTheme();
  const [typed, setTyped] = useState('');
  const [erasing, setErasing] = useState(false);
  const [refusal, setRefusal] = useState<DomainError | null>(null);
  /** A second press must not start a second reset. */
  const pending = useRef(false);

  useEffect(() => {
    if (visible) return;
    setTyped('');
    setRefusal(null);
  }, [visible]);

  /** The rule the service applies. */
  const matches = typed.trim().toLowerCase() === RESET_CONFIRM_WORD;

  const startAgain = async () => {
    if (pending.current || !matches) return;
    pending.current = true;
    setErasing(true);
    setRefusal(null);
    let result: Result<void>;
    try {
      result = await recovery.reset(typed);
    } catch {
      // Plain words, never the cause (doc 20 §3).
      result = err(storageError('reset_failed'));
    }
    if (result.ok) {
      // `pending` stays set: the app starts again.
      onReload();
      return;
    }
    setRefusal(result.error);
    setErasing(false);
    pending.current = false;
  };

  return (
    <BottomSheet
      visible={visible}
      title="Start again?"
      onRequestClose={erasing ? noop : onClose}
      returnFocusTo={returnFocusTo}
      footer={
        <View style={{ gap: space[8] }}>
          <Button
            label="Erase and start again"
            accessibilityLabel={matches ? undefined : 'Erase and start again, unavailable until you type the words'}
            variant="destructive"
            disabled={!matches || erasing}
            onPress={() => void startAgain()}
          />
          <Button label="Keep it" variant="secondary" disabled={erasing} onPress={onClose} />
        </View>
      }
    >
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{BODY}</Text>
      <View style={{ gap: space[8] }}>
        {/* The field below carries the same words as its accessible name. */}
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ color: colors.n900, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}
        >
          {FIELD}
        </Text>
        <TextField label={FIELD} value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} editable={!erasing} />
      </View>
      <Progress line={erasing ? 'Starting again…' : null} />
      {refusal !== null ? <InlineAlert>{refusal.message}</InlineAlert> : null}
    </BottomSheet>
  );
}
