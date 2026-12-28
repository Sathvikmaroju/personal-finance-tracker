/**
 * The code of a failure for an error `cause`: its `code`, else its name. Never its message, which could echo user
 * data (doc 20 §3). Read by shape: a native module's error can come from another realm, where `instanceof` fails.
 */
export function errorCode(e: unknown): string {
  const { code, name } = (e ?? {}) as { code?: unknown; name?: unknown };
  if (typeof code === 'string') return code;
  return typeof name === 'string' ? name : 'unknown';
}
