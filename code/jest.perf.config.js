// Perf run (phase-2 Task 41). `npm test` does not match these files; `npm run perf` and `npm run check` do.
module.exports = {
  preset: 'jest-expo',
  // `roots` + a relative glob, not `<rootDir>/perf/**`: under a worktree inside `.claude/` that glob matched nothing
  // and the gate passed with no tests (Phase 3 Group B). `passWithNoTests: false` makes an empty run fail.
  roots: ['<rootDir>/perf'],
  testMatch: ['**/*.perf.ts?(x)'],
  passWithNoTests: false,
  // The portability timings are non-gating and have their own config (jest.portability.config.js).
  // The doc 21 benchmark is non-gating and has its own config (jest.bench.config.js).
  testPathIgnorePatterns: ['/node_modules/', 'portability\\.perf\\.ts$', 'benchmark\\.perf\\.ts$'],
};
