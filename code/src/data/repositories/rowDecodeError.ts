/**
 * A stored value that a repository mapper cannot decode into a domain value
 * (a flag that is not 0 or 1, an unknown transaction kind). The message names
 * the column only, never the stored value (doc 20 §3).
 */
export class RowDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RowDecodeError';
  }
}
