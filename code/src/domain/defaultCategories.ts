import type { CategoryKind } from './entities';
import type { IconKey } from './icons';

export interface DefaultCategory {
  readonly name: string;
  readonly kind: CategoryKind;
  readonly essentialDefault: boolean;
  readonly repeatingDefault: boolean;
  readonly icon: IconKey;
}

const out = (name: string, icon: IconKey, essentialDefault = false, repeatingDefault = false): DefaultCategory => ({
  name,
  icon,
  kind: 'out',
  essentialDefault,
  repeatingDefault,
});
const income = (name: string, icon: IconKey): DefaultCategory => ({
  name,
  icon,
  kind: 'in',
  essentialDefault: false,
  repeatingDefault: false,
});

/**
 * User categories seeded on first open, in doc 03 §2 order.
 * Flags follow the prototype (lines 1056-1066) for spending only; icons are the prototype's category ids (BD-20); "EMI & Loans" stays (BD-21).
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  out('Food & Groceries', 'food', true),
  out('Eating Out', 'eating_out'),
  out('Transport', 'transport'),
  out('Home & Rent', 'home_rent', true, true),
  out('Bills & Utilities', 'bills', true, true),
  out('Health', 'health', true),
  out('Shopping', 'shopping'),
  out('Entertainment', 'entertainment'),
  out('Subscriptions', 'subs', false, true),
  out('Family & Gifts', 'family'),
  out('EMI & Loans', 'emi', true, true),
  out('Other', 'other'),
  income('Salary', 'salary'),
  income('Other Income', 'other_income'),
];
