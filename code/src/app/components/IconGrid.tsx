import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ICON_KEYS, type IconKey } from '../../domain/icons';
import { useTheme } from '../theme/ThemeProvider';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';

/** The prototype's 12 pickable icons (2437, 2876 `icons`): the first 12 keys, `food` to `other`. */
const PICKABLE_ICONS: readonly IconKey[] = ICON_KEYS.slice(0, 12);
const ICON_COLUMNS = 6;
/** Fewer columns where six tiles would be under 48 dp wide (FX-23). Four also divides the twelve icons. */
const NARROW_ICON_COLUMNS = 4;

type Props = {
  value: string;
  onPick: (icon: IconKey) => void;
  /** The accessible name of a tile. */
  labelFor: (icon: IconKey) => string;
  tileHeight: number;
  /** A visible caption inside the group, above the tiles. */
  children?: ReactNode;
};

/** Prototype 535-536 / 4115: a 6-column grid of tiles (4 when narrow); the chosen one takes `acc100` fill and an `acc600` border. */
export function IconGrid({ value, onPick, labelFor, tileHeight, children }: Props) {
  const { colors, radius, space } = useTheme();
  const { width } = useWindowDimensions();
  // The window less the side padding of the screen or sheet; on a tablet the column is wide enough for six either way.
  const sixFit = width - 2 * space[16] >= ICON_COLUMNS * space[48] + (ICON_COLUMNS - 1) * space[8];
  const columns = sixFit ? ICON_COLUMNS : NARROW_ICON_COLUMNS;
  const rows: IconKey[][] = [];
  for (let i = 0; i < PICKABLE_ICONS.length; i += columns) rows.push(PICKABLE_ICONS.slice(i, i + columns));
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Icon" style={{ gap: space[8] }}>
      {children}
      {rows.map((cells, r) => (
        <View key={r} testID="icon-row" style={[styles.iconRow, { gap: space[8] }]}>
          {cells.map((key) => {
            const selected = key === value;
            return (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityLabel={labelFor(key)}
                accessibilityState={{ checked: selected }}
                onPress={() => onPick(key)}
                style={[
                  styles.iconTile,
                  {
                    minHeight: tileHeight,
                    borderRadius: radius.md,
                    borderColor: selected ? colors.acc600 : colors.border,
                    backgroundColor: selected ? colors.acc100 : colors.surface,
                  },
                ]}
              >
                {({ pressed }) => (
                  <>
                    <PressOverlay pressed={pressed} radius={radius.md} />
                    <Icon name={key} size={20} color={selected ? colors.acc600 : colors.n600} />
                  </>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  iconRow: { flexDirection: 'row' },
  iconTile: { flex: 1, minWidth: 0, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
