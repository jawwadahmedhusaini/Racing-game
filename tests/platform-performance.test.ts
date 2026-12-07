import {describe,it,expect} from 'vitest';
import {BatteryFramePacer,ResolutionGovernor} from '../src/game/performance';
import {LocalDiagnostics,type DiagnosticFrame} from '../src/game/local-diagnostics';

function feed(g:ResolutionGovernor,seconds:number,rate:number){
  for(let index=0;index<seconds*rate;index++)g.sample(1/rate);
}
describe('mobile frame budget',()=>{
  it('sheds effects before pixels under continued stress and restores them last',()=>{
    const g=new ResolutionGovernor();
    g.maxEffectLevel=2;
    feed(g,6,25);expect(g.effectLevel).toBe(0);
    feed(g,4,25);expect(g.effectLevel).toBe(1);expect(g.scale).toBe(1);
    feed(g,7,25);expect(g.effectLevel).toBe(2);expect(g.scale).toBe(1);
    feed(g,8,25);expect(g.scale).toBeLessThan(1);
    feed(g,12,60);expect(g.effectLevel).toBe(2);
    feed(g,90,60);expect(g.scale).toBe(1);expect(g.effectLevel).toBe(0);
  });
  it('does not interpret the deliberate battery cap as frame pressure',()=>{
    const g=new ResolutionGovernor();g.batterySaver=true;
    feed(g,60,30);expect(g.scale).toBe(1);
    feed(g,10,15);expect(g.scale).toBeLessThan(1);
  });
  it.each([60,90,120,144])('paces battery mode near 30 FPS on a %i Hz panel',hz=>{
    const pacer=new BatteryFramePacer();
    let frames=0;
    for(let i=0;i<hz*2;i++)if(pacer.due(i*1000/hz,true))frames++;
    expect(frames).toBe(60);
    expect(pacer.due(2000,false)).toBe(true);
  });
});
it('keeps a bounded local report only while the player opts in',()=>{
  const recorder=new LocalDiagnostics();
  const frame:DiagnosticFrame={fps:30,quality:'high',renderScale:1,batterySaver:true,drawCalls:88,geometries:10,textures:8};
  recorder.sample(0,frame);recorder.fault('runtime');
  expect(JSON.parse(recorder.report()).frames).toEqual([]);
  recorder.setEnabled(true);
  for(let i=0;i<200;i++){recorder.sample(i*10000,frame);recorder.sample(i*10000+200,frame);recorder.fault('runtime');}
  const report=JSON.parse(recorder.report());
  expect(report.frames).toHaveLength(180);expect(report.faults).toHaveLength(12);
  recorder.setEnabled(false);expect(JSON.parse(recorder.report()).frames).toEqual([]);
  expect(JSON.parse(recorder.report()).faults).toEqual([]);
});
