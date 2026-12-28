import { useId } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { radiusFull } from '../theme/tokens';
import { PressOverlay } from './PressOverlay';

/** Prototype 290: an 8 dp track. */
const TRACK_HEIGHT = 8;
/** Prototype 4300: a positive value shows at least this share of the track. */
const MIN_FILL_PERCENT = 2;
/** Prototype 40 (`.hatched`): 45 degree stripes, 1.5 dp every 6 dp. */
const STRIPE = 1.5;
const STRIPE_PITCH = 6;

type Props = {
  name: string;
  /** The line under the track, for example the share. Empty when there are no percentages (NC4-4). */
  sub: string;
  /** Already formatted by the money formatter (never formatted here, boundary 5). */
  amountText: string;
  /** 0 to 1, from the domain's `widthRatios`; never computed from amounts here. Zero draws no fill. */
  widthRatio: number;
  /** "Not recorded": a striped fill instead of a solid one (brief §2). */
  hatched: boolean;
  /** Right of the sub line: "Must-pay" or "Flexible" (prototype 3360). */
  aside?: string;
  /** Under the sub line, for a negative category (NC4-5, P1-43). */
  note?: string;
  /** The fill: `strong` for must-pay and split pages, `soft` for flexible (prototype 3360), `att` for a limit that is over or ahead of pace (3429), which also colours the aside. */
  tone?: 'strong' | 'soft' | 'att';
  /** C-14: a tick on the track at this share of its width (ND5-1). Decoration only, so screen readers never find it. */
  markerAt?: number | null;
  /** With it the row is one button (C-13); without it, plain text (P2-08). */
  onPress?: () => void;
  /** Default: name, amount, sub, aside and note joined, so the row is one focus stop (doc 19 §5). */
  accessibilityLabel?: string;
};

/** The striped fill. React Native has no repeating gradient, so the stripes are an SVG pattern. */
function Hatch({ color }: { color: string }) {
  const id = `hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <Svg testID="category-bar-hatch" width="100%" height="100%">
      <Defs>
        <Pattern id={id} patternUnits="userSpaceOnUse" width={STRIPE_PITCH} height={STRIPE_PITCH} patternTransform="rotate(-45)">
          <Rect width={STRIPE} height={STRIPE_PITCH} fill={color} />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

/** C-13 horizontal bar (prototype 283-301, 4296-4303): name and amount, the track, then the sub line. */
export function CategoryBar({
  name,
  sub,
  amountText,
  widthRatio,
  hatched,
  aside,
  note,
  tone = 'strong',
  markerAt = null,
  onPress,
  accessibilityLabel,
}: Props) {
  const { colors, type, space } = useTheme();
  const label = accessibilityLabel ?? [name, amountText, sub, aside, note].filter(Boolean).join(', ');
  const small = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const main = { fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;

  const fillColor = tone === 'att' ? colors.att : tone === 'soft' ? colors.acc500 : colors.acc600;

  const content = (
    <>
      <View style={[styles.line, { gap: space[12] }]}>
        <Text style={[styles.grow, main, { color: colors.n800, fontWeight: '500' }]}>{name}</Text>
        <Text style={[main, styles.amount, { color: colors.n900 }]}>{amountText}</Text>
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ marginTop: space[8], marginBottom: space[4] }}
      >
        <View style={[styles.track, { backgroundColor: colors.sunken }]}>
          {widthRatio > 0 ? (
            <View
              testID="category-bar-fill"
              style={[
                styles.fill,
                { width: `${Math.max(MIN_FILL_PERCENT, widthRatio * 100)}%` },
                hatched ? null : { backgroundColor: fillColor },
              ]}
            >
              {hatched ? <Hatch color={colors.hatch} /> : null}
            </View>
          ) : null}
        </View>
        {markerAt === null ? null : (
          <View testID="limit-marker" style={[styles.halo, { left: `${markerAt * 100}%`, backgroundColor: colors.surface }]}>
            <View style={[styles.tick, { backgroundColor: colors.n900 }]} />
          </View>
        )}
      </View>
      <View style={[styles.line, { gap: space[12] }]}>
        <Text style={[styles.grow, small]}>{sub}</Text>
        {aside ? <Text style={[small, styles.aside, tone === 'att' ? { color: colors.att } : null]}>{aside}</Text> : null}
      </View>
      {note ? <Text style={small}>{note}</Text> : null}
    </>
  );

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} style={styles.row}>
        {content}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.row}>
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} />
          {content}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, justifyContent: 'center' },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline' },
  grow: { flexGrow: 1, flexShrink: 1 },
  amount: { marginLeft: 'auto', flexShrink: 0, fontWeight: '600', fontVariant: ['tabular-nums'] },
  aside: { marginLeft: 'auto', flexShrink: 0, fontWeight: '500' },
  track: { height: TRACK_HEIGHT, borderRadius: radiusFull, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radiusFull, overflow: 'hidden' },
  // ND5-1: a 2 dp tick, 2 dp above and below the track, inside a 1 dp halo, centred on its place.
  halo: { position: 'absolute', top: -3, width: 4, height: TRACK_HEIGHT + 6, marginLeft: -2, paddingHorizontal: 1, paddingVertical: 1 },
  tick: { flex: 1 },
});
