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

export interface ChassisTuning {
  drivetrain: 'AWD' | 'RWD';
  slip: number;
  response: number;
  recovery: number;
  driftYaw: number;
  frontBite: number;
  launchGrip: number;
  braking: number;
  aeroDownforce: number;
  driftExitBoost: number;
}

const baseChassis: ChassisTuning = {
  drivetrain: 'RWD', slip: .48, response: 5.6, recovery: 9.6,
  driftYaw: 1.04, frontBite: 1.06, launchGrip: 1.0, braking: 1.05, aeroDownforce: .14, driftExitBoost: 6.8,
};

export const handlingTuning: Readonly<Record<string, ChassisTuning>> = {
  // 12 playable S-class flagship supercars & GT3 racers
  veneno: {
    drivetrain: 'AWD', slip: .46, response: 5.9, recovery: 10.4,
    driftYaw: 1.06, frontBite: 1.08, launchGrip: 1.12, braking: 1.10, aeroDownforce: .18, driftExitBoost: 7.2,
  },
  'porsche-992-gt3': {
    drivetrain: 'RWD', slip: .42, response: 6.4, recovery: 11.2,
    driftYaw: 1.04, frontBite: 1.20, launchGrip: 1.02, braking: 1.16, aeroDownforce: .24, driftExitBoost: 7.0,
  },
  'ferrari-296-gt3': {
    drivetrain: 'RWD', slip: .48, response: 6.1, recovery: 10.6,
    driftYaw: 1.10, frontBite: 1.15, launchGrip: 1.01, braking: 1.14, aeroDownforce: .22, driftExitBoost: 7.8,
  },
  'terzo-millennio': {
    drivetrain: 'AWD', slip: .44, response: 6.5, recovery: 11.4,
    driftYaw: 1.05, frontBite: 1.12, launchGrip: 1.18, braking: 1.12, aeroDownforce: .20, driftExitBoost: 7.4,
  },
  'ford-mustang-gt3': {
    drivetrain: 'RWD', slip: .62, response: 5.2, recovery: 8.6,
    driftYaw: 1.18, frontBite: 1.04, launchGrip: .96, braking: 1.06, aeroDownforce: .16, driftExitBoost: 8.4,
  },
  'ferrari-laferrari': {
    drivetrain: 'RWD', slip: .54, response: 6.2, recovery: 10.2,
    driftYaw: 1.12, frontBite: 1.14, launchGrip: 1.03, braking: 1.14, aeroDownforce: .19, driftExitBoost: 8.2,
  },
  'lamborghini-revuelto': {
    drivetrain: 'AWD', slip: .50, response: 6.0, recovery: 10.5,
    driftYaw: 1.08, frontBite: 1.10, launchGrip: 1.16, braking: 1.12, aeroDownforce: .18, driftExitBoost: 7.6,
  },
  'cavallo-575': {
    drivetrain: 'RWD', slip: .58, response: 5.1, recovery: 9.2,
    driftYaw: 1.14, frontBite: 1.03, launchGrip: .97, braking: 1.06, aeroDownforce: .14, driftExitBoost: 7.5,
  },
  'lf-gt': {
    drivetrain: 'RWD', slip: .52, response: 5.3, recovery: 9.1,
    driftYaw: 1.08, frontBite: 1.05, launchGrip: .99, braking: 1.05, aeroDownforce: .13, driftExitBoost: 7.2,
  },
  spectre: {
    drivetrain: 'RWD', slip: .56, response: 4.9, recovery: 8.4,
    driftYaw: 1.10, frontBite: 1.00, launchGrip: .98, braking: 1.03, aeroDownforce: .12, driftExitBoost: 7.4,
  },
  stratos: {
    drivetrain: 'RWD', slip: .43, response: 6.2, recovery: 11.0,
    driftYaw: 1.04, frontBite: 1.16, launchGrip: 1.02, braking: 1.13, aeroDownforce: .21, driftExitBoost: 6.9,
  },
  'lf-works': {
    drivetrain: 'AWD', slip: .45, response: 5.9, recovery: 10.8,
    driftYaw: 1.06, frontBite: 1.14, launchGrip: 1.12, braking: 1.12, aeroDownforce: .22, driftExitBoost: 7.3,
  },
  // Legacy / archived chassis profiles
  vanta:      {...baseChassis, slip: .46, response: 5.6, recovery: 9.4},
  solstice:   {...baseChassis, slip: .50, response: 4.8, recovery: 8.5},
  'bmw-m3':   {...baseChassis, slip: .56, response: 5.4, recovery: 8.4, driftYaw: 1.12},
  'orion-r':  {...baseChassis, slip: .48, response: 5.7, recovery: 10.0},
};

export function chassisProfile(carId: string): ChassisTuning {
  return handlingTuning[carId] ?? baseChassis;
}

