import {expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {NO_INPUT,RaceSimulation} from '../src/game/simulation';
import {Track} from '../src/game/track';
import {formatRules,medalCount} from '../src/game/race-rules';
import {parseSave} from '../src/game/storage';

const track=new Track('city');
function race(mode:'drift'|'duel'|'takedown'){
  return new RaceSimulation({car:CARS[6],track,mode,difficulty:'rookie',upgrade:0});
}

it('uses a solo drift lap, a single named duel rival, and six takedown targets',()=>{
  expect(race('drift').drivers).toHaveLength(1);
  const duel=race('duel');
  expect(duel.drivers).toHaveLength(2);
  expect(duel.drivers[1].rival?.style).toBe('Blocker');
  expect(race('takedown').drivers).toHaveLength(7);
  expect([race('drift'),duel,race('takedown')].every(s=>s.laps===1)).toBe(true);
});

it('grades a completed drift event and prevents earning points for replaying the same corner',()=>{
  const s=race('drift'),p=s.player;
  s.status='racing';p.distance=100;p.speed=32;p.lateral=0;
  s.step(.2,{...NO_INPUT,throttle:1,steer:.45,drift:true});
  const earned=s.challenge?.score??0;
  expect(earned).toBeGreaterThan(0);
  p.distance=100;p.speed=32;p.lateral=p.heading=p.slipAngle=0;
  s.step(.1,{...NO_INPUT,throttle:1,steer:.45,drift:true});
  expect(s.challenge?.score).toBe(earned);
  expect(medalCount(formatRules.drift,1150)).toBe(2);
});

it('scores takedowns on distinct opponents and does not grant a medal for timing out',()=>{
  const sim=race('takedown'),[player,rival]=sim.drivers;
  sim.status='racing';sim.drivers=[player,rival];
  for(let i=0;i<2;i++){
    player.distance=30;rival.distance=34.7;
    player.lateral=rival.lateral=0;player.heading=rival.heading=0;
    player.speed=60;rival.speed=29;
    rival.handling.protection=rival.handling.wreck=0;
    sim.step(1/60,{...NO_INPUT,throttle:1});
  }
  expect(player.handling.takedowns).toBe(2);
  expect(sim.challenge?.score).toBe(1);
  sim.elapsed=formatRules.takedown.challenge!.deadline;
  sim.step(1/60,NO_INPUT);
  expect(sim.status).toBe('finished');
  expect(sim.challenge?.completed).toBe(false);
  expect(sim.challenge?.stars).toBe(0);
});

it('retains old best times and parses score records only for recognised challenges',()=>{
  const save=parseSave(JSON.stringify({version:1,bestTimes:{'city-v9-sprint':70,'city-v10-duel':73,'coast-v10-sprint':1},
    bestScores:{'city-drift':1200,'coast-takedown':2,'city-quick':290}}));
  expect(save.bestTimes).toEqual({'city-v9-sprint':70,'city-v10-duel':73});
  expect(save.bestScores).toEqual({'city-drift':1200,'coast-takedown':2});
});
