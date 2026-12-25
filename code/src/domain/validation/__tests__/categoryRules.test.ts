import type { Category } from '../../entities';
import { CATEGORY_NAME_MAX, validateCategoryUpdate, validateNewCategory, type NewCategoryDraft } from '../categoryRules';

const AT = '2026-08-16T12:00:00+05:30';
const stored: Category = {
  id: 'cat-1',
  name: 'Pets',
  icon: 'other',
  kind: 'out',
  essentialDefault: false,
  repeatingDefault: false,
  isSystem: false,
  sortOrder: 20,
  createdAt: AT,
  updatedAt: AT,
};
const draft = (over: Partial<NewCategoryDraft> = {}): NewCategoryDraft => ({
  name: 'Pets',
  icon: 'other',
  kind: 'out',
  essentialDefault: false,
  repeatingDefault: false,
  ...over,
});
const ruleOf = (r: { ok: boolean; error?: { rule: string } }) => (r.ok ? 'ok' : r.error!.rule);

describe('validateNewCategory', () => {
  test('trims the name and keeps the rest', () => {
    const r = validateNewCategory(draft({ name: '  Pets  ' }), []);
    expect(r).toEqual({ ok: true, value: draft({ name: 'Pets' }) });
  });

  test('BD-15: 40 characters pass, 41 and an empty name are category_name_length', () => {
    expect(CATEGORY_NAME_MAX).toBe(40);
    expect(ruleOf(validateNewCategory(draft({ name: 'x'.repeat(40) }), []))).toBe('ok');
    expect(ruleOf(validateNewCategory(draft({ name: 'x'.repeat(41) }), []))).toBe('category_name_length');
    expect(ruleOf(validateNewCategory(draft({ name: '   ' }), []))).toBe('category_name_length');
  });

  test('length counts characters, not UTF-16 units', () => {
    expect(ruleOf(validateNewCategory(draft({ name: '\u{1F436}'.repeat(40) }), []))).toBe('ok');
    expect(ruleOf(validateNewCategory(draft({ name: '\u{1F436}'.repeat(41) }), []))).toBe('category_name_length');
  });

  test('a name used in any case is category_name_used', () => {
    expect(ruleOf(validateNewCategory(draft({ name: 'PETS' }), ['pets']))).toBe('category_name_used');
    expect(ruleOf(validateNewCategory(draft({ name: 'Pets' }), [' Pets ']))).toBe('category_name_used');
  });

  test('an unknown icon is icon_unknown', () => {
    expect(ruleOf(validateNewCategory(draft({ icon: 'rocket' }), []))).toBe('icon_unknown');
  });

  test('flags on a money-in category are flags_out_only; false flags are fine', () => {
    expect(ruleOf(validateNewCategory(draft({ kind: 'in', repeatingDefault: true }), []))).toBe('flags_out_only');
    expect(ruleOf(validateNewCategory(draft({ kind: 'in', essentialDefault: true }), []))).toBe('flags_out_only');
    expect(ruleOf(validateNewCategory(draft({ kind: 'in' }), []))).toBe('ok');
  });
});

describe('validateCategoryUpdate', () => {
  test('a system category is system_category, whatever the edit', () => {
    expect(ruleOf(validateCategoryUpdate({ ...stored, isSystem: true }, { name: 'New' }, []))).toBe('system_category');
    expect(ruleOf(validateCategoryUpdate({ ...stored, isSystem: true }, {}, []))).toBe('system_category');
  });

  test('keeps omitted fields and returns the merged fields', () => {
    const r = validateCategoryUpdate(stored, { name: ' Pet care ', essentialDefault: true }, []);
    expect(r).toEqual({ ok: true, value: { name: 'Pet care', icon: 'other', essentialDefault: true, repeatingDefault: false } });
  });

  test('a category may re-case its own name (the caller leaves its own name out of the list)', () => {
    expect(ruleOf(validateCategoryUpdate(stored, { name: 'PETS' }, ['Food']))).toBe('ok');
    expect(ruleOf(validateCategoryUpdate(stored, { name: 'food' }, ['Food']))).toBe('category_name_used');
  });

  test('length, icon and flag rules apply to the merged result', () => {
    expect(ruleOf(validateCategoryUpdate(stored, { name: 'x'.repeat(41) }, []))).toBe('category_name_length');
    expect(ruleOf(validateCategoryUpdate(stored, { icon: 'rocket' }, []))).toBe('icon_unknown');
    expect(ruleOf(validateCategoryUpdate({ ...stored, kind: 'in' }, { repeatingDefault: true }, []))).toBe('flags_out_only');
  });
});
