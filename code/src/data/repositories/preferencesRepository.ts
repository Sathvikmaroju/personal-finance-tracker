import type { RowSnapshot } from '../../domain/changeSet';
import type { Palette, Preferences, Theme } from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { SqlExecutor } from '../sqlite/sqlDatabase';
import { boolFromInt } from './accountRepository';
import { RowDecodeError } from './rowDecodeError';

/** The single `preferences` row has this ID (doc 03 §10). It is the ID the Writer's `otherRows` entry names. */
export const PREFERENCES_ROW_ID = '1';

/** Raw `preferences` columns this repository reads. Never leaves `data/` (doc 25 §5). */
interface PreferencesRow {
  hide_all: number;
  theme: string;
  palette: string;
  month_start_day: number;
  year_start_month: number;
  show_notes: number;
  decimals: number;
  onboarding_done: number;
  buffer_paise: number;
  last_backup_at: string | null;
}

const COLUMNS =
  'hide_all, theme, palette, month_start_day, year_start_month, show_notes, decimals, onboarding_done, buffer_paise, last_backup_at';

const THEMES: readonly string[] = ['system', 'light', 'dark'];
const PALETTES: readonly string[] = ['sage', 'warm', 'sophisticated', 'emerald', 'midnight', 'berry', 'ink', 'slate'];

function oneOf<T extends string>(value: string, allowed: readonly string[], column: string): T {
  if (allowed.includes(value)) return value as T;
  throw new RowDecodeError(`Stored value in ${column} is not a known option`);
}

export function mapPreferencesRow(r: PreferencesRow): Preferences {
  return {
    hideAll: boolFromInt(r.hide_all, 'preferences.hide_all'),
    theme: oneOf<Theme>(r.theme, THEMES, 'preferences.theme'),
    palette: oneOf<Palette>(r.palette, PALETTES, 'preferences.palette'),
    monthStartDay: r.month_start_day,
    yearStartMonth: r.year_start_month,
    showNotes: boolFromInt(r.show_notes, 'preferences.show_notes'),
    decimals: r.decimals,
    onboardingDone: boolFromInt(r.onboarding_done, 'preferences.onboarding_done'),
    bufferPaise: paise(r.buffer_paise),
    // Written only by `Writer.recordBackupTime`, which refuses a non-timestamp (PL7-23).
    lastBackupAt: r.last_backup_at,
  };
}

/** The stored row as the Writer's snapshot of it, with `hide_all` set. Pure; every other column is kept. */
export function withHideAll(before: RowSnapshot, on: boolean): RowSnapshot {
  return { ...before, hide_all: on ? 1 : 0 };
}

/** The stored row as the Writer's snapshot of it, with `onboarding_done` set to 1. */
export function withOnboardingDone(before: RowSnapshot): RowSnapshot {
  return { ...before, onboarding_done: 1 };
}

/** The stored row as the Writer's snapshot of it, with `buffer_paise` set. */
export function withBufferPaise(before: RowSnapshot, buffer: Money): RowSnapshot {
  return { ...before, buffer_paise: buffer };
}

export interface PreferencesRepository {
  /** A missing row is a corrupt database: it throws a plain Error. */
  get(): Promise<Preferences>;
  /** Call inside the write transaction (Writer). */
  setHideAll(on: boolean): Promise<void>;
  /** Call inside the write transaction (Writer). */
  setOnboardingDone(): Promise<void>;
  /** Call inside the write transaction (Writer). */
  setBufferPaise(buffer: Money): Promise<void>;
}

export function preferencesRepository(ex: SqlExecutor): PreferencesRepository {
  async function updateOne(column: 'hide_all' | 'onboarding_done' | 'buffer_paise', value: number): Promise<void> {
    // `column` is one of three literals; an identifier cannot be a bound parameter.
    const { changes } = await ex.run(`UPDATE preferences SET ${column} = ? WHERE id = 1`, [value]);
    if (changes !== 1) throw new Error('preferences row is missing');
  }
  return {
    async get() {
      const row = await ex.get<PreferencesRow>(`SELECT ${COLUMNS} FROM preferences WHERE id = 1`);
      if (row === undefined) throw new Error('preferences row is missing');
      return mapPreferencesRow(row);
    },
    setHideAll: (on) => updateOne('hide_all', on ? 1 : 0),
    setOnboardingDone: () => updateOne('onboarding_done', 1),
    setBufferPaise: (buffer) => updateOne('buffer_paise', buffer),
  };
}
