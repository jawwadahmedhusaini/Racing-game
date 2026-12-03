import {velocity} from './contact';
import type {Driver} from './simulation';

export const wreckDuration=.78;
const recoveryProtection=1.25;

export function takedownCandidate(a:Driver,b:Driver,normal:{x:number;z:number},turn:number){
  if(a.id!==0&&b.id!==0&&a.strategy?.intent!=='attacking'&&b.strategy?.intent!=='attacking')return;
  if(a.handling.protection>0||b.handling.protection>0||a.airborne>.12||b.airborne>.12)return;
  if(Math.cos(a.heading-b.heading-turn)<.3||Math.min(a.speed,b.speed)<10)return;
  const av=velocity(a),bv=velocity(b,turn);
  const length=Math.hypot(normal.x,normal.z);
  const aApproach=-(av.x*normal.x+av.z*normal.z)/length;
  const bApproach=(bv.x*normal.x+bv.z*normal.z)/length;
  const [attacker,victim]=aApproach>=bApproach?[a,b]:[b,a];
  if(a.id!==0&&b.id!==0&&attacker.strategy?.intent!=='attacking')return;
  const threshold=attacker.boost>0?7.5:14;
  if(attacker.speed>=34&&aApproach+bApproach>=threshold)return {attacker,victim,threshold};
}

export function wreckCar(attacker:Driver,victim:Driver){
  attacker.handling.takedowns++;
  attacker.nitro=Math.min(100,attacker.nitro+22);
  victim.handling.wreck=wreckDuration;
  victim.handling.wreckSerial++;
  victim.handling.protection=wreckDuration+recoveryProtection;
  victim.speed*=.54;
  victim.boost=0;
  victim.handling.boostAge=-1;
  victim.handling.driftTap=0;
}

export function tickRecovery(d:Driver,dt:number){
  const h=d.handling;
  h.protection=Math.max(0,h.protection-dt);
  if(h.wreck<=0)return false;
  h.wreck=Math.max(0,h.wreck-dt);
  d.speed*=Math.exp(-dt*2.3);
  if(h.wreck===0){
    d.speed=Math.max(7,d.speed);
    d.heading*=.22;d.yawVelocity=0;d.impactYaw=0;d.sideSpeed=0;
  }
  return true;
}
