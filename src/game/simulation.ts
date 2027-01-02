import {HARBOR_SPRINT,canRaceModeOnTrack,raceLapCount,type CarSpec,type RaceMode,type Difficulty} from './content';
import {Track,angleDelta,GUARDRAIL_HEIGHT} from './track';
import {contactOffset,footprint,resolveContactSpeed,resolveStaticContactSpeed,velocity,setVelocity,groundSpeed} from './contact';
import {rampSupport,rampContact,rampSurface,crossedRampLip} from './ramp';
import {boostPadCrossings} from './track-features';
import {raceGap} from './opponents';
import {createRivalState,rivalDifficulty,seededUnit,type Rival,type RivalState} from './rivals';
import {driveRival,referenceControl} from './rival-controller';
import type {SteeringAssist} from './drive-controls';
import {shiftGear,vehicleAcoustics} from './engine-voice';
import {chassisProfile,clearRoll,freshHandling,launchWindow,nitroTuning,rollPoints,takedownPoints,updateBoost,updateDrift,updateRoll} from './handling';
import {takedownCandidate,tickRecovery,wreckCar} from './takedown';
import {formatRules,medalCount} from './race-rules';
import {emptyStages,partMultiplier,raceGrid,type UpgradeStages} from './garage-tuning';

export interface Controls {throttle:number; brake:number; steer:number; drift:boolean; nitro:boolean; manualThrottle?:number; recoverReverse?:boolean; steeringAssist?:SteeringAssist;}
export const NO_INPUT:Controls={throttle:0,brake:0,steer:0,drift:false,nitro:false};
export interface Driver {
  id:number; name:string; spec:CarSpec; distance:number; lateral:number; speed:number; heading:number; yawVelocity:number; impactYaw:number; sideSpeed:number; brakeInput:number; impact:number; impactSerial:number; impactCooldown:number; scrape:number; scrapeSide:number; landingSerial:number;
  nitro:number; boost:number; drift:number; driftTotal:number; airborne:number; verticalSpeed:number; rampLift:number; jumpRewardPending:boolean; jumpClean:boolean;
  finishTime:number|null; eliminated:boolean; eliminationPosition:number|null; collision:number; steer:number; lap:number;
  targetLane:number; lastRamp:number; boostPrevious:boolean; jumpTotal:number; reverseHold:number; slipAngle:number; acceleration:number; landingImpact:number; throttle:number; gear:number;
  pitchLoad:number; rollLoad:number; drafting:number; curbRumble:number; wheelSpin:number; shiftCut:number;
  handling:ReturnType<typeof freshHandling>; rival?:Rival; strategy?:RivalState;
}
export interface RaceOptions {car:CarSpec;track:Track;mode:RaceMode;difficulty:Difficulty;upgrade:number;upgradeStages?:UpgradeStages; laps?:number; seed?:number; finishField?:boolean; boss?:Rival['id'];}
export class RaceSimulation {
  track:Track;drivers:Driver[]=[];mode:RaceMode;difficulty:Difficulty;upgrade:number;
  status:'countdown'|'racing'|'finished'='countdown';countdown=3.5;elapsed=0;laps:number;resultPosition=0;
  eliminatedAt=0;nextElimination=28;bestSpeed=0;lastEvent='';eventTimer=0;rank=1;finishedAt=0;
  bestLap:number|null=null;
  recoveries=0;
  private driftProgress=0;
  private driftPoints=0;
  private takedownVictims:number[]=[];
  private draftNoticeAt=-10;
  get challenge(){
    const rules=formatRules[this.mode].challenge;
    if(!rules)return null;
    const score=this.mode==='drift'?Math.floor(this.driftPoints):this.takedownVictims.length;
    const completed=this.player.finishTime!==null;
    return {score,completed,stars:completed?medalCount(formatRules[this.mode],score):0,
      unit:rules.unit,medals:rules.medals,timeLeft:Math.max(0,rules.deadline-this.elapsed)};
  }
  readonly seed:number;
  readonly upgradeStages?:UpgradeStages;
  private readonly finishField:boolean;
  private launchHeld=false;
  private launchArmed=false;
  private lapStart=0;
  private nextLap=1;
  private readonly railDeparture=new Map<Driver,number>();
  private readonly branchChoices=new Map<Driver,boolean>();
  private readonly claimedPads=new Map<Driver,Map<number,number>>();
  constructor(options:RaceOptions) {
    if(!canRaceModeOnTrack(options.mode,options.track.id)) throw new Error('The sprint is only available at Neon Harbor.');
    this.track=options.track;this.mode=options.mode;this.difficulty=options.difficulty;this.upgrade=options.upgrade;
    this.upgradeStages=options.upgradeStages;
    this.laps=options.mode===HARBOR_SPRINT.mode?HARBOR_SPRINT.laps:options.laps??raceLapCount(options.mode);
    this.seed=options.seed??0;
    this.finishField=options.finishField??false;
    const roster=raceGrid(options.car,options.mode,options.track.id,this.seed,this.upgrade,this.upgradeStages,options.boss);
    for(let i=0;i<=roster.length;i++){
      const rival=roster[i-1]?.rival;
      const spec=roster[i-1]?.spec??options.car;
      const lateral=(i%2===0?-1:1)*3;
      const reaction=seededUnit(this.seed+37*i)*rivalDifficulty[this.difficulty].decision*3;
      const launchDelay=(rival?.style==='Fast starter'?.02:.08)+reaction;
      this.drivers.push({id:i,name:rival?.name??'YOU',spec,distance:-Math.floor(i/2)*7,lateral,
        speed:0,heading:0,yawVelocity:0,impactYaw:0,sideSpeed:0,brakeInput:0,impact:0,impactSerial:0,
        impactCooldown:0,scrape:0,scrapeSide:0,landingSerial:0,nitro:65,boost:0,drift:0,driftTotal:0,airborne:0,
        verticalSpeed:0,rampLift:0,jumpRewardPending:false,jumpClean:false,finishTime:null,eliminated:false,
        eliminationPosition:null,collision:0,steer:0,lap:1,targetLane:lateral,lastRamp:-1,boostPrevious:false,
        jumpTotal:0,reverseHold:0,slipAngle:0,acceleration:0,landingImpact:0,throttle:0,gear:1,
        pitchLoad:0,rollLoad:0,drafting:0,curbRumble:0,wheelSpin:0,shiftCut:0,
        handling:freshHandling(),rival,strategy:rival?createRivalState(launchDelay):undefined});
    }
    this.updateRank();
  }
  get player(){return this.drivers[0];}
  get ordered(){return [...this.drivers].sort((a,b)=>{
    if(a.eliminated!==b.eliminated)return Number(a.eliminated)-Number(b.eliminated);
    if(a.eliminated)return (a.eliminationPosition??Infinity)-(b.eliminationPosition??Infinity);
    if(a.finishTime!==null||b.finishTime!==null)return a.finishTime===null?1:b.finishTime===null?-1:a.finishTime-b.finishTime;
    return b.distance-a.distance;
  });}
  updateRank(){this.rank=this.ordered.findIndex(d=>d.id===0)+1;}
  event(text:string){this.lastEvent=text;this.eventTimer=2.1;}
  turnCapacity(d:Driver){
    const stage=d.id===0?this.upgradeStages?.handling??0:0;
    const base=Math.sign(d.speed)*Math.min(Math.abs(d.speed)/9,1)*1.75/(1+Math.abs(d.speed)*.018)*(d.spec.handling/90);
    return base*(d.spec.dynamics?.yaw??1)*partMultiplier('handling',stage);
  }
  // Explicit driver steering controller for rivals and deterministic race diagnostics.
  // The player never receives this input unless a diagnostic explicitly supplies it.
  steeringFor(d:Driver,lane=0){
    const sample=this.track.sample(d.distance);
    const desiredHeading=clamp(-(lane-d.lateral)*.065,-.42,.42);
    const turn=sample.curvature*d.speed/Math.max(.5,1+sample.curvature*d.lateral)+angleDelta(d.heading,desiredHeading)*3.2;
    return clamp(-turn/Math.max(.15,this.turnCapacity(d)),-1,1);
  }
  aiInput(d:Driver):Controls {
    if(d.rival&&d.strategy)return driveRival(this,d,d.strategy,d.rival);
    const config=rivalDifficulty[this.difficulty];
    return referenceControl(this,d,this.mode==='sprint'?config.sprint*.96:config.quick*.96);
  }
  private updateDrafting(d:Driver,dt:number){
    const inAir=d.airborne>0||d.verticalSpeed>0;
    let best=0;
    if(!inAir&&d.speed>28&&d.handling.wreck<=0){
      const speedFactor=clamp((d.speed-28)/26,0,1);
      for(const other of this.drivers){
        if(other===d||other.eliminated||other.finishTime!==null||other.handling.wreck>0||other.airborne>.6)continue;
        const gap=raceGap(other.distance,d.distance,this.track.length);
        if(gap<4.5||gap>38)continue;
        const dx=Math.abs(other.lateral-d.lateral);
        if(dx>=2.6)continue;
        const wake=clamp(1-(gap-4.5)/33.5,0,1)*clamp(1-dx/2.6,0,1)*speedFactor;
        if(wake>best)best=wake;
      }
    }
    const prev=d.drafting;
    d.drafting+=(best-d.drafting)*(1-Math.exp(-dt*(best>d.drafting?4.2:6.5)));
    if(d.id===0&&prev<=.55&&d.drafting>.55&&this.elapsed-this.draftNoticeAt>6){
      this.draftNoticeAt=this.elapsed;
      this.event('SLIPSTREAM');
    }
  }
  step(dt:number,input:Controls) {
    if(!Number.isFinite(dt)||dt<=0)return;
    // Bound displacement per contact solve even when a caller supplies a long frame.
    const duration=Math.min(dt,.2),steps=Math.ceil(duration*120);
    for(let i=0;i<steps;i++)this.substep(duration/steps,input);
  }
  private substep(dt:number,input:Controls) {
    if(this.status==='finished')return;
    if(this.status==='countdown'){
      const pressed=!input.brake&&(input.manualThrottle??input.throttle)>=.65;
      if(!pressed)this.launchArmed=false;
      else if(!this.launchHeld)this.launchArmed=this.countdown>=launchWindow[0]&&this.countdown<=launchWindow[1];
      this.launchHeld=pressed;
      this.countdown-=dt;
      if(this.countdown<=0){
        this.status='racing';
        if(this.launchArmed){this.player.speed=4.7;this.event('PERFECT START');}
        else this.event('GO · OWN THE HORIZON');
      }
      return;
    }
    this.elapsed+=dt;this.eventTimer=Math.max(0,this.eventTimer-dt);
    for(const d of this.drivers) {
      if(d.eliminated||d.finishTime!==null)continue;
      this.updateDrafting(d,dt);
      const before=d.distance;
      const controls=tickRecovery(d,dt)?NO_INPUT:d.id===0?input:this.aiInput(d);
      const priorDrift=d===this.player&&this.mode==='drift'?d.handling.driftScore:0;
      this.integrate(d,dt,controls);
      if(d===this.player&&this.mode==='drift'&&d.distance>this.driftProgress&&!this.railDeparture.has(d)){
        const gain=Math.min(1,(d.distance-this.driftProgress)/Math.max(.01,d.distance-before));
        this.driftPoints+=(d.handling.driftScore-priorDrift)*gain;
        this.driftProgress=d.distance;
      }
      if(d===this.player&&!this.railDeparture.has(d)&&d.distance>=this.track.length*this.nextLap){
        const line=this.track.length*this.nextLap;
        const fraction=clamp((line-before)/Math.max(1e-9,d.distance-before),0,1);
        const crossing=this.elapsed-dt+dt*fraction;
        const lapTime=crossing-this.lapStart;
        this.bestLap=Math.min(this.bestLap??Infinity,lapTime);
        this.lapStart=crossing;
        this.nextLap++;
      }
      if(d.distance>=this.track.length*this.laps&&!this.railDeparture.has(d)){
        const fraction=clamp((this.track.length*this.laps-before)/Math.max(1e-9,d.distance-before),0,1);
        d.finishTime=this.elapsed-dt+dt*fraction;d.speed=d.sideSpeed=d.impactYaw=d.yawVelocity=0;d.boost=0;
      }
    }
    // Broadphase for seven cars: physical separation and speed exchange on close contact.
    for(let pass=0;pass<5;pass++){
    for(let i=0;i<this.drivers.length;i++)for(let j=i+1;j<this.drivers.length;j++) {
      const a=this.drivers[i],b=this.drivers[j];if(a.eliminated||b.eliminated||a.finishTime!==null||b.finishTime!==null||Math.abs(a.airborne+a.rampLift-b.airborne-b.rampLift)>1)continue;
      if(Math.abs(a.lateral-b.lateral)>6.4||Math.abs(raceGap(a.distance,b.distance,this.track.length))>6.4)continue;
      const aYaw=this.track.sample(a.distance).yaw,bYaw=this.track.sample(b.distance).yaw,roadTurn=angleDelta(aYaw,bYaw);
      const contact=contactOffset(a,b,this.track.length,roadTurn);
      if(contact){
        const canTakedown=a.handling.wreck<=0&&b.handling.wreck<=0;
        const candidate=canTakedown?takedownCandidate(a,b,contact,roadTurn):undefined;
        const av=velocity(a),bv=velocity(b,roadTurn);
        const relSpeed=Math.hypot(av.x-bv.x,av.z-bv.z);
        const closing=resolveContactSpeed(a,b,contact,roadTurn);
        this.registerImpact(a,closing);this.registerImpact(b,closing);
        // Emit car-to-car sparks from the exact side of body contact.
        if(closing>.4||relSpeed>5){
          const sparkIntensity=clamp(Math.max(closing/16,relSpeed/45),.28,1);
          const sideA=contact.x!==0?-Math.sign(contact.x):1;
          a.scrape=Math.max(a.scrape,sparkIntensity);a.scrapeSide=sideA;
          b.scrape=Math.max(b.scrape,sparkIntensity);b.scrapeSide=-sideA;
        }
        // Wall-aware lateral separation: if one car is pinned against a rail, push the inboard car clear instead of clipping.
        let shiftA=contact.x,shiftB=-contact.x;
        if(contact.x!==0){
          const railsA=this.roadLimits(a),railsB=this.roadLimits(b);
          const roomA=shiftA>0?Math.max(0,railsA.right-a.lateral):Math.max(0,a.lateral-railsA.left);
          const roomB=shiftB>0?Math.max(0,railsB.right-b.lateral):Math.max(0,b.lateral-railsB.left);
          if(Math.abs(shiftA)>roomA){
            const rem=Math.sign(shiftA)*(Math.abs(shiftA)-roomA);
            shiftA=Math.sign(shiftA)*roomA;
            shiftB-=rem;
          }else if(Math.abs(shiftB)>roomB){
            const rem=Math.sign(shiftB)*(Math.abs(shiftB)-roomB);
            shiftB=Math.sign(shiftB)*roomB;
            shiftA-=rem;
          }
        }
        a.lateral+=shiftA;b.lateral+=shiftB;a.distance+=contact.z;b.distance-=contact.z;
        a.heading=angleDelta(0,a.heading-angleDelta(aYaw,this.track.sample(a.distance).yaw));
        b.heading=angleDelta(0,b.heading-angleDelta(bYaw,this.track.sample(b.distance).yaw));
        if(closing>1)a.collision=b.collision=.25;
        if(candidate&&closing>=candidate.threshold){
          const {attacker,victim}=candidate;
          wreckCar(attacker,victim);
          if(attacker.id===0){
            if(this.mode==='takedown'&&!this.takedownVictims.includes(victim.id))this.takedownVictims.push(victim.id);
            this.event(`TAKEDOWN · +22 NITRO · +${takedownPoints} PTS`);
          }
          else if(victim.id===0)this.event('WRECKED · RECOVERING');
        }
      }
    }
    // Rival contact can push a car across the wall after its own integration.
    for(const d of this.drivers)if(!d.eliminated&&d.finishTime===null){this.constrainRamp(d);this.constrainToRoad(d,0);}
    }
    if(this.mode==='elimination'&&this.elapsed>=this.nextElimination) {
      const active=this.ordered.filter(d=>!d.eliminated&&d.finishTime===null);
      if(active.length>1){const last=active[active.length-1];last.eliminationPosition=this.drivers.filter(d=>!d.eliminated).length;last.eliminated=true;last.speed=last.sideSpeed=last.impactYaw=last.yawVelocity=0;last.boost=0;this.event(last.id===0?'ELIMINATED':`${last.name} ELIMINATED`);}
      this.eliminatedAt=this.elapsed;this.nextElimination+=22;
    }
    if(this.player.finishTime===null&&this.elapsed>=(formatRules[this.mode].challenge?.deadline??Infinity)){
      this.resultPosition=this.rank;
      this.status='finished';
      this.finishedAt=this.elapsed;
      this.player.speed=this.player.sideSpeed=this.player.boost=0;
      return;
    }
    this.updateRank();this.bestSpeed=Math.max(this.bestSpeed,groundSpeed(this.player)*3.6);
    if(this.player.finishTime!==null||this.player.eliminated||(this.mode==='elimination'&&this.drivers.filter(d=>!d.eliminated).length===1)) {
      if(this.finishField&&this.drivers.some(driver=>driver.finishTime===null&&!driver.eliminated))return;
      this.resultPosition=this.player.eliminated?this.player.eliminationPosition!:this.rank;
      this.player.finishTime??=this.elapsed;this.status='finished';this.finishedAt=this.elapsed;
    }
  }
  integrate(d:Driver,dt:number,c:Controls) {
    const previousDistance=d.distance,previousLift=d.rampLift,previousSpeed=d.speed;
    d.landingImpact=Math.max(0,d.landingImpact-dt*3);d.impact=Math.max(0,d.impact-dt*2);d.impactCooldown=Math.max(0,d.impactCooldown-dt);d.scrape=Math.max(0,d.scrape-dt*5);d.shiftCut=Math.max(0,d.shiftCut-dt);d.brakeInput=clamp(c.brake,0,1);
    const inAir=d.airborne>0||d.verticalSpeed>0;
    const sample=this.track.sample(d.distance),up=d.id===0?this.upgrade:0;
    const stages=d.id===0?this.upgradeStages??emptyStages:emptyStages;
    const dynamics=d.spec.dynamics;
    const chassis=chassisProfile(d.spec.id);
    const acoustic=vehicleAcoustics(d.spec.id);
    const max=d.spec.topSpeed/3.6*(1+up*.024)*partMultiplier('speed',stages.speed);
    const nitroRating=clamp(d.spec.nitro/90*partMultiplier('nitro',stages.nitro),.78,stages.nitro?1.31:1.15);
    const accel=(15+d.spec.acceleration*.09)*(1+up*.06)*partMultiplier('acceleration',stages.acceleration)*(dynamics?.drive??1);
    const rails=this.roadLimits(d);
    const side=d.lateral-rails.left<rails.right-d.lateral?-1:1;
    const railGap=side>0?rails.right-d.lateral:d.lateral-rails.left;
    const pressingWall=d.airborne+d.rampLift<=GUARDRAIL_HEIGHT&&railGap<=.04&&-Math.sin(d.heading+d.slipAngle)*side>.15;
    const boostStarted=updateBoost(d,c,dt,pressingWall||d.impact>.4&&d.collision>0,nitroRating);
    if(d.id===0&&boostStarted)this.event(boostStarted===2?'SHOCKWAVE':boostStarted===3?'PERFECT NITRO':'NITRO');
    const steering=clamp(c.steer,-1,1);d.steer=steering;
    const assist=c.steeringAssist==='stable'?1.5:c.steeringAssist==='direct'?0:1;
    const edgePressure=steering*side>0?clamp((1-railGap/2.5)*assist,0,1):0;
    const surfaceGrip=this.track.surfaceGrip(this.elapsed);
    // High-speed aero downforce increases cornering grip progressively above 108 km/h.
    const aeroBonus=Math.pow(clamp((Math.abs(d.speed)-30)/65,0,1),2)*chassis.aeroDownforce;
    // Tire load sensitivity: sustained lateral Gs near limit gently soften lateral bite on wet asphalt.
    const loadSoften=1-Math.max(0,Math.abs(d.rollLoad)-.68)*.28*(1.35-surfaceGrip*.35);
    const grip=d.spec.handling/90*surfaceGrip*(1+aeroBonus)*loadSoften*(dynamics?.grip??1)*partMultiplier('handling',stages.handling);
    if(inAir)updateRoll(d,dt,c.drift&&!d.handling.driftHeld,steering);
    const driftState=updateDrift(d,c,dt,steering,inAir,edgePressure,surfaceGrip);
    const {drifting,counterSteering}=driftState;
    if(d.id===0&&driftState.exitBoostTriggered)this.event('DRIFT EXIT BOOST');
    if(d.drafting>.12&&d.boost===0&&!inAir){
      d.nitro=Math.min(100,d.nitro+dt*5.5*d.drafting);
    }
    const boost=nitroTuning[d.boost];
    // A held brake stops forward travel first, then engages reverse after a deliberate dwell.
    // Opponents use the same brakes but cannot request reverse.
    const throttle=c.brake?0:c.throttle;d.throttle=throttle;
    const reverseEnabled=d.id===0||!!c.recoverReverse;
    if(c.brake&&reverseEnabled&&d.speed<=.05)d.reverseHold+=dt;else d.reverseHold=0;

    // Apex curb rumble along tight-corner road margins.
    const onCurb=!inAir&&Math.abs(d.speed)>14&&railGap<1.35&&railGap>.06&&Math.abs(sample.curvature)>.0022;
    const targetCurb=onCurb?clamp((1.35-railGap)/1.25,0,1)*clamp(Math.abs(d.speed)/45,.25,1):0;
    d.curbRumble+=(targetCurb-d.curbRumble)*(1-Math.exp(-dt*18));

    // Gear-band torque delivery: EV delivers flat instant launch punch; ICE peaks through mid-upper RPM.
    const ratio=acoustic.gearRatios[Math.min(acoustic.gearRatios.length-1,Math.max(0,d.gear-1))]??1;
    const estRpm=acoustic.idleRpm+Math.abs(d.speed)*acoustic.finalDrive*ratio;
    const rpmNorm=clamp((estRpm-acoustic.idleRpm)/Math.max(1,acoustic.redline-acoustic.idleRpm),0,1);
    const torqueBand=acoustic.powertrain==='ev-quad'
      ?1.04-rpmNorm*.06
      :.95+.11*Math.sin(Math.pow(rpmNorm,.78)*Math.PI);
    const shiftFactor=d.shiftCut>0&&d.boost===0?(acoustic.powertrain==='ev-quad'?.98:.86):1;

    // Traction & wheelspin: AWD launches crisply and dominates wet grip; RWD spins rear tires when punched.
    const lowSpeedTraction=clamp(d.speed/26,0,1);
    const dryLaunch=1+(chassis.launchGrip-1)*.35;
    const wetPenalty=(1-surfaceGrip)*(chassis.drivetrain==='AWD'?.34:.82);
    const tractionFactor=clamp(dryLaunch*(1-wetPenalty*(1-lowSpeedTraction*.55)),.72,1.08);
    const targetSpin=!inAir&&throttle>.5&&d.speed>=0
      ?clamp((drifting?Math.abs(d.drift)*.85:0)+(1-lowSpeedTraction)*(chassis.drivetrain==='RWD'?.72:.28)*(1.35-surfaceGrip*.45),0,1)
      :0;
    d.wheelSpin+=(targetSpin-d.wheelSpin)*(1-Math.exp(-dt*10));

    if(inAir){
      // Braking/traction cannot change horizontal momentum while the tires are airborne.
      const thrust=boost.air*nitroRating;
      const ceiling=max+boost.airHeadroom*nitroRating;
      d.speed=Math.min(d.speed*Math.exp(-dt*.018)+dt*thrust,Math.max(d.speed,ceiling));
    }else if(d.speed<0){
      if(throttle>0)d.speed=Math.min(0,d.speed+dt*39*throttle);
      else if(c.brake&&reverseEnabled)d.speed=Math.max(-10,d.speed-dt*8*c.brake);
      else d.speed=Math.min(0,d.speed+dt*(c.brake*39+5.2));
    }else if(d.reverseHold>=.35){d.speed=Math.max(-10,d.speed-dt*8*c.brake);}
    else {
      // A driven tire scrubbing sideways against the rail cannot put full engine
      // power into forward travel. Grip returns as soon as the body unloads.
      const release=Math.max(0,-steering*side*Math.sign(d.speed));
      const wallGrip=1/(1+18*d.scrape*(1-release));
      const draftHeadroom=max*.06*d.drafting;
      const exitSurge=d.handling.driftExitBoost>0?d.handling.driftExitStrength:0;
      const power=throttle*accel*wallGrip*torqueBand*shiftFactor*tractionFactor*(1-Math.pow(d.speed/(max+draftHeadroom+(d.boost?25*nitroRating:0)),2));
      const ceiling=max+draftHeadroom+boost.headroom*nitroRating+(exitSurge>0?5.5:0);
      const brakePower=c.brake*39*surfaceGrip*(dynamics?.braking??chassis.braking);
      const driftDrag=Math.abs(d.drift)*(counterSteering?3.6:5.2);
      const draftPull=throttle>.3?4.5*d.drafting:0;
      // Releasing/exhausting boost lowers the power ceiling, not existing momentum.
      d.speed=clamp(d.speed+dt*(power+draftPull+exitSurge-brakePower-(throttle?1.4:5.2)-driftDrag+boost.ground*nitroRating),0,Math.max(d.speed,ceiling));
    }
    // Integrate the car's own world heading. Curved road coordinates never steer it.
    // Positive control means physical right, which is negative world-Y yaw.
    // Trail-braking weight transfer onto the front axle sharpens corner entry bite.
    const frontLoadBite=inAir?1:1+Math.max(0,d.pitchLoad)*.14*chassis.frontBite;
    const driftDir=d.handling.driftDir;
    let yawDrive:number;
    if(inAir){
      yawDrive=-steering*(d.handling.rollDirection===0?.24:.1);
    }else if(drifting&&driftDir!==0){
      const driftScale=(1.17-.36*edgePressure)*surfaceGrip*(dynamics?.drift??chassis.driftYaw);
      if(counterSteering){
        // Counter-steering opens the drift arc smoothly instead of snapping nose backwards.
        const blend=clamp(1+steering*driftDir,0,1);
        yawDrive=-driftDir*(.38+.58*blend)*driftScale;
      }else{
        yawDrive=-steering*driftScale;
      }
    }else{
      yawDrive=-steering*surfaceGrip*frontLoadBite;
    }
    const desiredYaw=yawDrive*this.turnCapacity(d);
    // Countersteering unloads a grounded corner from the rail. Let the tires
    // respond promptly while the player is actively steering into the road.
    const unloading=!inAir&&steering*side*d.speed<0&&railGap<.8;
    d.yawVelocity+=(desiredYaw-d.yawVelocity)*Math.min(1,dt*(d.airborne>.3?1.2:drifting?4.1:unloading?22:7.5)*(dynamics?.response??1));
    d.heading+=d.yawVelocity*dt;
    // A collision turns the body, not its existing world-space momentum.
    if(Math.abs(d.impactYaw)>1e-9){const motion=velocity(d);d.heading+=d.impactYaw*dt;setVelocity(d,motion);d.impactYaw*=Math.exp(-dt*(inAir?.8:3.5));}else d.impactYaw=0;
    const slip=d.slipAngle;
    const previousLateral=d.lateral;
    const previousRamp=previousLift>0?rampSurface(this.track,d,footprint(d)):null;
    d.sideSpeed*=Math.exp(-dt*(inAir?.1:6*grip));
    d.lateral+=(-Math.sin(d.heading+slip)*d.speed+Math.cos(d.heading+slip)*d.sideSpeed)*dt;
    const advance=(d.speed*Math.cos(d.heading+slip)+Math.sin(d.heading+slip)*d.sideSpeed)/Math.max(.5,1+sample.curvature*d.lateral)*dt;
    d.distance+=advance;
    const roadTurn=angleDelta(sample.yaw,this.track.sample(d.distance).yaw);
    d.heading=angleDelta(0,d.heading-roadTurn);
    d.collision=Math.max(0,d.collision-dt);
    if(this.constrainToRoad(d,dt,previousDistance))return;
    this.constrainRamp(d,advance);
    if(!inAir&&this.track.boostPads.length&&d.speed>8)this.collectPads(d,previousDistance,previousLateral);
    const floor=rampSupport(this.track,d,footprint(d));
    const lap=Math.floor(Math.max(0,d.distance)/this.track.length);
    if(d.airborne===0&&d.verticalSpeed===0){
      if(previousLift>floor+.03){
        d.airborne=previousLift;d.rampLift=0;
        const forward=velocity(d).z;
        // Smooth ramp launch progression above 15 m/s eliminates the hard 25 m/s velocity cliff,
        // while keeping full barrel-roll height and Air Time rewards for high-speed launches (>25 m/s).
        const crossedLip=previousLift>1.05&&previousRamp?crossedRampLip(this.track,previousDistance,d.distance,previousRamp.ramp):null;
        const launchT=crossedLip?clamp((forward-15)/13,0,1):0;
        const smoothLaunch=launchT*launchT*(3-2*launchT);
        d.verticalSpeed=smoothLaunch>0?(8+forward*.04)*smoothLaunch+sample.tangent.y*forward*smoothLaunch:0;
        const lip=forward>25?crossedLip:null;
        const jump=lip&&previousRamp?lip.lap*this.track.ramps.length+previousRamp.index:null;
        if(jump!==null&&d.lastRamp!==jump){d.lastRamp=jump;d.jumpTotal++;d.jumpRewardPending=true;d.jumpClean=true;if(d.id===0)this.event('AIR TIME');}
      }else d.rampLift=floor;
    }
    if(d.airborne>0||d.verticalSpeed>0){
      if(inAir)d.airborne-=this.track.sample(d.distance).position.y-sample.position.y;
      d.verticalSpeed-=dt*15;d.airborne+=d.verticalSpeed*dt;
      if(d.airborne<=GUARDRAIL_HEIGHT&&this.railDeparture.has(d)&&this.constrainToRoad(d,dt,previousDistance))return;
      if(d.airborne<=floor){
        const roadVerticalSpeed=(this.track.sample(d.distance).position.y-sample.position.y)/dt;
        d.landingImpact=clamp((roadVerticalSpeed-d.verticalSpeed)/18,0,1);d.landingSerial++;
        d.speed*=1-d.landingImpact*.035;d.sideSpeed*=.45;d.airborne=0;d.verticalSpeed=0;d.rampLift=floor;
        if(d.jumpRewardPending){
          const h=d.handling,rolling=h.rollDirection!==0;
          const clean=d.jumpClean&&Math.abs(d.heading)<.8&&d.impact<.3&&(!rolling||h.rollCompleted);
          if(clean){
            const award=rolling?24:12;
            d.nitro=Math.min(100,d.nitro+award);
            if(rolling)h.stunts++;
            if(d.id===0)this.event(rolling?`BARREL ROLL · +24 NITRO · +${rollPoints} PTS`:'CLEAN LANDING · +12 NITRO');
          }else if(d.id===0)this.event('ROUGH LANDING · LINE UP YOUR APPROACH');
          clearRoll(d);
          d.jumpRewardPending=false;d.jumpClean=false;
        }
      }
    }
    if(!this.railDeparture.has(d)){
      if(lap+1>d.lap&&lap<this.laps&&d.id===0)this.event(lap+1===this.laps?'FINAL LAP':`LAP ${lap+1}`);
      d.lap=lap+1;
    }
    const prevGear=d.gear;
    d.gear=shiftGear(d.gear,d.speed,d.spec.id);
    if(d.gear>prevGear&&throttle>.5&&!inAir){
      d.shiftCut=Math.min(.065,acoustic.shiftCutSec*.75);
    }
    d.acceleration=(d.speed-previousSpeed)/Math.max(dt,1/600);
    // Longitudinal and lateral chassis weight transfer (normalized G-load in [-1, 1]).
    const targetPitch=inAir?0:clamp(-d.acceleration/26,-1,1);
    const targetRoll=inAir?0:clamp((-d.yawVelocity*Math.abs(d.speed))/30+d.slipAngle*1.05,-1,1);
    d.pitchLoad+=(targetPitch-d.pitchLoad)*(1-Math.exp(-dt*10));
    d.rollLoad+=(targetRoll-d.rollLoad)*(1-Math.exp(-dt*9));
  }
  private collectPads(d:Driver,distance:number,lateral:number){
    for(const {pad,index,lap} of boostPadCrossings(this.track,{distance,lateral},d)){
      if(lap<0||lap<=(this.claimedPads.get(d)?.get(index)??-1))continue;
      const history=this.claimedPads.get(d)??new Map<number,number>();
      history.set(index,lap);
      this.claimedPads.set(d,history);
      d.nitro=Math.min(100,d.nitro+pad.charge);
      if(d===this.player)this.event(`BOOST PAD · +${pad.charge} NITRO`);
    }
  }
  onShortcut(d:Driver){return this.branchChoices.get(d)===true;}
  private activeLane(d:Driver){
    const divider=this.track.divider(d.distance);
    if(!this.track.shortcut||!divider){
      this.branchChoices.delete(d);
      return this.track.roadBounds(d.distance);
    }
    let branch=this.branchChoices.get(d);
    if(branch===undefined){
      branch=d.lateral*this.track.shortcut.side>this.track.width/2+divider/2;
      this.branchChoices.set(d,branch);
      if(branch&&d===this.player)this.event('SHORTCUT');
    }
    return this.track.laneBounds(d.distance,branch);
  }
  roadClearance(d:Driver){
    const bounds=this.roadLimits(d);
    return d.lateral<0?-bounds.left:bounds.right;
  }
  private roadLimits(d:Driver){
    // Project the full rotated car footprint, including the wider track aero package.
    const {width:halfWidth,length:halfLength}=footprint(d);
    const radius=Math.abs(Math.cos(d.heading))*halfWidth+Math.abs(Math.sin(d.heading))*halfLength;
    // The concrete Jersey face recedes with height. The inboard edge of the
    // upper metal strip lies 0.405 m outside the road (0.45 m center, 0.09 m wide).
    const height=d.rampLift+d.airborne;
    const faceOffset=-.06+.465*clamp(height/1.07,0,1);
    const bounds=this.activeLane(d);
    return {left:bounds.left-faceOffset+radius,right:bounds.right+faceOffset-radius};
  }
  constrainRamp(d:Driver,travel=0){
    const contact=rampContact(this.track,d,footprint(d),d.rampLift+d.airborne,travel);
    if(!contact)return;
    const yaw=this.track.sample(d.distance).yaw,closing=resolveStaticContactSpeed(d,contact,.16,true);
    d.lateral+=contact.x;d.distance+=contact.z;
    d.heading=angleDelta(0,d.heading-angleDelta(yaw,this.track.sample(d.distance).yaw));
    if(closing>1){this.registerImpact(d,closing);d.collision=Math.max(d.collision,.12);if(closing>8)d.boost=0;}
  }
  registerImpact(d:Driver,closing:number){
    if(closing<1)return;
    if(d.airborne>0&&closing>3)d.jumpClean=false;
    d.impact=Math.max(d.impact,clamp(closing/38,0,1));
    if(d.impactCooldown===0){d.impactSerial++;d.impactCooldown=.14;}
  }
  constrainToRoad(d:Driver,_dt:number,previousDistance=d.distance){
    const rails=this.roadLimits(d);
    if(d.lateral>=rails.left&&d.lateral<=rails.right){
      this.railDeparture.delete(d);
      return;
    }
    const above=d.airborne+d.rampLift>GUARDRAIL_HEIGHT;
    if(above&&!this.railDeparture.has(d))this.railDeparture.set(d,previousDistance);
    const departure=this.railDeparture.get(d);
    // Exterior terrain is scenery. Once the center is outside and drops to the
    // rail, or leaves the short flyover corridor, return to the departure point.
    const full=this.track.roadBounds(d.distance);
    const side=d.lateral<rails.left?-1:1;
    const distanceOutside=side>0?d.lateral-full.right:full.left-d.lateral;
    if(departure!==undefined&&(distanceOutside>8||(!above&&distanceOutside>.45))){
      this.recoverDeparture(d,departure);
      return true;
    }
    if(above)return;
    this.railDeparture.delete(d);
    const v=velocity(d);
    d.lateral=side>0?rails.right:rails.left;
    let verticalClosing=0;
    if(departure!==undefined&&d.verticalSpeed<0){
      // The center is still inboard. A tire or sill clips the upper strip and
      // slides back onto the deck. Absorb part of the fall at this first touch.
      verticalClosing=-d.verticalSpeed;
      d.verticalSpeed*=.65;
      d.jumpClean=false;
    }
    const closing=Math.max(verticalClosing,resolveStaticContactSpeed(d,{x:-side,z:0},.36));
    if(closing<=0)return;
    this.registerImpact(d,closing);
    if(closing>8){d.boost=0;if(d.collision===0&&d.id===0)this.event('BARRIER CONTACT · STEER AWAY OR REVERSE');}
    d.scrape=Math.min(1,Math.abs(v.z)/55);
    d.scrapeSide=side;
    d.collision=Math.max(d.collision,.12);
  }
  private clearSpawnFootprint(d:Driver){
    // Walk back in full car lengths until the spawn footprint is clear of traffic.
    // Check the wrapped gap too, since another car may be one lap ahead or behind.
    const occupied=()=>this.drivers.some(other=>{
      if(other===d||other.eliminated||other.finishTime!==null)return false;
      const yaw=angleDelta(this.track.sample(d.distance).yaw,this.track.sample(other.distance).yaw);
      return contactOffset(d,other,this.track.length,yaw)!==null;
    });
    let guard=0;
    while(occupied()&&guard++<24)d.distance-=8;
  }
  private recoverDeparture(d:Driver,departure:number){
    d.distance=departure;
    this.resetOnRoad(d,0);
    this.clearSpawnFootprint(d);
    d.lap=Math.floor(Math.max(0,d.distance)/this.track.length)+1;
    d.gear=1;
    if(d.id===0){this.recoveries++;this.event('BACK ON TRACK');}
  }
  private resetOnRoad(d:Driver,speed:number){
    this.branchChoices.delete(d);
    Object.assign(d,{lateral:0,heading:0,yawVelocity:0,impactYaw:0,sideSpeed:0,impact:0,scrape:0,scrapeSide:0,collision:0,
      speed,reverseHold:0,slipAngle:0,drift:0,acceleration:0,landingImpact:0,airborne:0,verticalSpeed:0,
      rampLift:0,jumpRewardPending:false,jumpClean:false,boost:0,pitchLoad:0,rollLoad:0,drafting:0,curbRumble:0,wheelSpin:0,shiftCut:0});
    Object.assign(d.handling,{boostAge:-1,driftTap:0,driftDir:0,counterHold:0,brakeHold:0,driftExitBoost:0,driftExitStrength:0,
      driftQuality:0,driftSegment:0,driftGrace:0,driftChain:0,driftLinked:false,roll:0,rollDirection:0,rollCompleted:false});
    this.railDeparture.delete(d);
  }
  recover(){
    if(this.status==='finished')return;
    const d=this.player;
    if(d.handling.wreck>0)return;
    const departure=this.railDeparture.get(d);
    if(departure!==undefined){this.recoverDeparture(d,departure);return;}
    this.recoveries++;
    this.resetOnRoad(d,clamp(d.speed,0,25));
    this.clearSpawnFootprint(d);
    d.lap=Math.floor(Math.max(0,d.distance)/this.track.length)+1;
    d.gear=shiftGear(1,d.speed,d.spec.id);
    this.event('BACK ON TRACK');
  }
}
export function clamp(value:number,min:number,max:number){return Math.max(min,Math.min(max,value));}
export function formatTime(seconds:number){const mins=Math.floor(seconds/60),secs=Math.floor(seconds%60),ms=Math.floor(seconds%1*100);return `${mins}:${String(secs).padStart(2,'0')}.${String(ms).padStart(2,'0')}`;}
