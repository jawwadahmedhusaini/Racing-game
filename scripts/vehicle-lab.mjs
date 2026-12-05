import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { build } from 'vite';

const {values} = parseArgs({options:{output:{type:'string'}}});
const root = fileURLToPath(new URL('../', import.meta.url));
const output = values.output ? resolve(values.output) : join(root, 'artifacts/phase5-vehicle-audit.json');
const outDir = await mkdtemp(join(tmpdir(), 'apex-vehicle-lab-'));

try {
  console.log('Running the fixed-step vehicle, practice, and PR grid checks.');
  await build({root, configFile:false, publicDir:false, logLevel:'error', ssr:{noExternal:true},
    build:{ssr:join(root, 'scripts/perf/vehicle-lab-runner.ts'), outDir, rollupOptions:{output:{entryFileNames:'runner.mjs'}}}});
  const {stdout} = await promisify(execFile)(process.execPath, [join(outDir, 'runner.mjs')], {cwd:root, maxBuffer:4_000_000});
  const report = JSON.parse(stdout);
  await mkdir(dirname(output), {recursive:true});
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  for (const car of report.vehicles) {
    const gridPasses = car.grids.filter(grid => grid.passed).length;
    console.log(`${car.name} · ${car.laps.coast.seconds} s Coast · ${car.laps.desert.seconds} s Saltline · ${gridPasses}/${car.grids.length} grids`);
  }
  console.log(`Report written to ${output}`);
  if (!report.passed) process.exitCode = 1;
} finally {
  await rm(outDir, {recursive:true, force:true});
}
