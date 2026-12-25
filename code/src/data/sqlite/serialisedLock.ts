/**
 * Runs one task at a time, in call order. A task that fails does not block the next.
 *
 * Both `SqlDatabase` adapters use it, so the Jest adapter serialises exactly like the device one.
 * A task that waits on the lock it already holds never finishes. On both adapters that is a
 * transaction callback that calls the db handle instead of its `tx`.
 */
export function createSerialisedLock(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<void> = Promise.resolve();
  return async (task) => {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => (release = resolve));
    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  };
}
