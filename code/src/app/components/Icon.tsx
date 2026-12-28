import Svg, { Path } from 'react-native-svg';
import { ICON_KEYS, type IconKey } from '../../domain/icons';

/**
 * The prototype `iconPath` data (lines 1355-1377), copied unchanged (brief §4, BD-32): one 24 dp
 * outline path per key. `tag` has no path of its own: doc 03 §14 draws it as `other`.
 */
const ICON_PATHS = {
  food: 'M6 8h12l-1.2 11.5H7.2z M9.2 8V5.6a2.8 2.8 0 0 1 5.6 0V8',
  eating_out: 'M6 3.5v6a2 2 0 0 0 4 0v-6 M8 9.5V20.5 M17.2 3.5c-1.4 1.9-2 3.8-2 5.6h4c0-1.8-.6-3.7-2-5.6z M17.2 9.1V20.5',
  transport: 'M5 16.5h14 M4.5 16.5v-4l2-4.8h11l2 4.8v4 M7.6 16.5v2.2 M16.4 16.5v2.2 M7 12.5h10',
  home_rent: 'M4 11.2l8-6.7 8 6.7 M6.4 10v9.6h11.2V10',
  bills: 'M7 3.5h10v17l-2.5-1.8-2.5 1.8-2.5-1.8L7 20.5z M10 8.6h4 M10 12.4h4',
  health: 'M12 4.4a7.6 7.6 0 1 1 0 15.2 7.6 7.6 0 0 1 0-15.2z M12 8.6v6.8 M8.6 12h6.8',
  shopping: 'M6 8.4h12l-1 11.4H7z M9.4 8.4V6.2a2.6 2.6 0 0 1 5.2 0v2.2 M6 12h12',
  entertainment: 'M4.5 8.4h15v2.6a2 2 0 0 0 0 4v2.6h-15V15a2 2 0 0 0 0-4z M10.4 10.4l3.8 2-3.8 2z',
  subs: 'M4.6 10.6a7.4 7.4 0 0 1 12.6-3.4l2.2 2.2 M19.4 13.4a7.4 7.4 0 0 1-12.6 3.4l-2.2-2.2 M19.4 4.6v4.8h-4.8 M4.6 19.4v-4.8h4.8',
  family:
    'M9.2 11.4a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2z M3.4 20.2c0-3 2.6-4.9 5.8-4.9s5.8 1.9 5.8 4.9 M17 10a2.6 2.6 0 1 0 0-5.2 M17.4 14.6c2.2.3 3.6 1.9 3.6 4.2',
  emi: 'M3.4 10.2L12 5.2l8.6 5 M5.6 10.6v8.2 M9.6 10.6v8.2 M14.4 10.6v8.2 M18.4 10.6v8.2 M3.4 20.4h17.2',
  other: 'M12 4.4a7.6 7.6 0 1 1 0 15.2 7.6 7.6 0 0 1 0-15.2z M8.4 12h.02 M12 12h.02 M15.6 12h.02',
  interest: 'M6.2 18.4L17.8 5.6 M7.6 9.4a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2z M16.4 18.8a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2z',
  not_recorded:
    'M12 4.4a7.6 7.6 0 1 1 0 15.2 7.6 7.6 0 0 1 0-15.2z M9.9 9.8a2.3 2.3 0 1 1 3.2 2.2c-.7.3-1.1 1-1.1 1.8 M12 16.6h.02',
  salary: 'M4.4 8.6h15.2v10.8H4.4z M4.4 8.6L7 4.6h10l2.6 4 M12 11v5 M9.6 13.6L12 16l2.4-2.4',
  other_income: 'M12 4.4a7.6 7.6 0 1 1 0 15.2 7.6 7.6 0 0 1 0-15.2z M12 8.2v7.6 M8.2 12h7.6',
  move: 'M4.4 9h13l-3-3 M19.6 15h-13l3 3',
  back: 'M19.4 12a7.4 7.4 0 1 1-2.2-5.2 M17.2 3.4v3.6h-3.6',
  bank: 'M3.4 10.2L12 5.2l8.6 5 M5.6 10.6v8.2 M18.4 10.6v8.2 M3.4 20.4h17.2',
  cash: 'M3.6 7.4h16.8v9.2H3.6z M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  wallet: 'M4 7.4h13.4a2.6 2.6 0 0 1 2.6 2.6v6.6a2.6 2.6 0 0 1-2.6 2.6H4z M4 7.4v11.8 M16.6 13.4h.02',
  card: 'M3.6 6.6h16.8v10.8H3.6z M3.6 10.4h16.8 M7 14.4h3.4',
} as const satisfies Record<Exclude<IconKey, 'tag'>, string>;

