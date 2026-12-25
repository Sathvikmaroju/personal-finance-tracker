'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { scanSources, scanPackageJson } = require('./scan');

const args = process.argv.slice(2);
const scanOnly = args.includes('--scan-only');
const rootIdx = args.indexOf('--root');
const root = path.resolve(rootIdx >= 0 ? args[rootIdx + 1] : path.join(__dirname, '..'));

function collect() {
  const files = [];
  const add = (rel) => {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      files.push({ path: rel.split(path.sep).join('/'), source: fs.readFileSync(abs, 'utf8') });
    }
  };
  const src = path.join(root, 'src');
  if (fs.existsSync(src)) {
    for (const rel of fs.readdirSync(src, { recursive: true })) {
      add(path.join('src', String(rel)));
    }
  }
  add('App.tsx');
  add('index.ts');
  return files;
}

function runScans() {
  const violations = scanSources(collect());
  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath)) violations.push(...scanPackageJson(JSON.parse(fs.readFileSync(pkgPath, 'utf8'))));
  for (const v of violations) console.error(`${v.rule} ${v.path}:${v.line} ${v.text}`);
  if (violations.length) {
    console.error(`check: ${violations.length} violation(s)`);
    return false;
  }
  console.log('check: scans passed');
  return true;
}

function run(label, script, scriptArgs) {
  console.log(`check: ${label}`);
  const r = spawnSync(process.execPath, [path.join(root, script), ...scriptArgs], { cwd: root, stdio: 'inherit' });
  return r.status === 0;
}

if (!runScans()) process.exit(1);
if (scanOnly) process.exit(0);
if (!run('typecheck', 'node_modules/typescript/bin/tsc', ['--noEmit'])) process.exit(1);
if (!run('tests', 'node_modules/jest/bin/jest.js', [])) process.exit(1);
// The add-flow read-count gate (phase-2 Task 41). It also prints a wall-clock record that never fails the check.
if (!run('perf (add-flow read counts; wall-clock is recorded only)', 'node_modules/jest/bin/jest.js', ['--config', 'jest.perf.config.js'])) process.exit(1);
process.exit(0);
