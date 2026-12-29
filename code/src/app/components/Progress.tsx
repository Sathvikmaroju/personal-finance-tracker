import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * The progress line of a running action (Phase 7 ND7-1): a busy indicator and words, no percentage. Its live region is
 * always mounted, so a screen reader announces the line when it appears. `children` is what the action says afterwards.
 */
export function Progress({ line, children }: { line: string | null; children?: ReactNode }) {
  const { colors, type, space } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ gap: space[8] }}>
      {line !== null ? (
        <View style={[styles.row, { gap: space[12] }]}>
          <ActivityIndicator color={colors.acc600} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{line}</Text>
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
});
