import type {ProfileProbe} from './probe';
import type {Quality} from '../../src/game/content';
import {transferStats} from './metrics';
import {drawCallBudget} from './budgets';

interface RunOptions {quality:Quality;frames:number;adaptive?:boolean;network?:string;profile?:string}
type GameWindow=Window & {__apexPerf?:ProfileProbe};
declare global {
  interface Window {
    runApexBenchmark:(options:RunOptions)=>Promise<unknown>;
    captureApexBenchmark?:()=>Promise<void>;
  }
}

const status=document.querySelector<HTMLElement>('#status')!;
const results=document.querySelector<HTMLPreElement>('#results')!;
const download=document.querySelector<HTMLAnchorElement>('#download')!;
const form=document.querySelector<HTMLFormElement>('form')!;

async function until<T>(label:string,test:()=>T|undefined|null|false):Promise<T>{
  const deadline=performance.now()+240_000;
  while(performance.now()<deadline){
    const value=test();
    if(value)return value;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

function loadingStats(perf:Performance,start=0,includeNavigation=false){
  const millis=perf.now()-start;
  const entries=perf.getEntriesByType('resource') as PerformanceResourceTiming[];
  const milestone=entries.filter(entry=>entry.startTime>=start);
  if(includeNavigation)milestone.unshift(...perf.getEntriesByType('navigation') as PerformanceNavigationTiming[]);
  return {millis:Math.round(millis),...transferStats(milestone),resources:milestone.map(entry=>({
    file:new URL(entry.name).pathname,ms:Math.round(entry.duration),
    bytes:entry.transferSize,encodedBodyBytes:entry.encodedBodySize,
  }))};
}

function show(message:string){status.textContent=message;}

async function run(options:RunOptions){
  const frame=document.createElement('iframe');
  frame.title='Benchmark race';
  const root=new URL('../../',location.href);
  const titleUrl=new URL('index.html',root),driveUrl=new URL('drive.html',root);
  driveUrl.searchParams.set('profile',options.quality);
  driveUrl.searchParams.set('adaptive',options.adaptive?'1':'0');
  document.body.append(frame);
  status.classList.add('running');
  const current=()=>frame.contentWindow as GameWindow;
  const doc=()=>{
    const active=frame.contentDocument!;
    const fatal=active.querySelector('.fatal');
    if(fatal)throw new Error(fatal.textContent||'The graphics context could not start.');
    return active;
  };
  const navigate=async(url:URL,label:string,ready:(page:Document,game:GameWindow)=>unknown)=>{
    frame.src=url.href;
    await until(label,()=>doc().URL===url.href&&ready(doc(),current()));
    const perf=current().performance;
    const readyMillis=Math.round(perf.now());
    await until(`${label} resources`,()=>doc().readyState==='complete');
    await doc().fonts.ready;
    const settled=loadingStats(perf,0,true);
    return {...settled,millis:readyMillis,settledMillis:settled.millis};
  };
  const title=()=>navigate(titleUrl,'the title controls',(page,game)=>{
    const nav=game.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
    return nav?.domContentLoadedEventEnd&&page.querySelector('.title-main a[href*="drive.html"]');
  });
  const garage=()=>navigate(driveUrl,'the pit bay',(page,game)=>page.querySelector('[data-action="featured-race"]')&&!page.querySelector('.loading')&&game.__apexPerf);
  const prepare=async(restart:boolean)=>{
    const perf=current().performance;
    const start=perf.now();
    if(restart){
      const result=doc().querySelector<HTMLButtonElement>('[data-action="replay"]');
      if(!result&&!doc().querySelector('[data-action="restart"]')){
        current().dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape'}));
      }
      const button=result??doc().querySelector<HTMLButtonElement>('[data-action="restart"]');
      if(!button)throw new Error('The race did not expose Restart Race or Race Again.');
      button.click();
    }else doc().querySelector<HTMLButtonElement>('[data-action="featured-race"]')!.click();
    await until('the start grid',()=>doc().querySelector('#countdown')&&!doc().querySelector('.race-loading'));
    const probe=current().__apexPerf!;
    const load=probe.load();
    const observation=loadingStats(perf,start);
    return {...observation,millis:Math.round(load.totalMs),observedMillis:observation.millis,stages:load.stages};
  };

  try{
    show('Loading title and garage');
    const coldTitle=await title();
    const coldGarage=await garage();
    show('Preparing the seven-car Neon Harbor Sprint');
    const coldRace=await prepare(false);
    const probe=current().__apexPerf!;
    show(`Measuring ${options.quality} graphics`);
    const frames=await probe.measure(options.frames);
    if(window.captureApexBenchmark){
      status.hidden=true;
      try{await window.captureApexBenchmark();}finally{status.hidden=false;}
    }
    const replay=await probe.replayHash();
    show('Checking repeat race preparation');
    const warmRace=await prepare(true);
    show('Checking repeat title and garage loading');
    const warmTitle=await title();
    const warmGarage=await garage();
    return {
      profile:options.profile??'device-browser',preset:options.quality,adaptive:options.adaptive??false,
      network:options.network??'Device network. Record cache state and throttle settings with the report.',
      timestamp:new Date().toISOString(),
      viewport:{width:innerWidth,height:innerHeight,devicePixelRatio},
      userAgent:navigator.userAgent,
      frames,replay,drawCallBudget:drawCallBudget(options.quality,frames.drawCalls?.max??null),
      loading:{coldTitle,warmTitle,coldGarage,warmGarage,coldRace,warmRace},
    };
  }finally{
    frame.remove();
    status.classList.remove('running');
  }
}

window.runApexBenchmark=run;
let downloadUrl:string|undefined;
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button')!;
  const data=new FormData(form);
  button.disabled=true;
  results.hidden=download.hidden=true;
  try{
    const report=await run({
      quality:data.get('quality') as Quality,frames:Number(data.get('frames')),adaptive:data.has('adaptive'),
    });
    const json=JSON.stringify(report,null,2);
    results.textContent=json;
    if(downloadUrl)URL.revokeObjectURL(downloadUrl);
    downloadUrl=URL.createObjectURL(new Blob([json],{type:'application/json'}));
    download.href=downloadUrl;
    results.hidden=download.hidden=false;
    const sample=report.frames;
    show(sample.frames===sample.requestedFrames?'Benchmark finished.':`Race finished after ${sample.frames} measured frames.`);
  }catch(error){
    show(error instanceof Error?error.message:String(error));
  }finally{button.disabled=false;}
});
