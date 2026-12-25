import type { AccountSubtype } from './entities';

/**
 * The icon set: the prototype `iconPath` keys (lines 1355-1378) plus `tag` (doc 03 §14), drawn as
 * `other`. The system categories interest and not_recorded use their own glyphs (BD-45).
 */
export const ICON_KEYS = [
  'food',
  'eating_out',
  'transport',
  'home_rent',
  'bills',
  'health',
  'shopping',
  'entertainment',
  'subs',
  'family',
  'emi',
  'other',
  'interest',
  'not_recorded',
  'salary',
  'other_income',
  'move',
  'back',
  'bank',
  'cash',
  'wallet',
  'card',
  'tag',
] as const;

export type IconKey = (typeof ICON_KEYS)[number];

export function isIconKey(s: string): s is IconKey {
  return (ICON_KEYS as readonly string[]).includes(s);
}

/** Default account glyph per subtype. Savings reuses the bank glyph: the prototype has none (BD-44). */
export function accountIconForSubtype(subtype: AccountSubtype): IconKey {
  switch (subtype) {
    case 'cash':
      return 'cash';
    case 'upi_wallet':
      return 'wallet';
    case 'card':
      return 'card';
    case 'bank':
    case 'savings':
    case 'loan':
      return 'bank';
    case 'system':
      return 'tag';
  }
}
