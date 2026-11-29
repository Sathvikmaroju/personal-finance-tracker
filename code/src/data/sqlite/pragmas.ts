/** Applied at every connection open (doc 14 §1, doc 30 §5). */
export const CONNECTION_PRAGMAS: readonly string[] = [
  'PRAGMA foreign_keys = ON',
  'PRAGMA journal_mode = WAL',
  'PRAGMA synchronous = FULL',
  'PRAGMA busy_timeout = 5000',
];
