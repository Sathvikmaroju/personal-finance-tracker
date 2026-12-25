/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const script = path.join(__dirname, '..', 'apk-size.js');
let dir;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-size-'));
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function fileOf(bytes) {
  const p = path.join(dir, `f${bytes}.apk`);
  fs.closeSync(fs.openSync(p, 'w'));
  fs.truncateSync(p, bytes);
  return p;
}
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('a 24,999,999-byte file passes and prints its size', () => {
  const r = run(fileOf(24999999));
  expect(r.status).toBe(0);
  expect(r.stdout).toContain('24999999');
});

test('a 25,000,000-byte file passes (the limit is inclusive)', () => {
  expect(run(fileOf(25000000)).status).toBe(0);
});

test('a 25,000,001-byte file fails with the size and the limit in the message', () => {
  const r = run(fileOf(25000001));
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('25000001');
  expect(r.stderr).toContain('25000000');
});

test('a missing path fails with a message that names the path', () => {
  const missing = path.join(dir, 'nope.apk');
  const r = run(missing);
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('nope.apk');
});

test('no argument fails with a usage line', () => {
  const r = run();
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('usage');
});
