import { CategoryBar } from './CategoryBar';

type Props = {
  name: string;
  /** Spent, already formatted by the money formatter. */
  amountText: string;
  /** "{x} left of {limit}" or "{x} over {limit}", already formatted. */
  sub: string;
  /** The limits report's "{x} over", "Ahead of pace" or "On pace" (prototype 3431). */
  aside?: string;
  /** 0 to 1, from the domain; never computed from amounts here. */
  fill: number;
  /** The pace marker's place, from the domain; null before day 5 (T-44). */
  markerAt: number | null;
  over: boolean;
  /** Ahead of pace, on the limits report only (prototype 3429). */
  warn: boolean;
  /** With it the bar is one button; without it, plain text. */
  onPress?: () => void;
  /**
   * The figures, from the view model: "{name}, S of L, P per cent" (doc 12 L99). The bar speaks this and then its
   * aside; an over bar with no aside speaks its sub, which holds the over amount.
   */
  accessibilityLabel: string;
};

/** C-14: a spending limit's progress with its pace marker (prototype 283-301, 3427-3434; brief §2, ND5-1). */
export function LimitBar({ fill, over, warn, accessibilityLabel, ...bar }: Props) {
  return (
    <CategoryBar
      {...bar}
      widthRatio={fill}
      hatched={false}
      tone={over || warn ? 'att' : 'strong'}
      accessibilityLabel={[accessibilityLabel, bar.aside ?? (over ? bar.sub : undefined)].filter(Boolean).join(', ')}
    />
  );
}
