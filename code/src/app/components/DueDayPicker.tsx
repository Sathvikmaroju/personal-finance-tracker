import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { PressOverlay } from './PressOverlay';

type Props = {
  /** The chosen day of the month, or null while none is chosen. There is no "Not set" (FX-17, D-10). */
  value: number | null;
  onChange: (day: number) => void;
  /** The accessible name of the group. */
  label?: string;
};

/** 5 columns: a cell is at least 48 dp wide down to a 320 dp screen (19_Accessibility §1). */
export const DUE_DAY_COLUMNS = 5;
const COLUMNS = DUE_DAY_COLUMNS;
const DAYS = 31;
const CELL_HEIGHT = 48;
/** What the chosen day counts (prototype 2676 amended, PL5-6). */
const BODY =
  'What the card owes, plus card bills charged up to this day, is counted once in Left to spend. If a regular bill moves money to this card, Left to spend counts that bill instead.';

/**
 * The payment due day of a card (S-13, FX-17): a grid of the days 1 to 31, one choice, always required. A cell is read
 * as "Day 5". The chosen cell takes the `acc100` fill and `acc600` border of the icon grid (BD-52: existing tokens),
 * and the checked state is announced, so selection is never colour alone.
 */
export function DueDayPicker({ value, onChange, label = 'Payment due day' }: Props) {
  const { colors, type, radius, space } = useTheme();
  const rows: number[][] = [];
  for (let day = 1; day <= DAYS; day += COLUMNS) {
    rows.push(Array.from({ length: Math.min(COLUMNS, DAYS - day + 1) }, (_, i) => day + i));
  }
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space[8] }}>
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{BODY}</Text>
      {rows.map((days, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: space[8] }}>
          {days.map((day) => {
            const selected = day === value;
            return (
              <Pressable
                key={day}
                accessibilityRole="radio"
                accessibilityLabel={`Day ${day}`}
                accessibilityState={{ checked: selected }}
                onPress={() => onChange(day)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: CELL_HEIGHT,
                  borderWidth: 1,
                  borderRadius: radius.md,
                  borderColor: selected ? colors.acc600 : colors.border,
                  backgroundColor: selected ? colors.acc100 : colors.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                {({ pressed }) => (
                  <>
                    <PressOverlay pressed={pressed} radius={radius.md} />
                    <Text
                      style={{
                        color: selected ? colors.acc600 : colors.n800,
                        fontSize: type.body.size,
                        lineHeight: type.body.lineHeight,
                        fontWeight: selected ? '600' : '500',
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {day}
                    </Text>
                  </>
                )}
              </Pressable>
            );
          })}
          {/* Keep the last row's cells the width of the others. */}
          {Array.from({ length: COLUMNS - days.length }, (_, i) => (
            <View key={`gap${i}`} style={{ flex: 1, minWidth: 0 }} />
          ))}
        </View>
      ))}
    </View>
  );
}
