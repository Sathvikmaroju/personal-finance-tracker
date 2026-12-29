/**
 * The child process of the recovery acceptance suite (Phase 7 Task 28; T-121 as amended by EX-13, T-127).
 * `node killMidWrite.js <job as JSON>` runs one write over the real app code and real files. At the named step it
 * writes `ready <step> [detail]` to stdout and waits, so that the parent can kill it there. It never finishes.
 *
 * Plain JavaScript: Node 22 cannot run the app's TypeScript (extensionless imports, parameter properties), so a
 * `require` hook compiles each `.ts` file with the repo's tsconfig options, as CommonJS.
 *
 * The statements a job needs come from the parent (`spillSql`, `insertPrefix`), because no SQL is written outside data/.
 */
'use strict';

const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..', '..');
const { config } = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
// The options only: no listing of the project's files.
const { options } = ts.parseJsonConfigFileContent(config, { ...ts.sys, readDirectory: () => [] }, root);
const compilerOptions = { ...options, module: ts.ModuleKind.CommonJS };

require.extensions['.ts'] = (module, filename) => {
  const source = readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions, fileName: filename }).outputText, filename);
};

const job = JSON.parse(process.argv[2]);
const LIVE = 'live.db';

/** Says where the write is, and never resolves. */
function stopAt(step, detail) {
  process.stdout.write(`ready ${step}${detail === undefined ? '' : ` ${detail}`}\n`);
  return new Promise(() => {});
}

// The child waits to be killed, and never outlives its parent or this limit.
process.stdin.on('end', () => process.exit(3));
process.stdin.resume();
setTimeout(() => process.exit(4), 60_000);

/**
 * For a move: the mover is the injected seam of `DatabaseFiles` (`DatabaseFileBackend.mover`). This stops after the
 * rename of `job.stopAfter`. It must run before the Node adapter is loaded.
 */
function pauseTheMover() {
  const sqlDatabase = require('../data/sqlite/sqlDatabase');
  const { createDatabaseFiles } = sqlDatabase;
  sqlDatabase.createDatabaseFiles = (backend, liveName) => {
    const { mover } = backend;
    const move = async (from, to) => {
      await mover.move(from, to);
      if (from === job.stopAfter) await stopAt('moved', from);
    };
    return createDatabaseFiles({ ...backend, mover: { ...mover, move } }, liveName);
  };
}

function unwrap(result, what) {
  if (!result.ok) throw new Error(`${what} failed with rule "${result.error.rule}"`);
  return result.value;
}

function app() {
  const { createNodeDatabaseFiles } = require('../data/sqlite/nodeSqliteDatabase');
  const { createNodeFilePort } = require('./nodeFilePort');
  const { ANCHOR_TIMESTAMP, testClock } = require('./clock');
  const { seededIdGenerator } = require('./ids');
  const { nodeHasher } = require('./hash');
  return {
    files: createNodeDatabaseFiles(path.join(job.dir, 'db'), LIVE),
    filePort: createNodeFilePort({
      root: job.dir,
      pause: job.scenario === 'backup' ? (step) => stopAt(step) : undefined,
    }),
    clock: testClock(ANCHOR_TIMESTAMP),
    newId: seededIdGenerator(`kill-${job.scenario}`),
    hasher: nodeHasher,
  };
}

async function start(deps) {
  const { startServices } = require('../application/createServices');
  const started = await startServices({ ...deps, liveName: LIVE });
  if (started.services === null) throw new Error('the database did not open');
  return started.services;
}

const scenarios = {
  /** A backup, stopped when half of its text is in the file of the final name (T-121). */
  async backup() {
    const { portability } = await start(app());
    unwrap(await portability.backup.backup({ uri: path.join(job.dir, 'user') }), 'backup');
  },

  /** A CSV import, stopped after half of its transaction inserts (T-127). */
  async import() {
    const deps = app();
    const { portability } = await start(deps);
    const db = await deps.files.open(LIVE);
    await db.exec(job.spillSql);
    const refs = job.csv.map((name) => ({ uri: path.join(job.dir, 'export', name), name }));
    const preview = unwrap(await portability.csv.validate(refs), 'validate');
    const half = Math.ceil(preview.added / 2);
    let inserted = 0;
    const { transaction } = db;
    db.transaction = (work) =>
      transaction((tx) =>
        work({
          ...tx,
          async run(sql, params) {
            const done = await tx.run(sql, params);
            if (sql.startsWith(job.insertPrefix) && ++inserted === half) await stopAt('half_inserted', `${half}/${preview.added}`);
            return done;
          },
        }),
      );
    unwrap(await portability.csv.importCsv(preview.token), 'importCsv');
  },

  /** A restore, stopped in the live transaction after its deletes (T-127). The bulk path's own test seam. */
  async restore() {
    const deps = app();
    const { createWriter } = require('../data/writer');
    const { createUndoService } = require('../application/undoService');
    const { createBackupService } = require('../application/backupService');
    const db = await deps.files.open(LIVE);
    await db.exec(job.spillSql);
    const writer = createWriter(db, {
      clock: deps.clock,
      bulkSeams: { pause: async (step) => (step === 'after_deletes' ? stopAt(step) : undefined) },
    });
    const backup = createBackupService({ ...deps, db, writer, undo: createUndoService({ writer }) });
    const file = { uri: path.join(job.dir, 'backup.json'), name: 'backup.json' };
    const { checksum } = unwrap(await backup.inspect(file), 'inspect');
    unwrap(await backup.restore(file, { checksum }), 'restore');
  },

  /** The move aside of an unreadable database, stopped between or after its renames. */
  async move() {
    pauseTheMover();
    const { DAMAGED_NAME } = require('../data/portability/snapshot');
    unwrap(await app().files.moveAside(LIVE, DAMAGED_NAME), 'moveAside');
  },
};

scenarios[job.scenario]().then(
  () => {
    process.stderr.write('the write finished without stopping\n');
    process.exit(1);
  },
  (error) => {
    process.stderr.write(`${error.stack}\n`);
    process.exit(1);
  },
);
