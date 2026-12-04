import {footprint} from './contact';
import {planOpponent,raceGap} from './opponents';
import {chooseRivalBoost,paceAssist,rivalDifficulty,seededUnit,type Rival,type RivalState} from './rivals';
import {angleDelta,type Track} from './track';
import type {Difficulty,RaceMode} from './content';
import type {Controls,Driver} from './simulation';
import {trackFeatureOffset} from './track-features';

const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

interface Grid {
  track:Track; drivers:Driver[]; player:Driver; difficulty:Difficulty;
  elapsed:number; mode:RaceMode; seed:number;
  steeringFor(driver:Driver,lane:number):number;
}
function usable(d:Driver,other:Driver){
  return d!==other&&!other.eliminated&&other.finishTime===null&&other.handling.wreck<=0;
}

function planMove(grid:Grid,d:Driver,s:RivalState,profile:Rival){
  const {track,elapsed,seed,difficulty,drivers,player,mode}=grid;
  const config=rivalDifficulty[difficulty];
  const plan=planOpponent(d,drivers,track,profile.line);
  s.refreshAt=elapsed+config.decision;
  s.lane=plan.lane;s.speedLimit=plan.speedLimit;s.bend=plan.bend;
  s.intent=plan.passing?'passing':'racing';
  if(elapsed>=s.attackUntil)s.focus=plan.leadId;

  const window=Math.floor(elapsed/5);
  if(window!==s.mistakeWindow){
    s.mistakeWindow=window;
    const risk=seededUnit(seed+8189*d.id+521*window);
    if(elapsed>4&&risk<config.mistake)s.mistakeUntil=elapsed+.32+risk*2.2;
  }

  const near=d.speed>32&&Math.abs(d.heading)<.2&&plan.bend<.003&&d.airborne===0;
  if(near&&profile.aggression*config.risk>.52){
    const target=drivers.find(o=>{
      const gap=o.distance-d.distance,side=Math.abs(o.lateral-d.lateral);
      return usable(d,o)&&gap>-3&&gap<8&&side>1.85&&side<4.4&&o.speed>18&&Math.abs(o.heading-d.heading)<.24;
    });
    if(target&&elapsed>=s.attackAfter&&d.nitro>profile.reserve&&d.speed>target.speed-1.8){
      // Keep the manoeuvre short. The target can outrun or move away from it.
      s.attackUntil=elapsed+.58;s.attackAfter=elapsed+4.2;s.focus=target.id;
    }
    const focus=drivers.find(o=>o.id===s.focus);
    if(elapsed<s.attackUntil&&focus&&usable(d,focus)&&Math.abs(focus.distance-d.distance)<9&&
      !drivers.some(o=>o!==focus&&usable(d,o)&&Math.abs(o.distance-d.distance)<9&&Math.abs(o.lateral-focus.lateral)<2.8)){
      s.lane=clamp(focus.lateral,-4.8,4.8);s.intent='attacking';
    }else if(!plan.passing&&profile.style==='Blocker'){
      const threat=drivers.find(o=>usable(d,o)&&d.distance-o.distance>13&&d.distance-o.distance<28&&o.speed>d.speed+2.5);
      if(threat&&Math.abs(threat.lateral-d.lateral)<3.2){
        s.lane=clamp(threat.lateral,-3,3);s.intent='defending';s.focus=threat.id;
      }
    }
  }

  // Give a spun car space to reverse out of the rail. A queued follower
  // can aim at a free corridor while holding the same closing-speed limits.
  if(d.speed<12){
    const stranded=drivers.find(other=>{
      const gap=raceGap(other.distance,d.distance,track.length);
      return usable(d,other)&&gap>0&&gap<13&&other.speed<6&&Math.abs(other.lateral-d.lateral)<4&&
        (Math.abs(other.heading)>.55||other.strategy?.intent==='recovering');
    });
    if(stranded){
      const target=Math.sign(d.lateral-stranded.lateral||-stranded.lateral||1)*4.8;
      const clear=drivers.every(other=>other===stranded||!usable(d,other)||
        Math.abs(other.lateral-target)>2.9||Math.abs(raceGap(other.distance,d.distance,track.length))>12);
      if(clear){s.lane=target;s.intent='passing';s.focus=stranded.id;}
    }
  }

  const pace=(mode==='sprint'||mode==='duel'||mode==='takedown'?config.sprint:config.quick)*profile.pace;
  const bias=(seededUnit(seed+137*d.id)-.5)*.021;
  const boostCap=d.spec.topSpeed/3.6;
  const correction=paceAssist(player.distance-d.distance,player.speed,difficulty);
  const corner=Math.sqrt(36/(s.bend+.0015))*.83*profile.corner;
  s.targetSpeed=Math.min(boostCap*(pace+bias)*correction,corner);
  if(elapsed<s.mistakeUntil&&s.intent==='racing')s.targetSpeed*=.86;
  const road=track.roadBounds(d.distance);
  const edge=Math.min(d.lateral-road.left,road.right-d.lateral);
  if(Math.abs(d.heading)>.55&&d.speed<22||edge<track.width*.06&&d.speed<11){
    s.lane=0;s.targetSpeed=Math.min(s.targetSpeed,13);s.intent='recovering';s.attackUntil=0;
  }
  s.targetSpeed*=1-.05*track.wetness(elapsed);
  const fork=track.shortcut;
  const branch=!!fork&&track.divider(d.distance)>0&&d.lateral*fork.side>track.width/2;
  const considerCut=!!fork&&(branch||s.intent!=='recovering'&&profile.aggression>.66&&config.risk>=.76);
  if(considerCut&&fork){
    const ahead=clamp(d.speed*.22+3,7,19);
    const courseLane=track.shortcutLane(d.distance+ahead);
    const range=track.roadBounds(d.distance);
    if(branch||track.divider(d.distance)===0&&Math.abs(courseLane)>1){
      s.lane=clamp(courseLane,range.left+2.25,range.right-2.25);
      s.targetSpeed=Math.min(s.targetSpeed,branch?65:55);
      if(s.intent!=='recovering')s.intent='racing';
    }
  }
  if(s.intent==='racing'&&s.bend<.011&&d.nitro<66&&plan.leadId<0&&Math.abs(s.lane)<6){
    const pad=track.boostPads.find(item=>{
      const approach=trackFeatureOffset(track,item,d.distance);
      return approach>-52&&approach<-5;
    });
    if(pad)s.lane=(pad.left+pad.right)/2;
  }
  d.targetLane=s.lane;
}

