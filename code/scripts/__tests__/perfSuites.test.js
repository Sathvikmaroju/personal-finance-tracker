/** @jest-environment node */
// The portability timings (doc 30 section 17) and the doc 21 benchmark are non-gating: `npm run check` runs the perf
// config, which must hold the three gated suites and neither of those two.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const pkg = require('../../package.json');

const root = path.join(__dirname, '..', '..');

function suites(config) {
  const jestBin = path.join(root, 'node_modules', 'jest', 'bin', 'jest.js');
  const r = spawnSync(process.execPath, [jestBin, '--config', config, '--listTests'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((file) => path.basename(file))
    .sort();
}

test('the perf step of `npm run check` runs the three gated suites only', () => {
  const source = fs.readFileSync(path.join(root, 'scripts', 'check.js'), 'utf8');
  expect(source.match(/jest\.[\w.]*config\.js/g)).toEqual(['jest.perf.config.js']);
  expect(suites('jest.perf.config.js')).toEqual(['addFlow.perf.tsx', 'plan.perf.tsx', 'reports.perf.tsx']);
});

test('`npm run perf:portability` runs the portability suite only', () => {
  expect(pkg.scripts['perf:portability']).toBe('jest --config jest.portability.config.js');
  expect(suites('jest.portability.config.js')).toEqual(['portability.perf.ts']);
});

test('`npm run perf:bench` runs the doc 21 benchmark only', () => {
  expect(pkg.scripts['perf:bench']).toBe('jest --config jest.bench.config.js');
  expect(suites('jest.bench.config.js')).toEqual(['benchmark.perf.ts']);
});
