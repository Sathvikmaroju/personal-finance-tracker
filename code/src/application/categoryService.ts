/** CategoryService, minimal (phase-1 Task 10): a read, because `record()` needs a category to write into. */
import { categoryRepository } from '../data/repositories/categoryRepository';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import type { Category, CategoryKind } from '../domain/entities';

export interface CategoryService {
  /** By display order. System categories are hidden unless `includeSystem` is true. */
  list(f?: { kind?: CategoryKind; includeSystem?: boolean }): Promise<Category[]>;
}

export function createCategoryService(db: SqlDatabase): CategoryService {
  return {
    list: (f) => categoryRepository(db).list(f),
  };
}
