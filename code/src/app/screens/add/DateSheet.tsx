import { useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { ERROR_MESSAGES } from '../../../domain/errors';
import { addDays } from '../../../domain/listing';
import type { IsoDate } from '../../../domain/time';
import { BottomSheet } from '../../components/BottomSheet';
import { MonthGrid, type MonthView } from '../../components/MonthGrid';
import { FULL_MONTHS } from '../../format/dates';
import { useTheme } from '../../theme/ThemeProvider';

/** Prototype 2259 is the validator's `date_in_future` text (D-21). */
const FUTURE_DATE_MESSAGE = ERROR_MESSAGES.date_in_future!;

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
  const [view, setView] = useState<MonthView>({ year: Number(selected.slice(0, 4)), month: Number(selected.slice(5, 7)) });
  const [message, setMessage] = useState('');

  const yearMonth = `${view.year}-${String(view.month).padStart(2, '0')}`;
  const atLatest = yearMonth >= today.slice(0, 7);
  const atEarliest = minDate !== undefined && yearMonth <= minDate.slice(0, 7);
  /** Why a day cannot be chosen, or null when it can. */
  const refusal = (iso: IsoDate) =>
    iso > today ? FUTURE_DATE_MESSAGE : minDate !== undefined && iso < minDate ? ERROR_MESSAGES.back_before_parent! : null;

  const quick = [
    { label: 'Today', date: today },
    { label: 'Yesterday', date: addDays(today, -1) },
  ];

  return (
    <View style={{ gap: space[12] }}>
      <MonthGrid
        view={view}
        onView={(next) => {
          // Stepping back clears the message; stepping forward keeps it.
          if (next.year * 12 + next.month < view.year * 12 + view.month) setMessage('');
          setView(next);
        }}
        previousOff={atEarliest}
        nextOff={atLatest}
        // A press on a disabled arrow still arrives: it says why.
        onPreviousOff={() => setMessage(ERROR_MESSAGES.back_before_parent!)}
        onNextOff={() => setMessage(FUTURE_DATE_MESSAGE)}
        day={(iso, day) => {
          const off = refusal(iso) !== null;
          const on = iso === selected;
          const isToday = iso === today;
          return {
            label: `${day} ${FULL_MONTHS[view.month - 1]} ${view.year}${isToday ? ', today' : ''}${on ? ', selected' : ''}${off ? ', not available' : ''}`,
            off,
            selected: on,
            today: isToday,
          };
        }}
        onDay={(iso) => {
          // A press on a disabled day still arrives: it says why the day cannot be chosen.
          const refused = refusal(iso);
          if (refused !== null) setMessage(refused);
          else onPick(iso);
        }}
      />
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
  quickRow: { flexDirection: 'row' },
  quick: { flex: 1, minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
