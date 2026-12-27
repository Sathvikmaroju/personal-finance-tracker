import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/** Shown when a read rejects (doc 20 §3: plain words, no cause). New copy. */
export const LOAD_FAILED = 'This could not be loaded. Try again.';

/** Brief §2.3: a scrolling screen clears the floating add button (56 dp) and 16 dp of air. The tab bar sits below the content. */
const FAB_CLEARANCE = 56 + 16;
/** Brief §2.4: content sits in a centred column of at most 560 dp on a tablet. */
const MAX_WIDTH = 560;

/** The scrolling body of a settings list screen (prototype 253: 16 dp padding, 22 dp between sections, snapped to 24 (brief §2.3)). */
export function ScreenBody({ children }: { children: ReactNode }) {
  const { colors, space } = useTheme();
  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.column,
          { padding: space[16], paddingBottom: space[16] + FAB_CLEARANCE, gap: space[24] },
        ]}
      >
        {children}
      </ScrollView>
    </View>
  );
}

/** The screen intro line (prototype 255: 15 / 22, `n600`). */
export function Intro({ children }: { children: string }) {
  const { colors, type } = useTheme();
  return <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{children}</Text>;
}

/**
 * A section heading with an optional aside (prototype 275-276, PC-12): 13 sp / 600, uppercase, 0.04 em tracking,
 * `n600`; the aside in `n500`. Followed by the section's content at the prototype's 10 dp gap (270), snapped to 12.
 */
export function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  const { colors, type, space } = useTheme();
  return (
    <View style={{ gap: space[12] }}>
      <View style={styles.headingRow}>
        <Text
          accessibilityRole="header"
          style={{
            flexShrink: 1,
            color: colors.n600,
            fontSize: type.caption.size,
            lineHeight: type.caption.lineHeight,
            fontWeight: '600',
            letterSpacing: type.caption.size * 0.04,
            textTransform: 'uppercase',
          }}
        >
          {title}
        </Text>
        {aside !== undefined ? (
          <Text
            style={{
              color: colors.n500,
              fontSize: type.caption.size,
              lineHeight: type.caption.lineHeight,
              fontVariant: ['tabular-nums'],
            }}
          >
            {aside}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  headingRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
});
