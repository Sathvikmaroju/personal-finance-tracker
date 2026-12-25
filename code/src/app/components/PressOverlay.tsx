import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/** The pressed feedback every control shares: a 4 % `n900` overlay with no layout shift (brief §1, doc 13 §7). */
export function PressOverlay({ pressed, radius }: { pressed: boolean; radius?: number }) {
  const { colors } = useTheme();
  if (!pressed) return null;
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.n900, opacity: 0.04, borderRadius: radius }]}
    />
  );
}
