import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * An inline error line (prototype 640): `attBg` box, a 16 dp ring with "!" beside the text (never colour alone,
 * doc 19 §11), announced assertively. Shared by the text field and the sheets.
 */
export function InlineAlert({ children }: { children: string }) {
  const { colors, type, radius, space } = useTheme();
  return (
    <View
      style={[
        styles.box,
        { backgroundColor: colors.attBg, borderRadius: radius.md, paddingVertical: space[12], paddingHorizontal: space[12], gap: space[8] },
      ]}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.mark, { borderColor: colors.att }]}>
        <Text style={{ color: colors.att, fontSize: type.micro.size, lineHeight: type.micro.size + 1, fontWeight: '700' }}>!</Text>
      </View>
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
        style={{ flex: 1, color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}
      >
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'flex-start' },
  mark: { width: 16, height: 16, marginTop: 2, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
