import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/** A day of a transaction list (prototype 191): its date and what the day spent. */
export const DayHeader = memo(function DayHeader({ label, total, paddingTop }: { label: string; total?: string; paddingTop?: number }) {
  const { colors, type, space } = useTheme();
  return (
    <View style={[styles.dayHead, { paddingHorizontal: space[16], paddingTop: paddingTop ?? space[16], paddingBottom: 6, gap: space[12] }]}>
      <Text
        accessibilityRole="header"
        style={{ flexShrink: 1, color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, fontWeight: '600' }}
      >
        {label}
      </Text>
      {total === undefined ? null : (
        <Text style={{ color: colors.n500, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, fontVariant: ['tabular-nums'] }}>
          {total}
        </Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
});
