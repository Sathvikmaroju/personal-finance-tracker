import type { ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import type { IconKey } from '../../domain/icons';
import { useTheme } from '../theme/ThemeProvider';
import { Icon } from './Icon';

export type CategoryTile = { id: string; name: string; icon: IconKey };

/** What the grid asks the icon renderer to draw: a category icon key, or `all` for the "All categories" tile. */
export type GridIconKey = IconKey | 'all';

/**
 * Draws one glyph. The grid hides whatever this returns from the accessibility tree, because a glyph
 * beside text is decorative (brief §4).
 */
export type RenderIcon = (icon: GridIconKey, props: { size: number; color: string }) => ReactNode;

/** The default renderer: the `react-native-svg` glyph (Task 22, BD-32). */
const drawIcon: RenderIcon = (icon, { size, color }) => <Icon name={icon} size={size} color={color} />;

type Props = {
  categories: readonly CategoryTile[];
  /** The chosen category id, or null. */
  value: string | null;
  onPick: (categoryId: string) => void;
  /** The "All categories" tile (opens the full picker, S-04). Without it the tile is not drawn: it would do nothing. */
  onAll?: () => void;
  /** The first tile's node, so a caller can move screen-reader focus into the grid (a blocked Save, prototype 2066). */
  firstTileRef?: Ref<HostInstance>;
  /** The "All categories" tile's node, so a sheet it opens can return focus to it (doc 25 §8). */
  allTileRef?: Ref<HostInstance>;
  /** Replaces the default SVG glyph renderer (tests use it to see which key is drawn). */
  renderIcon?: RenderIcon;
  /** The short-viewport tier (brief §2.4): tiles at least 52 dp high instead of 58. */
  compact?: boolean;
  /** Accessible name of the grid. */
  label?: string;
};

const COLUMNS = 4;
const ICON_SIZE = 20;

type Cell = { key: string; name: string; icon: GridIconKey; selected: boolean; onPress: () => void };

/**
 * C-07: four columns of icon-and-label tiles (G-32) with an "All categories" tile last.
 * A label wraps to two lines and is never cut (FX-38). Selection shows as fill, border and weight.
 * Each tile's label carries its position, for example "Food & Groceries, 1 of 8" (the All tile counts).
 */
export function CategoryGrid({
  categories,
  value,
  onPick,
  onAll,
  firstTileRef,
  allTileRef,
  renderIcon = drawIcon,
  compact = false,
  label = 'Category',
}: Props) {
  const { colors, type, radius, space } = useTheme();
  const total = categories.length + (onAll === undefined ? 0 : 1);

  const cells: Cell[] = [
    ...categories.map((c) => ({
      key: c.id,
      name: c.name,
      icon: c.icon,
      selected: c.id === value,
      onPress: () => onPick(c.id),
    })),
    ...(onAll === undefined ? [] : [{ key: 'all', name: 'All categories', icon: 'all' as const, selected: false, onPress: onAll }]),
  ];

  const rows: Cell[][] = [];
  for (let i = 0; i < cells.length; i += COLUMNS) rows.push(cells.slice(i, i + COLUMNS));

  return (
    <View accessibilityRole="grid" accessibilityLabel={label} style={{ gap: space[8] }}>
      {rows.map((rowCells, r) => (
        <View key={r} style={[styles.row, { gap: space[8] }]}>
          {rowCells.map((cell, c) => {
            const position = r * COLUMNS + c + 1;
            const fg = cell.selected ? colors.acc600 : colors.n800;
            return (
              <Pressable
                key={cell.key}
                ref={cell.key === 'all' ? allTileRef : r === 0 && c === 0 ? firstTileRef : undefined}
                accessibilityRole="button"
                accessibilityLabel={`${cell.name}, ${position} of ${total}`}
                accessibilityState={{ selected: cell.selected }}
                onPress={cell.onPress}
                style={[
                  styles.tile,
                  {
                    minHeight: compact ? 52 : 58,
                    borderRadius: radius.md,
                    borderColor: cell.selected ? colors.acc600 : colors.border,
                    backgroundColor: cell.selected ? colors.acc100 : colors.bg,
                    gap: space[4],
                    paddingVertical: space[8],
                  },
                ]}
              >
                {({ pressed }) => (
                  <>
                    {pressed ? (
                      <View
                        pointerEvents="none"
                        style={[StyleSheet.absoluteFill, { backgroundColor: colors.n900, opacity: 0.04, borderRadius: radius.md }]}
                      />
                    ) : null}
                    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      {renderIcon(cell.icon, { size: ICON_SIZE, color: fg })}
                    </View>
                    <Text
                      style={{
                        fontSize: type.caption.size,
                        lineHeight: type.caption.lineHeight,
                        fontWeight: cell.selected ? '600' : '500',
                        color: fg,
                        textAlign: 'center',
                      }}
                    >
                      {cell.name}
                    </Text>
                  </>
                )}
              </Pressable>
            );
          })}
          {/* Spacers keep a short last row on the same four-column grid. */}
          {Array.from({ length: COLUMNS - rowCells.length }, (_, i) => (
            <View key={`pad${i}`} style={styles.cell} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  cell: { flex: 1, minWidth: 0 },
  tile: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
