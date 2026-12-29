'use strict';
const path = require('path');
const { builtinModules } = require('module');

const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SQL_RE = /\b(SELECT\b[\s\S]+?\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|UNIQUE)|PRAGMA)\b/i;
const STRING_RE = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`/g;
const SPEC_RES = [
  /\bfrom\s*(['"])([^'"\n]+)\1/g,
  /\bimport\s*(['"])([^'"\n]+)\1/g,
  /\b(?:require|import)\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
];
const DOMAIN_FORBIDDEN_DIRS = ['app', 'application', 'data', 'portability', 'testfixtures'];
// Node's own list, bare names only: `node:`-prefixed entries are matched by prefix.
const NODE_BUILTINS = new Set(builtinModules.filter((m) => !m.startsWith('node:')));
const isNodeBuiltin = (spec) => spec.startsWith('node:') || NODE_BUILTINS.has(spec) || NODE_BUILTINS.has(spec.split('/')[0]);
const NODE_ADAPTER = 'src/data/sqlite/nodeSqliteDatabase.ts';
const NET_MODULES = ['http', 'https', 'net', 'tls', 'dgram', 'http2', 'axios', 'expo-updates', 'expo-network', '@react-native-community/netinfo'];
const NET_PKGS = ['expo-updates', 'expo-network', 'axios', '@react-native-community/netinfo', 'expo-sharing'];
// B-FILES (PL7-2): one adapter touches the file package, which can also reach the network.
const FILE_ADAPTER = 'src/application/files/expoFilePort.ts';
// B-SQLFILE (PL7-5, PL7-16): whole-database delete and copy stay in the SQL adapters.
const SQLFILE_RE = /\b(deleteDatabase|backupDatabase)(Async|Sync)\b/;
// SQL-AGG and REPORT-ARITH (Phase 4 Task 1, doc 25 §6): the reporting engine does no arithmetic in SQL, and the report
// service and view models get every figure from domain/. COUNT and MIN/MAX on dates stay allowed.
const SQL_AGG_RE = /\b(SUM|TOTAL|AVG)\s*\(/i;
const REPORT_ARITH_FILES = new Set([
  ...['reportService', 'planService', 'limitService', 'commitmentService', 'billState'].map((m) => `src/application/${m}.ts`),
  ...[
    'homeModel', 'reportsHubModel', 'overviewModel', 'whereItGoesModel', 'categoryReportModel', 'drillListModel',
    'planModel', 'commitmentsModel', 'commitmentEditorModel', 'billModel', 'limitsModel',
  ].map((m) => `src/app/viewmodels/${m}.ts`),
]);
// Any import or re-export clause from domain/money, and any require or dynamic import of it.
const MONEY_CLAUSE_RE = /\b(?:import|export)\b([^;]*?)\bfrom\s*['"][^'"]*domain\/money['"]/g;
const MONEY_REQUIRE_RE = /\b(?:require|import)\s*\(\s*['"][^'"]*domain\/money['"]\s*\)/g;
const MONEY_ARITH_NAME_RE = /\b(addMoney|subtractMoney|sumMoney|negateMoney|absMoney)\b/;
// A namespace import or `export *` reaches every helper, so it counts as importing them.
const NAMESPACE_RE = /^\s*(?:type\s+)?\*/;
// SHADOW (PL8-23): no second store beside the database. ROLLUP (PL8-2): the rollup table is named only in its data
// files. B-LOCK: one adapter file per lock package. Tests (and perf suites) may name or mock any of them.
const SHADOW_RE = /\b(AsyncStorage|SecureStore|localStorage|sessionStorage|MMKV)\b/;
const SHADOW_PKGS = ['expo-sqlite/kv-store', '@react-native-async-storage/async-storage', 'expo-secure-store', 'react-native-mmkv'];
const ROLLUP_FILES = new Set(['src/data/schema/v1.ts', 'src/data/dump.ts', 'src/data/migrations/runner.ts', 'src/data/repositories/rollupRepository.ts']);
const LOCK_ADAPTERS = { 'expo-local-authentication': 'src/application/lock/expoLockPort.ts', 'expo-screen-capture': 'src/application/lock/expoScreenGuard.ts' };
const isTestOrPerf = (p) => isTest(p) || p.includes('.perf.');
const NET_PATTERNS = [
  // PL8-20: openURL can open a web page, called or passed on; settings screens use sendIntent.
  /\bopenURL\b/,
  /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/,
  // The file package's transfer calls (doc 20 §3): it is a dependency for local files only.
  /\bdownloadFileAsync\b/, /\bcreateDownloadResumable\b/, /\bcreateDownloadTask\b/, /\bcreateUploadTask\b/,
  /\buploadAsync\b/, /\bdownloadAsync\b/, /\bNetworkTasks\b/, /\.upload\s*\(/,
];

const isTest = (p) => p.includes('/__tests__/') || p.includes('.test.');
const isSource = (p) => SOURCE_EXT.test(p);
const inDir = (p, dir) => p === dir || p.startsWith(dir + '/');

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

function specifiers(source) {
  const out = [];
  for (const re of SPEC_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(source))) out.push({ spec: m[2], index: m.index });
  }
  return out;
}

function resolve(file, spec) {
  if (!spec.startsWith('.')) return null;
  return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
}

// SRC-CHARS: characters that are invisible or corrupt in source (written as escapes so this file has none).
// BOM; C0 controls except tab, LF, CR; C1 controls; combining marks; zero-width and General Punctuation spaces/joiners;
// and the UTF-8-read-as-Latin-1 mojibake pair (e.g. the bytes of a section sign shown as two characters).
const SRC_CHARS_RE = /[\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F\u0080-\u009F\u0300-\u036F\u2000-\u200F\u2028-\u202F\u2060-\u206F]|\u00C2[\u0080-\u00BF]/;

function scanSources(files) {
  const violations = [];
  for (const { path: p, source } of files) {
    if (!isSource(p)) continue;
    const test = isTest(p);
    const add = (rule, index, text) =>
      violations.push({ rule, path: p, line: lineOf(source, index), text: String(text).trim().slice(0, 120) });
    const specs = specifiers(source);

    const bad = SRC_CHARS_RE.exec(source);
    if (bad) add('SRC-CHARS', bad.index, 'U+' + bad[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));

    for (const { spec, index } of specs) {
      const target = resolve(p, spec);
      if (!test && inDir(p, 'src/domain')) {
        const bad =
          (target && DOMAIN_FORBIDDEN_DIRS.some((d) => inDir(target, 'src/' + d))) ||
          spec.startsWith('node:') ||
          /^(react|react-native|expo)$/.test(spec) ||
          spec.startsWith('react-native-') ||
          spec.startsWith('@react-native/') ||
          spec.startsWith('expo-') ||
          spec.startsWith('@expo/');
        if (bad) add('B-DOMAIN', index, spec);
      }
      if (!test && (inDir(p, 'src/app') || p === 'App.tsx') && target && inDir(target, 'src/data')) {
        add('B-APP-DATA', index, spec);
      }
      if (!test && isNodeBuiltin(spec) && p !== NODE_ADAPTER && !inDir(p, 'src/testfixtures')) {
        add('B-NODE', index, spec);
      }
      // testfixtures reaches node:sqlite through load.ts, so production code must not import it.
      if (!test && !inDir(p, 'src/testfixtures') && target && inDir(target, 'src/testfixtures')) {
        add('B-FIXTURES', index, spec);
      }
      if (!test && /^expo-file-system(\/|$)/.test(spec) && p !== FILE_ADAPTER) {
        add('B-FILES', index, spec);
      }
      const lockPkg = spec.split('/')[0];
      if (!isTestOrPerf(p) && LOCK_ADAPTERS[lockPkg] && p !== LOCK_ADAPTERS[lockPkg]) add('B-LOCK', index, spec);
      if (!isTestOrPerf(p) && SHADOW_PKGS.some((s) => spec === s || spec.startsWith(s + '/'))) add('SHADOW', index, spec);
      if (inDir(p, 'src') || ['App.tsx', 'index.ts'].includes(p)) {
        if (NET_MODULES.includes(spec.replace(/^node:/, ''))) add('NET', index, spec);
      }
    }

    if (!test && !inDir(p, 'src/data')) {
      STRING_RE.lastIndex = 0;
      let m;
      while ((m = STRING_RE.exec(source))) {
        if (SQL_RE.test(m[0])) add('B-SQL', m.index, m[0]);
      }
    }

    // Repositories build SQL by concatenation, so under src/data any literal with an aggregate counts; elsewhere B-SQL
    // already refuses SQL, and this rule adds the aggregate name.
    if (!test && inDir(p, 'src')) {
      STRING_RE.lastIndex = 0;
      let m;
      while ((m = STRING_RE.exec(source))) {
        if (SQL_AGG_RE.test(m[0]) && (inDir(p, 'src/data') || SQL_RE.test(m[0]))) add('SQL-AGG', m.index, m[0]);
      }
    }

    if (!test && REPORT_ARITH_FILES.has(p)) {
      MONEY_CLAUSE_RE.lastIndex = 0;
      let m;
      while ((m = MONEY_CLAUSE_RE.exec(source))) {
        if (MONEY_ARITH_NAME_RE.test(m[1]) || NAMESPACE_RE.test(m[1])) add('REPORT-ARITH', m.index, m[0]);
      }
      MONEY_REQUIRE_RE.lastIndex = 0;
      while ((m = MONEY_REQUIRE_RE.exec(source))) add('REPORT-ARITH', m.index, m[0]);
    }

    if (!test && !inDir(p, 'src/data/sqlite')) {
      const m = SQLFILE_RE.exec(source);
      if (m) add('B-SQLFILE', m.index, m[0]);
    }

    if (!isTestOrPerf(p) && (inDir(p, 'src') || ['App.tsx', 'index.ts'].includes(p))) {
      const shadow = SHADOW_RE.exec(source);
      if (shadow) add('SHADOW', shadow.index, shadow[0]);
      const rollup = /\bmonthly_rollups\b/.exec(source);
      if (rollup && !ROLLUP_FILES.has(p)) add('ROLLUP', rollup.index, rollup[0]);
    }

    if (!test && !inDir(p, 'src/app/format')) {
      for (const re of [/Intl\.NumberFormat/, /\.toLocaleString\(/, /\.toFixed\(/, /₹/]) {
        const m = re.exec(source);
        if (m) add('B-FORMAT', m.index, m[0]);
      }
    }

    if (inDir(p, 'src') || ['App.tsx', 'index.ts'].includes(p)) {
      for (const re of NET_PATTERNS) {
        const m = re.exec(source);
        if (m) add('NET', m.index, m[0]);
      }
    }
  }
  return violations;
}

function scanPackageJson(pkg) {
  const violations = [];
  for (const section of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys((pkg && pkg[section]) || {})) {
      if (NET_PKGS.includes(name)) violations.push({ rule: 'NET-PKG', path: 'package.json', line: 0, text: `${section}.${name}` });
    }
  }
  return violations;
}

module.exports = { scanSources, scanPackageJson };
