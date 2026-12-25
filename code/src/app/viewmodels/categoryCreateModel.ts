/**
 * The create button of a new category (prototype 2445 and 3859), shared by the Create a category screen (S-20) and
 * the add sheet's inline create (S-04). The service's `category_name_used` stays the backstop if the name list is stale.
 */
export type CategoryNameState = 'ready' | 'empty' | 'taken';

/** The lower-cased, trimmed names of every category, system rows included: the unique index covers them all. */
export function takenCategoryNames(all: readonly { name: string }[]): ReadonlySet<string> {
  return new Set(all.map((c) => c.name.trim().toLowerCase()));
}

export function categoryNameState(name: string, taken: ReadonlySet<string>): CategoryNameState {
  const trimmed = name.trim();
  if (trimmed === '') return 'empty';
  return taken.has(trimmed.toLowerCase()) ? 'taken' : 'ready';
}

/** The button text. `emptyLabel` differs by screen: "Pick a name first" in Settings, "Type a name first" in the sheet. */
export function createButtonLabel(state: CategoryNameState, name: string, emptyLabel: string): string {
  if (state === 'ready') return `Create ${name.trim()}`;
  return state === 'taken' ? 'That name is taken' : emptyLabel;
}
