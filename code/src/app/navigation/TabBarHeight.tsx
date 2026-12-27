import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * The tab bar's resting height above the safe-area inset: 6 dp top padding, a 52 dp tab, 8 dp bottom padding
 * (`AppTabBar`). It is the first value before the bar is measured (brief §2.3, FX-25).
 */
export const DEFAULT_TAB_BAR_HEIGHT = 66;

/** C-02: the add button is a 56 dp circle. */
export const FAB_SIZE = 56;

/** The add button floats 8 dp above the measured tab bar (prototype 560). The toast sits above it. */
export function fabBottomOffset(tabBarHeight: number): number {
  return tabBarHeight + 8;
}

type TabBarHeight = { height: number; setHeight: (height: number) => void };

// A screen, toast or button used without a provider (a test, a story) reads the resting height and ignores reports.
const TabBarHeightContext = createContext<TabBarHeight>({ height: DEFAULT_TAB_BAR_HEIGHT, setHeight: () => {} });

/**
 * Holds the measured height of the tab bar so the add button, the toast and the screen bottoms clear it. At 200 %
 * text the tab labels wrap and the bar grows; a fixed number would then let them overlap it (FX-25).
 */
export function TabBarHeightProvider({ children }: { children: ReactNode }) {
  const [height, setHeightState] = useState(DEFAULT_TAB_BAR_HEIGHT);
  const setHeight = useCallback((next: number) => setHeightState(next), []);
  const value = useMemo(() => ({ height, setHeight }), [height, setHeight]);
  return <TabBarHeightContext.Provider value={value}>{children}</TabBarHeightContext.Provider>;
}

/** The tab bar height in dp, not counting the bottom safe-area inset (the reader adds that itself where it needs it). */
export function useTabBarHeight(): number {
  return useContext(TabBarHeightContext).height;
}

/** For `AppTabBar`: reports the measured height, not counting the bottom safe-area inset. */
export function useReportTabBarHeight(): (height: number) => void {
  return useContext(TabBarHeightContext).setHeight;
}

/** Room a scrolling screen leaves under its content: the tab bar, the 56 dp add button and 16 dp of air. */
export function useBottomClearance(): number {
  return useTabBarHeight() + FAB_SIZE + 16;
}
