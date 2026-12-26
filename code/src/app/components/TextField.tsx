import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { InlineAlert } from './InlineAlert';

type Props = Omit<TextInputProps, 'style' | 'accessibilityLabel' | 'value' | 'onChangeText'> & {
  /** The accessible name. The prototype pairs a placeholder with an `aria-label` and no visible label (771, 886). */
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** An error line under the field, announced assertively (brief §2.6). */
  error?: string;
  /** `title` for a sheet's one amount input (Phase 3 brief §2: 20 sp, 600). */
  size?: 'subtitle' | 'title';
};

/**
 * The shared text field (prototype 771, 886, 901): 52 dp high, `bg` fill, 1 dp border, `md` radius, 17 sp / 500.
 * Focus draws a 2 dp `acc600` ring (brief §2.6) outside the border, so nothing moves.
 */
export function TextField({ label, value, onChangeText, error, size = 'subtitle', onFocus, onBlur, ...rest }: Props) {
  const { colors, type, radius, space } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: space[8] }}>
      <View
        style={{
          margin: -2,
          borderWidth: 2,
          borderColor: focused ? colors.acc600 : 'transparent',
          borderRadius: radius.md + 2,
        }}
      >
        <TextInput
          {...rest}
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholderTextColor={colors.n500}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            styles.input,
            {
              backgroundColor: colors.bg,
              borderColor: colors.border,
              borderRadius: radius.md,
              paddingHorizontal: space[16],
              color: colors.n800,
              fontSize: type[size].size,
              fontWeight: size === 'title' ? '600' : '500',
            },
          ]}
        />
      </View>
      {error !== undefined ? <InlineAlert>{error}</InlineAlert> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 52, borderWidth: 1 },
});
