import {expect,it} from 'vitest';
import {GhostRecorder,ghostAt,readGhost} from '../src/game/ghost';
import {historicalCars as CARS} from '../src/game/content';
import {NO_INPUT,RaceSimulation} from '../src/game/simulation';
import {Track} from '../src/game/track';

it('interpolates positions and yaw across the angular seam',()=>{
  const ghost=readGhost({version:1,track:'city',car:'orion-r',duration:100,
    frames:[[0,0,-300,3090,0],[100,620,-400,-3090,10]]},'city')!;
  expect(ghostAt(ghost,.05)).toMatchObject({distance:3.1,lateral:-3.5,height:.05});
  expect(Math.abs(ghostAt(ghost,.05)!.heading)).toBeCloseTo(Math.PI);
  expect(ghostAt(ghost,.101)).toBeNull();
});

it('rejects malformed and incompatible ghost data before it reaches rendering',()=>{
  const record={version:1,track:'city',car:'orion-r',duration:100,
    frames:[[0,0,0,0,0],[100,620,0,0,0]]};
  expect(readGhost(record,'coast')).toBeNull();
  expect(readGhost({...record,car:'missing'},'city')).toBeNull();
  expect(readGhost({...record,frames:[[0,0,0,0,0],[100,Infinity,0,0,0]]},'city')).toBeNull();
  expect(readGhost({...record,frames:[[0,0,0,0,0],[0,620,0,0,0]]},'city')).toBeNull();
});

it('records the interpolated finish clock and discards a lap with recovery',()=>{
  const track=new Track('city');
  const sim=new RaceSimulation({track,car:CARS[0],mode:'time',difficulty:'rookie',upgrade:0});
  const recorder=new GhostRecorder(sim);
  sim.status='racing';sim.player.distance=track.length-8;sim.player.speed=27;
  for(let i=0;i<60&&sim.status==='racing';i++){
    sim.step(1/60,{...NO_INPUT,steer:sim.steeringFor(sim.player,-3)});
    recorder.observe(sim);
  }
  const run=recorder.finish(sim);
  expect(run?.duration).toBe(Math.round(sim.player.finishTime!*1000));
  expect(run?.frames.at(-1)?.[1]).toBe(Math.round(track.length*100));
  sim.recoveries++;
  expect(recorder.finish(sim)).toBeNull();
});
