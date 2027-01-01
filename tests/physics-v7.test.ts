import {describe,expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {chassisProfile} from '../src/game/handling';
import {NO_INPUT,RaceSimulation,type Controls} from '../src/game/simulation';
import {Track} from '../src/game/track';

function stepFor(sim:RaceSimulation,seconds:number,input:Partial<Controls>={}){
  const frames=Math.round(seconds*60);
  for(let i=0;i<frames;i++)sim.step(1/60,{...NO_INPUT,...input});
}

describe('v7.0 Stage 3 AAA Vehicle Physics',()=>{
  it('assigns distinct bespoke chassis dynamics to all 12 playable S-class cars',()=>{
    expect(CARS).toHaveLength(12);
    const profiles=CARS.map(c=>chassisProfile(c.id));
    expect(profiles.every(p=>p.slip>=.40&&p.slip<=.66)).toBe(true);
    // AWD vs RWD differentiation
    expect(chassisProfile('terzo-millennio').drivetrain).toBe('AWD');
    expect(chassisProfile('lamborghini-revuelto').drivetrain).toBe('AWD');
    expect(chassisProfile('ford-mustang-gt3').drivetrain).toBe('RWD');
    expect(chassisProfile('porsche-992-gt3').drivetrain).toBe('RWD');
    // Mustang GT3 allows significantly wider drift slip than surgical Porsche 992 GT3 R
    expect(chassisProfile('ford-mustang-gt3').slip).toBeGreaterThan(chassisProfile('porsche-992-gt3').slip+.15);
    expect(chassisProfile('porsche-992-gt3').aeroDownforce).toBeGreaterThan(chassisProfile('spectre').aeroDownforce);
  });

  it('supports true counter-steering without flipping the slide sign',()=>{
    const sim=new RaceSimulation({car:CARS.find(c=>c.id==='ford-mustang-gt3')!,track:new Track('desert'),mode:'time',difficulty:'rookie',upgrade:0});
    const p=sim.player;
    sim.status='racing';p.distance=120;p.lateral=0;p.speed=48;
    // Initiate a right-hand drift (steer = +0.85)
    stepFor(sim,.35,{throttle:1,steer:.85,drift:true});
    expect(p.handling.driftDir).toBe(1);
    expect(p.slipAngle).toBeGreaterThan(.30);
    // Counter-steer left (-0.55) while holding drift: slide stays positive and controlled
    stepFor(sim,.35,{throttle:1,steer:-.55,drift:true});
    expect(p.handling.driftDir).toBe(1);
    expect(p.slipAngle).toBeGreaterThan(.10);
    expect(p.drift).toBeGreaterThan(.15);
    // Sustained full opposite lock catches the slide cleanly
    stepFor(sim,.45,{throttle:1,steer:-1,drift:true});
    expect(p.handling.driftDir).toBe(0);
  });

  it('arms Brake-to-Drift on a crisp steering brake-tap and grants drift-exit mini-turbo',()=>{
    const sim=new RaceSimulation({car:CARS.find(c=>c.id==='ferrari-296-gt3')!,track:new Track('desert'),mode:'time',difficulty:'rookie',upgrade:0});
    const p=sim.player;
    sim.status='racing';p.distance=140;p.lateral=0;p.speed=45;
    // Tap brake briefly while steering hard -> does not score while braking, arms driftTap
    stepFor(sim,.10,{brake:1,steer:.75});
    expect(p.driftTotal).toBe(0);
    expect(p.handling.driftTap).toBeGreaterThan(.4);
    // Release brake and get on throttle -> enters sustained drift without pressing Space
    stepFor(sim,.85,{throttle:1,steer:.75,drift:true});
    expect(p.driftTotal).toBeGreaterThan(.6);
    expect(p.slipAngle).toBeGreaterThan(.28);
    // Straighten out on full throttle -> triggers drift-exit mini-turbo surge
    stepFor(sim,.05,{throttle:1,steer:0,drift:false});
    expect(p.handling.driftExitBoost).toBeGreaterThan(.35);
    expect(p.handling.driftExitStrength).toBeGreaterThan(2);
    expect(sim.lastEvent).toBe('DRIFT EXIT BOOST');
  });

  it('models longitudinal and lateral chassis weight transfer with trail-braking front bite',()=>{
    const sim=new RaceSimulation({car:CARS.find(c=>c.id==='porsche-992-gt3')!,track:new Track('desert'),mode:'time',difficulty:'rookie',upgrade:0});
    const p=sim.player;
    sim.status='racing';p.distance=100;p.lateral=0;p.speed=55;
    // Hard braking loads the front axle (pitchLoad > 0)
    stepFor(sim,.22,{brake:1});
    expect(p.pitchLoad).toBeGreaterThan(.4);
    // Hard throttle shifts weight rearward (pitchLoad < 0)
    stepFor(sim,.45,{throttle:1,nitro:true});
    expect(p.pitchLoad).toBeLessThan(-.2);
    // Sustained high-speed cornering builds lateral rollLoad
    p.speed=60;
    stepFor(sim,.35,{throttle:1,steer:.8});
    expect(Math.abs(p.rollLoad)).toBeGreaterThan(.25);
  });

  it('builds aerodynamic slipstream drafting pull and nitro charge behind a rival',()=>{
    const sim=new RaceSimulation({car:CARS[0],track:new Track('desert'),mode:'quick',difficulty:'pro',upgrade:0});
    sim.status='racing';
    const [player,rival]=sim.drivers;
    sim.drivers=[player,rival];
    sim.aiInput=()=>NO_INPUT;
    player.distance=100;rival.distance=116;
    player.lateral=rival.lateral=0;
    player.speed=62;rival.speed=62;player.nitro=30;
    stepFor(sim,.45,{throttle:1});
    expect(player.drafting).toBeGreaterThan(.5);
    expect(player.nitro).toBeGreaterThan(31.5);
  });

  it('emits car-to-car scrape sparks from the exact contact side and recovers clear of traffic',()=>{
    const sim=new RaceSimulation({car:CARS[0],track:new Track('coast'),mode:'quick',difficulty:'pro',upgrade:0});
    sim.status='racing';
    const [player,rival]=sim.drivers;
    sim.drivers=[player,rival];
    sim.aiInput=()=>NO_INPUT;
    // Side-by-side rub: rival is on player's right (+lateral)
    player.distance=120;rival.distance=120;
    player.lateral=-1.0;rival.lateral=1.0;
    player.speed=52;rival.speed=40;
    player.heading=-.12;rival.heading=0;
    stepFor(sim,1/60,{throttle:1});
    expect(player.scrape).toBeGreaterThan(.2);
    expect(player.scrapeSide).toBe(1);
    expect(rival.scrapeSide).toBe(-1);

    // Manual recover walks back if rival occupies the centerline spawn footprint
    player.distance=200;player.lateral=4;
    rival.distance=200;rival.lateral=0;rival.heading=0;
    sim.recover();
    expect(player.lateral).toBe(0);
    expect(player.distance).toBeLessThanOrEqual(192);
  });

  it('provides smooth progressive ramp launch velocity above 15 m/s without a sudden cliff',()=>{
    const track=new Track('coast');
    const launchAt=(speed:number)=>{
      const sim=new RaceSimulation({car:CARS[0],track,mode:'time',difficulty:'rookie',upgrade:0});
      sim.status='racing';
      sim.player.lateral=5.5;
      sim.player.distance=track.length*.18+12.9;
      sim.player.rampLift=1.43;
      sim.player.speed=speed;
      sim.step(1/60,{...NO_INPUT,throttle:1});
      return sim.player.verticalSpeed;
    };
    const v14=launchAt(14),v20=launchAt(20),v24=launchAt(24),v40=launchAt(40);
    expect(v14).toBeLessThanOrEqual(0);
    expect(v20).toBeGreaterThan(1.5);
    expect(v24).toBeGreaterThan(v20);
    expect(v40).toBeGreaterThan(8.5);
  });

  it('differentiates AWD wet launch traction from RWD wheelspin on rain circuits',()=>{
    const wetTrack=new Track('forest');
    const launch=(id:string)=>{
      const sim=new RaceSimulation({car:CARS.find(c=>c.id===id)!,track:wetTrack,mode:'time',difficulty:'rookie',upgrade:0});
      sim.status='racing';sim.player.distance=50;sim.player.lateral=0;
      stepFor(sim,.8,{throttle:1});
      return {speed:sim.player.speed,wheelSpin:sim.player.wheelSpin};
    };
    const awd=launch('terzo-millennio');
    const rwd=launch('ford-mustang-gt3');
    expect(awd.speed).toBeGreaterThan(rwd.speed);
    expect(rwd.wheelSpin).toBeGreaterThan(awd.wheelSpin);
  });
});
