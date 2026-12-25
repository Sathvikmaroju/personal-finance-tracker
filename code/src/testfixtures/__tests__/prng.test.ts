/** @jest-environment node */
/// <reference types="node" />
import { fnv1a32, mulberry32, rngFromSeed } from '../prng';
import { seededIdGenerator } from '../ids';
import { ANCHOR_TIMESTAMP, testClock } from '../clock';
import { sha256Hex } from '../hash';

test('PRNG vectors (computed 2026-11-29 with Node 22.16.0)', () => {
  expect(fnv1a32('pf-tracker-v1')).toBe(1365658200); // 0x51664a58
  const r = rngFromSeed('pf-tracker-v1');
  expect([r(), r(), r()]).toEqual([0.0068783576134592295, 0.8031444456428289, 0.06636252976022661]);
  const ids = seededIdGenerator('pf-tracker-v1');
  expect([ids(), ids()]).toEqual(['01cd1092-7cc3-4968-8f9b-7e294402ae46', '1d24c809-2dfc-4aa4-a208-55abd598c1c3']);
});

test('mulberry32 is deterministic per seed and stays in [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const c = mulberry32(43);
  const xs = Array.from({ length: 1000 }, () => a());
  expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
  expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  expect(c()).not.toBe(xs[0]);
});

test('seeded IDs are UUIDv4-shaped and distinct', () => {
  const ids = seededIdGenerator('x');
  const seen = new Set(Array.from({ length: 500 }, () => ids()));
  expect(seen.size).toBe(500);
  for (const id of seen) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('test clock is fixed at the anchor until set', () => {
  const c = testClock(ANCHOR_TIMESTAMP);
  expect([c.today(), c.nowTime(), c.nowTimestamp()]).toEqual(['2026-08-16', '12:00', '2026-08-16T12:00:00+05:30']);
  c.set('2025-07-01T12:00:00+05:30');
  expect(c.today()).toBe('2025-07-01');
});

test('sha256Hex matches the known digest of "abc"', () => {
  expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
