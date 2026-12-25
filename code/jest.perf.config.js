// Perf run (phase-2 Task 41). `npm test` does not match these files; `npm run perf` and `npm run check` do.
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/perf/**/*.perf.ts?(x)'],
};
