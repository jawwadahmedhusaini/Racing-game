import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {build,preview} from 'vite';
import {chromium} from '@playwright/test';

function sourceState(){
  const git=(args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  try{return {head:git(['rev-parse','HEAD']),dirty:!!git(['status','--porcelain'])};}
  catch{return {head:null,dirty:null};}
}

const {values}=parseArgs({options:{
  serve:{type:'boolean'},
  host:{type:'string',default:'127.0.0.1'},
  port:{type:'string',default:'5280'},
  frames:{type:'string',default:'120'},
  profile:{type:'string',default:'all'},
  quality:{type:'string',default:'low,medium,high'},
  output:{type:'string',default:'artifacts/local-performance.json'},
  screenshots:{type:'string'},
  hardware:{type:'boolean'},
  headed:{type:'boolean'},
  adaptive:{type:'boolean'},
  rtt:{type:'string',default:'40'},
}});
const frames=Number(values.frames),port=Number(values.port),rtt=Number(values.rtt);
if(!Number.isSafeInteger(frames)||frames<2||frames>24000)throw new Error('--frames must be 2–24000.');
if(!Number.isSafeInteger(port)||port<1||port>65535)throw new Error('--port must be 1–65535.');
if(!Number.isFinite(rtt)||rtt<0)throw new Error('--rtt must be a non-negative number.');
const qualities=values.quality.split(',');
if(!qualities.every(quality=>['low','medium','high','ultra'].includes(quality)))throw new Error('Choose a supported --quality.');
const profiles={
  desktop:{viewport:{width:1920,height:1080},deviceScaleFactor:1},
  mobile:{viewport:{width:851,height:393},deviceScaleFactor:2.75,isMobile:true,hasTouch:true},
};
if(values.profile!=='all'&&!Object.hasOwn(profiles,values.profile))throw new Error('--profile must be all, desktop, or mobile.');
const outDir=resolve('dist-benchmark');
await build({
  mode:'benchmark',base:'/',define:{__APEX_BENCHMARK__:true},build:{
    outDir,emptyOutDir:true,
    rollupOptions:{input:{title:'index.html',drive:'drive.html',benchmark:'scripts/perf/index.html'}},
  },
});
const server=await preview({mode:'benchmark',base:'/',build:{outDir},preview:{host:values.host,port,strictPort:true}});
const url=`http://127.0.0.1:${port}/scripts/perf/`;
if(values.serve){
  server.printUrls();
  console.log('Open /scripts/perf/ on the benchmark server.');
}else{
  let browser;
  const report={
    date:new Date().toISOString(),
    version:JSON.parse(await readFile('package.json','utf8')).version,
    source:sourceState(),
    buildEntrySha256:createHash('sha256').update(await readFile(resolve(outDir,'drive.html'))).digest('hex'),
    inputBaseline:'77c1bad3535cc18a52aca704b92761551843bd7c',
    handlingVersion:'3.4',
    build:'Production-optimized benchmark entry. Orion R, seven-car Neon Harbor Sprint, audio off.',
    network:`Chromium CDP: 20 Mbps down/up, ${rtt} ms latency`,
    runs:[],errors:[],
  };
  try{
    const executablePath=process.env.CHROMIUM_PATH??(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
    const args=values.hardware?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader'];
    browser=await chromium.launch({executablePath,headless:!values.headed,args});
    report.browser=browser.version();
    if(values.screenshots)await mkdir(values.screenshots,{recursive:true});
    for(const [profile,options] of Object.entries(profiles)){
      if(values.profile!=='all'&&profile!==values.profile)continue;
      for(const quality of qualities){
        const context=await browser.newContext(options);
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('console',message=>{
          if(message.type()==='error')errors.push(`${message.text()} ${message.location().url}`.trim());
        });
        page.on('response',response=>{if(response.status()>=400)errors.push(`${response.status()} ${response.url()}`);});
        try{
          const cdp=await context.newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions',{
            offline:false,latency:rtt,downloadThroughput:2_500_000,uploadThroughput:2_500_000,
          });
          if(values.screenshots)await page.exposeFunction('captureApexBenchmark',()=>
            page.screenshot({path:resolve(values.screenshots,`${profile}-${quality}.png`),timeout:90000}));
          await page.goto(url);
          await page.waitForFunction(()=>typeof window.runApexBenchmark==='function');
          const result=await page.evaluate(options=>window.runApexBenchmark(options),{
            quality,frames,profile,network:report.network,adaptive:values.adaptive??false,
          });
          report.runs.push(result);
          if(result.replay?.match!==true)errors.push('Browser replay hash disagrees with the pinned recording or is unavailable.');
          if(result.frames.frames!==frames)errors.push(`Only ${result.frames.frames} of ${frames} requested frame samples were collected.`);
          if(result.drawCallBudget?.passed===false){
            errors.push(`Observed ${result.frames.drawCalls.max} draw calls above the ${result.drawCallBudget.max} benchmark cap.`);
          }
          if(values.hardware&&(result.frames.software||!result.frames.adapterReported)){
            errors.push('Requested hardware, but the browser did not expose a confirmed hardware adapter.');
          }
          console.log(`${profile} ${quality}: ${result.frames.frames} frames · p50 ${result.frames.frameMs?.p50} ms · p95 ${result.frames.frameMs?.p95} ms`);
        }catch(error){errors.push(error instanceof Error?error.message:String(error));}
        finally{
          report.errors.push(...errors.map(error=>`${profile}/${quality} ${error}`));
          await context.close();
        }
      }
    }
  }finally{
    await browser?.close();
    await new Promise((done,reject)=>server.httpServer.close(error=>error?reject(error):done()));
    await mkdir(dirname(values.output),{recursive:true});
    await writeFile(values.output,JSON.stringify(report,null,2)+'\n');
    console.log(`Report written to ${values.output}`);
  }
  if(report.errors.length)throw new Error(report.errors.join('\n'));
}
