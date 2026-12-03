import type {Driver,Controls} from './simulation';

const limit=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

export const rollPoints=300;
export const takedownPoints=500;
export const launchWindow=[.12,.64] as const;
export const perfectWindow=[.48,.98] as const;
export const nitroTuning:Readonly<Record<number,{drain:number;ground:number;air:number;headroom:number;airHeadroom:number}>>={
  0:{drain:0,ground:0,air:0,headroom:0,airHeadroom:19},
  1:{drain:17,ground:21,air:10,headroom:19,airHeadroom:19},
  2:{drain:23,ground:32,air:16,headroom:30,airHeadroom:30},
  3:{drain:15,ground:27,air:13,headroom:24,airHeadroom:24},
};

export const handlingTuning:Readonly<Record<string,{slip:number;response:number;recovery:number}>>={
  vanta:       {slip:.19,response:5.6,recovery:9.4},
  spectre:     {slip:.22,response:4.7,recovery:7.6},
  stratos:     {slip:.17,response:6.1,recovery:10.8},
  solstice:    {slip:.20,response:4.8,recovery:8.3},
  'bmw-m3':    {slip:.23,response:5.4,recovery:8.1},
  'lf-gt':     {slip:.19,response:5.0,recovery:8.8},
  'orion-r':   {slip:.20,response:5.7,recovery:10},
  'cavallo-575':{slip:.21,response:5.1,recovery:9.2},
};

export function freshHandling(){
  return {boostAge:-1,driftHeld:false,driftTap:0,driftScore:0,driftQuality:0,
    driftChain:0,driftGrace:0,driftSegment:0,driftLinked:false,roll:0,rollDirection:0,rollCompleted:false,
    stunts:0,wreck:0,protection:0,takedowns:0,wreckSerial:0};
}

export function perfectNitroReady(d:Driver){
  const age=d.handling.boostAge;
  return age>=perfectWindow[0]&&age<=perfectWindow[1]&&d.nitro>0;
}

export function updateBoost(d:Driver,c:Controls,dt:number,blocked:boolean,rating:number){
  const h=d.handling;
  if(h.boostAge>=0)h.boostAge+=dt;
  if(blocked||c.brake||d.speed<=5||d.nitro<=0||h.boostAge>perfectWindow[1])h.boostAge=-1;
  let started=0;
  if(c.nitro&&!c.brake&&d.speed>5&&!blocked){
    if(d.nitro>0){
      if(!d.boostPrevious||d.boost===0){
        const edge=!d.boostPrevious;
        d.boost=d.nitro>=95?2:d.id===0&&edge&&perfectNitroReady(d)?3:1;
        if(d.id===0)h.boostAge=d.boost===1?0:-1;
        started=d.boost;
      }
      d.nitro=Math.max(0,d.nitro-dt*nitroTuning[d.boost].drain/rating);
    }
  }else{
    d.boost=0;
    d.nitro=Math.min(100,d.nitro+dt*(c.throttle>0?2.3:1.2));
  }
  d.boostPrevious=c.nitro;
  if(d.nitro<=0)d.boost=0;
  return started;
}

export function updateDrift(d:Driver,c:Controls,dt:number,steer:number,inAir:boolean,edgePressure:number){
  const h=d.handling,t=handlingTuning[d.spec.id]??handlingTuning.vanta;
  const canDrift=!inAir&&!c.brake&&d.speed>13&&d.rampLift===0&&d.collision===0;
  const pressed=c.drift&&!h.driftHeld;
  h.driftHeld=c.drift;
  h.driftTap=pressed&&canDrift?.75:Math.max(0,h.driftTap-dt);
  if(!canDrift)h.driftTap=0;
  const drifting=canDrift&&(c.drift||h.driftTap>0)&&Math.abs(steer)>.1;
  const target=drifting?steer*(1-edgePressure*.45):0;
  d.drift+=(target-d.drift)*(1-Math.exp(-dt*(drifting?t.response:t.recovery)));
  d.slipAngle+=((drifting?d.drift*t.slip:0)-d.slipAngle)*(1-Math.exp(-dt*(drifting?t.response:t.recovery)));
  h.driftGrace=Math.max(0,h.driftGrace-dt);
  if(!h.driftGrace||!canDrift){h.driftChain=0;h.driftLinked=false;}
  if(!drifting){
    if(canDrift&&h.driftSegment>=.28)h.driftLinked=true;
    h.driftQuality=0;h.driftSegment=0;
    return false;
  }
  if(h.driftSegment===0){
    h.driftChain=h.driftLinked?Math.min(4,h.driftChain+1):Math.max(1,h.driftChain);
    h.driftLinked=false;
  }
  h.driftSegment+=dt;
  h.driftGrace=1.3;
  const angle=limit(Math.abs(d.slipAngle)/.13,0,1);
  const speed=limit((d.speed-13)/32,0,1);
  h.driftQuality=limit((.32+.48*angle+.2*speed)*(1-edgePressure*.65),0,1);
  const multiplier=1+(h.driftChain-1)*.25;
  h.driftScore+=dt*110*h.driftQuality*multiplier;
  d.nitro=Math.min(100,d.nitro+dt*(10+16*h.driftQuality));
  d.driftTotal+=dt;
  return true;
}

export function updateRoll(d:Driver,dt:number,pressed:boolean,steer:number){
  const h=d.handling;
  if(d.id!==0||!d.jumpRewardPending)return;
  if(pressed&&Math.abs(steer)>.55&&d.airborne>.8&&d.verticalSpeed>3&&h.rollDirection===0){
    h.rollDirection=Math.sign(steer);
  }
  if(h.rollDirection!==0){
    h.roll=Math.min(1,h.roll+dt/.8);
    h.rollCompleted=h.roll===1;
  }
}

export function clearRoll(d:Driver){
  Object.assign(d.handling,{roll:0,rollDirection:0,rollCompleted:false});
}

export function techniqueScore(d:Driver){
  const {driftScore,stunts,takedowns}=d.handling;
  return Math.round(driftScore)+stunts*rollPoints+takedowns*takedownPoints;
}
