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
  ['B-FORMAT', 'src/app/screens/X.tsx', 'const s = n.toFixed(2);'],
  ['NET', 'src/data/x.ts', "await fetch('https://example.com');"],
  ['NET', 'src/app/x.ts', 'new WebSocket(url);'],
  ['NET', 'src/domain/__tests__/x.test.ts', "import https from 'https';"],
  ['NET', 'index.ts', "import * as Updates from 'expo-updates';"],
])('%s fails on %s', (rule, p, source) => {
  expect(rules([{ path: p, source }])).toContain(rule);
});

// SRC-CHARS: invisible or corrupt characters (heredoc and escape accidents put these in source three times).
// Built with fromCharCode so this test file itself contains none of them.
const ch = (c) => String.fromCharCode(c);
test.each([
  ['BOM', ch(0xfeff) + 'const a = 1;'],
  ['backspace control', 'const re = /x' + ch(0x08) + '/;'],
  ['form feed control', '// ' + ch(0x0c) + 'ull'],
  ['combining mark', "s.replace(/[" + ch(0x300) + '-' + ch(0x36f) + "]/g, '');"],
  ['zero-width space', 'const a' + ch(0x200b) + ' = 1;'],
  ['general punctuation space', "s.replace(/[" + ch(0x2000) + '-' + ch(0x206f) + "]/g, '');"],
  ['mojibake', '// doc 04 ' + ch(0xc2) + ch(0xa7) + '6'],
  ['C1 control (NEL, a Windows-1252 ellipsis read as Latin-1)', "'Opening the database" + ch(0x85) + "'"],
])('SRC-CHARS fails on %s', (_name, source) => {
  expect(rules([{ path: 'src/domain/x.ts', source }])).toContain('SRC-CHARS');
  expect(rules([{ path: 'src/domain/__tests__/x.test.ts', source }])).toContain('SRC-CHARS');
});

test('SRC-CHARS allows ordinary symbols and escapes', () => {
  const source = [
    '// doc 04 ' + ch(0xa7) + '6, ' + ch(0x20b9) + '340 ' + ch(0x2212) + '1 ' + ch(0x2026) + ' ' + ch(0x2022),
    "s.replace(/[\\u0300-\\u036f]/g, '');" + ch(9) + 'const a = 1;',
  ].join(ch(13) + ch(10));
  // The rupee sign trips B-FORMAT outside src/app/format; this test is only about SRC-CHARS.
  expect(rules([{ path: 'src/domain/x.ts', source }])).not.toContain('SRC-CHARS');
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

// SQL-AGG and REPORT-ARITH (Phase 4 Task 1, doc 25 §6): the reporting engine does no arithmetic, in SQL or outside domain/.
test.each([
  ['SQL-AGG', 'src/data/x.ts', "const q = 'SELECT SUM(amount_paise) FROM transactions';"],
  ['SQL-AGG', 'src/data/x.ts', "const q = 'SELECT total (amount_paise) FROM t';"],
  ['SQL-AGG', 'src/data/x.ts', 'const q = `SELECT avg(amount_paise) AS a FROM t`;'],
  ['REPORT-ARITH', 'src/application/reportService.ts', "import { addMoney } from '../domain/money';"],
  ['REPORT-ARITH', 'src/app/viewmodels/overviewModel.ts', "import { isZero, sumMoney } from '../../domain/money';"],
  ['REPORT-ARITH', 'src/app/viewmodels/homeModel.ts', "import {\n  negateMoney,\n} from '../../domain/money';"],
])('%s fails on %s', (rule, p, source) => {
  expect(rules([{ path: p, source }])).toContain(rule);
});

// Review fixes: SQL built by concatenation, comments in braces, namespace and re-export imports, every name and file.
test.each([
  ['SQL-AGG', 'src/data/x.ts', "const q = 'SELECT SUM(a) ' + 'FROM t';"],
  ['SQL-AGG', 'src/data/x.ts', "const cols = 'SUM(amount_paise) AS s';"],
  ['REPORT-ARITH', 'src/application/reportService.ts', "import { paise, // c\n addMoney } from '../domain/money';"],
  ['REPORT-ARITH', 'src/application/reportService.ts', "import { /* x */ addMoney } from '../domain/money';"],
  ['REPORT-ARITH', 'src/application/reportService.ts', "import * as money from '../domain/money';"],
  ['REPORT-ARITH', 'src/application/reportService.ts', "export * from '../domain/money';"],
  ['REPORT-ARITH', 'src/application/reportService.ts', "export { addMoney } from '../domain/money';"],
  ['REPORT-ARITH', 'src/application/reportService.ts', "const money = require('../domain/money');"],
  ['REPORT-ARITH', 'src/application/reportService.ts', "import { addMoney as add } from '../domain/money';"],
])('%s fails on %s: %s', (rule, p, source) => {
  expect(rules([{ path: p, source }])).toContain(rule);
});

const REPORT_FILES = [
  'src/application/reportService.ts',
  ...['homeModel', 'reportsHubModel', 'overviewModel', 'whereItGoesModel', 'categoryReportModel', 'drillListModel'].map((m) => `src/app/viewmodels/${m}.ts`),
];
const MONEY_NAMES = ['addMoney', 'subtractMoney', 'sumMoney', 'negateMoney', 'absMoney'];
test.each(REPORT_FILES.flatMap((p) => MONEY_NAMES.map((n) => [p, n])))('REPORT-ARITH covers %s importing %s', (p, n) => {
  expect(rules([{ path: p, source: `import { ${n} } from '../domain/money';` }])).toContain('REPORT-ARITH');
});

test('SQL-AGG and REPORT-ARITH allow counts, date bounds, domain arithmetic and other imports', () => {
  expect(scanSources([
    { path: 'src/data/x.ts', source: "const q = 'SELECT COUNT(*) FROM t'; const r = 'SELECT MIN(date), MAX(date) FROM transactions';" },
    { path: 'src/domain/x.ts', source: "import { addMoney } from './money';" },
    { path: 'src/application/transactionService.ts', source: "import { addMoney } from '../domain/money';" },
    { path: 'src/app/viewmodels/homeModel.ts', source: "import { isZero } from '../../domain/money';" },
    { path: 'src/data/__tests__/x.test.ts', source: "const q = 'SELECT SUM(amount_paise) FROM transactions';" },
  ])).toEqual([]);
});

// Phase 5 Task 2: the planning services and their view models join REPORT-ARITH.
const PLAN_FILES = [
  ...['planService', 'limitService', 'commitmentService', 'billState'].map((m) => `src/application/${m}.ts`),
  ...['planModel', 'commitmentsModel', 'commitmentEditorModel', 'billModel', 'limitsModel'].map((m) => `src/app/viewmodels/${m}.ts`),
];
test.each(PLAN_FILES.flatMap((p) => MONEY_NAMES.map((n) => [p, n])))('REPORT-ARITH covers %s importing %s', (p, n) => {
  expect(rules([{ path: p, source: `import { ${n} } from '../domain/money';` }])).toContain('REPORT-ARITH');
});

test('REPORT-ARITH leaves domain arithmetic and clean planning files alone', () => {
  expect(scanSources([
    { path: 'src/domain/x.ts', source: "import { addMoney } from '../domain/money';" },
    ...PLAN_FILES.map((p) => ({ path: p, source: "import { isZero, type Money } from '../domain/money';" })),
  ])).toEqual([]);
});

test('check.js --scan-only passes on the real tree', () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'check.js'), '--scan-only'], { encoding: 'utf8' });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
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
