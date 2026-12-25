import { Pressable, StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { PressOverlay } from './PressOverlay';

export type ButtonVariant = 'primary' | 'secondary' | 'destructive';

type Props = {
  label: string;
  onPress: () => void;
  /** Primary `acc600` fill; secondary a bordered outline; destructive the `crit` fill (prototype 894, 914, 921-922). */
  variant?: ButtonVariant;
  /** A disabled button keeps its place, ignores presses and reports `disabled`. Its label says why (FX-26). */
  disabled?: boolean;
  /** The spoken name when it differs from the visible label, such as "Save, enter an amount" (prototype 2954). */
  accessibilityLabel?: string;
  /** False gives the content-width button of an empty state: 48 dp high, 20 dp of side padding (prototype 166). */
  fullWidth?: boolean;
};

/**
 * The shared button: 50 dp high and full width by default, `md` radius, 15 sp / 600 label. A disabled button
 * is shown on the `sunken` fill (doc 13 §7) and never by colour alone: its label gives the reason.
 */
export function Button({ label, onPress, variant = 'primary', disabled = false, accessibilityLabel, fullWidth = true }: Props) {
  const { colors, type, radius, space } = useTheme();

  const fill = disabled ? colors.sunken : variant === 'primary' ? colors.acc600 : variant === 'destructive' ? colors.crit : undefined;
  const ink = disabled
    ? colors.n600
    : variant === 'primary'
      ? colors.onAccent
      : variant === 'destructive'
        ? colors.onCrit
        : colors.n800;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        {
          minHeight: fullWidth ? 50 : 48,
          borderRadius: radius.md,
          backgroundColor: fill,
          borderWidth: variant === 'secondary' && !disabled ? 1 : 0,
          borderColor: colors.border,
        },
        fullWidth ? styles.full : { alignSelf: 'center', paddingHorizontal: space[20] },
      ]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radius.md} />
          <Text
            style={{
              color: ink,
              fontSize: type.bodyStrong.size,
              lineHeight: type.bodyStrong.lineHeight,
              fontWeight: '600',
              textAlign: 'center',
            }}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  full: { alignSelf: 'stretch', paddingHorizontal: 16 },
});
