import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../components/Icon';
import { radiusFull } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';
import { useReportTabBarHeight } from './TabBarHeight';

/** Prototype 3029-3033 (Plan, 3032, joins in Phase 5): the glyph each tab draws. */
const TAB_GLYPH: Record<string, string> = {
  HomeTab: 'tab_home',
  TransactionsTab: 'tab_transactions',
  ReportsTab: 'tab_reports',
  SettingsTab: 'tab_settings',
};

/** PC-2 (prototype 1951-1964): a second re-tap of the active tab within this time resets its stack. */
const RESET_WINDOW_MS = 1500;

/**
 * C-01 (brief §3): the tab bar. A `tablist` of `tab` buttons, each a 36 x 26 pill with a 21 dp glyph and an
 * 11 sp label, at least 52 dp high. It is the `tabBar` of the bottom-tab navigator, and it emits `tabPress`
 * itself because a custom bar replaces the default one.
 *
 * Re-tap of the active tab (PC-2): the first press tells the stack not to pop, and scroll-to-top listeners
 * (`useScrollToTop`) still hear it; a second press within 1.5 s lets the stack pop to its root.
 */
export function AppTabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  const { colors, type, space } = useTheme();
  const lastRetap = useRef<Record<string, number>>({});
  const reportHeight = useReportTabBarHeight();

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel="Sections"
      // FX-25: at 200 % text the labels wrap and the bar grows; the add button, toast and screens follow the measure.
      // The bottom inset is not part of it: each reader adds the inset itself.
      onLayout={(event) => reportHeight(event.nativeEvent.layout.height - insets.bottom)}
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.divider,
          paddingTop: 6,
          paddingHorizontal: space[4],
          paddingBottom: 8 + insets.bottom,
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const label = descriptors[route.key]?.options.title ?? route.name;
        const color = focused ? colors.acc600 : colors.n600;

        const onPress = () => {
          const now = Date.now();
          const previous = lastRetap.current[route.key];
          const secondRetap = focused && previous !== undefined && now - previous <= RESET_WINDOW_MS;
          lastRetap.current[route.key] = focused && !secondRetap ? now : -Infinity;
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
            data: { behavior: { scrollToTop: focused, popToTop: secondRetap } },
          });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };

        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: focused }}
            onPress={onPress}
            style={[styles.tab, { gap: 3 }]}
          >
            <View style={[styles.pill, { backgroundColor: focused ? colors.acc100 : 'transparent' }]}>
              <Icon name={TAB_GLYPH[route.name] ?? 'other'} size={21} color={color} strokeWidth={1.7} />
            </View>
            <Text
              style={{
                fontSize: type.micro.size,
                lineHeight: type.micro.lineHeight,
                fontWeight: focused ? '600' : '400',
                color,
                textAlign: 'center',
              }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1 },
  tab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  pill: { width: 36, height: 26, borderRadius: radiusFull, alignItems: 'center', justifyContent: 'center' },
});
