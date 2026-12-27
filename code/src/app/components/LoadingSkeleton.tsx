import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { SKELETON_DELAY_MS } from '../viewmodels/screenState';

/** One grey bar of the loading shape: its width and height. */
export type SkeletonBar = readonly [width: `${number}%`, height: number];

/**
 * The Loading state of a whole screen: blank for `SKELETON_DELAY_MS`, then the bars, so a quick read never flashes.
 * Mount it only while the screen is loading.
 */
export function LoadingSkeleton({ bars }: { bars: readonly SkeletonBar[] }) {
  const { colors, space, radius } = useTheme();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  const fill = { flex: 1, backgroundColor: colors.bg } as const;
  if (!shown) return <View style={fill} />;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={[fill, { padding: space[16], gap: space[8] }]}>
      {bars.map(([width, height], index) => (
        <View key={index} style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
      ))}
    </View>
  );
}
