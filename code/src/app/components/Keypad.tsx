import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/** The keys the add-sheet view model reduces (Task 19): digits, the dot, four operators, `=`, delete, clear. */
export type KeypadKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | '+'
  | '−'
  | '×'
  | '÷'
  | '='
  | 'del'
  | 'clear';

type KeyDef = { key: KeypadKey; label: string; a11y: string; tone: 'digit' | 'operator' | 'utility' };

const digit = (k: KeypadKey, a11y: string = k): KeyDef => ({ key: k, label: k, a11y, tone: 'digit' });
const op = (k: KeypadKey, a11y: string): KeyDef => ({ key: k, label: k, a11y, tone: 'operator' });
// The prototype label (lines 2399, 2906); the prototype has no delete SVG, so the text glyph stays.
const DEL: KeyDef = { key: 'del', label: '⌫', a11y: 'Delete last digit', tone: 'utility' };
const CLEAR: KeyDef = { key: 'clear', label: 'C', a11y: 'Clear amount', tone: 'utility' };
const EQUALS = op('=', 'Equals');

/** Prototype 2900-2904: five columns, four rows. "=" spans rows 3-4 and "0" spans columns 2-3. */
const ROWS: readonly (readonly (KeyDef | null)[])[] = [
  [digit('1'), digit('2'), digit('3'), op('÷', 'Divide'), DEL],
  [digit('4'), digit('5'), digit('6'), op('×', 'Times'), CLEAR],
  [digit('7'), digit('8'), digit('9'), op('−', 'Minus'), null],
  [digit('.', 'Decimal point'), digit('0'), null, op('+', 'Plus'), null],
];

type Props = {
  onKey: (key: KeypadKey) => void;
  /** The short-viewport tier (brief §2.4): 48 dp keys instead of 52. Every key stays at least 48. */
  compact?: boolean;
};

/** C-05: the number keypad with the calculator keys. It reports keys; it does no arithmetic. */
export function Keypad({ onKey, compact = false }: Props) {
  const { colors, type, radius, space } = useTheme();
  const keyH = compact ? 48 : 52;
  const gap = space[8];

  const renderKey = (def: KeyDef, style: object): ReactNode => {
    const operator = def.tone === 'operator';
    const text = def.key === 'del' ? type.subtitle : type.title;
    return (
      <Pressable
        key={def.key}
        accessibilityRole="button"
        accessibilityLabel={def.a11y}
        onPress={() => onKey(def.key)}
        style={[
          styles.key,
          style,
          { borderRadius: radius.md, backgroundColor: def.tone === 'digit' ? colors.bg : colors.sunken },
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
            <Text
              style={{
                fontSize: text.size,
                lineHeight: text.lineHeight,
                fontWeight: '500',
                color: operator ? colors.acc600 : colors.n900,
              }}
            >
              {def.label}
            </Text>
          </>
        )}
      </Pressable>
    );
  };

  // Columns are exact: each slot is one fifth of the row and pads its key by half a gap, so a key
  // that spans two slots ("0") is exactly two slots wide and every row lines up.
  const gutter = gap / 2;
  const slotStyle = { paddingHorizontal: gutter };
  const rowStyle = [styles.row, { marginHorizontal: -gutter }];

  const slot = (def: KeyDef | null, index: number): ReactNode => (
    <View key={def === null ? `gap${index}` : def.key} style={[styles.slot, slotStyle, def?.key === '0' ? styles.double : null]}>
      {def === null ? null : renderKey(def, { minHeight: keyH })}
    </View>
  );

  const row = (cells: readonly (KeyDef | null)[], r: number): ReactNode => {
    // Row 4 drops the empty column-3 slot because "0" already spans it.
    const shown = r === 3 ? [cells[0], cells[1], cells[3], cells[4]] : cells;
    return (
      <View key={r} style={rowStyle}>
        {shown.map((def, i) => slot(def, i))}
      </View>
    );
  };

  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Keypad" style={{ gap }}>
      {row(ROWS[0], 0)}
      {row(ROWS[1], 1)}
      <View>
        <View style={{ gap }}>
          {row(ROWS[2], 2)}
          {row(ROWS[3], 3)}
        </View>
        {/* "=" spans rows 3-4: a five-column overlay puts it in the last column at full height. */}
        <View
          pointerEvents="box-none"
          style={[StyleSheet.absoluteFill, styles.row, { left: -gutter, right: -gutter }]}
        >
          {[0, 1, 2, 3].map((i) => (
            <View key={i} pointerEvents="none" style={styles.slot} />
          ))}
          <View style={[styles.slot, slotStyle]}>{renderKey(EQUALS, { flex: 1 })}</View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  slot: { flex: 1, minWidth: 0 },
  double: { flex: 2 },
  key: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
