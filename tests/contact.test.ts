import {it,expect} from 'vitest';
import {NO_INPUT,RaceSimulation} from '../src/game/simulation';
import {contactOffset} from '../src/game/contact';
import {Track} from '../src/game/track';
import {CARS} from '../src/game/content';
const track=new Track('coast');
function pair(){const sim=new RaceSimulation({track,car:CARS[0],mode:'quick',difficulty:'rookie',upgrade:0});return sim.drivers.slice(0,2);}
it('detects contact with a lapped rival and across the start-line seam',()=>{const [a,b]=pair();a.lateral=b.lateral=0;a.distance=track.length-.5;b.distance=.5;expect(contactOffset(a,b,track.length)).not.toBeNull();a.distance=track.length+100;b.distance=101;expect(contactOffset(a,b,track.length)).not.toBeNull();b.distance=120;expect(contactOffset(a,b,track.length)).toBeNull();});
it('handles a sideways car using its full body instead of a lane-sized collision box',()=>{const [a,b]=pair();a.distance=b.distance=100;a.lateral=0;b.lateral=3;a.heading=Math.PI/2;const hit=contactOffset(a,b,track.length);expect(hit).not.toBeNull();a.lateral+=hit!.x;b.lateral-=hit!.x;a.distance+=hit!.z;b.distance-=hit!.z;expect(contactOffset(a,b,track.length)).toBeNull();});
it('does not report separated rotated bodies whose axis-aligned bounds overlap',()=>{const [a,b]=pair();a.heading=b.heading=Math.PI/4;a.distance=b.distance=100;a.lateral=0;b.lateral=3.5;expect(contactOffset(a,b,track.length)).toBeNull();});
it('keeps a wrecked rival physically solid so the attacker cannot pass through its body',()=>{
  const sim=new RaceSimulation({track,car:CARS[0],mode:'quick',difficulty:'rookie',upgrade:0});
  sim.drivers=sim.drivers.slice(0,2);sim.status='racing';
  const [a,b]=sim.drivers;
  a.distance=100;b.distance=104.7;a.lateral=b.lateral=0;a.speed=65;b.speed=25;
  for(let i=0;i<24;i++)sim.step(1/60,{...NO_INPUT,throttle:1});
  expect(b.handling.wreck).toBeGreaterThan(0);
  expect(a.distance).toBeLessThan(b.distance);
  expect(contactOffset(a,b,track.length)).toBeNull();
});
it('separates two cars squeezed against a guardrail without leaving them overlapping',()=>{
  const sim=new RaceSimulation({track,car:CARS[0],mode:'quick',difficulty:'rookie',upgrade:0});
  sim.drivers=sim.drivers.slice(0,2);sim.status='racing';
  const [a,b]=sim.drivers;
  const wall=sim.roadClearance(b);
  a.distance=b.distance=140;b.lateral=wall;a.lateral=wall-1.6;a.speed=b.speed=40;
  sim.step(1/60,{...NO_INPUT,throttle:1,steer:.6});
  expect(Math.abs(b.lateral)).toBeLessThanOrEqual(sim.roadClearance(b)+1e-5);
  expect(contactOffset(a,b,track.length)).toBeNull();
});
