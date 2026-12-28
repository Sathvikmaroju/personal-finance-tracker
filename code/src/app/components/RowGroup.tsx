import { Children, Fragment, type ReactNode, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useNarrowLayout } from '../useNarrowLayout';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';

type GroupProps = {
  children: ReactNode;
  /** The fill: `surface` for a list of records (prototype 464), `bg` for an option list (722). */
  tone?: 'surface' | 'bg';
};

/** A bordered card of rows with a 1 dp divider between them (prototype 464, `md` radius). */
export function RowGroup({ children, tone = 'surface' }: GroupProps) {
  const { colors, radius } = useTheme();
  const rows = Children.toArray(children);
  return (
    <View
      style={{
        backgroundColor: tone === 'surface' ? colors.surface : colors.bg,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.md,
        overflow: 'hidden',
      }}
    >
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <View style={{ height: 1, backgroundColor: colors.divider }} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

type RowProps = {
  title: string;
  sub?: string;
  /** The sub line's colour; default `n600`. Never the only signal (doc 19). */
  subColor?: string;
  /** A second line under `sub`. */
  note?: string;
  /** Already formatted by the money formatter (never formatted here, boundary 5). */
  amount?: string;
  /** What a screen reader says in place of `amount`, for a masked amount ("Amount hidden"). */
  amountLabel?: string;
  amountColor?: string;
  /** `amount` is words, not money: it shrinks and wraps, so a long name never squeezes out the title (doc 19 §2). */
  textValue?: boolean;
  /** An `Icon` name, drawn in a 32 dp `sunken` circle (prototype 468). */
  iconName?: string;
  chevron?: boolean;
  /** Replaces the chevron, for example the switch of a `SwitchRow`. */
  trailing?: ReactNode;
  onPress?: () => void;
  /** Default: title, sub and amount joined, so the row is one focus stop (doc 19 §5). */
  accessibilityLabel?: string;
  /** `button` by default when pressable. `radio` and `switch` come with `checked`. */
  role?: 'button' | 'radio' | 'switch';
  checked?: boolean;
  titleWeight?: '500' | '600';
  /** The colour of the title, for a line that asks for attention; the words say it too (doc 19). */
  titleColor?: string;
  minHeight?: number;
  /** For a pressable row that opens a sheet: focus returns here on close (doc 25 §8). */
  rowRef?: RefObject<HostInstance | null>;
};

/**
 * One row of a `RowGroup` (C-11 and the rows of every list screen): icon, title with an optional sub line, amount,
 * then a chevron or a trailing control. Titles and subs wrap; the amount never truncates (BD-15, doc 19 §2).
 * In a narrow layout the amount sits under the sub line, so the name keeps the row's width.
 */
export function Row({
  title,
  sub,
  subColor,
  note,
  amount,
  amountLabel,
  amountColor,
  textValue = false,
  iconName,
  chevron = false,
  trailing,
  onPress,
  accessibilityLabel,
  role = 'button',
  checked,
  titleWeight = '500',
  titleColor,
  minHeight = 56,
  rowRef,
}: RowProps) {
  const { colors, type, space } = useTheme();
  const label = accessibilityLabel ?? [title, sub, note, amountLabel ?? amount].filter(Boolean).join(', ');
  const narrow = useNarrowLayout();
  const figure =
    amount !== undefined ? (
      <Text
        testID={textValue ? 'text-value' : undefined}
        style={{
          // A money figure never shrinks; a text value takes at most a little over half the row.
          ...(textValue ? { flexShrink: 1, maxWidth: narrow ? '100%' : '55%' } : { flexShrink: 0 }),
          textAlign: narrow ? 'left' : 'right',
          color: amountColor ?? colors.n900,
          fontSize: type.bodyStrong.size,
          lineHeight: type.bodyStrong.lineHeight,
          fontWeight: '600',
          fontVariant: ['tabular-nums'],
        }}
      >
        {amount}
      </Text>
    ) : null;

  const content = (pressed: boolean) => (
    <>
      {onPress ? <PressOverlay pressed={pressed} /> : null}
      {iconName !== undefined ? (
        <View style={[styles.iconCircle, { backgroundColor: colors.sunken }]}>
          <Icon name={iconName} size={18} color={colors.n600} />
        </View>
      ) : null}
      <View style={styles.texts}>
        <Text
          style={{
            color: titleColor ?? colors.n900,
            fontSize: type.body.size,
            lineHeight: type.body.lineHeight,
            fontWeight: titleWeight,
          }}
        >
          {title}
        </Text>
        {sub !== undefined ? (
          <Text style={{ color: subColor ?? colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{sub}</Text>
        ) : null}
        {note !== undefined ? (
          <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{note}</Text>
        ) : null}
        {narrow && figure !== null ? <View testID="stacked-amount">{figure}</View> : null}
      </View>
      {narrow ? null : figure}
      {trailing ?? (chevron ? <Icon name="chevron_right" size={20} color={colors.n400} strokeWidth={2} /> : null)}
    </>
  );

  const layout = [styles.row, { minHeight, paddingVertical: space[12], paddingHorizontal: space[16], gap: space[12] }];

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} style={layout}>
        {content(false)}
      </View>
    );
  }
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={checked === undefined ? undefined : { checked }}
      onPress={onPress}
      style={layout}
    >
      {({ pressed }) => content(pressed)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  iconCircle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, minWidth: 0 },
});
