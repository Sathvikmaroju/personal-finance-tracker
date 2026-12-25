import { useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type HostInstance } from 'react-native';
import type { HhMm, IsoDate } from '../../../domain/time';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { formatTime } from '../../format/dates';
import { useTheme } from '../../theme/ThemeProvider';

type Period = 'am' | 'pm';
type Fields = { hh: string; mm: string; period: Period };

/** Prototype 2307, and the brief's NC-4 (FX-30 d, D-21) for a time later than now on today. */
const HINT = 'Type the hour and minute. The time is optional.';
const RANGE_HINT = 'Enter an hour from 1 to 12 and a minute from 0 to 59';
export const FUTURE_TIME_MESSAGE = 'Choose a time that is not later than now';

/** Prototype 2296-2300: `HH:MM` in 24-hour form, or null when the hour is not 1-12 or the minute not 0-59. */
export function parseClock({ hh, mm, period }: Fields): HhMm | null {
  const h = /^\d{1,2}$/.test(hh) ? Number(hh) : NaN;
  const m = /^\d{1,2}$/.test(mm) ? Number(mm) : NaN;
  if (!(h >= 1 && h <= 12) || !(m >= 0 && m <= 59)) return null;
  const h24 = (h % 12) + (period === 'pm' ? 12 : 0);
  return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function fieldsOf(time: HhMm): Fields {
  const h = Number(time.slice(0, 2));
  return { hh: String(h % 12 === 0 ? 12 : h % 12), mm: time.slice(3, 5), period: h < 12 ? 'am' : 'pm' };
}

type Props = {
  visible: boolean;
  /** The time the entry holds now. */
  time: HhMm;
  /** The date the entry holds: a time later than `nowTime` is refused only when this is `today` (FX-30 d). */
  date: IsoDate;
  today: IsoDate;
  nowTime: HhMm;
  onSet: (time: HhMm) => void;
  onClose: () => void;
  /** The time button that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * S-06, C-09, P1-04 (prototype 813-834, 2283-2313): the "What time?" sheet. The hour and minute are typed, with no
 * dial, and AM or PM is a choice of two. Confirm names the time it sets. Today takes no time later than now (FX-30 d).
 */
export function TimeSheet({ visible, time, date, today, nowTime, onSet, onClose, returnFocusTo }: Props) {
  return (
    <BottomSheet visible={visible} title="What time?" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {visible ? <TimeForm time={time} later={date === today ? nowTime : null} onSet={onSet} onClose={onClose} /> : null}
    </BottomSheet>
  );
}

function TimeForm({ time, later, onSet, onClose }: { time: HhMm; later: HhMm | null; onSet: (time: HhMm) => void; onClose: () => void }) {
  const { colors, type, space, radius } = useTheme();
  const [fields, setFields] = useState<Fields>(() => fieldsOf(time));
  const set = (patch: Partial<Fields>) => setFields((f) => ({ ...f, ...patch }));

  const parsed = parseClock(fields);
  const tooLate = parsed !== null && later !== null && parsed > later;
  const valid = parsed !== null && !tooLate;
  const hint = parsed === null ? RANGE_HINT : tooLate ? FUTURE_TIME_MESSAGE : HINT;

  return (
    <View style={{ gap: space[16] }}>
      <View style={[styles.fieldsRow, { gap: space[8] }]}>
        <ClockField label="Hour" accessibilityLabel="Hour, 1 to 12" value={fields.hh} onChange={(hh) => set({ hh })} />
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ color: colors.n600, fontSize: type.figureLg.size, lineHeight: type.figureLg.lineHeight, fontWeight: '600' }}
        >
          :
        </Text>
        <ClockField label="Minute" accessibilityLabel="Minute, 0 to 59" value={fields.mm} onChange={(mm) => set({ mm })} />
        <View accessibilityRole="radiogroup" accessibilityLabel="AM or PM" style={{ gap: space[8], marginLeft: space[4] }}>
          {(['am', 'pm'] as const).map((p) => {
            const on = fields.period === p;
            return (
              <Pressable
                key={p}
                accessibilityRole="radio"
                accessibilityLabel={p.toUpperCase()}
                accessibilityState={{ checked: on }}
                onPress={() => set({ period: p })}
                style={[
                  styles.period,
                  { borderRadius: radius.md, backgroundColor: on ? colors.acc600 : 'transparent', borderColor: on ? colors.acc600 : colors.border },
                ]}
              >
                <Text style={{ color: on ? colors.onAccent : colors.n800, fontSize: type.body.size, fontWeight: '600' }}>
                  {p.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View accessibilityLiveRegion="polite">
        <Text
          style={{
            textAlign: 'center',
            color: valid ? colors.n600 : colors.att,
            fontSize: type.caption.size,
            lineHeight: type.caption.lineHeight,
          }}
        >
          {hint}
        </Text>
      </View>
      <Button
        label={valid ? `Set ${formatTime(parsed)}` : 'Enter a valid time'}
        softDisabled={!valid}
        onPress={() => {
          if (!valid) return;
          onSet(parsed);
          onClose();
        }}
      />
    </View>
  );
}

type FieldProps = { label: string; accessibilityLabel: string; value: string; onChange: (text: string) => void };

/** Prototype 816-826: a 84 dp wide, 64 dp high numeric box with a label above it. Digits only, two at most. */
function ClockField({ label, accessibilityLabel, value, onChange }: FieldProps) {
  const { colors, type, space, radius } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ alignItems: 'center', gap: space[4] }}>
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{label}</Text>
      <View style={{ margin: -2, borderWidth: 2, borderColor: focused ? colors.acc600 : 'transparent', borderRadius: radius.md + 2 }}>
        <TextInput
          accessibilityLabel={accessibilityLabel}
          value={value}
          onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, 2))}
          keyboardType="number-pad"
          maxLength={2}
          selectTextOnFocus
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[
            styles.input,
            { borderColor: colors.border, backgroundColor: colors.bg, borderRadius: radius.md, color: colors.n900, fontSize: type.figureLg.size },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fieldsRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', flexWrap: 'wrap' },
  input: { width: 84, minHeight: 64, borderWidth: 1, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] },
  period: { minWidth: 64, minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
