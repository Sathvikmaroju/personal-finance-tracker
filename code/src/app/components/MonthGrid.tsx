import { Pressable, StyleSheet, Text, View } from 'react-native';
import { daysInMonth, weekdayOf, type IsoDate } from '../../domain/time';
import { MONTHS } from '../format/dates';
import { useTheme } from '../theme/ThemeProvider';
import { radiusFull } from '../theme/tokens';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';

/** Prototype 2246: weeks start on Monday. */
const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const pad = (n: number) => String(n).padStart(2, '0');

export type MonthView = { year: number; month: number };

/** How one day looks and speaks. The owner decides the rules. */
export type DayState = { label: string; off: boolean; selected: boolean; today?: boolean };

type Props = {
  view: MonthView;
  onView: (view: MonthView) => void;
  previousOff: boolean;
  nextOff: boolean;
  /** A press on a disabled arrow, for an owner that says why. */
  onPreviousOff?: () => void;
  onNextOff?: () => void;
  day: (iso: IsoDate, day: number) => DayState;
  /** Every press arrives, a disabled day's too, so the owner can say why or ignore it. */
  onDay: (iso: IsoDate) => void;
};

/** The month grid of the date sheets (prototype 783-805): the month header with its arrows, then seven columns. */
export function MonthGrid({ view, onView, previousOff, nextOff, onPreviousOff, onNextOff, day, onDay }: Props) {
  const { colors, type, space } = useTheme();
  const { year, month } = view;
  const blanks = weekdayOf(`${year}-${pad(month)}-01`) - 1;

  const step = (delta: number) => {
    const index = year * 12 + (month - 1) + delta;
    onView({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  };

  const arrow = (label: string, glyph: 'chevron_back' | 'chevron_right', disabled: boolean, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={[styles.arrow, { borderRadius: radiusFull }]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radiusFull} />
          <Icon name={glyph} size={20} color={disabled ? colors.n600 : colors.n800} strokeWidth={2} />
        </>
      )}
    </Pressable>
  );

  const cells = [];
  for (let d = 1; d <= daysInMonth(year, month); d++) {
    const iso = `${year}-${pad(month)}-${pad(d)}`;
    const { label, off, selected, today = false } = day(iso, d);
    cells.push(
      <View key={iso} style={styles.cell}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: off, selected }}
          onPress={() => onDay(iso)}
          style={[
            styles.day,
            { backgroundColor: selected ? colors.acc600 : today ? colors.acc100 : 'transparent', borderRadius: radiusFull },
          ]}
        >
          <Text
            style={{
              color: selected ? colors.onAccent : off ? colors.n600 : today ? colors.acc600 : colors.n900,
              fontSize: type.body.size,
              fontWeight: selected || today ? '600' : off ? '400' : '500',
            }}
          >
            {d}
          </Text>
        </Pressable>
      </View>,
    );
  }

  return (
    <View style={{ gap: space[12] }}>
      <View style={styles.header}>
        {arrow('Previous month', 'chevron_back', previousOff, () => (previousOff ? onPreviousOff?.() : step(-1)))}
        <Text style={{ color: colors.n900, fontSize: type.subtitle.size, fontWeight: '600' }}>{`${MONTHS[month - 1]} ${year}`}</Text>
        {arrow('Next month', 'chevron_right', nextOff, () => (nextOff ? onNextOff?.() : step(1)))}
      </View>
      <View style={styles.grid} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAY_LETTERS.map((letter, i) => (
          <View key={i} style={styles.cell}>
            <Text
              testID="weekday-letter"
              style={{ textAlign: 'center', color: colors.n600, fontSize: type.micro.size, fontWeight: '600', paddingBottom: space[4] }}
            >
              {letter}
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.grid}>
        {Array.from({ length: blanks }, (_, i) => (
          <View key={`blank-${i}`} testID="day-blank" style={styles.cell} />
        ))}
        {cells}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  // Seven equal columns, with 2 dp between the cells (prototype 797, 802).
  cell: { width: `${100 / 7}%`, padding: 1 },
  day: { height: 48, alignItems: 'center', justifyContent: 'center' },
});
