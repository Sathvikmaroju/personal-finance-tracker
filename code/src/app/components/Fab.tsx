import type { Ref } from 'react';
import { Pressable, StyleSheet, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarHeight } from '../navigation/TabBarHeight';
import { useTheme } from '../theme/ThemeProvider';
import { radiusFull } from '../theme/tokens';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';
import { useOverlay } from './ToastHost';

/** The button floats 8 dp above the measured tab bar (prototype 560). */
const GAP_ABOVE_TAB_BAR = 8;
const SIZE = 56;

type Props = {
  onPress: () => void;
  /** Distance from the bottom edge, above the safe-area inset. Defaults to just above the measured tab bar. */
  bottomOffset?: number;
  /** The node focus returns to when a sheet closes (the sheet takes it as `returnFocusTo`). */
  ref?: Ref<HostInstance>;
};

/**
 * C-02: the floating add button. A 56 dp `acc600` circle, 16 dp from the right. It hides while any sheet is open
 * (it stays mounted, so its ref stays valid for the focus return) and says "Add a transaction".
 */
export function Fab({ onPress, bottomOffset, ref }: Props) {
  const { colors, space } = useTheme();
  const tabBarHeight = useTabBarHeight();
  const insets = useSafeAreaInsets();
  const { sheetOpen } = useOverlay();

  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel="Add a transaction"
      accessibilityElementsHidden={sheetOpen}
      importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}
      onPress={onPress}
      style={[
        styles.fab,
        {
          display: sheetOpen ? 'none' : 'flex',
          right: space[16],
          bottom: (bottomOffset ?? tabBarHeight + GAP_ABOVE_TAB_BAR) + insets.bottom,
          backgroundColor: colors.acc600,
        },
      ]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radiusFull} />
          <Icon name="plus" size={28} color={colors.onAccent} strokeWidth={2} />
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    borderRadius: radiusFull,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
});
