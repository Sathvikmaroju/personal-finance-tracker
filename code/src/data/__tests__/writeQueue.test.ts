/** @jest-environment node */
/// <reference types="node" />
import { createWriteQueue } from '../writeQueue';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

describe('createWriteQueue', () => {
  test('runs jobs one at a time, in call order, and survives a rejection', async () => {
    const log: string[] = [];
    const q = createWriteQueue();
    const job = (n: string, fail = false) =>
      q.enqueue(async () => {
        log.push(`start ${n}`);
        await tick();
        log.push(`end ${n}`);
        if (fail) throw new Error(n);
      });
    const results = await Promise.allSettled([job('a'), job('b', true), job('c')]);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });

  test('returns each job result to its own caller and rejects with the job error', async () => {
    const q = createWriteQueue();
    const [one, two] = await Promise.all([q.enqueue(async () => 1), q.enqueue(async () => 'two')]);
    expect([one, two]).toEqual([1, 'two']);
    await expect(q.enqueue(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });

  test('a job that throws synchronously rejects its caller and does not stall the queue', async () => {
    const q = createWriteQueue();
    const bad = q.enqueue((() => {
      throw new Error('sync');
    }) as () => Promise<never>);
    const good = q.enqueue(async () => 'after');
    await expect(bad).rejects.toThrow('sync');
    await expect(good).resolves.toBe('after');
  });
});
