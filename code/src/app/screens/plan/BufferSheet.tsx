import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { storageError } from '../../../domain/errors';
import { isZero, paise, type Money } from '../../../domain/money';
import { BUFFER_PRESETS_PAISE } from '../../../domain/planning';
import { BottomSheet } from '../../components/BottomSheet';
import { InlineAlert } from '../../components/InlineAlert';
import { OptionList } from '../../components/OptionList';
import { formatMoneyRow } from '../../format/money';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';

type Props = {
  visible: boolean;
  /** The stored buffer, marked in the list. */
  current: Money;
  onClose: () => void;
  /** Runs after the new buffer is stored; the owner closes the sheet; the write tick reads again. */
  onSaved: () => void;
};

const PRESETS: readonly Money[] = BUFFER_PRESETS_PAISE.map((amount) => paise(amount));

/** The "Buffer kept back" sheet (prototype 2525-2527, brief phase-5 §5.4): a tap saves. There is no toast. */
export function BufferSheet({ visible, current, onClose, onSaved }: Props) {
  const { preferences } = useServices();
  const { colors, type } = useTheme();
  const [message, setMessage] = useState<string | null>(null);
  const saving = useRef(false);
  // A closed sheet opens again with no old error.
  if (!visible && message !== null) setMessage(null);

  const pick = async (amount: Money) => {
    if (saving.current) return;
    saving.current = true;
    setMessage(null);
    try {
      const saved = await preferences.setBuffer(amount);
      if (saved.ok) onSaved();
      else setMessage(saved.error.message);
    } catch {
      setMessage(storageError('write_failed').message);
    } finally {
      saving.current = false;
    }
  };

  return (
    <BottomSheet visible={visible} title="Buffer kept back" onRequestClose={onClose}>
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
        Held out of “left to spend” so a surprise does not put you at zero.
      </Text>
      {message !== null ? <InlineAlert>{message}</InlineAlert> : null}
      <OptionList
        label="Buffer kept back"
        selectedKey={String(current)}
        options={PRESETS.map((amount) =>
          isZero(amount)
            ? { key: String(amount), label: 'No buffer', sub: 'Show the full amount available' }
            : { key: String(amount), label: formatMoneyRow(amount, 'none') },
        )}
        onSelect={(key) => void pick(PRESETS.find((amount) => String(amount) === key)!)}
      />
    </BottomSheet>
  );
}
