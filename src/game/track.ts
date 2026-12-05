import * as THREE from 'three';
import {courseKey,type TrackId,type RaceWeather} from './content';
import {rampHeight} from './ramp';
import {RAMP,type RampSpec,type BoostPadSpec} from './track-features';
import routeLayouts from './route-layouts.json';

export const GUARDRAIL_HEIGHT = 1.6;
export const HARBOR_UNDERPASS = { start:1140, end:1248, clearance:10 };
export function isHarborUnderpass(distance:number,length:number){
  const local=((distance%length)+length)%length;
  return local>=HARBOR_UNDERPASS.start&&local<HARBOR_UNDERPASS.end;
}

export interface TrackSample { position:THREE.Vector3; tangent:THREE.Vector3; right:THREE.Vector3; yaw:number; curvature:number; }
export interface RouteShortcut {start:number;end:number;side:-1|1;}
export interface AuthoredLayout {
  points:readonly (readonly number[])[];tension:number;setPieces:readonly number[];
  ramps:readonly RampSpec[];boostPads:readonly BoostPadSpec[];shortcut?:RouteShortcut;
}
export const authoredLayouts=routeLayouts as unknown as Partial<Record<TrackId,AuthoredLayout>>;
const defaultBounds={left:-9,right:9};
const forkWidth=13.5;
const dividerWidth=1.25;

