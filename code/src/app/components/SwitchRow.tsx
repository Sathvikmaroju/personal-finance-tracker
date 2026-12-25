import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { radiusFull } from '../theme/tokens';
import { Row } from './RowGroup';

type Props = {
  title: string;
  sub?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
};

/**
 * A row with a switch (prototype 4293-4295 and 485-491): the title, the visible word "On" or "Off", and a 44 x 26
 * track. State is never colour alone: the word changes too. The whole row is one 56 dp `switch` target; its
 * checked state is what a screen reader reads, so the word and the track are hidden from it.
 */
export function SwitchRow({ title, sub, value, onValueChange }: Props) {
  const { colors, type, space } = useTheme();
  return (
    <Row
      title={title}
      sub={sub}
      role="switch"
      checked={value}
      onPress={() => onValueChange(!value)}
      trailing={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.trailing, { gap: space[8] }]}
        >
          <Text
            style={{
              minWidth: 22,
              textAlign: 'right',
              color: colors.n600,
              fontSize: type.caption.size,
              lineHeight: type.caption.lineHeight,
              fontWeight: '600',
            }}
          >
            {value ? 'On' : 'Off'}
          </Text>
          <View style={[styles.track, { backgroundColor: value ? colors.acc600 : colors.n500 }]}>
            <View
              style={[
                styles.knob,
                { left: value ? 21 : 3, backgroundColor: value ? colors.onAccent : colors.n0 },
              ]}
            />
          </View>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  trailing: { flexDirection: 'row', alignItems: 'center' },
  track: { width: 44, height: 26, borderRadius: radiusFull },
  knob: { position: 'absolute', top: 3, width: 20, height: 20, borderRadius: radiusFull, elevation: 1 },
});
