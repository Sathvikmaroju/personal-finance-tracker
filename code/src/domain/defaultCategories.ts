import type { CategoryKind } from './entities';

export interface DefaultCategory {
  readonly name: string;
  readonly kind: CategoryKind;
  readonly essentialDefault: boolean;
  readonly repeatingDefault: boolean;
}

const out = (name: string, essentialDefault = false, repeatingDefault = false): DefaultCategory => ({
  name,
  kind: 'out',
  essentialDefault,
  repeatingDefault,
});
const income = (name: string): DefaultCategory => ({
  name,
  kind: 'in',
  essentialDefault: false,
  repeatingDefault: false,
});

/**
 * User categories seeded on first open, in doc 03 §2 order.
 * Flags follow the prototype (lines 1056-1066) for spending only (BD-20); "EMI & Loans" stays (BD-21).
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  out('Food & Groceries', true),
  out('Eating Out'),
  out('Transport'),
  out('Home & Rent', true, true),
  out('Bills & Utilities', true, true),
  out('Health', true),
  out('Shopping'),
  out('Entertainment'),
  out('Subscriptions', false, true),
  out('Family & Gifts'),
  out('EMI & Loans', true, true),
  out('Other'),
  income('Salary'),
  income('Other Income'),
];
