/**
 * PreferencesService (phase-2 Task 11, BD-34). Reads the preferences row and writes the two flags Phase 2 needs and
 * the buffer (Phase 5 T13, PL5-13).
 * There is no setter for theme, palette, decimals or the month and year start: G-60 is undecided, and those
 * controls wait for it. Each write goes through the Writer with the preferences row declared (doc 03 §10).
 */
import {
  PREFERENCES_ROW_ID,
  preferencesRepository,
  withBufferPaise,
  withHideAll,
  withOnboardingDone,
} from '../data/repositories/preferencesRepository';
import { rowSnapshotRepository } from '../data/repositories/rowSnapshotRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { withinEntryBound } from '../domain/amountBounds';
import type { RowSnapshot } from '../domain/changeSet';
import type { Preferences } from '../domain/entities';
import { notFound, validationError } from '../domain/errors';
import type { Money } from '../domain/money';
import { err, ok, type Result } from '../domain/result';

export interface PreferencesService {
  get(): Promise<Preferences>;
  /** The global "Hide all" switch (BD-16). Bumps `canonical_version`. */
  setHideAll(on: boolean): Promise<Result<void>>;
  /** Marks first-run onboarding done (BD-34). Bumps `canonical_version`. */
  setOnboardingDone(): Promise<Result<void>>;
  /** The amount kept back from Left to spend: zero or more (PL5-13). Bumps `canonical_version`. */
  setBuffer(amount: Money): Promise<Result<void>>;
}

export function createPreferencesService(deps: { db: SqlDatabase; writer: Writer }): PreferencesService {
  const { db, writer } = deps;

  async function write(
    next: (before: RowSnapshot) => RowSnapshot,
    apply: (ex: SqlExecutor) => Promise<void>,
  ): Promise<Result<void>> {
    const written = await writer.run(async (tx) => {
      const before = await rowSnapshotRepository(tx).get('preferences', PREFERENCES_ROW_ID);
      if (before === null) return err(notFound('preferences', PREFERENCES_ROW_ID));
      return ok({
        plan: {
          touchedAccountIds: [],
          insertedTransactions: [],
          otherRows: [{ table: 'preferences' as const, id: PREFERENCES_ROW_ID, before, after: next(before) }],
        },
        run: apply,
      });
    });
    return written.ok ? ok(undefined) : written;
  }

  return {
    get: () => preferencesRepository(db).get(),
    setHideAll: (on) =>
      write(
        (before) => withHideAll(before, on),
        (ex) => preferencesRepository(ex).setHideAll(on),
      ),
    setOnboardingDone: () => write(withOnboardingDone, (ex) => preferencesRepository(ex).setOnboardingDone()),
    async setBuffer(amount) {
      if (!Number.isSafeInteger(amount) || amount < 0) return err(validationError('buffer', 'amount_positive'));
      if (!withinEntryBound(amount, 'entry')) return err(validationError('buffer', 'amount_too_large'));
      return write(
        (before) => withBufferPaise(before, amount),
        (ex) => preferencesRepository(ex).setBufferPaise(amount),
      );
    },
  };
}
