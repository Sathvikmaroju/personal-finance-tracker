/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { scanSources, scanPackageJson } = require('../scan');
const rules = (files) => scanSources(files).map((v) => v.rule);

test.each([
  ['B-DOMAIN', 'src/domain/money.ts', "import { db } from '../data/db';"],
  ['B-DOMAIN', 'src/domain/x.ts', "import { View } from 'react-native';"],
  ['B-DOMAIN', 'src/domain/x.ts', "import { randomUUID } from 'node:crypto';"],
  ['B-SQL', 'src/application/x.ts', "const q = 'SELECT id FROM accounts';"],
  ['B-APP-DATA', 'src/app/x.tsx', "import { accountRepository } from '../data/repositories/accountRepository';"],
  ['B-APP-DATA', 'App.tsx', "import { openExpoSqliteDatabase } from './src/data/sqlite/expoSqliteDatabase';"],
  ['B-DOMAIN', 'src/domain/x.ts', "import { x } from 'react-native-svg';"],
  ['B-DOMAIN', 'src/domain/x.ts', "import { x } from '@react-native/assets-registry';"],
  ['B-NODE', 'src/application/x.ts', "import fs from 'node:fs';"],
  ['B-NODE', 'src/application/x.ts', "import fs from 'fs';"],
  ['B-NODE', 'src/application/x.ts', "const { join } = require('path');"],
  ['B-NODE', 'src/data/x.ts', "import { x } from 'child_process';"],
  ['B-NODE', 'src/app/x.ts', "import { x } from 'worker_threads';"],
  ['B-NODE', 'src/app/x.ts', "import { readFile } from 'fs/promises';"],
  ['B-FIXTURES', 'src/application/x.ts', "import { load } from '../testfixtures/load';"],
  ['B-FIXTURES', 'src/data/sqlite/x.ts', "import { d } from '../../testfixtures/dataset';"],
  ['B-FIXTURES', 'App.tsx', "import { d } from './src/testfixtures/dataset';"],
  ['B-FORMAT', 'src/app/harness/X.tsx', 'const s = n.toFixed(2);'],
  ['NET', 'src/data/x.ts', "await fetch('https://example.com');"],
  ['NET', 'src/app/x.ts', 'new WebSocket(url);'],
  ['NET', 'src/domain/__tests__/x.test.ts', "import https from 'https';"],
  ['NET', 'index.ts', "import * as Updates from 'expo-updates';"],
])('%s fails on %s', (rule, p, source) => {
  expect(rules([{ path: p, source }])).toContain(rule);
});

test('clean files pass', () => {
  expect(scanSources([
    { path: 'src/domain/money.ts', source: "import { ok } from './result';" },
    { path: 'src/data/x.ts', source: "const q = 'SELECT id FROM accounts';" },
    { path: 'src/data/__tests__/x.test.ts', source: "import { DatabaseSync } from 'node:sqlite';" },
    { path: 'src/app/x.ts', source: 'prefetch(); const fetchCount = 1;' },
    { path: 'src/data/sqlite/nodeSqliteDatabase.ts', source: "import { DatabaseSync } from 'node:sqlite'; import fs from 'fs';" },
    { path: 'src/testfixtures/load.ts', source: "import fs from 'fs'; import { x } from './dataset'; import { DatabaseSync } from 'node:sqlite';" },
    { path: 'src/data/__tests__/x.test.ts', source: "import fs from 'fs'; import { d } from '../../testfixtures/dataset';" },
    { path: 'src/app/y.ts', source: "import { path } from './path'; import { x } from 'react-native-svg'; import { u } from 'buffer-xor';" },
  ])).toEqual([]);
});

test('NET-PKG fails on expo-updates', () => {
  expect(scanPackageJson({ dependencies: { 'expo-updates': '~1.0.0' } }).map((v) => v.rule)).toEqual(['NET-PKG']);
});

test('check.js --scan-only exits 1 and names the rule', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
  try {
    fs.mkdirSync(path.join(tmp, 'src', 'domain'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'domain', 'bad.ts'), "import React from 'react';\n");
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'check.js'), '--scan-only', '--root', tmp], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/B-DOMAIN/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