function recoveryControl(grid:Grid,d:Driver,s:RivalState):Controls|null{
  const now=grid.elapsed;
  if(d.speed>5||Math.abs(d.distance-s.motionDistance)>1.9){
    s.motionAt=now;s.motionDistance=d.distance;
  }
  if(now<1||d.airborne>.04||d.rampLift>0)return null;
  const stalled=now-s.motionAt>1.35&&d.speed<4.8&&now>=s.reverseAfter;
  if(!stalled&&now>=s.reverseUntil)return null;
  const ahead=grid.drivers.some(other=>{
    const gap=raceGap(other.distance,d.distance,grid.track.length);
    return usable(d,other)&&gap>0&&gap<10&&Math.abs(other.lateral-d.lateral)<3;
  });
  // Check the swept direction of the rear bumper, even after a side impact
  // has left the car perpendicular to the racing line.
  const side=Math.sin(d.heading),back=-Math.cos(d.heading);
  const clearBehind=!grid.drivers.some(other=>{
    if(!usable(d,other))return false;
    const gap=raceGap(other.distance,d.distance,grid.track.length),lateral=other.lateral-d.lateral;
    const along=lateral*side+gap*back,cross=lateral*back-gap*side;
    return along>0&&along<Math.max(5.6,other.speed*.36+4.5)&&Math.abs(cross)<2.75;
  });
  s.intent='recovering';
  if(!clearBehind){
    s.reverseUntil=0;
    return {throttle:.57,brake:0,steer:grid.steeringFor(d,s.lane),drift:false,nitro:false};
  }
  if(now>=s.reverseUntil){
    s.reverseUntil=now+(Math.abs(d.heading)>.8?1.72:1.58);s.reverseAfter=now+2.67;
    s.attackUntil=0;
  }
  const lane=ahead?s.lane:d.lateral*.25;
  // Reversing displaces the car in the opposite direction from a forward
  // pass. Back toward the open lane if this is a bumper-to-bumper jam.
  const reverseAround=ahead&&Math.abs(d.heading)<.75;
  const bounds=grid.track.roadBounds(d.distance);
  const leftGap=d.lateral-bounds.left,rightGap=bounds.right-d.lateral;
  const nearRail=Math.min(leftGap,rightGap)<2.6;
  const railSide=leftGap<rightGap?-1:1;
  // A wrong-way car has to bring its rear clear of the rail before turning forward.
  const heading=nearRail&&Math.abs(d.heading)>Math.PI/2
    ?railSide*(Math.PI+.65)
    :clamp((d.lateral-lane)*.12*(reverseAround?-1:1),-.55,.55);
  const steer=clamp(angleDelta(d.heading,heading)*1.9,-1,1);
  return {throttle:0,brake:.85,steer,drift:false,nitro:false,recoverReverse:true};
}

