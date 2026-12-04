import * as THREE from 'three';
import type {Track} from './track';
import {forwardFeatureCrossing,RAMP,trackFeatureOffset,type RampSpec} from './track-features';
export {RAMP,type RampSpec} from './track-features';

type RampPose={distance:number;lateral:number;heading:number};
type Footprint={width:number;length:number};
type RampTrack={length:number;ramps?:readonly RampSpec[]};
const legacyRamps=[RAMP];
const rampsFor=(track:RampTrack)=>track.ramps??legacyRamps;
function containsOffset(ramp:RampSpec,offset:number){return offset>=0&&offset<ramp.length;}

export function rampHeight(track:RampTrack,distance:number,lateral:number,ramp?:RampSpec){
  let height=0;
  for(const candidate of ramp?[ramp]:rampsFor(track)){
    const offset=trackFeatureOffset(track,candidate,distance);
    if(containsOffset(candidate,offset)&&lateral>=candidate.left&&lateral<=candidate.right){
      height=Math.max(height,.05+offset/candidate.length*candidate.rise);
    }
  }
  return height;
}
/** Full footprint against a slice of the wedge in the road's right/forward frame.
 * Returns an outward separation, not a rollback of the car's whole movement.
 */
function overlap(ramp:RampSpec,z:number,pose:RampPose,shape:Footprint,from:number){
  if(from>=ramp.length)return null;
  const c=Math.cos(pose.heading),s=Math.sin(pose.heading);
  const right={x:c,z:s},forward={x:-s,z:c};
  const halfWidth=(ramp.right-ramp.left)/2,halfLength=(ramp.length-from)/2;
  const dx=pose.lateral-(ramp.left+ramp.right)/2,dz=z-(from+ramp.length)/2;
  if(Math.abs(dx)>halfWidth+shape.width+shape.length||Math.abs(dz)>halfLength+shape.width+shape.length)return null;
  let depth=Infinity,normal={x:0,z:0};
  for(const axis of [{x:1,z:0},{x:0,z:1},right,forward]){
    const carRadius=Math.abs(axis.x*right.x+axis.z*right.z)*shape.width+Math.abs(axis.x*forward.x+axis.z*forward.z)*shape.length;
    const separation=dx*axis.x+dz*axis.z;
    const penetration=carRadius+halfWidth*Math.abs(axis.x)+halfLength*Math.abs(axis.z)-Math.abs(separation);
    if(penetration<=0)return null;
    if(penetration<depth){depth=penetration;const sign=separation>=0?1:-1;normal={x:axis.x*sign,z:axis.z*sign};}
  }
  return {x:normal.x*(depth+.0001),z:normal.z*(depth+.0001)};
}
/** A partly supported car follows the slope even when its center is beside it.
 * This deliberately forgiving arcade support prevents edge-straddling deadlocks.
 */
export function rampSurface(track:RampTrack,pose:RampPose,shape:Footprint){
  let surface:{ramp:RampSpec;index:number;height:number}|null=null;
  const ramps=rampsFor(track);
  for(let index=0;index<ramps.length;index++){
    const ramp=ramps[index],offset=trackFeatureOffset(track,ramp,pose.distance);
    if(!containsOffset(ramp,offset)||!overlap(ramp,offset,pose,shape,0))continue;
    const height=.05+offset*(ramp.rise/ramp.length);
    if(!surface||height>surface.height)surface={ramp,index,height};
  }
  return surface;
}

export function rampSupport(track:RampTrack,pose:RampPose,shape:Footprint){
  return rampSurface(track,pose,shape)?.height??0;
}

export function crossedRampLip(track:{length:number},previousDistance:number,distance:number,ramp:RampSpec){
  return forwardFeatureCrossing(track,track.length*ramp.fraction+ramp.length,previousDistance,distance);
}
/** Only the wedge above the car's climbable clearance is an obstacle.
 * The low front remains drivable; the raised sides and rear remain solid.
 */
export function rampContact(track:RampTrack,pose:RampPose,shape:Footprint,height:number,travel=0){
  let contact:{x:number;z:number}|null=null,depth=0;
  for(const ramp of rampsFor(track)){
    const slope=ramp.rise/ramp.length;
    const from=Math.max(0,(height+.35+Math.abs(travel)*slope-.05)/slope);
    const candidate=overlap(ramp,trackFeatureOffset(track,ramp,pose.distance),pose,shape,from);
    if(!candidate)continue;
    const distanceSq=candidate.x*candidate.x+candidate.z*candidate.z;
    if(distanceSq>depth){contact=candidate;depth=distanceSq;}
  }
  return contact;
}
/** Orient the chassis to the surface plane even when it faces across/down the slope. */
export function surfaceTilt(roadTangentY:number,heading:number,onRamp:boolean|RampSpec){
  const ramp=onRamp===true?RAMP:onRamp;
  const grade=Math.tan(Math.asin(roadTangentY))+(ramp?ramp.rise/ramp.length:0),along=grade*Math.cos(heading);
  return {pitch:-Math.atan(along),roll:-Math.atan2(grade*Math.sin(heading),Math.hypot(1,along))};
}
/** The visible wedge follows the same curved road samples and height function as the tires. */
export function rampGeometry(track:RampTrack&Pick<Track,'sample'>,ramp=rampsFor(track)[0]){
  const geo=new THREE.BufferGeometry();
  if(!ramp)return geo;
  const positions:number[]=[],indices:number[]=[];
  const segments=Math.ceil(ramp.length);
  for(let i=0;i<=segments;i++){
    const offset=Math.min(i,ramp.length),s=track.sample(track.length*ramp.fraction+offset);
    for(const height of [.05+offset/ramp.length*ramp.rise,.015])for(const lateral of [ramp.left,ramp.right]){
      const p=s.position.clone().addScaledVector(s.right,lateral);positions.push(p.x,p.y+height,p.z);
    }
    if(i<segments){const a=i*4;indices.push(a,a+1,a+4,a+4,a+1,a+5,a,a+4,a+2,a+2,a+4,a+6,a+1,a+3,a+5,a+3,a+7,a+5);}
  }
  const end=segments*4;indices.push(0,2,1,1,2,3,end,end+1,end+2,end+1,end+3,end+2);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();return geo;
}
