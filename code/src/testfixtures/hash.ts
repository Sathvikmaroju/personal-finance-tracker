import { createHash } from 'node:crypto';
import type { Hasher } from '../domain/portability/types';

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

export const nodeHasher: Hasher = { sha256Hex: async (text) => sha256Hex(text) };

/** A value with object keys, `Map` entries and `Set` members in a fixed order, so equal values give equal text. */
function canonical(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('stableJson: not a finite number');
    return value;
  }
  if (value === undefined) return undefined;
  if (Array.isArray(value)) return value.map(canonical);
  if (value instanceof Map) {
    return { $map: [...value].map(([k, v]) => [String(k), canonical(v)]).sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)) };
  }
  if (value instanceof Set) return { $set: [...value].map((v) => JSON.stringify(canonical(v))).sort() };
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new Error('stableJson: not a plain object');
    const source = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(source).sort().map((k) => [k, canonical(source[k])]));
  }
  throw new Error(`stableJson: cannot write a ${typeof value}`);
}

/** JSON that does not depend on the order in which keys or `Map` entries were added. Arrays keep their order. */
export function stableJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}
