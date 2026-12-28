import type { CategoryId, CategoryKind } from './entities';
import type { IconKey } from './icons';

export interface DefaultCategory {
  readonly id: CategoryId;
  readonly name: string;
  readonly kind: CategoryKind;
  readonly essentialDefault: boolean;
  readonly repeatingDefault: boolean;
  readonly icon: IconKey;
}

const out = (
  id: CategoryId,
  name: string,
  icon: IconKey,
  essentialDefault = false,
  repeatingDefault = false,
): DefaultCategory => ({
  id,
  name,
  icon,
  kind: 'out',
  essentialDefault,
  repeatingDefault,
});
const income = (id: CategoryId, name: string, icon: IconKey): DefaultCategory => ({
  id,
  name,
  icon,
  kind: 'in',
  essentialDefault: false,
  repeatingDefault: false,
});

/**
 * User categories seeded on first open, in doc 03 §2 order.
 * Flags follow the prototype (lines 1056-1066) for spending only; icons are the prototype's category ids (BD-20); "EMI & Loans" stays (BD-21).
 * The ids are fixed so that a CSV from one new install imports into another (Phase 7 T03, OQ7-3): never change one.
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  out('7f200e44-4537-4bc1-b8f5-5b442ce79d2f', 'Food & Groceries', 'food', true),
  out('6f7237ae-511f-4e0e-8d16-750902ac687e', 'Eating Out', 'eating_out'),
  out('585ade7a-ad3a-42e2-91cb-9f111ea5d891', 'Transport', 'transport'),
  out('83921945-2d34-49bb-b2a4-95d654b8a28a', 'Home & Rent', 'home_rent', true, true),
  out('aa179796-731a-43d1-8eda-b072af27bd8e', 'Bills & Utilities', 'bills', true, true),
  out('8cfec9da-5270-4962-8996-d1f962bce603', 'Health', 'health', true),
  out('9ede68c7-3795-49f7-aaaf-a9534ce4f4d4', 'Shopping', 'shopping'),
  out('e40ca3fb-028b-4cc7-9c99-5f52ecb3e874', 'Entertainment', 'entertainment'),
  out('617037a3-d4b9-483b-9129-105f69fa4e23', 'Subscriptions', 'subs', false, true),
  out('04d7ae3d-8347-44c4-97f4-4934d0901844', 'Family & Gifts', 'family'),
  out('0099f10f-2642-48f1-a687-15a1dc91cc93', 'EMI & Loans', 'emi', true, true),
  out('354221b1-9bd0-4275-a923-339ec68fd5b4', 'Other', 'other'),
  income('113c1763-283f-4d20-bbde-b1a0954450cc', 'Salary', 'salary'),
  income('7a8e8180-c814-49bd-a270-de5186e60b61', 'Other Income', 'other_income'),
];
