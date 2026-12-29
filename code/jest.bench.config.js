// The doc 21 benchmark (Phase 8 Task 2). Non-gating on time (PL8-4): `npm run check` does not run it.
// `npm run perf:bench` does; BENCH_LARGE=1 adds the 50k and 100k sizes.
module.exports = {
  ...require('./jest.perf.config.js'),
  testMatch: ['**/benchmark.perf.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
};