export class Track {
  id:TrackId; length:number; width=18; curve:THREE.CatmullRomCurve3;
  samples:TrackSample[]=[]; count=1800;
  readonly ramps:readonly RampSpec[];
  readonly boostPads:readonly BoostPadSpec[];
  readonly setPieces:readonly number[];
  readonly shortcut?:RouteShortcut;
  readonly course;
  private maps=new Map<string,{path:string;shortcut:string;point:(distance:number,lateral?:number)=>{x:number;y:number}}>();
  constructor(id:TrackId,readonly reverse=false,readonly weather:RaceWeather='default',layout=authoredLayouts[id],readonly practice=false) {
    this.id=id;
    this.course=courseKey(id,reverse,weather);
    const points=layout?.points??(id==='coast'?[
      [0,8,0],[0,10,180],[-110,19,330],[-280,24,290],[-365,16,110],[-280,10,-65],[-190,15,-255],[20,20,-320],[210,13,-180],[235,9,-25],[120,8,-40],
    ]:[
      // Straight dock, double direction change through the freight yard,
      // then a westbound underpass and the elevated southern return.
      [180,7,-340],[180,7,-120],[180,7,200],[176,8,350],
      [139,8,436],[56,9,467],[-16,9,424],[-104,9,439],
      [-172,9,505],[-280,9,520],[-420,10,520],[-510,12,477],
      [-549,14,386],[-550,15,182],[-561,16,45],[-528,17,-75],
      [-532,19,-220],[-510,23,-365],[-440,27,-450],[-321,28,-478],
      [-155,28,-480],[14,26,-480],[121,18,-464],[174,10,-414],
    ]);
    this.curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(p[0],p[1],p[2])),true,'catmullrom',layout?.tension??(id==='coast'?.65:.5));
    this.curve.arcLengthDivisions=3600;this.curve.updateArcLengths();this.length=this.curve.getLength();
    const orient=<T extends RampSpec|BoostPadSpec>(feature:T):T=>reverse?{...feature,
      fraction:wrap(1-feature.fraction-feature.length/this.length,1),left:-feature.right,right:-feature.left}:feature;
    this.ramps=(layout?.ramps??[RAMP]).map(orient);
    this.boostPads=(layout?.boostPads??[]).map(orient);
    this.setPieces=(layout?.setPieces??[]).map(f=>reverse?1-f:f);
    const fork=layout?.shortcut;
    this.shortcut=fork&&reverse?{start:1-fork.end,end:1-fork.start,side:fork.side===1?-1:1}:fork;
    for(let i=0;i<this.count;i++) {
      const raw=(reverse?-i:i)/this.count+90/this.length;
      const t=raw<0?raw+1:raw%1,position=this.curve.getPointAt(t),tangent=this.curve.getTangentAt(t).normalize();
      if(reverse)tangent.negate();
      // Travel direction × world up: camera-right when looking along the road.
      const right=new THREE.Vector3(-tangent.z,0,tangent.x).normalize();
      const before=this.curve.getTangentAt((t-1/this.count+1)%1),after=this.curve.getTangentAt((t+1/this.count)%1);
      const delta=angleDelta(Math.atan2(before.x,before.z),Math.atan2(after.x,after.z));
      this.samples.push({position,tangent,right,yaw:Math.atan2(tangent.x,tangent.z),curvature:(reverse?-delta:delta)/(this.length*2/this.count)});
    }
  }
  sample(distance:number):TrackSample {
    const f=((distance%this.length+this.length)%this.length)/this.length*this.count;
    const i=Math.floor(f),t=f-i,a=this.samples[i],b=this.samples[(i+1)%this.count];
    return {position:a.position.clone().lerp(b.position,t),tangent:a.tangent.clone().lerp(b.tangent,t).normalize(),right:a.right.clone().lerp(b.right,t).normalize(),yaw:a.yaw+angleDelta(a.yaw,b.yaw)*t,curvature:a.curvature+(b.curvature-a.curvature)*t};
  }
  canonicalDistance(distance:number){return this.reverse?-distance:distance;}
  get rainy(){return this.weather==='rain'||this.weather==='default'&&this.id==='forest';}
  wetness(elapsed:number){return this.weather==='rain'?.34+.66*THREE.MathUtils.smoothstep(elapsed,2,14):Number(this.rainy);}
  surfaceGrip(elapsed:number){return 1-.07*this.wetness(elapsed);}
  private forkProgress(distance:number){
    const fork=this.shortcut;
    return fork?(wrap(distance,this.length)/this.length-fork.start)/(fork.end-fork.start):-1;
  }
  forkOffset(distance:number){
    const progress=this.forkProgress(distance);
    if(progress<=0||progress>=1)return 0;
    return forkWidth*THREE.MathUtils.smoothstep(Math.min(progress,1-progress),0,.36);
  }
  roadBounds(distance:number){
    const offset=this.forkOffset(distance);
    if(!offset)return defaultBounds;
    return this.shortcut?.side===1?{left:-9,right:9+offset}:{left:-9-offset,right:9};
  }
  divider(distance:number){
    const progress=this.forkProgress(distance);
    return dividerWidth*THREE.MathUtils.smoothstep(Math.min(progress,1-progress),.28,.35);
  }
  laneBounds(distance:number,branch:boolean){
    const divider=this.divider(distance);
    if(divider<=0)return this.roadBounds(distance);
    if(!branch)return defaultBounds;
    const bounds=this.roadBounds(distance);
    return this.shortcut?.side===1?{left:9+divider,right:bounds.right}:{left:bounds.left,right:-9-divider};
  }
  shortcutLane(distance:number){
    const side=this.shortcut?.side??1;
    const width=this.forkOffset(distance);
    return side*(width>0?width+2:0);
  }
  rampAt(distance:number,lateral:number){return rampHeight(this,distance,lateral)>0;}
  mapPath(size=180,pad=12) {
    const key=`${size}:${pad}`,cached=this.maps.get(key);if(cached)return cached;
    const xs=this.samples.map(s=>s.position.x),zs=this.samples.map(s=>s.position.z);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs),scale=(size-pad*2)/Math.max(maxX-minX,maxZ-minZ);
    const point=(distance:number,lateral=0)=>{const sample=this.sample(distance),p=sample.position.addScaledVector(sample.right,lateral);return {x:pad+(p.x-minX)*scale+(size-pad*2-(maxX-minX)*scale)/2,y:pad+(p.z-minZ)*scale+(size-pad*2-(maxZ-minZ)*scale)/2};};
    const trace=(from:number,to:number,count:number,branch=false)=>Array.from({length:count+1},(_,i)=>{
      const distance=(from+(to-from)*i/count)*this.length;
      const p=point(distance,branch?this.shortcutLane(distance):0);
      return `${i?'L':'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');
    const result={path:trace(0,1,100)+' Z',shortcut:this.shortcut?trace(this.shortcut.start,this.shortcut.end,30,true):'',point};
    this.maps.set(key,result);return result;
  }
}
function wrap(value:number,size:number){return ((value%size)+size)%size;}
export function angleDelta(a:number,b:number) {return Math.atan2(Math.sin(b-a),Math.cos(b-a));}