export function freshHandling(){
  return {boostAge:-1,driftHeld:false,driftTap:0,driftDir:0 as 0|-1|1,counterHold:0,brakeHold:0,
    driftExitBoost:0,driftExitStrength:0,driftScore:0,driftQuality:0,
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
        d.boost=d.nitro>=95?2:edge&&perfectNitroReady(d)?3:1;
        h.boostAge=d.boost===1?0:-1;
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

export interface DriftStepResult {
  drifting: boolean;
  counterSteering: boolean;
  exitBoostTriggered: boolean;
}

export function updateDrift(
  d:Driver,c:Controls,dt:number,steer:number,inAir:boolean,edgePressure:number,surfaceGrip=1,
):DriftStepResult{
  const h=d.handling,t=chassisProfile(d.spec.id);
  h.driftExitBoost=Math.max(0,h.driftExitBoost-dt);
  if(h.driftExitBoost===0)h.driftExitStrength=0;

  // Track deliberate brake hold vs quick brake-tap for Brake-to-Drift initiation.
  if(c.brake>.2)h.brakeHold+=dt; else h.brakeHold=0;
  const brakeTapArm=c.brake>.2&&h.brakeHold<=.32&&!inAir&&d.speed>20&&d.rampLift===0&&d.collision===0&&Math.abs(steer)>.38;

  const canDrift=!inAir&&!c.brake&&d.speed>13&&d.rampLift===0&&d.collision===0;
  const pressed=c.drift&&!h.driftHeld;
  h.driftHeld=c.drift;
  if(pressed&&canDrift){
    h.driftTap=Math.max(h.driftTap,.75);
  }else if(brakeTapArm){
    // Tap brake while turning to pitch weight forward and arm an immediate drift on brake release.
    h.driftTap=Math.max(h.driftTap,.62);
  }else if(!canDrift&&c.brake<=.2){
    h.driftTap=0;
  }else if(c.brake>.2&&!brakeTapArm){
    h.driftTap=0;
  }else{
    h.driftTap=Math.max(0,h.driftTap-dt);
  }

  const steerMag=Math.abs(steer);
  const wantDrift=canDrift&&(c.drift||h.driftTap>0)&&steerMag>.1;

  // Detect counter-steering opposite to an already established drift direction.
  let counterSteering=false;
  let drifting=wantDrift;
  if(drifting){
    if(h.driftDir===0){
      h.driftDir=(steer>=0?1:-1) as -1|1;
      h.counterHold=0;
    }else{
      const intoSlide=steer*h.driftDir;
      if(intoSlide<0){
        // Opposite lock holds and modulates the slide instead of flipping its sign.
        counterSteering=true;
        if(intoSlide<-.82){
          h.counterHold+=dt;
          // Sustained full opposite lock catches the slide cleanly and straightens out.
          if(h.counterHold>.32){
            drifting=false;
          }
        }else{
          h.counterHold=Math.max(0,h.counterHold-dt*2);
        }
      }else{
        h.counterHold=0;
      }
    }
  }

  let targetDrift=0;
  if(drifting&&h.driftDir!==0){
    const intoSlide=steer*h.driftDir;
    // Wet surfaces allow slightly deeper slip angles before catching.
    const wetSlipBoost=1+(1-surfaceGrip)*.45;
    if(intoSlide>=0){
      const mag=(.52+.48*limit(intoSlide,0,1))*(1-edgePressure*.45)*wetSlipBoost;
      targetDrift=h.driftDir*limit(mag,0,1.08);
    }else{
      // Counter-steer modulates angle smoothly between 0.28 and 0.68 of peak drift.
      const mag=limit(.68+intoSlide*.52,.26,.68)*(1-edgePressure*.35)*wetSlipBoost;
      targetDrift=h.driftDir*mag;
    }
  }

  const rate=drifting?t.response:t.recovery;
  d.drift+=(targetDrift-d.drift)*(1-Math.exp(-dt*rate));
  d.slipAngle+=((drifting?d.drift*t.slip:0)-d.slipAngle)*(1-Math.exp(-dt*rate));

  h.driftGrace=Math.max(0,h.driftGrace-dt);
  if(!h.driftGrace||!canDrift){h.driftChain=0;h.driftLinked=false;}

  let exitBoostTriggered=false;
  if(!drifting){
    if(canDrift&&h.driftSegment>=.28)h.driftLinked=true;
    // Clean exit from a sustained drift grants a crisp mini-turbo exit surge.
    if(canDrift&&h.driftSegment>=.55&&h.driftQuality>.35&&c.throttle>.4&&edgePressure<.65){
      const strength=limit((h.driftSegment-.35)/1.35,.38,1)*h.driftQuality*t.driftExitBoost;
      h.driftExitBoost=.48;
      h.driftExitStrength=strength;
      exitBoostTriggered=h.driftSegment>=.82;
    }
    h.driftDir=0;
    h.counterHold=0;
    h.driftQuality=0;
    h.driftSegment=0;
    return {drifting:false,counterSteering:false,exitBoostTriggered};
  }

  if(h.driftSegment===0){
    h.driftChain=h.driftLinked?Math.min(4,h.driftChain+1):Math.max(1,h.driftChain);
    h.driftLinked=false;
  }
  h.driftSegment+=dt;
  h.driftGrace=1.35;
  // Normalize angle reward against a crisp 0.24 rad (~14 deg) quality threshold.
  const angle=limit(Math.abs(d.slipAngle)/.24,0,1);
  const speed=limit((d.speed-13)/32,0,1);
  const counterBonus=counterSteering?.12:0;
  h.driftQuality=limit((.32+.48*angle+.2*speed+counterBonus)*(1-edgePressure*.65),0,1);
  const multiplier=1+(h.driftChain-1)*.25;
  h.driftScore+=dt*110*h.driftQuality*multiplier;
  d.nitro=Math.min(100,d.nitro+dt*(10+16*h.driftQuality)*(1+(h.driftChain-1)*.08));
  d.driftTotal+=dt;
  return {drifting:true,counterSteering,exitBoostTriggered};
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
