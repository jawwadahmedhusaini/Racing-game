import {describe,expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {NO_INPUT,RaceSimulation,type Controls} from '../src/game/simulation';
import {Track} from '../src/game/track';
import {techniqueScore} from '../src/game/handling';

const track=new Track('city');
function race(mode:'time'|'sprint'='time'){
  return new RaceSimulation({car:CARS[6],track,mode,difficulty:'rookie',upgrade:0});
}
function advance(sim:RaceSimulation,seconds:number,input:Partial<Controls>={}){
  for(let i=0;i<Math.round(seconds*60);i++)sim.step(1/60,{...NO_INPUT,...input});
}

describe('Phase 2 handling',()=>{
  it('rewards throttle pressed and held inside the launch window',()=>{
    const timed=race(), early=race(), released=race();
    advance(timed,3.1);advance(timed,.42,{throttle:1});
    advance(early,3.52,{throttle:1});
    advance(released,3.1);advance(released,.18,{throttle:1});advance(released,.24);
    expect(timed.player.speed).toBeGreaterThan(4);
    expect(timed.lastEvent).toBe('PERFECT START');
    expect(early.player.speed).toBeLessThan(1);
    expect(released.player.speed).toBeLessThan(1);
  });

  it('requires a release and a second press in the perfect nitro window',()=>{
    const sim=race(), p=sim.player;
    sim.status='racing';p.speed=42;p.lateral=0;p.nitro=70;
    advance(sim,.65,{nitro:true});
    expect(p.boost).toBe(1);
    advance(sim,1/60);
    advance(sim,1/60,{nitro:true});
    expect(p.boost).toBe(3);
    expect(sim.lastEvent).toBe('PERFECT NITRO');
  });

  it('keeps shockwave and early nitro presses distinct',()=>{
    const sim=race(), p=sim.player;
    sim.status='racing';p.speed=42;p.nitro=65;
    advance(sim,.1,{nitro:true});
    advance(sim,1/60);
    advance(sim,1/60,{nitro:true});
    expect(p.boost).toBe(1);
    advance(sim,.02);p.nitro=100;
    advance(sim,.02,{nitro:true});
    expect(p.boost).toBe(2);
  });

  it('carries a tap into a drift and awards quality rather than a held button',()=>{
    const sim=race(), p=sim.player;
    sim.status='racing';p.lateral=0;p.speed=35;p.nitro=30;
    advance(sim,1/60,{drift:true,steer:.55,throttle:1});
    advance(sim,.34,{steer:.55,throttle:1});
    expect(p.driftTotal).toBeGreaterThan(.25);
    expect(p.handling.driftScore).toBeGreaterThan(0);
    expect(p.nitro).toBeGreaterThan(35);
    const score=p.handling.driftScore;
    advance(sim,.5,{drift:true,throttle:1});
    expect(p.handling.driftScore).toBe(score);
  });
});

describe('Phase 2 stunts and impacts',()=>{
  it('completes a roll from a fast ramp launch and only awards it at landing',()=>{
    const sim=race(),p=sim.player;
    sim.status='racing';p.lateral=5.15;p.distance=track.length*.18+12.9;p.rampLift=1.43;p.speed=42;p.nitro=20;
    advance(sim,1/60,{throttle:1});
    expect(p.jumpTotal).toBe(1);
    advance(sim,1/60,{drift:true,steer:-1});
    expect(p.handling.rollDirection).toBe(-1);
    expect(p.handling.stunts).toBe(0);
    for(let i=0;i<150&&p.jumpRewardPending;i++)sim.step(1/60,{...NO_INPUT,steer:sim.steeringFor(p,4.7)});
    expect(p.handling.stunts).toBe(1);
    expect(techniqueScore(p)).toBe(300);
    expect(p.nitro).toBeGreaterThan(39);
    expect(p.airborne).toBe(0);
  });

  it('cannot initiate a stunt when falling or merely driving along the ground',()=>{
    const sim=race(),p=sim.player;
    sim.status='racing';p.lateral=0;p.speed=50;
    advance(sim,.12,{drift:true,steer:1});
    expect(p.handling.rollDirection).toBe(0);
    p.jumpRewardPending=true;p.airborne=1.2;p.verticalSpeed=-7;
    advance(sim,.05);advance(sim,.02,{drift:true,steer:1});
    expect(p.handling.rollDirection).toBe(0);
  });

  for(const playerAttacks of [true,false]){
    it(`gives the ${playerAttacks?'rival':'player'} bounded recovery and repeat-hit protection`,()=>{
      const sim=race('sprint'),[player,rival]=sim.drivers;
      sim.drivers=[player,rival];sim.status='racing';
      const attacker=playerAttacks?player:rival,victim=playerAttacks?rival:player;
      attacker.distance=30;victim.distance=34.7;
      attacker.lateral=victim.lateral=0;
      attacker.speed=60;victim.speed=29;
      advance(sim,1/60,{throttle:1});
      expect(attacker.handling.takedowns).toBe(1);
      expect(techniqueScore(attacker)).toBe(500);
      expect(victim.handling.wreck).toBeGreaterThan(.5);
      expect(victim.handling.protection).toBeGreaterThan(1);
      advance(sim,.9,{throttle:1});
      expect(victim.handling.wreck).toBe(0);
      expect(victim.handling.protection).toBeGreaterThan(0);
      expect(victim.speed).toBeGreaterThan(0);
      attacker.distance=victim.distance-4.55;attacker.lateral=victim.lateral;
      attacker.heading=victim.heading=0;attacker.speed=60;victim.speed=23;
      advance(sim,1/60,{throttle:1});
      expect(victim.handling.wreckSerial).toBe(1);
    });
  }
});

it('links sustained drifts and rejects a one-tick score chain',()=>{
  const sim=race(),p=sim.player;
  sim.status='racing';p.speed=29;p.lateral=0;
  for(let i=0;i<4;i++){
    sim.integrate(p,1/120,{...NO_INPUT,drift:true,steer:.5});
    sim.integrate(p,1/120,NO_INPUT);
  }
  expect(p.handling.driftChain).toBe(1);
  for(let i=0;i<36;i++)sim.integrate(p,1/120,{...NO_INPUT,drift:true,steer:.5});
  sim.integrate(p,1/120,NO_INPUT);
  sim.integrate(p,1/120,{...NO_INPUT,drift:true,steer:-.5});
  expect(p.handling.driftChain).toBe(2);
});

// Stock calibration at 250 km/h. The six original Phase 5 chassis have their
// own yaw response, while the archived roster keeps its original formula.
const highSpeedTurnCapacity: Readonly<Record<string, number>> = {
  rill: .910, sirocco: .832, ember: .939, argent: .761, tempest: .933, peregrine: .863,
  'sirocco-cup': .869, 'tempest-works': .942,
};

it.each(CARS)('keeps high-speed full lock in the $name tuning band',spec=>{
  const sim=new RaceSimulation({car:spec,track,mode:'time',difficulty:'rookie',upgrade:0});
  const d=sim.player;
  d.distance=50;d.lateral=0;d.speed=250/3.6;
  const expected = highSpeedTurnCapacity[spec.id];
  if (expected === undefined) expect(sim.turnCapacity(d)).toBeCloseTo(1.75/2.25*spec.handling/90,8);
  else expect(sim.turnCapacity(d)).toBeCloseTo(expected, 3);
  sim.integrate(d,1/120,{...NO_INPUT,steer:1});
  expect(d.yawVelocity).toBeLessThan(-.038);expect(d.yawVelocity).toBeGreaterThan(expected === undefined ? -.06 : -.075);
});

it('retains analog throttle and treats brake as an override for a launch',()=>{
  const withPad=race(),braking=race();
  advance(withPad,3.1);advance(braking,3.1);
  advance(withPad,.42,{throttle:.8,manualThrottle:.8});
  advance(braking,.42,{throttle:.8,manualThrottle:.8,brake:.1});
  expect(withPad.player.speed).toBeGreaterThan(4);
  expect(braking.player.speed).toBe(0);
});

it('keeps held Stable drift on the guarded deck and regains grip after release',()=>{
  const sim=race(),p=sim.player;
  sim.status='racing';p.speed=58;p.distance=80;p.lateral=0;
  let worst=0;
  for(let i=0;i<120;i++){
    sim.step(1/60,{...NO_INPUT,throttle:1,steer:1,drift:true,steeringAssist:'stable'});
    worst=Math.max(worst,Math.abs(p.lateral)-sim.roadClearance(p));
  }
  expect(worst).toBeLessThan(.01);
  advance(sim,.7);
  expect(Math.abs(p.slipAngle)).toBeLessThan(.02);
});

it('lets a boost-assisted side hit wreck a moving rival but gives no award for a light rub',()=>{
  for(const heavy of [true,false]){
    const sim=race('sprint'),[a,b]=sim.drivers;
    sim.status='racing';sim.drivers=[a,b];
    a.distance=b.distance=48;a.lateral=-1.0;b.lateral=1.3;
    a.heading=heavy?-.31:-.04;b.heading=0;a.speed=56;b.speed=49;
    advance(sim,1/60,{nitro:true,throttle:1});
    expect(a.handling.takedowns).toBe(heavy?1:0);
    expect(b.handling.wreck>0).toBe(heavy);
  }
});
