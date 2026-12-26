import { useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { ERROR_MESSAGES } from '../../../domain/errors';
import { addDays } from '../../../domain/listing';
import { daysInMonth, weekdayOf, type IsoDate } from '../../../domain/time';
import { BottomSheet } from '../../components/BottomSheet';
import { Icon } from '../../components/Icon';
import { PressOverlay } from '../../components/PressOverlay';
import { useTheme } from '../../theme/ThemeProvider';
import { radiusFull } from '../../theme/tokens';

/** Prototype 984 and 988: the month label is short, a day's spoken label is long. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Prototype 2246: weeks start on Monday. */
const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
/** Prototype 2259 is the validator's `date_in_future` text (D-21). */
const FUTURE_DATE_MESSAGE = ERROR_MESSAGES.date_in_future!;

const pad = (n: number) => String(n).padStart(2, '0');

type Props = {
  visible: boolean;
  /** The date the entry holds now. */
  selected: IsoDate;
  today: IsoDate;
  /** The earliest day that may be chosen: the purchase day for money that came back (BD-03). */
  minDate?: IsoDate;
  onPick: (date: IsoDate) => void;
  onClose: () => void;
  /** The date button that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * S-06, C-09 (prototype 783-811, 2242-2280): the "When was it?" sheet. A month grid that starts on Monday, Today and
 * Yesterday shortcuts, and no day after today (D-21) or before `minDate`: those are disabled, and a press says why.
 * The month view is rebuilt each time the sheet opens, on the month of the chosen date.
 */
export function DateSheet({ visible, selected, today, minDate, onPick, onClose, returnFocusTo }: Props) {
  return (
    <BottomSheet visible={visible} title="When was it?" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {visible ? <Calendar selected={selected} today={today} minDate={minDate} onPick={onPick} /> : null}
    </BottomSheet>
  );
}

function Calendar({ selected, today, minDate, onPick }: Pick<Props, 'selected' | 'today' | 'minDate' | 'onPick'>) {
  const { colors, type, space, radius } = useTheme();
  const [view, setView] = useState({ year: Number(selected.slice(0, 4)), month: Number(selected.slice(5, 7)) });
  const [message, setMessage] = useState('');

  const { year, month } = view;
  const first = `${year}-${pad(month)}-01`;
  const blanks = weekdayOf(first) - 1;
  const days = daysInMonth(year, month);
  const atLatest = `${year}-${pad(month)}` >= today.slice(0, 7);
  const atEarliest = minDate !== undefined && `${year}-${pad(month)}` <= minDate.slice(0, 7);
  /** Why a day cannot be chosen, or null when it can. */
  const refusal = (iso: IsoDate) =>
    iso > today ? FUTURE_DATE_MESSAGE : minDate !== undefined && iso < minDate ? ERROR_MESSAGES.back_before_parent! : null;

  const step = (delta: number) => {
    const index = year * 12 + (month - 1) + delta;
    setView({ year: Math.floor(index / 12), month: (index % 12) + 1 });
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
  for (let day = 1; day <= days; day++) {
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    const refused = refusal(iso);
    const off = refused !== null;
    const on = iso === selected;
    const isToday = iso === today;
    cells.push(
      <View key={iso} style={styles.cell}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${day} ${FULL_MONTHS[month - 1]} ${year}${isToday ? ', today' : ''}${on ? ', selected' : ''}${off ? ', not available' : ''}`}
          accessibilityState={{ disabled: off, selected: on }}
          // A press on a disabled day still arrives: it says why the day cannot be chosen.
          onPress={() => (refused !== null ? setMessage(refused) : onPick(iso))}
          style={[
            styles.day,
            { backgroundColor: on ? colors.acc600 : isToday ? colors.acc100 : 'transparent', borderRadius: radiusFull },
          ]}
        >
          <Text
            style={{
              color: on ? colors.onAccent : off ? colors.n600 : isToday ? colors.acc600 : colors.n900,
              fontSize: type.body.size,
              fontWeight: on || isToday ? '600' : off ? '400' : '500',
            }}
          >
            {day}
          </Text>
        </Pressable>
      </View>,
    );
  }

  const quick = [
    { label: 'Today', date: today },
    { label: 'Yesterday', date: addDays(today, -1) },
  ];

  return (
    <View style={{ gap: space[12] }}>
      <View style={styles.header}>
        {arrow('Previous month', 'chevron_back', atEarliest, () => {
          if (atEarliest) setMessage(ERROR_MESSAGES.back_before_parent!);
          else {
            setMessage('');
            step(-1);
          }
        })}
        <Text style={{ color: colors.n900, fontSize: type.subtitle.size, fontWeight: '600' }}>{`${MONTHS[month - 1]} ${year}`}</Text>
        {arrow('Next month', 'chevron_right', atLatest, () => {
          if (atLatest) setMessage(FUTURE_DATE_MESSAGE);
          else step(1);
        })}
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
      <View style={[styles.quickRow, { gap: space[8] }]}>
        {quick.map((q) => {
          const on = selected === q.date;
          const refused = refusal(q.date);
          return (
            <Pressable
              key={q.label}
              accessibilityRole="button"
              accessibilityState={{ disabled: refused !== null }}
              onPress={() => (refused !== null ? setMessage(refused) : onPick(q.date))}
              style={[
                styles.quick,
                {
                  borderRadius: radius.md,
                  borderColor: on ? colors.acc600 : colors.border,
                  backgroundColor: on ? colors.acc100 : 'transparent',
                },
              ]}
            >
              <Text style={{ color: on ? colors.acc600 : colors.n600, fontSize: type.body.size, fontWeight: refused === null ? '600' : '400' }}>{q.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View accessibilityLiveRegion="polite" style={{ minHeight: 18 }}>
        {message === '' ? null : (
          <Text style={{ textAlign: 'center', color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
            {message}
          </Text>
        )}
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
  quickRow: { flexDirection: 'row' },
  quick: { flex: 1, minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
