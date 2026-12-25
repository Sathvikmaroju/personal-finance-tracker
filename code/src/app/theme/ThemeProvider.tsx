import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  colorTokens,
  radius,
  space,
  typeTokens,
  type ColorTokens,
  type Palette,
  type ThemeMode,
} from './tokens';

export type Theme = {
  palette: Palette;
  mode: ThemeMode;
  colors: ColorTokens;
  type: typeof typeTokens;
  space: typeof space;
  radius: typeof radius;
};

function build(palette: Palette, mode: ThemeMode): Theme {
  return { palette, mode, colors: colorTokens[palette][mode], type: typeTokens, space, radius };
}

const ThemeContext = createContext<Theme>(build('sage', 'light'));

/** Defaults are the stored preference defaults: sage, light (no control in Phase 2, G-60). */
export function ThemeProvider({
  palette = 'sage',
  theme = 'light',
  children,
}: {
  palette?: Palette;
  theme?: ThemeMode;
  children: ReactNode;
}) {
  const value = useMemo(() => build(palette, theme), [palette, theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
