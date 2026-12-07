import {historicalCars} from '../../src/game/content';
import {RaceSimulation} from '../../src/game/simulation';
import type {RenderSystem} from '../../src/game/renderer';
import tape from '../../tests/fixtures/neon-harbor-sprint-3.2.json';
import expected from '../../tests/fixtures/neon-harbor-sprint-4.0.expected.json';
import {canonicalRaceState} from './race-state';
import {estimateWorkingSet} from './graphics';
import {summarize} from './metrics';

interface ProfileGame {
  frame(timestamp:number):void;
  manualClock:boolean;
  paused:boolean;
  accumulator:number;
  simulation?:RaceSimulation;
  render:RenderSystem;
  loadMetrics:{totalMs:number;cancelled:boolean;stages:{label:string;elapsedSinceYieldMs:number}[]};
}
type GpuTimer = {TIME_ELAPSED_EXT:number;GPU_DISJOINT_EXT:number};

export function createProfileProbe(game:ProfileGame){
  let measuring=false;
  let primed=false;
  return {
    load:()=>game.loadMetrics,
    async measure(frameCount:number){
      const activeRace=game.simulation;
      if(measuring||primed||!activeRace)throw new Error('Start a fresh benchmark race before measuring.');
      if(document.hidden||game.paused)throw new Error('Keep the benchmark visible and unpaused.');
      if(!Number.isSafeInteger(frameCount)||frameCount<2||frameCount>24000)throw new Error('Frame count must be 2–24000.');
      const race:RaceSimulation=activeRace;
      measuring=primed=true;
      const {renderer}=game.render,gl=renderer.getContext() as WebGL2RenderingContext;
      const adapter=gl.getExtension('WEBGL_debug_renderer_info');
      const gpu=gl.getParameter(adapter?adapter.UNMASKED_RENDERER_WEBGL:gl.RENDERER) as string;
      const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2') as GpuTimer|null;
      const pending:WebGLQuery[]=[];
      const gpuTimes:number[]=[];
      let gpuDisjoint=false;
      let tick=0;
      const nextControls=()=>{
        const row=tape.input[tick++];
        if(!row)return race.aiInput(race.player);
        const [throttle,brake,steer,drift,nitro]=row;
        return {throttle,brake,steer,drift:!!drift,nitro:!!nitro};
      };

      // Run the same opening from the pinned tape before timing any presentation.
      // The normal rAF tick loop and real rendering drive all measured frames.
      for(let i=0;i<720;i++)race.step(1/tape.rateHz,nextControls());
      game.accumulator=0;
      game.manualClock=false;
      const startDistance=race.player.distance;
      let simCpu=0;
      let simTicks=0;
      const originalStep=race.step,originalFrame=game.frame,originalRender=game.render.render;
      const interval:number[]=[],frameCpu:number[]=[],simTimes:number[]=[],renderTimes:number[]=[],calls:number[]=[],triangles:number[]=[],heap:number[]=[];
      let renderCpu=0;
      let last=0;
      let warmup=4;
      const drawingSize=()=>({width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,dpr:renderer.getPixelRatio()});
      const startRenderSize=drawingSize();
      const startHeap=()=>(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize;

      return await new Promise<ReturnType<typeof finalize>>((resolve,reject)=>{
        const controller=new AbortController();
        let watchdog:number;
        const stop=()=>{
          controller.abort();
          clearTimeout(watchdog);
          race.step=originalStep;
          game.frame=originalFrame;
          game.render.render=originalRender;
          game.manualClock=true;
          pending.splice(0).forEach(query=>gl.deleteQuery(query));
          measuring=false;
        };
        const abort=(message:string)=>{
          stop();
          reject(new Error(message));
        };
        const expectFrame=()=>{
          clearTimeout(watchdog);
          watchdog=window.setTimeout(()=>abort('The browser stopped presenting benchmark frames.'),20_000);
        };
        expectFrame();
        document.addEventListener('visibilitychange',()=>{
          if(document.hidden)abort('The benchmark tab became hidden. Keep it visible during measurement.');
        },{signal:controller.signal});
        renderer.domElement.addEventListener('webglcontextlost',()=>{
          abort('WebGL context lost during the benchmark.');
        },{once:true,signal:controller.signal});
        race.step=function(dt,controls){
          const start=performance.now();
          originalStep.call(this,dt,race.status==='finished'?controls:nextControls());
          simCpu+=performance.now()-start;
          simTicks++;
        };
        game.render.render=function(){
          let query:WebGLQuery|null=null;
          if(timer&&!warmup&&pending.length<8){
            query=gl.createQuery();
            if(query)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
          }
          const start=performance.now();
          try{originalRender.call(this);}finally{
            renderCpu=performance.now()-start;
            if(timer&&query){gl.endQuery(timer.TIME_ELAPSED_EXT);pending.push(query);}
          }
        };
        game.frame=function(now){
          try{
            if(game.paused){abort('The benchmark was paused. Start a new run in the foreground.');return;}
            expectFrame();
            if(timer&&gl.getParameter(timer.GPU_DISJOINT_EXT)){
              gpuDisjoint=true;
              pending.splice(0).forEach(query=>gl.deleteQuery(query));
            }
            while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
              const query=pending.shift()!;
              gpuTimes.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6);
              gl.deleteQuery(query);
            }
            simCpu=renderCpu=0;
            const start=performance.now();
            originalFrame.call(this,now);
            if(warmup){warmup--;simTicks=0;}
            else if(last&&now>last){
              interval.push(now-last);
              frameCpu.push(performance.now()-start);
              simTimes.push(simCpu);
              renderTimes.push(renderCpu);
              calls.push(renderer.info.render.calls);
              triangles.push(renderer.info.render.triangles);
              const used=startHeap();
              if(used!==undefined)heap.push(used);
            }
            last=now;
            if(interval.length===frameCount||race.status==='finished'){
              const result=finalize();
              stop();resolve(result);
            }
          }catch(error){stop();reject(error);}
        };
      });

      function finalize(){
        const completeFrames=interval.length;
        return {
          gpu,
          adapterReported:!!adapter,
          software:/swiftshader|llvmpipe|softpipe|software|warp/i.test(gpu),
          gpuTimingsValid:!!timer&&!gpuDisjoint&&gpuTimes.length>0,
          gpuMs:gpuDisjoint?null:summarize(gpuTimes),
          requestedFrames:frameCount,frames:completeFrames,
          frameMs:summarize(interval),frameCpuMs:summarize(frameCpu),
          simCpuMs:summarize(simTimes),renderSubmitCpuMs:summarize(renderTimes),
          simTicks,
          drawCalls:summarize(calls),triangles:summarize(triangles),heapBytes:summarize(heap),
          rendererInfo:{textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries},
          gpuEstimate:estimateWorkingSet(game.render),
          startRenderSize,endRenderSize:drawingSize(),
          startDistance,endDistance:race.player.distance,raceSeconds:race.elapsed,
          finished:race.status==='finished',
        };
      }
    },
    async replayHash(){
      if(!crypto.subtle)return null;
      const initial=game.simulation;
      if(!initial)return null;
      const race=new RaceSimulation({
        car:historicalCars.find(car=>car.id==='orion-r')!,track:initial.track,mode:'sprint',difficulty:'rookie',upgrade:0,
      });
      for(const [throttle,brake,steer,drift,nitro] of tape.input){
        race.step(1/tape.rateHz,{throttle,brake,steer,drift:!!drift,nitro:!!nitro});
      }
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalRaceState(race)));
      const actual=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
      return {actual,expected:expected.sha256,match:actual===expected.sha256};
    },
  };
}

export type ProfileProbe=ReturnType<typeof createProfileProbe>;
