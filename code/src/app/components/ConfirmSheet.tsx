import { Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { InlineAlert } from './InlineAlert';

const noop = () => {};

type Props = {
  visible: boolean;
  title: string;
  /** What will happen. Lines are separated by "\n". */
  body: string;
  /** The destructive button names its consequence ("Delete both", "Delete all 3"). */
  confirmLabel: string;
  onConfirm: () => void;
  /** "Keep it", the close button, a backdrop tap and Android back all call this. */
  onClose: () => void;
  /** A refusal or a failed write, shown inline above the buttons; the sheet stays open. */
  message?: string;
  /** True while the write runs: both buttons are disabled and a close request is ignored. */
  busy?: boolean;
};

/**
 * C-20, C-25: the confirmation sheet (prototype 919-924). The body says what changes, the `crit` button does it,
 * and the bordered "Keep it" button leaves everything as it was. Opening it clears an Undo toast (FX-03, `BottomSheet`).
 */
export function ConfirmSheet({ visible, title, body, confirmLabel, onConfirm, onClose, message, busy = false }: Props) {
  const { colors, type, space } = useTheme();
  return (
    <BottomSheet
      visible={visible}
      title={title}
      onRequestClose={busy ? noop : onClose}
      footer={
        <View style={{ gap: space[8] }}>
          <Button label={confirmLabel} variant="destructive" disabled={busy} onPress={onConfirm} />
          <Button label="Keep it" variant="secondary" disabled={busy} onPress={onClose} />
        </View>
      }
    >
      <View style={{ gap: space[12] }}>
        <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{body}</Text>
        {message !== undefined ? <InlineAlert>{message}</InlineAlert> : null}
      </View>
    </BottomSheet>
  );
}
