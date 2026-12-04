import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { build } from 'vite';

const {values} = parseArgs({options:{output:{type:'string'}}});
const root = fileURLToPath(new URL('../', import.meta.url));
const output = values.output ? resolve(values.output) : join(root, 'artifacts/phase4-route-audit.json');
const outDir = await mkdtemp(join(tmpdir(), 'apex-route-lab-'));
const workerCount = Math.min(4, availableParallelism());

try {
  console.log('Running the two-lap rival, class Time Attack, and shortcut checks.');
  await build({
    root, configFile:false, publicDir:false, logLevel:'error', ssr:{noExternal:true},
    build:{ssr:join(root, 'scripts/perf/route-lab-runner.ts'), outDir, rollupOptions:{output:{entryFileNames:'runner.mjs'}}},
  });
  const groups = await Promise.all(Array.from({length:workerCount}, (_, workerIndex) => new Promise((done, fail) => {
    const worker = new Worker(join(outDir, 'runner.mjs'), {workerData:{workerIndex, workerCount}});
    const reports = [];
    worker.on('message', report => {
      reports.push(report);
      console.log(`${report.course} · ${report.twoLap.rivalFinishes} rival finishes`);
    });
    worker.once('error', fail);
    worker.once('exit', code => code === 0 ? done(reports) : fail(new Error(`Route lab worker exited with ${code}.`)));
  })));
  const reports = groups.flat().sort((a, b) => a.courseIndex - b.courseIndex);
  const courses = reports.map(({courseIndex: _index, setup: _setup, ...course}) => course);
  const races = courses.flatMap(course => course.twoLap.races);
  const timeAttacks = courses.flatMap(course => course.timeAttack.measurements);
  const shortcuts = courses.flatMap(course => course.shortcuts);
  const totals = {
    races:races.length,
    rivalStarts:races.reduce((sum, race) => sum + race.rivalFinishSeconds.length, 0),
    rivalFinishes:courses.reduce((sum, course) => sum + course.twoLap.rivalFinishes, 0),
    timeAttacks:timeAttacks.length,
    timeAttackFinishes:timeAttacks.filter(lap => lap.seconds !== null).length,
    shortcutTrials:shortcuts.length,
    shortcutPasses:shortcuts.filter(trial => trial.shortcut.engaged && !trial.shortcut.impacts && trial.savedSeconds > 0).length,
  };
  const report = {
    schema:1,
    weather:'default',
    units:{time:'seconds', distance:'meters', speed:'meters per second'},
    twoLapStopRule:'Record all six rival finishes or stop at the race limit. The reference driver may still be on track.',
    classTargetBasis:'Round up the slower measured lap from the representative stock cars in each class at each reference pace.',
    setup:reports[0].setup, totals, courses,
  };
  await mkdir(dirname(output), {recursive:true});
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(`Report written to ${output}`);
  if (totals.rivalFinishes !== totals.rivalStarts || totals.timeAttackFinishes !== totals.timeAttacks || totals.shortcutPasses !== totals.shortcutTrials) {
    process.exitCode = 1;
  }
} finally {
  await rm(outDir, {recursive:true, force:true});
}
