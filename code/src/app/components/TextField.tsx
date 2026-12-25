import { useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

type Props = Omit<TextInputProps, 'style' | 'accessibilityLabel' | 'value' | 'onChangeText'> & {
  /** The accessible name. The prototype pairs a placeholder with an `aria-label` and no visible label (771, 886). */
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** An error line under the field, announced assertively (brief §2.6). */
  error?: string;
};

/**
 * The shared text field (prototype 771, 886, 901): 52 dp high, `bg` fill, 1 dp border, `md` radius, 17 sp / 500.
 * Focus draws a 2 dp `acc600` ring (brief §2.6) outside the border, so nothing moves.
 */
export function TextField({ label, value, onChangeText, error, onFocus, onBlur, ...rest }: Props) {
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
              fontSize: type.subtitle.size,
              fontWeight: '500',
            },
          ]}
        />
      </View>
      {error !== undefined ? (
        <View
          style={[
            styles.errorBox,
            { backgroundColor: colors.attBg, borderRadius: radius.md, paddingVertical: space[12], paddingHorizontal: space[12], gap: space[8] },
          ]}
        >
          {/* The warning mark (prototype 640): a 16 dp ring with "!", always beside the text (doc 19 §11). */}
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.mark, { borderColor: colors.att }]}
          >
            <Text style={{ color: colors.att, fontSize: type.micro.size, lineHeight: type.micro.size + 1, fontWeight: '700' }}>!</Text>
          </View>
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
            style={{ flex: 1, color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}
          >
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 52, borderWidth: 1 },
  errorBox: { flexDirection: 'row', alignItems: 'flex-start' },
  mark: { width: 16, height: 16, marginTop: 2, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
