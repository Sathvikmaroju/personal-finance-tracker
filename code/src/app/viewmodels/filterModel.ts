/**
 * The filter and search state of the Transactions list (S-10, G-65, BD-40, doc 17 §1 to §2). Plain data and one small
 * hook; no service call, no money.
 *
 * What it holds: the filter the query service reads (period, kind, account, category, payee, "include archived"), the
 * committed search text, and the raw text of the search field. The service gets the committed text only: it follows
 * the field 250 ms after the last key and is empty below 2 characters, so a typed letter never reads the list.
 * There is no amount-range filter (G-65).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Category } from '../../domain/entities';
import { isPickableCategory, SEARCH_MIN_CHARS } from '../../domain/listing';
import type { PeriodKey } from '../../domain/periods';
import type { IsoDate } from '../../domain/time';
import type { ListFilter } from './transactionListModel';

/** Doc 21: the list is read once the user stops typing, never per key. */
export const SEARCH_DEBOUNCE_MS = 250;

/** The filter of one list: the route's filter, the committed search text, and the archived switch. */
export type FilterState = ListFilter & { includeArchived?: boolean };

export type FilterKind = 'out' | 'in' | 'move' | 'back' | 'correction';

/** Prototype 4369-4380: the kind chips in order. "Spent" is every spend row. */
export const KIND_CHIPS: readonly { kind: FilterKind; label: string }[] = [
  { kind: 'out', label: 'Spent' },
  { kind: 'in', label: 'Received' },
  { kind: 'move', label: 'Moved' },
  { kind: 'back', label: 'Came back' },
  { kind: 'correction', label: 'Balance fixes' },
];

/** BD-40: three fixed periods, then "Choose month". */
export const PERIOD_CHIPS: readonly { period: 'this' | 'last' | 'all'; label: string }[] = [
  { period: 'this', label: 'This month' },
  { period: 'last', label: 'Last month' },
  { period: 'all', label: 'All time' },
];

export const CHOOSE_MONTH = 'Choose month';
export const ALL_CATEGORIES = 'All categories';
/** How many months back "Choose month" offers (ND-4: the prototype has no layout for it). */
export const MONTH_CHOICES = 24;

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-07" to "July 2026". */
export function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number);
  return `${MONTH_NAMES[month - 1] ?? ''} ${year}`;
}

export interface MonthChoice {
  key: string;
  label: string;
}

/** The months to choose from, newest first: this month back `count` months, and the chosen month when it is older. */
export function monthChoices(today: IsoDate, selected: string | null, count: number = MONTH_CHOICES): MonthChoice[] {
  const [year, month] = today.split('-').map(Number);
  const keys: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const index = year * 12 + (month - 1) - i;
    keys.push(`${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`);
  }
  if (selected !== null && !keys.includes(selected)) keys.push(selected);
  return keys.map((key) => ({ key, label: monthLabel(key) }));
}

/** The chosen month of a period, or null for "this", "last" and "all". */
export function chosenMonth(period: PeriodKey): string | null {
  return typeof period === 'object' ? period.month : null;
}

/** The text the service searches for: trimmed, and empty below 2 characters (doc 17 §1). */
export function committedQuery(text: string): string {
  const trimmed = text.trim();
  return [...trimmed].length >= SEARCH_MIN_CHARS ? trimmed : '';
}

/** Anything that narrows the list beyond its period: search, kind, account, category, payee. */
export function hasNarrowing(filter: FilterState): boolean {
  return (
    (filter.query ?? '') !== '' ||
    filter.kind !== undefined ||
    filter.accountId !== undefined ||
    filter.categoryId !== undefined ||
    filter.payeeId !== undefined
  );
}

/** The category row (prototype 4384): the name, or "All categories". */
export function categoryRowLabel(name: string | undefined): string {
  return name ?? ALL_CATEGORIES;
}
export function categoryRowA11y(name: string | undefined): string {
  return `Category filter, ${name ?? 'all categories'}`;
}

export interface CategoryGroups {
  /** BD-47: spending categories A to Z, default and user-made mixed. */
  spending: Category[];
  /** Money-in categories A to Z. */
  moneyIn: Category[];
}

const byName = (a: Category, b: Category) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

/** S-10: the filter picker lists spending, then money in. The rows are the pickable ones (BD-31, BD-55, PL-6). */
export function categoryGroups(categories: readonly Category[], query: string): CategoryGroups {
  const q = query.trim().toLowerCase();
  const usable = categories.filter((c) => isPickableCategory(c, c.kind) && (q === '' || c.name.toLowerCase().includes(q)));
  return {
    spending: usable.filter((c) => c.kind === 'out').sort(byName),
    moneyIn: usable.filter((c) => c.kind === 'in').sort(byName),
  };
}

/** The payee row's second line (prototype 2743). */
export function paymentsLabel(count: number): string {
  return `${count} payment${count === 1 ? '' : 's'}`;
}

/** A change to the filter: a key set to `null` is removed. */
export type FilterPatch = { [K in keyof FilterState]?: FilterState[K] | null };

function applyPatch(filter: FilterState, patch: FilterPatch): FilterState {
  const next: Record<string, unknown> = { ...filter };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as FilterState;
}

export interface FilterControls {
  filter: FilterState;
  /** What the search field shows. */
  searchText: string;
  setSearchText: (text: string) => void;
  /** Empties the field and the search at once, with no wait. */
  clearSearch: () => void;
  patch: (change: FilterPatch) => void;
  /** Drops search, kind, account, category, payee and the archived switch; the period stays (prototype 4393). */
  clearAll: () => void;
  /** The chosen payee's name, kept for its chip (the filter holds only the id). */
  payeeName: string | null;
  setPayeeName: (name: string | null) => void;
}

/**
 * The filter state of one list instance. It lives as long as the screen does, so it survives a tab switch and a trip to a
 * detail screen and is gone after a restart (doc 09 §7, doc 17 §2). Each instance has its own: a drill-down never changes
 * the tab's filter (FX-01).
 */
export function useFilterState(initial: FilterState): FilterControls {
  const [filter, setFilter] = useState<FilterState>(initial);
  const [searchText, setSearchText] = useState(initial.query ?? '');
  const [payeeName, setPayeeName] = useState<string | null>(null);

  // The field leads; the filter follows 250 ms after the last key.
  const committed = filter.query ?? '';
  useEffect(() => {
    const next = committedQuery(searchText);
    if (next === committed) return undefined;
    const timer = setTimeout(() => setFilter((f) => applyPatch(f, { query: next === '' ? null : next })), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText, committed]);

  const patch = useCallback((change: FilterPatch) => setFilter((f) => applyPatch(f, change)), []);
  const clearSearch = useCallback(() => {
    setSearchText('');
    setFilter((f) => applyPatch(f, { query: null }));
  }, []);
  const periodRef = useRef(filter.period);
  periodRef.current = filter.period;
  const clearAll = useCallback(() => {
    setSearchText('');
    setPayeeName(null);
    setFilter({ period: periodRef.current });
  }, []);

  return { filter, searchText, setSearchText, clearSearch, patch, clearAll, payeeName, setPayeeName };
}
