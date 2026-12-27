import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { PressOverlay } from './PressOverlay';

/** Prototype 307: the column area, and the tallest bar in it (3549). */
const AREA_HEIGHT = 150;
const BAR_HEIGHT = 118;
/** Prototype 3549: a positive value shows at least this much bar. */
const MIN_BAR = 6;

export interface MonthColumn {
  month: string;
  label: string;
  /** Already formatted; null when it does not fit above the column. */
  top: string | null;
  /** 0 to 1, from the domain's `widthRatios`; never computed from amounts here. Zero draws no bar. */
  ratio: number;
  spoken: string;
  current: boolean;
  selected: boolean;
  period: string;
  amount: string;
}

type Props = {
  columns: readonly MonthColumn[];
  caption: string;
  onSelect: (month: string) => void;
};

/**
 * C-13 columns (prototype 305-318, ND4-9): one button per month with a 48 dp hit area, scrolling sideways when they do
 * not fit, then the caption and the table form of every value (doc 19 §8, ND4-7).
 */
export function MonthColumns({ columns, caption, onSelect }: Props) {
  const { colors, type, space, radius } = useTheme();
  const [tableOpen, setTableOpen] = useState(false);
  const strip = useRef<ScrollViewInstance>(null);
  const small = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const figures = [small, styles.figures];

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.md,
        paddingVertical: space[12],
        paddingHorizontal: space[12],
        gap: space[12],
      }}
    >
      <ScrollView
        ref={strip}
        testID="month-columns-strip"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.strip}
        // The newest month is last: a strip that scrolls opens on it, not on the oldest.
        onContentSizeChange={() => strip.current?.scrollToEnd({ animated: false })}
      >
        {columns.map((c) => (
          <Pressable
            key={c.month}
            accessibilityRole="button"
            accessibilityLabel={c.spoken}
            accessibilityState={{ selected: c.selected }}
            onPress={() => onSelect(c.month)}
            style={[styles.column, { gap: space[4], paddingHorizontal: space[4] }]}
          >
            {({ pressed }) => (
              <>
                <PressOverlay pressed={pressed} />
                {c.top === null ? null : (
                  <Text
                    style={[
                      styles.figures,
                      { color: colors.n500, fontSize: type.micro.size, lineHeight: type.micro.lineHeight, fontWeight: type.micro.weight },
                    ]}
                  >
                    {c.top}
                  </Text>
                )}
                {c.ratio > 0 ? (
                  <View
                    style={[
                      styles.bar,
                      { height: Math.max(MIN_BAR, c.ratio * BAR_HEIGHT), backgroundColor: c.current ? colors.acc100 : colors.acc600 },
                      c.current ? { borderWidth: 1, borderColor: colors.acc600 } : null,
                    ]}
                  />
                ) : null}
                <Text style={[small, c.selected ? styles.shown : null]}>{c.label}</Text>
              </>
            )}
          </Pressable>
        ))}
      </ScrollView>
      <Text style={[small, { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space[8] }]}>{caption}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: tableOpen }}
        onPress={() => setTableOpen((open) => !open)}
        style={styles.toggle}
      >
        {({ pressed }) => (
          <>
            <PressOverlay pressed={pressed} />
            <Text style={[small, styles.toggleText, { color: colors.acc600 }]}>{tableOpen ? 'Hide the table' : 'View as table'}</Text>
          </>
        )}
      </Pressable>
      {tableOpen ? (
        <View>
          <View style={[styles.tableRow, { paddingVertical: space[4] }]}>
            <Text accessibilityRole="header" style={[small, styles.shown]}>
              Month
            </Text>
            <Text accessibilityRole="header" style={[small, styles.shown]}>
              Spent
            </Text>
          </View>
          {columns.map((c) => (
            <View
              key={c.month}
              accessible
              accessibilityLabel={`${c.period}, ${c.amount}`}
              style={[styles.tableRow, { paddingVertical: space[4], borderTopWidth: 1, borderTopColor: colors.divider }]}
            >
              <Text style={small}>{c.period}</Text>
              <Text style={figures}>{c.amount}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 1 },
  column: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', minWidth: 48, minHeight: AREA_HEIGHT + 20, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { alignSelf: 'stretch', borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  shown: { fontWeight: '600' },
  figures: { fontVariant: ['tabular-nums'] },
  toggle: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  toggleText: { fontWeight: '600', textDecorationLine: 'underline' },
  tableRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
});
