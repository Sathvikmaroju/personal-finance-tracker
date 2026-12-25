import type { RefObject } from 'react';
import { Text, type HostInstance } from 'react-native';
import { BottomSheet } from '../../components/BottomSheet';
import { OptionList } from '../../components/OptionList';
import { useTheme } from '../../theme/ThemeProvider';

/** Prototype 2762: the three labels offered. */
const PRESETS = ['Mutual fund', 'Savings elsewhere', 'Something else'] as const;
/** Prototype 2763. Its last sentence, about lending, is dropped: loans are deferred (D-03c, EX-07). */
const BODY = 'Money sent somewhere untracked is recorded at what you put in. It is never valued and never counted as spending.';

type Props = {
  visible: boolean;
  /** What the entry holds now; empty when none. The matching row is marked. */
  label: string;
  onChange: (label: string) => void;
  onClose: () => void;
  /** The "What for" row that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * S-03 `outlabel` (prototype 2761): an optional note on money sent to "Somewhere else (not tracked)". Choosing a row
 * sets the label and closes the sheet, back to the entry.
 */
export function OutsideLabelSheet({ visible, label, onChange, onClose, returnFocusTo }: Props) {
  const { colors, type } = useTheme();
  return (
    <BottomSheet visible={visible} title="What is it for?" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{BODY}</Text>
      <OptionList
        options={PRESETS.map((preset) => ({ key: preset, label: preset }))}
        selectedKey={label}
        label="What is it for"
        onSelect={(preset) => {
          onChange(preset);
          onClose();
        }}
      />
    </BottomSheet>
  );
}
