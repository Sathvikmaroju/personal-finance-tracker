import { useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { OptionList } from '../../components/OptionList';
import { TextField } from '../../components/TextField';
import { useTheme } from '../../theme/ThemeProvider';
import { OUTSIDE_LABEL_MAX } from '../../viewmodels/addSheetModel';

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

const isPreset = (label: string) => (PRESETS as readonly string[]).includes(label);

/**
 * S-03 `outlabel` (prototype 2761): an optional note on money moved to or from "Somewhere else (not tracked)". A preset
 * row, or the typed label and "Use this label" (BD-56), sets the label and closes the sheet, back to the entry.
 */
export function OutsideLabelSheet({ visible, label, onChange, onClose, returnFocusTo }: Props) {
  const { colors, type, space } = useTheme();
  const [typed, setTyped] = useState('');
  const [wasVisible, setWasVisible] = useState(false);
  // Each opening starts from the entry: a typed label fills the field, a preset is only marked in the list.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setTyped(isPreset(label) ? '' : label);
  }
  const blank = typed.trim() === '';
  const choose = (next: string) => {
    onChange(next);
    onClose();
  };
  return (
    <BottomSheet visible={visible} title="What is it for?" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{BODY}</Text>
      <OptionList
        options={PRESETS.map((preset) => ({ key: preset, label: preset }))}
        selectedKey={label}
        label="What is it for"
        onSelect={choose}
      />
      <View style={{ gap: space[8] }}>
        <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>Your own label</Text>
        <TextField
          label="Your own label"
          placeholder="Or type one, e.g. Gold scheme"
          value={typed}
          onChangeText={setTyped}
          maxLength={OUTSIDE_LABEL_MAX}
          returnKeyType="done"
          onSubmitEditing={() => {
            if (!blank) choose(typed);
          }}
        />
      </View>
      <Button label="Use this label" disabled={blank} onPress={() => choose(typed)} />
    </BottomSheet>
  );
}
