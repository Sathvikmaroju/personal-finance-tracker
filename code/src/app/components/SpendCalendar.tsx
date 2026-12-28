import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import type { CalendarDay, CalendarModel, DrillTarget } from '../viewmodels/overviewModel';
import { PressOverlay } from './PressOverlay';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
/** P1-23: four intensity steps per theme, light enough that the day number keeps its contrast (prototype 3252). */
const STEP_OPACITY = { light: [0.15, 0.25, 0.35, 0.45], dark: [0.12, 0.19, 0.27, 0.35] } as const;
/** ND4-8: the card reaches past the screen's 16 dp padding, so seven cells are 48 dp at 360 dp (with its 1 dp border). */
const BLEED = 5;

/** Weeks of seven, padded with empty cells at both ends. */
function weeksOf({ lead, days }: CalendarModel): (CalendarDay | null)[][] {
  const cells: (CalendarDay | null)[] = [...Array<null>(lead).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/**
 * C-13 calendar (prototype 425-443): seven columns, Monday first. A tap selects a day and prints its figure below the
 * grid; that line opens the day's entries when the figure is not zero (P1-23, ND4-6). The same days are also a table.
 */
export const SpendCalendar = memo(function SpendCalendar({
  calendar,
  onOpen,
}: {
  calendar: CalendarModel;
  onOpen: (target: DrillTarget) => void;
}) {
  const { colors, type, space, radius, mode } = useTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const day = calendar.days.find((d) => d.date === selected && !d.future) ?? null;
  const caption = { fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const micro = { fontSize: type.micro.size, lineHeight: type.micro.lineHeight } as const;
  const body = { fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const line = [caption, styles.tabular, { color: colors.n800, fontWeight: '500' as const }];
  const pad = { paddingHorizontal: space[12] };

  return (
    <View style={{ gap: space[8] }}>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, marginHorizontal: -BLEED },
        ]}
      >
        <View style={[styles.between, pad, { paddingBottom: space[8], gap: space[12] }]}>
          <Text style={[caption, styles.shrink, { color: colors.n600 }]}>{calendar.periodText}</Text>
          <Text style={[caption, styles.tabular, { color: colors.n800, fontWeight: '600' }]}>{calendar.total}</Text>
        </View>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.week}>
          {WEEKDAYS.map((letter, i) => (
            <Text key={i} style={[micro, styles.weekday, { color: colors.n500 }]}>
              {letter}
            </Text>
          ))}
        </View>
        {weeksOf(calendar).map((week, w) => (
          <View key={w} style={styles.week}>
            {week.map((d, i) => {
              if (d === null) return <View key={`blank-${i}`} style={styles.cell} />;
              const on = d.date === day?.date;
              return (
                <Pressable
                  key={d.date}
                  accessibilityRole="button"
                  accessibilityLabel={d.spoken}
                  accessibilityState={{ disabled: d.future, selected: on }}
                  disabled={d.future}
                  onPress={() => setSelected(d.date)}
                  style={styles.cell}
                >
                  <View
                    style={[
                      styles.face,
                      { backgroundColor: d.step < 0 ? colors.sunken : colors.surface, borderColor: on ? colors.n900 : 'transparent' },
                    ]}
                  >
                    {d.step >= 0 ? (
                      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.acc600, opacity: STEP_OPACITY[mode][d.step] }]} />
                    ) : null}
                    <Text
                      maxFontSizeMultiplier={1.4}
                      style={[micro, styles.dayText, { color: d.future ? colors.n500 : colors.n900, fontWeight: on ? '600' : '400' }]}
                    >
                      {d.text}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
        <View accessibilityLiveRegion="polite" style={[pad, { paddingTop: space[8] }]}>
          {day === null ? (
            <Text style={line}>Tap a day to see what was spent.</Text>
          ) : day.open === null ? (
            <Text style={line}>{day.line}</Text>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => onOpen(day.open!)} style={styles.target}>
              {({ pressed }) => (
                <>
                  <PressOverlay pressed={pressed} />
                  <Text style={[line, styles.underline]}>{day.line}</Text>
                </>
              )}
            </Pressable>
          )}
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: table }}
        onPress={() => setTable((open) => !open)}
        style={[styles.target, styles.start]}
      >
        {({ pressed }) => (
          <>
            <PressOverlay pressed={pressed} />
            <Text style={[body, styles.underline, { color: colors.acc600, fontWeight: '600' }]}>
              {table ? 'Hide the table' : 'View as table'}
            </Text>
          </>
        )}
      </Pressable>
      {table ? (
        <View>
          <View style={[styles.between, { gap: space[12], paddingVertical: space[8] }]}>
            <Text accessibilityRole="header" style={[caption, { color: colors.n600, fontWeight: '600' }]}>Day</Text>
            <Text accessibilityRole="header" style={[caption, { color: colors.n600, fontWeight: '600' }]}>Spent</Text>
          </View>
          {calendar.days
            .filter((d) => !d.future)
            .map((d) => (
              <View
                key={d.date}
                accessible
                accessibilityLabel={`${d.label}, ${d.amount}`}
                style={[styles.between, { gap: space[12], paddingVertical: space[8], borderTopWidth: 1, borderTopColor: colors.divider }]}
              >
                <Text style={[body, styles.shrink, { color: colors.n800 }]}>{d.label}</Text>
                <Text style={[body, styles.tabular, { color: colors.n900 }]}>{d.amount}</Text>
              </View>
            ))}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: 1, paddingVertical: 16 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontWeight: '500', paddingBottom: 4 },
  cell: { flex: 1, minHeight: 48, padding: 2 },
  face: { flex: 1, borderRadius: 6, borderWidth: 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dayText: { textAlign: 'center' },
  target: { minHeight: 48, justifyContent: 'center' },
  start: { alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
  tabular: { flexShrink: 0, fontVariant: ['tabular-nums'] },
  shrink: { flexShrink: 1 },
});
