import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {historicalCars as CARS} from '../src/game/content';
import {RaceSimulation,type Controls} from '../src/game/simulation';
import {Track} from '../src/game/track';
import tape from './fixtures/neon-harbor-sprint-3.2.json';
import expected from './fixtures/neon-harbor-sprint-4.0.expected.json';
import {canonicalRaceState} from '../scripts/perf/race-state';

function replay(mutate?: (controls:Controls,tick:number)=>Controls){
  const track=new Track('city');
  const car=CARS.find(entry=>entry.id==='orion-r')!;
  const race=new RaceSimulation({car,track,mode:'sprint',difficulty:'rookie',upgrade:0});
  for(const [tick,[throttle,brake,steer,drift,nitro]] of tape.input.entries()){
    const controls={throttle,brake,steer,drift:!!drift,nitro:!!nitro};
    race.step(1/tape.rateHz,mutate?.(controls,tick)??controls);
  }
  const hash=createHash('sha256').update(canonicalRaceState(race)).digest('hex');
  return {race,hash};
}

it('replays a minute of recorded inputs against the pinned curated rival state hash',()=>{
  expect(tape.input.length/tape.rateHz).toBe(60);
  const first=replay(),second=replay();
  expect(first.hash).toBe(expected.sha256);
  expect(first.hash).toBe(second.hash);
  // An older steering tape diverges after traffic changes its first contact.
  expect(first.race.player.distance).toBeGreaterThan(200);
  expect(first.race.bestSpeed).toBeGreaterThan(120);
});

it('detects a changed brake input in the same recording',()=>{
  const braked=replay((controls,tick)=>tick>=500&&tick<620?{...controls,brake:1}:controls);
  expect(braked.hash).not.toBe(expected.sha256);
});

it('ignores sub-micrometer contact drift while retaining gameplay-relevant differences',()=>{
  const {race}=replay();
  const baseline=canonicalRaceState(race);
  race.player.lateral+=1e-10;
  expect(canonicalRaceState(race)).toBe(baseline);
  race.player.lateral+=.001;
  expect(canonicalRaceState(race)).not.toBe(baseline);
});