export function driveRival(grid:Grid,d:Driver,s:RivalState,profile:Rival):Controls{
  if(grid.elapsed<s.launchDelay)return {throttle:0,brake:0,steer:0,drift:false,nitro:false};
  if(grid.elapsed>=s.refreshAt)planMove(grid,d,s,profile);
  const recovery=recoveryControl(grid,d,s);
  if(recovery)return recovery;
  let speedLimit=s.speedLimit;
  let creep=s.intent==='passing'&&Math.abs(s.lane-d.lateral)>1.3&&d.speed<5;
  const headingError=angleDelta(0,d.heading);
  const steer=grid.steeringFor(d,s.lane);
  // The tactical plan may be several physics ticks old. Keep emergency
  // braking current with the same physical footprints used by contact.
  const own=footprint(d);
  for(const other of grid.drivers){
    if(!usable(d,other)||Math.abs(other.airborne-d.airborne)>1.4)continue;
    const gap=raceGap(other.distance,d.distance,grid.track.length);
    if(gap<=0||gap>48||Math.abs(other.lateral-d.lateral)>own.width+footprint(other).width+.68)continue;
    const leadSpeed=Math.max(0,other.speed);
    const clearance=own.length+footprint(other).length+1.8;
    const headroom=Math.max(0,gap-clearance);
    if(leadSpeed<4){
      if(gap<own.length+footprint(other).length-.12)creep=false;
      speedLimit=Math.min(speedLimit,Math.max(0,leadSpeed+headroom*.88));
    }else if(gap<23)speedLimit=Math.min(speedLimit,leadSpeed+headroom*1.6);
  }
  if(creep)speedLimit=Math.max(2.8,speedLimit);
  const target=Math.min(speedLimit,s.targetSpeed);
  const brake=d.speed>target+(s.intent==='recovering'?.8:1.3)?(speedLimit<s.targetSpeed?.86:.66):0;
  const drift=profile.drift>.65&&s.intent==='racing'&&s.bend>.0024&&s.bend<.007&&
    d.speed>31&&d.speed<56&&Math.abs(steer)>.15&&Math.abs(headingError)<.17&&Math.abs(d.lateral)<3.3&&!brake&&target>32;
  const clear=!brake&&Math.abs(headingError)<.26&&s.bend<.0022&&speedLimit>d.speed+8;
  return {throttle:target<.5?0:d.speed<target?1:.2,brake,steer:drift?steer*.85:steer,drift,
    nitro:chooseRivalBoost(d,s,profile,grid.difficulty,clear),steeringAssist:'stable'};
}

/** Reference pace used by diagnostics and developer ghost authoring. */
export function referenceControl(grid:Grid,d:Driver,pace:number):Controls{
  const {lane,speedLimit,bend}=planOpponent(d,grid.drivers,grid.track);
  const target=Math.min(d.spec.topSpeed/3.6*pace,Math.sqrt(36/(bend+.0015))*.83*(1-.05*grid.track.wetness(grid.elapsed)),speedLimit);
  d.targetLane=lane;
  return {throttle:target<.5?0:d.speed<target?1:.15,brake:d.speed>target+1?.75:0,
    steer:grid.steeringFor(d,lane),drift:false,
    nitro:d.speed<speedLimit-10&&d.nitro>35&&bend<.002&&d.speed>40&&Math.sin(grid.elapsed*.2)>0};
}
