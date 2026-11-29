/** Composition root for the application layer (phase-1 Task 10). Task 12 adds startup checks here. */
import { initializeDatabase } from '../data/bootstrap';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { createWriter, type Writer } from '../data/writer';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator } from '../domain/time';
import { createAccountService, type AccountService } from './accountService';
import { createCategoryService, type CategoryService } from './categoryService';
import { createTransactionService, type TransactionService } from './transactionService';

export interface AppServices {
  transactions: TransactionService;
  accounts: AccountService;
  categories: CategoryService;
}

/**
 * Opens the database (first-open bootstrap, or a refusal of a newer schema) and builds the services.
 * `writer` defaults to one built on `db`, so every service shares one write queue.
 */
export async function createServices(deps: {
  db: SqlDatabase;
  clock: Clock;
  newId: IdGenerator;
  writer?: Writer;
}): Promise<Result<AppServices>> {
  const { db, clock, newId } = deps;
  const booted = await initializeDatabase(db, { clock, newId });
  if (!booted.ok) return err(booted.error);
  const writer = deps.writer ?? createWriter(db, { clock });
  return ok({
    transactions: createTransactionService({ db, clock, newId, writer }),
    accounts: createAccountService({ db, clock, newId, writer }),
    categories: createCategoryService(db),
  });
}
