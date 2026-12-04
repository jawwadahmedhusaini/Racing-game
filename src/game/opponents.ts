import type {Driver} from './simulation';
import type {Track} from './track';
import {trackFeatureOffset} from './track-features';
import {footprint,velocity} from './contact';
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
export function raceGap(a:number,b:number,length:number){return ((a-b+length/2)%length+length)%length-length/2;}

/** Choose a complete passing corridor; nearby traffic on either side is considered. */
export function planOpponent(driver:Driver,drivers:Driver[],track:Track,offset=0){
  const look=track.sample(driver.distance+Math.max(30,driver.speed*.8));
  const bend=Math.max(Math.abs(look.curvature),Math.abs(track.sample(driver.distance+12).curvature));
  const ramp=track.ramps.find(item=>{
    const approach=trackFeatureOffset(track,item,driver.distance);
    return approach>-65&&approach<item.length+15;
  });
  const rampLane=ramp&&(ramp.left+ramp.right<0?2:-2);
  const ideal=rampLane??(clamp(-look.curvature*220,-2.8,2.8)+(driver.id%3-1)*.4+offset);
  const obstacles=drivers.filter(o=>o.id!==driver.id&&!o.eliminated&&o.finishTime===null&&Math.abs(o.airborne+o.rampLift-driver.airborne-driver.rampLift)<1.5);
  const horizon=Math.max(34,driver.speed*.5+driver.speed*driver.speed/48+9);
  const lateralRadius=(d:Driver)=>{const f=footprint(d);return Math.abs(Math.cos(d.heading))*f.width+Math.abs(Math.sin(d.heading))*f.length;};
  const motion=velocity(driver), radius=lateralRadius(driver);
  let lead:Driver|undefined,gap=Infinity;
  for(const other of obstacles){
    const d=raceGap(other.distance,driver.distance,track.length);
    if(d<=0||d>=Math.min(horizon,gap))continue;
    const clearance=radius+lateralRadius(other)+.4;
    const lateralGap=other.lateral-driver.lateral;
    // A car already sliding across lanes can enter the occupied corridor well
    // before its steering reaches the new target. Brake for that trajectory.
    if(Math.abs(lateralGap)<clearance){
      lead=other;gap=d;continue;
    }
    const otherMotion=velocity(other);
    const time=clamp((d-5)/Math.max(4,motion.z-otherMotion.z),0,1.25);
    const projected=lateralGap+(otherMotion.x-motion.x)*time;
    if(Math.abs(projected)<clearance||projected*lateralGap<0){lead=other;gap=d;}
  }
  const committed=Math.abs(driver.targetLane)>4&&obstacles.some(other=>{const d=raceGap(other.distance,driver.distance,track.length);return d>-9&&d<horizon&&Math.abs(other.lateral-driver.targetLane)>3;});
  let lane=committed&&!ramp?driver.targetLane:ideal,speedLimit=Infinity,passing=committed;
  if(lead){
    const choices=(rampLane===undefined?[-5,0,5]:[Math.sign(rampLane)*5,0]).filter(candidate=>Math.abs(candidate-lead.lateral)>=2.8);
    const safe=choices.filter(candidate=>obstacles.every(other=>{
      const d=raceGap(other.distance,driver.distance,track.length);
      const rear=Math.max(9,(other.speed-driver.speed)*1.2+7),front=Math.max(12,(driver.speed-other.speed)*.8+9);
      const sameLane=Math.abs(other.lateral-driver.lateral)<2.6;
      const crossing=Math.abs(other.lateral-candidate)<2.8||(!sameLane&&other.lateral>=Math.min(driver.lateral,candidate)-2.6&&other.lateral<=Math.max(driver.lateral,candidate)+2.6);
      if(other===lead&&d>5.5)return true;
      return !(d>-rear&&d<front&&crossing);
    }));
    safe.sort((a,b)=>(Math.abs(a-driver.targetLane)*1.2+Math.abs(a-ideal)*.3)-(Math.abs(b-driver.targetLane)*1.2+Math.abs(b-ideal)*.3));
    lane=safe[0]??driver.lateral;
    passing=safe.length>0;
    if(gap<17||!safe.length)speedLimit=Math.max(0,lead.speed)+Math.max(0,gap-6)*1.25+(safe.length?1.5:0);
    // A fixed 34 m lookahead is shorter than braking distance at racing speed.
    // Brake for the current occupied corridor even while planning a pass.
    speedLimit=Math.min(speedLimit,Math.max(0,lead.speed)+Math.sqrt(48*Math.max(0,gap-7))+(safe.length?1.5:0));
    // A stopped car needs room to clear laterally before we resume full power.
    if(lead.speed<5)speedLimit=Math.min(speedLimit,Math.max(0,lead.speed)+Math.max(safe.length?7:2, (gap-7)*1.35));

  }
  return {lane:clamp(lane,-5,5),speedLimit,bend,passing,leadId:lead?.id??-1};
}
