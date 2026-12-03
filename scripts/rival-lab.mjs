import {parseArgs} from 'node:util';
import {Worker} from 'node:worker_threads';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {build} from 'vite';

const {values}=parseArgs({options:{
  ghosts:{type:'boolean'},
  count:{type:'string',default:'200'},
  center:{type:'string',default:'.637'},
  spread:{type:'string',default:'.28'},
  output:{type:'string',default:'artifacts/local-rival-balance.json'},
}});
const count=Number(values.count),paceCenter=Number(values.center),paceSpread=Number(values.spread);
if(!Number.isSafeInteger(count)||count<1||count>1500||!Number.isFinite(paceCenter)||!Number.isFinite(paceSpread)||paceCenter<.43||paceCenter>.95||paceSpread<0||paceSpread>.5){
  throw new Error('Use realistic pace settings and 1–1500 races per tier.');
}
const outDir=await mkdtemp(join(tmpdir(),'apex-rival-lab-'));
try{
  await build({configFile:false,publicDir:false,logLevel:'error',ssr:{noExternal:true},
    build:{ssr:resolve('scripts/perf/rival-lab-runner.ts'),outDir,rollupOptions:{output:{entryFileNames:'runner.mjs'}}}});
  const runner=join(outDir,'runner.mjs');
  if(values.ghosts){
    process.stdout.write(execFileSync(process.execPath,[runner,'--ghosts'],{encoding:'utf8'}));
  }else{
    const outcomes=await Promise.all(['rookie','pro','expert'].map(difficulty=>new Promise((accept,reject)=>{
      const worker=new Worker(runner,{workerData:{difficulty,count,paceCenter,paceSpread}});
      worker.once('message',accept);worker.once('error',reject);
      worker.once('exit',code=>{if(code)reject(new Error(`${difficulty} worker exited with ${code}`));});
    })));
    const report={date:new Date().toISOString(),profile:'Neon Harbor Sprint, stock Orion R, seeded reference control independent of difficulty',
      count,paceCenter,paceSpread,outcomes:outcomes.map(outcome=>{
        const races=outcome.races;
        const gaps=races.filter(r=>r.valid).map(r=>Math.abs(r.quickest-r.player)).sort((a,b)=>a-b);
        const wins=races.filter(r=>r.valid&&r.position===1).length;
        const stats={wins,winRate:wins/count,unfinished:races.filter(r=>!r.valid).length,
          medianGap:gaps.length?gaps[Math.floor(gaps.length/2)]:null,
          maxStall:Math.max(...races.map(r=>r.stall)),
          maxStoppedAtRail:Math.max(...races.flatMap(r=>r.rivals).map(r=>r.wallStop)),
          powerCeilingOvershoots:races.flatMap(r=>r.rivals).filter(r=>r.maxSpeed>r.powerCeiling+.5).length,
          rivalsDrifting:races.flatMap(r=>r.rivals).filter(r=>r.drift).length,
          rivalsUsingPerfectNitro:races.flatMap(r=>r.rivals).filter(r=>r.perfect).length,
          attacks:races.flatMap(r=>r.rivals).filter(r=>r.attacking).length,
          knockdowns:races.flatMap(r=>r.rivals).reduce((sum,r)=>sum+r.takedowns,0)};
        console.log(outcome.difficulty,JSON.stringify(stats));
        return {...outcome,...stats};
      })};
    await mkdir(dirname(values.output),{recursive:true});
    await writeFile(values.output,JSON.stringify(report)+'\n');
  }
}finally{
  await rm(outDir,{recursive:true,force:true});
}
