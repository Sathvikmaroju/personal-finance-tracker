import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export type ChipOption<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  options: readonly ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name of the group (the add sheet uses "Kind"). */
  label?: string;
};

/**
 * C-03: a segmented single-choice control. The selected chip is shown by fill (surface, with an
 * inset ring on the sunken track) and by weight, never by colour alone (doc 13 §7).
 * Press feedback is a 4 % overlay with no layout shift (brief §1).
 */
export function ChipGroup<T extends string>({ options, value, onChange, label }: Props<T>) {
  const { colors, type, radius } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.track, { backgroundColor: colors.sunken, borderRadius: radius.md }]}
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            onPress={() => {
              if (!checked) onChange(option.value);
            }}
            style={[
              styles.chip,
              {
                borderRadius: radius.md,
                borderColor: colors.sunken,
                backgroundColor: checked ? colors.surface : 'transparent',
              },
            ]}
          >
            {({ pressed }) => (
              <>
                {pressed ? (
                  <View
                    pointerEvents="none"
                    style={[StyleSheet.absoluteFill, { backgroundColor: colors.n900, opacity: 0.04, borderRadius: radius.md }]}
                  />
                ) : null}
                <Text
                  style={{
                    fontSize: type.body.size,
                    lineHeight: type.body.lineHeight,
                    fontWeight: checked ? '600' : '400',
                    color: checked ? colors.n900 : colors.n600,
                    textAlign: 'center',
                  }}
                >
                  {option.label}
                </Text>
              </>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row' },
  chip: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderWidth: 3,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
