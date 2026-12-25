/**
 * Category rules (doc 03 §2; BD-15: names of 1 to 40 characters; S-47; T-101). Pure domain code.
 */
import type { Category, CategoryKind } from '../entities';
import { isIconKey } from '../icons';
import { constraintViolation, validationError } from '../errors';
import { err, ok, type Result } from '../result';
import { charLength } from './accountRules';

export const CATEGORY_NAME_MAX = 40;

export interface NewCategoryDraft {
  name: string;
  icon: string;
  kind: CategoryKind;
  essentialDefault: boolean;
  repeatingDefault: boolean;
}

/** What an edit may change. `kind` never changes: a category moving between in and out would flip its transactions. */
export interface CategoryEdit {
  name?: string;
  icon?: string;
  essentialDefault?: boolean;
  repeatingDefault?: boolean;
}

export type EditedCategoryFields = Pick<Category, 'name' | 'icon' | 'essentialDefault' | 'repeatingDefault'>;

/**
 * Validates the fields of a category in a fixed order: name length, name used, icon, flags. `otherNames` are the
 * names of every other category, system rows included: the unique index covers all rows (`uq_categories_name`).
 * Returns the name trimmed (`ck_categories_name`).
 */
function validateFields(d: NewCategoryDraft, otherNames: readonly string[]): Result<NewCategoryDraft> {
  const name = d.name.trim();
  const n = charLength(name);
  if (n < 1 || n > CATEGORY_NAME_MAX) return err(validationError('name', 'category_name_length'));
  const wanted = name.toLowerCase();
  if (otherNames.some((existing) => existing.trim().toLowerCase() === wanted)) return err(validationError('name', 'category_name_used'));
  if (!isIconKey(d.icon)) return err(validationError('icon', 'icon_unknown'));
  // `ck_categories_essential_default` and `ck_categories_repeating_default`: the flags exist for spending only.
  if (d.kind !== 'out' && (d.essentialDefault || d.repeatingDefault)) return err(validationError('essentialDefault', 'flags_out_only'));
  return ok({ ...d, name });
}

export function validateNewCategory(d: NewCategoryDraft, existingNames: readonly string[]): Result<NewCategoryDraft> {
  return validateFields(d, existingNames);
}

/**
 * Validates an edit of `stored`. A system category is refused outright (T-101). `otherNames` are the names of the
 * categories other than `stored`, so a category can keep or re-case its own name.
 */
export function validateCategoryUpdate(
  stored: Category,
  edit: CategoryEdit,
  otherNames: readonly string[],
): Result<EditedCategoryFields> {
  if (stored.isSystem) return err(constraintViolation('system_category'));
  const merged = validateFields(
    {
      name: edit.name ?? stored.name,
      icon: edit.icon ?? stored.icon,
      kind: stored.kind,
      essentialDefault: edit.essentialDefault ?? stored.essentialDefault,
      repeatingDefault: edit.repeatingDefault ?? stored.repeatingDefault,
    },
    otherNames,
  );
  if (!merged.ok) return merged;
  const { name, icon, essentialDefault, repeatingDefault } = merged.value;
  return ok({ name, icon, essentialDefault, repeatingDefault });
}
