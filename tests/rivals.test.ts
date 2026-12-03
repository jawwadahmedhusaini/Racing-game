import {expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {createRivalState,rivalLineup,rivals,paceAssist,chooseRivalBoost} from '../src/game/rivals';
import {NO_INPUT,RaceSimulation} from '../src/game/simulation';
import {Track} from '../src/game/track';

const track=new Track('city');

it('has eight named rivals and a repeatable six-car selection for each seed',()=>{
  expect(new Set(rivals.map(i=>i.id)).size).toBe(8);
  expect(new Set(rivals.map(i=>i.avatar)).size).toBe(8);
  expect(new Set(rivals.map(i=>i.style)).size).toBe(8);
  const a=rivalLineup('sprint','city',13);
  expect(a).toEqual(rivalLineup('sprint','city',13));
  expect(a.map(i=>i.id)).not.toEqual(rivalLineup('sprint','city',14).map(i=>i.id));
  expect(a).toHaveLength(6);
  expect(new Set(a.map(i=>i.id)).size).toBe(6);
});

it('bounds the assist to nearby, moving competitors and accepted target-speed fractions',()=>{
  for(const difficulty of ['rookie','pro','expert'] as const){
    expect(paceAssist(30,42,difficulty)).toBeGreaterThan(1);
    expect(paceAssist(-30,42,difficulty)).toBeLessThan(1);
    expect(paceAssist(30,0,difficulty)).toBe(1);
    expect(paceAssist(500,50,difficulty)).toBe(1);
    for(let gap=-200;gap<=200;gap++)expect(Math.abs(paceAssist(gap,30,difficulty)-1)).toBeLessThanOrEqual(.04);
  }
});

it('releases and re-presses the physical nitro button when the rival has a clear route',()=>{
  const sim=new RaceSimulation({track,car:CARS[6],mode:'sprint',difficulty:'expert',upgrade:0});
  const driver=sim.drivers[1],state=createRivalState(1),profile=rivals.find(rival=>rival.style==='Nitro specialist')!;
  driver.speed=52;driver.nitro=80;driver.boost=1;driver.handling.boostAge=.61;driver.boostPrevious=true;
  expect(chooseRivalBoost(driver,state,profile,'expert',true)).toBe(false);
  driver.handling.boostAge=.78;driver.boostPrevious=false;driver.boost=0;
  expect(chooseRivalBoost(driver,state,profile,'expert',false)).toBe(false);
  expect(chooseRivalBoost(driver,state,profile,'expert',true)).toBe(true);
  sim.integrate(driver,1/60,{...NO_INPUT,throttle:1,nitro:true});
  expect(driver.boost).toBe(3);
});

it('clears the occupied starting lane with steering and throttle at low speed',()=>{
  const sim=new RaceSimulation({track,car:CARS[6],mode:'sprint',difficulty:'rookie',upgrade:0});
  for(let i=0;i<16*60;i++)sim.step(1/60,NO_INPUT);
  expect(sim.drivers.slice(1).every(driver=>driver.distance>80)).toBe(true);
  expect(sim.player.distance).toBeLessThan(12);
});

it('restores physical forward progress in a seeded race after a late grid jam',()=>{
  const sim=new RaceSimulation({track,car:CARS[6],mode:'sprint',difficulty:'pro',upgrade:0,seed:11,finishField:true});
  for(let i=0;i<125*60&&sim.status!=='finished';i++)sim.step(1/60,
    sim.player.finishTime===null?sim.aiInput(sim.player):NO_INPUT);
  expect(sim.drivers.every(driver=>driver.finishTime!==null)).toBe(true);
  expect(sim.drivers.slice(1).every(driver=>driver.distance>=track.length)).toBe(true);
});