/**
 * Glyphs that are not category or account icons (brief §4). The tab glyphs are prototype lines 3029 to
 * 3033 (Home is the `home_rent` path); `all` is the "All categories" tile (2882);
 * `chevron_back` is the header back arrow, drawn as a path because the prototype draws it with borders (89);
 * `chevron_right`, `plus`, `close` and `check` are the row chevron, FAB "+", sheet "x" and option check the prototype
 * also draws with borders or text (133, 560, 572, 705); `calendar` and `clock` are the When row glyphs (655, 660).
 */
const EXTRA_PATHS = {
  tab_home: ICON_PATHS.home_rent,
  tab_transactions: 'M4.4 8.6h13l-3-3 M19.6 15.4h-13l3 3',
  tab_reports: 'M4.4 19.6V11 M9.6 19.6V5.6 M14.8 19.6v-6 M20 19.6V8.4',
  tab_plan: 'M12 4.4a7.6 7.6 0 1 1 0 15.2 7.6 7.6 0 0 1 0-15.2z M12 8.2V12l2.8 2',
  tab_settings:
    'M12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z M19.2 14.2a1.6 1.6 0 0 0 .3 1.8l.1.1a1.9 1.9 0 1 1-2.7 2.7l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.2a1.9 1.9 0 1 1-3.8 0v-.1a1.6 1.6 0 0 0-2.7-1.2l-.1.1a1.9 1.9 0 1 1-2.7-2.7l.1-.1a1.6 1.6 0 0 0-1.1-2.7h-.2a1.9 1.9 0 1 1 0-3.8h.1a1.6 1.6 0 0 0 1.2-2.7l-.1-.1a1.9 1.9 0 1 1 2.7-2.7l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5v-.2a1.9 1.9 0 1 1 3.8 0v.1a1.6 1.6 0 0 0 2.7 1.2l.1-.1a1.9 1.9 0 1 1 2.7 2.7l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.2a1.9 1.9 0 1 1 0 3.8h-.1a1.6 1.6 0 0 0-1.5 1z',
  all: 'M5 5h5v5H5z M14 5h5v5h-5z M5 14h5v5H5z M14 14h5v5h-5z',
  chevron_back: 'M15 5l-7 7 7 7',
  chevron_right: 'M9 5l7 7-7 7',
  plus: 'M12 5v14 M5 12h14',
  close: 'M6 6l12 12 M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  calendar: 'M4.6 6.4h14.8v13H4.6z M8.4 4v4 M15.6 4v4 M4.6 10.4h14.8',
  clock: 'M12 4.4a7.6 7.6 0 1 1 0 15.2 7.6 7.6 0 0 1 0-15.2z M12 8.2V12l2.8 2',
} as const;

export type ExtraGlyph = keyof typeof EXTRA_PATHS;
export type IconName = IconKey | ExtraGlyph;
type Drawn = keyof typeof ICON_PATHS | ExtraGlyph;

const PATHS: Record<Drawn, string> = { ...ICON_PATHS, ...EXTRA_PATHS };

/** The glyph an icon name draws: an unknown name, and `tag`, draw `other`. */
export function resolveGlyph(name: string): Drawn {
  return Object.prototype.hasOwnProperty.call(PATHS, name) ? (name as Drawn) : 'other';
}

/** Every glyph the app can draw, for tests. */
export const DRAWN_GLYPHS: readonly Drawn[] = [
  ...ICON_KEYS.filter((k): k is Exclude<IconKey, 'tag'> => k !== 'tag'),
  ...(Object.keys(EXTRA_PATHS) as ExtraGlyph[]),
];

type Props = {
  /** An `ICON_KEYS` key or an extra glyph. Anything else draws `other`. */
  name: IconName | (string & {});
  size: number;
  color: string;
  /** Prototype strokes: 1.6 for category and account icons (list, row, tile), 1.7 for tab glyphs. */
  strokeWidth?: number;
};

/**
 * Draws one outline glyph with `react-native-svg` (BD-32). It is decorative: a glyph beside text hides
 * from the accessibility tree, and a glyph standing alone gets its label from the control around it (brief §4).
 */
export function Icon({ name, size, color, strokeWidth = 1.6 }: Props) {
  const glyph = resolveGlyph(name);
  return (
    <Svg
      testID={`icon-${glyph}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path d={PATHS[glyph]} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
