import { useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import { MAX_DUE_DAY } from '../../domain/planning';
import type { IsoDate } from '../../domain/time';
import { formatDate, FULL_MONTHS } from '../format/dates';
import { useTheme } from '../theme/ThemeProvider';
import { BottomSheet } from './BottomSheet';
import { MonthGrid, type MonthView } from './MonthGrid';

type Props = {
  visible: boolean;
  /** The chosen next due date, or null before one is chosen (OQ5-3). */
  value: IsoDate | null;
  min: IsoDate;
  max: IsoDate;
  onPick: (date: IsoDate) => void;
  onClose: () => void;
  /** Default "Next due date". */
  title?: string;
  /** Lets days 29 to 31 be chosen, for a date that does not repeat (the export period). Opens on `max` with no value. */
  anyDay?: boolean;
  /** The row that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * "Next due date" (brief §5.6, ND5-5, P5-6): a month calendar where days 29 to 31 and days outside `[min, max]` cannot
 * be chosen (PL5-25). The month view is rebuilt each time the sheet opens.
 */
export function DueDateSheet({ visible, value, min, max, onPick, onClose, title = 'Next due date', anyDay = false, returnFocusTo }: Props) {
  return (
    <BottomSheet visible={visible} title={title} onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {visible ? <Calendar value={value} min={min} max={max} anyDay={anyDay} onPick={onPick} /> : null}
    </BottomSheet>
  );
}

function Calendar({ value, min, max, anyDay, onPick }: Pick<Props, 'value' | 'min' | 'max' | 'anyDay' | 'onPick'>) {
  const { colors, type, space } = useTheme();
  const [view, setView] = useState<MonthView>(() => {
    const start = value ?? (anyDay ? max : min);
    return { year: Number(start.slice(0, 4)), month: Number(start.slice(5, 7)) };
  });
  const yearMonth = `${view.year}-${String(view.month).padStart(2, '0')}`;
  const off = (iso: IsoDate, day: number) => (!anyDay && day > MAX_DUE_DAY) || iso < min || iso > max;

  return (
    <View style={{ gap: space[12] }}>
      <MonthGrid
        view={view}
        onView={setView}
        previousOff={yearMonth <= min.slice(0, 7)}
        nextOff={yearMonth >= max.slice(0, 7)}
        day={(iso, day) => {
          const refused = off(iso, day);
          const selected = iso === value;
          return {
            label: refused
              ? `${formatDate(iso, iso, { relative: false })}, not available`
              : `${day} ${FULL_MONTHS[view.month - 1]} ${view.year}${selected ? ', selected' : ''}`,
            off: refused,
            selected,
          };
        }}
        onDay={(iso) => {
          if (!off(iso, Number(iso.slice(8)))) onPick(iso);
        }}
      />
      {anyDay ? null : (
        <Text style={{ textAlign: 'center', color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
          Days 29 to 31 cannot be chosen. Repeats follow this date.
        </Text>
      )}
    </View>
  );
}
