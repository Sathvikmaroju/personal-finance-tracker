import { useWindowDimensions } from 'react-native';

/** Below this many dp per unit of text scale, a row cannot hold a name and an amount side by side (D-11, BD-15). */
const NARROW_WIDTH = 300;

/** True on a small phone or at large text, where a row puts its amount under the name. */
export function useNarrowLayout(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return width / fontScale < NARROW_WIDTH;
}
