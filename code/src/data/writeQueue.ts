/**
 * The single-writer queue (engineering doc 14 §2).
 *
 * Jobs run one at a time, in call order. SQLite allows one write transaction per connection and
 * `db.transaction()` rejects a nested one, so every write must wait for the one before it. A job
 * that rejects hands its error to its own caller only; it never stops the jobs queued behind it.
 */
export interface WriteQueue {
  enqueue<T>(job: () => Promise<T>): Promise<T>;
}

export function createWriteQueue(): WriteQueue {
  // `tail` always resolves: it marks the moment the last queued job has settled.
  let tail: Promise<void> = Promise.resolve();
  return {
    enqueue<T>(job: () => Promise<T>): Promise<T> {
      // A synchronous throw from `job` becomes a rejection of this job's own promise.
      const run = tail.then(() => job());
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}
