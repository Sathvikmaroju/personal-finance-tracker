import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { radiusFull } from '../theme/tokens';
import { InlineAlert } from './InlineAlert';
import { PressOverlay } from './PressOverlay';

/** BD-18. */
const NOTE = 'This month changed after it ended: money came back or an entry was added later.';

/**
 * The "Revised" chip of a past month (BD-18, ND4-2). A press shows the note below it; the next press hides it.
 * A screen that changes month in place gives it `key={month}`, so the note closes with the month.
 */
export function RevisedChip({ onPress }: { onPress?: () => void }) {
  const { colors, type, space } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space[8] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen((value) => !value);
          onPress?.();
        }}
        style={[styles.chip, { backgroundColor: colors.attBg, paddingHorizontal: space[16] }]}
      >
        {({ pressed }) => (
          <>
            <PressOverlay pressed={pressed} radius={radiusFull} />
            <Text style={{ color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, fontWeight: '600' }}>
              Revised
            </Text>
          </>
        )}
      </Pressable>
      {open ? <InlineAlert>{NOTE}</InlineAlert> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', minHeight: 48, borderRadius: radiusFull, alignItems: 'center', justifyContent: 'center' },
});
