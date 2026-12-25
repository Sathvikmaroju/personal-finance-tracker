/**
 * PayeeService (phase-2 Task 13): reads only. No public payee write: Task 15 upserts payees inside the
 * transaction writes, through the Writer, with the payee row declared in `otherRows`.
 */
import { payeeRepository } from '../data/repositories/payeeRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { CategoryId, PayeeId } from '../domain/entities';
import { normalizePayeeName, PAYEE_SUGGEST_MIN_CHARS, type Payee } from '../domain/payees';
import { charLength } from '../domain/validation/accountRules';

export interface PayeeService {
  /** Payees whose name starts with `prefix`, most used first. `[]` below 3 characters (doc 26 §4, C-08). */
  suggest(prefix: string, limit: number): Promise<Payee[]>;
  /** The most recently used payees, newest first: the chips on an empty payee field (G-33; `limit` is 6 there). */
  recent(limit: number): Promise<Payee[]>;
  /** The payee whose name matches `name` in full under the doc 03 §3 key (any case, spacing, punctuation), or null. */
  findByName(name: string): Promise<Payee | null>;
  /** The category last used with this payee (G-33), or null. */
  usualCategoryFor(payeeId: PayeeId): Promise<CategoryId | null>;
}

export function createPayeeService(db: SqlExecutor): PayeeService {
  const repo = payeeRepository(db);
  return {
    async suggest(prefix, limit) {
      const key = normalizePayeeName(prefix);
      return charLength(key) < PAYEE_SUGGEST_MIN_CHARS ? [] : repo.suggest(key, limit);
    },
    recent: (limit) => repo.recent(limit),
    async findByName(name) {
      const key = normalizePayeeName(name);
      return key === '' ? null : repo.findByNormalized(key);
    },
    async usualCategoryFor(payeeId) {
      return (await repo.getById(payeeId))?.usualCategoryId ?? null;
    },
  };
}
