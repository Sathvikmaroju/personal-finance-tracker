import type { IdGenerator } from '../domain/time';
import { rngFromSeed } from './prng';

/** Seeded UUIDv4 generator: 16 bytes from the PRNG, version and variant bits set, lowercase hex 8-4-4-4-12. */
export function seededIdGenerator(seed: string): IdGenerator {
  const r = rngFromSeed(seed);
  return () => {
    const b: number[] = [];
    for (let i = 0; i < 16; i++) b.push(Math.floor(r() * 256));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const hex = b.map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}
