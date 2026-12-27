import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { radiusFull } from '../theme/tokens';
import { useNarrowLayout } from '../useNarrowLayout';
import type { TransactionRowModel } from '../viewmodels/transactionListModel';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';

type Props = {
  row: TransactionRowModel;
  /** First and last row of the day's card: the card's border and corners are drawn by its rows. */
  first: boolean;
  last: boolean;
  onPress: (id: string) => void;
};

/**
 * C-10: one transaction (prototype 197-206, `txRow` 4305-4325): category or kind glyph in a 36 dp `sunken` circle, title,
 * sub line (with the refund pill under it), and the signed amount on the right. Title and sub wrap to two lines; the amount never truncates (BD-15).
 * Colour is never the only signal: the sign is in the text. One spoken label covers the whole row (PC-8, BD-46).
 * Every string is already formatted by the view model, so no figure is formatted here (boundary 5).
 * In a narrow layout the amount sits under the sub line, so the title keeps the row's width.
 * A day's rows form one card (`surface`, border, `md` radius, `divider` between rows), so each row draws its own share.
 */
function TransactionRowView({ row, first, last, onPress }: Props) {
  const { colors, type, space, radius } = useTheme();
  const amountColor = row.tone === 'pos' ? colors.pos : row.tone === 'moved' ? colors.n600 : colors.n900;
  const narrow = useNarrowLayout();
  const figure = (
    <Text
      style={{
        flexShrink: 0,
        textAlign: narrow ? 'left' : 'right',
        color: amountColor,
        fontSize: type.bodyStrong.size,
        lineHeight: type.bodyStrong.lineHeight,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
      }}
    >
      {row.amount}
    </Text>
  );
  return (
    <View
      style={{
        marginHorizontal: space[16],
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderLeftWidth: 1,
        borderRightWidth: 1,
        borderTopWidth: first ? 1 : 0,
        borderBottomWidth: last ? 1 : 0,
        borderTopLeftRadius: first ? radius.md : 0,
        borderTopRightRadius: first ? radius.md : 0,
        borderBottomLeftRadius: last ? radius.md : 0,
        borderBottomRightRadius: last ? radius.md : 0,
        overflow: 'hidden',
      }}
    >
      {first ? null : <View style={{ height: 1, backgroundColor: colors.divider }} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.label}
        onPress={() => onPress(row.id)}
        style={[styles.row, { paddingVertical: space[12], paddingHorizontal: space[16], gap: space[12] }]}
      >
        {({ pressed }) => (
          <>
            <PressOverlay pressed={pressed} />
            <View style={[styles.icon, { backgroundColor: colors.sunken }]}>
              <Icon name={row.iconName} size={19} color={colors.n600} />
            </View>
            <View style={styles.texts}>
              <Text
                numberOfLines={2}
                style={{ color: colors.n900, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}
              >
                {row.title}
              </Text>
              <Text
                numberOfLines={2}
                style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}
              >
                {row.sub}
              </Text>
              {row.badge === undefined ? null : (
                <View style={[styles.badge, { backgroundColor: colors.sunken, borderRadius: radiusFull, paddingHorizontal: space[8], marginTop: space[4] }]}>
                  <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{row.badge}</Text>
                </View>
              )}
              {narrow ? <View testID="stacked-amount">{figure}</View> : null}
            </View>
            {narrow ? null : figure}
          </>
        )}
      </Pressable>
    </View>
  );
}

const sameRow = (a: TransactionRowModel, b: TransactionRowModel) =>
  a === b ||
  (a.id === b.id &&
    a.title === b.title &&
    a.sub === b.sub &&
    a.iconName === b.iconName &&
    a.amount === b.amount &&
    a.tone === b.tone &&
    a.badge === b.badge &&
    a.label === b.label);

/** Memoised by content, not identity: a new page rebuilds the row models, and a row whose text is the same stays as it is. */
export const TransactionRow = memo(
  TransactionRowView,
  (a, b) => a.first === b.first && a.last === b.last && a.onPress === b.onPress && sameRow(a.row, b.row),
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, minWidth: 0 },
  badge: { alignSelf: 'flex-start' },
});
