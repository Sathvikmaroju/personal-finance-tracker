// Portability timings (Phase 7 Task 29). Non-gating (doc 30 section 17): `npm run check` does not run them.
// `npm run perf:portability` does, on a quiet machine, at the phase close.
module.exports = {
  ...require('./jest.perf.config.js'),
  testMatch: ['**/portability.perf.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
};
