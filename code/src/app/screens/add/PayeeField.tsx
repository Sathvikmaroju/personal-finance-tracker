import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { normalizePayeeName, PAYEE_CHIP_LIMIT, PAYEE_SUGGEST_MIN_CHARS, type Payee } from '../../../domain/payees';
import { charLength } from '../../../domain/validation/accountRules';
import { PressOverlay } from '../../components/PressOverlay';
import { TextField } from '../../components/TextField';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { radiusFull } from '../../theme/tokens';

type Props = {
  value: string;
  /** The recent payees from the pre-warm cache: the chips on an empty field, and a sync lookup for short names. */
  recent: readonly Payee[];
  /**
   * The text changed (`known` is null), a known payee was typed in full, or a chip was tapped (`known` is that payee).
   * The caller decides whether the payee's usual category fits the entry (G-33).
   */
  onChange: (name: string, known: Payee | null) => void;
  /** The add sheet asks "Who did you pay?"; the bill form has its own example. */
  placeholder?: string;
  /** Rendered between the payee input and the chip row (prototype 664-672: Payee, Note, then the chips). */
  children?: ReactNode;
};

/** Doc 21: wait this long after the last key before reading suggestions. */
const SUGGEST_DEBOUNCE_MS = 200;

const sameName = (a: string, b: string) => normalizePayeeName(a) === normalizePayeeName(b);

/**
 * C-08, G-33, ND-3 (prototype 664, 666-672): the payee input and its chip row. An empty field shows up to six recent
 * payees. From three typed characters the row shows the payees that start with the text, most used first, and the
 * count is announced. A payee typed in full (any case) counts as a known payee, so its usual category can fill in.
 */
export function PayeeField({ value, recent, onChange, placeholder = 'Who did you pay?', children }: Props) {
  const { colors, type, space } = useTheme();
  const services = useServices();
  const [found, setFound] = useState<{ for: string; payees: readonly Payee[] }>({ for: '', payees: [] });
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  // Doc 21: one read after the typing pauses, not one per key. The exact name is looked up on its own, so a payee typed
  // in full is found even when it ranks outside the top suggestions of a common prefix.
  useEffect(() => {
    if (normalizePayeeName(value) === '') return;
    let current = true;
    const timer = setTimeout(() => {
      const wantsList = charLength(normalizePayeeName(value)) >= PAYEE_SUGGEST_MIN_CHARS;
      Promise.all([wantsList ? services.payees.suggest(value, PAYEE_CHIP_LIMIT) : Promise.resolve([]), services.payees.findByName(value)])
        .then(([payees, exact]) => {
          // A late answer for text that has changed since is dropped.
          if (!current || latest.current.value !== value) return;
          setFound({ for: value, payees });
          if (exact !== null) latest.current.onChange(value, exact);
        })
        .catch(() => {
          // Suggestions are a convenience: the field still works without them.
          if (current) setFound({ for: value, payees: [] });
        });
    }, SUGGEST_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [value, services]);

  const typing = value !== '';
  const suggestions =
    typing && found.for === value
      ? found.payees.filter((p) => p.timesUsed > 0 && !sameName(p.name, value))
      : [];
  const chips = typing ? suggestions : recent.filter((p) => p.timesUsed > 0).slice(0, PAYEE_CHIP_LIMIT);

  return (
    <View style={{ gap: space[8] }}>
      <TextField
        label="Payee"
        placeholder={placeholder}
        value={value}
        accessibilityState={{ expanded: typing && chips.length > 0 }}
        onChangeText={(text) => onChange(text, recent.find((p) => sameName(p.name, text)) ?? null)}
      />
      {children}
      {chips.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[8] }}>
          {chips.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={p.name}
              onPress={() => onChange(p.name, p)}
              style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.bg, paddingHorizontal: space[16] }]}
            >
              {({ pressed }) => (
                <>
                  <PressOverlay pressed={pressed} radius={radiusFull} />
                  <Text style={{ color: colors.n800, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{p.name}</Text>
                </>
              )}
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {/* One element for the whole life of the field, so a screen reader sees its text change (empty when there is no list). */}
      <Text testID="payee-suggestion-count" accessibilityLiveRegion="polite" style={styles.count}>
        {typing && chips.length > 0 ? (chips.length === 1 ? '1 suggestion' : `${chips.length} suggestions`) : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: 48, borderRadius: radiusFull, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  // Spoken, not seen: a 1 dp box keeps it in the accessibility tree.
  count: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0.01 },
});
