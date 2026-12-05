import {execFile} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {build} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
const outDir=await mkdtemp(join(tmpdir(),'apex-career-lab-'));
const output=process.argv[2]?resolve(process.argv[2]):join(root,'artifacts/phase6-career-economy.json');
try {
  await build({root,configFile:false,publicDir:false,logLevel:'error',ssr:{noExternal:true},
    build:{ssr:join(root,'scripts/perf/career-lab-runner.ts'),outDir,rollupOptions:{output:{entryFileNames:'runner.mjs'}}}});
  const {stdout}=await promisify(execFile)(process.execPath,[join(outDir,'runner.mjs')],{cwd:root,maxBuffer:4_000_000});
  const report=JSON.parse(stdout);
  await writeFile(output,JSON.stringify(report,null,2)+'\n');
  for(const campaign of report.campaigns){
    console.log(campaign.label,campaign.roundsCleared,'rounds',campaign.seasonTwoMinutes,'minutes to season 2',campaign.unlocks);
  }
  console.log(`${report.allRounds.filter(round=>round.stars>0).length}/40 rounds scored. Report written to ${output}`);
  if(!report.passed)process.exitCode=1;
} finally {
  await rm(outDir,{recursive:true,force:true});
}
