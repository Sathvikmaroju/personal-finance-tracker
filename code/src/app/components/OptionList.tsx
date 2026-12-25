import { View } from 'react-native';
import { Icon } from './Icon';
import { Row, RowGroup } from './RowGroup';
import { useTheme } from '../theme/ThemeProvider';

export type Option = { key: string; label: string; sub?: string; iconName?: string };

type Props = {
  options: readonly Option[];
  onSelect: (key: string) => void;
  /**
   * Set for a single-choice list: the list is a `radiogroup`, each row a `radio`, and the chosen row shows a check
   * and a heavier title (selection is never colour alone, doc 13 §7). Leave unset for a list of actions.
   */
  selectedKey?: string;
  /** The accessible name of a `radiogroup`. */
  label?: string;
};

/** The option list inside a sheet (prototype 721-743): rows of 52 dp on a bordered `bg` block. */
export function OptionList({ options, onSelect, selectedKey, label }: Props) {
  const { colors } = useTheme();
  const choice = selectedKey !== undefined;
  return (
    <View accessibilityRole={choice ? 'radiogroup' : undefined} accessibilityLabel={choice ? label : undefined}>
      <RowGroup tone="bg">
        {options.map((option) => {
          const selected = option.key === selectedKey;
          return (
            <Row
              key={option.key}
              title={option.label}
              sub={option.sub}
              iconName={option.iconName}
              role={choice ? 'radio' : 'button'}
              checked={choice ? selected : undefined}
              titleWeight={selected ? '600' : '500'}
              minHeight={52}
              onPress={() => onSelect(option.key)}
              trailing={selected ? <Icon name="check" size={20} color={colors.acc600} strokeWidth={2} /> : undefined}
            />
          );
        })}
      </RowGroup>
    </View>
  );
}
