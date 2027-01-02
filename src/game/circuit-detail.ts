import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {spatialMesh} from './batching';
import {signTexture} from './materials';
import {isHarborFreightSection} from './harbor';
import type {Track} from './track';
import type {RoadSpace} from './road-space';

/** Static circuit dressing, batched by material; no extra lights or frame work. */
export function addCircuitDetail(scene:THREE.Scene,track:Track,space:RoadSpace,height:(x:number,z:number)=>number){
  const batches=new Map<THREE.Material,THREE.BufferGeometry[]>(),up=new THREE.Vector3(0,1,0);
  const steel=new THREE.MeshStandardMaterial({color:'#455057',metalness:.6,roughness:.4});
  const cream=new THREE.MeshStandardMaterial({color:'#e3dac3',roughness:.83});
  const wood=new THREE.MeshStandardMaterial({color:'#886249',roughness:.85});
  const amber=new THREE.MeshStandardMaterial({color:'#d67d49',roughness:.65});
  const navy=new THREE.MeshStandardMaterial({color:'#29424d',roughness:.83});
  const skin=new THREE.MeshStandardMaterial({color:'#b48c70',roughness:.95});
  const add=(geometry:THREE.BufferGeometry,material:THREE.Material,position:THREE.Vector3,yaw=0)=>{
    geometry.rotateY(yaw).translate(position.x,position.y,position.z);const list=batches.get(material)??[];list.push(geometry.index?geometry.toNonIndexed():geometry);if(geometry.index)geometry.dispose();batches.set(material,list);
  };
  const block=(base:THREE.Vector3,yaw:number,x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.Material)=>add(new THREE.BoxGeometry(w,h,d),mat,new THREE.Vector3(x,y,z).applyAxisAngle(up,yaw).add(base),yaw);
  // 150m / 100m / 50m motorsport braking distance boards before hard bends.
  const used:number[]=[],brakeMats=new Map<number,THREE.MeshStandardMaterial>();
  for(const before of [150,100,50]){
    const mat=new THREE.MeshStandardMaterial({map:signTexture(String(before),track.id==='coast'?'#f0cf96':track.id==='canyon'?'#f29b58':track.id==='desert'?'#ffba5a':'#a5dce8','BRAKE'),roughness:.7,emissive:'#ffffff',emissiveIntensity:track.id==='city'?.32:.08});
    mat.emissiveMap=mat.map;
    brakeMats.set(before,mat);
  }
  const tireBlack=new THREE.MeshStandardMaterial({color:'#1d2126',roughness:.88});
  const tireRed=new THREE.MeshStandardMaterial({color:'#c9362d',roughness:.74});
  const tireWhite=new THREE.MeshStandardMaterial({color:'#e8e4da',roughness:.78});
  const curbRed=new THREE.MeshStandardMaterial({color:'#c93228',roughness:.82,polygonOffset:true,polygonOffsetFactor:-1});
  const curbWhite=new THREE.MeshStandardMaterial({color:'#ece8de',roughness:.84,polygonOffset:true,polygonOffsetFactor:-1});
  for(let d=90;d<track.length-100;d+=18){
    if((track.id==='city'&&isHarborFreightSection(d))||Math.abs(track.sample(d).curvature)<.011||used.some(v=>Math.abs(d-v)<180))continue;used.push(d);
    for(const before of [150,100,50]){
      const s=track.sample(d-before),p=s.position.clone().addScaledVector(s.right,12);
      if(!space.place('braking-board',p.x,p.z,.65))continue;
      block(p,s.yaw,0,1.3,0,.065,2.6,.065,steel);block(p,s.yaw,0,2.4,0,1.15,.8,.06,brakeMats.get(before)!);
    }
    // Outside-corner motorsport tire-barrier wall behind the barrier edge (safely clear of road).
    const apex=track.sample(d),outSide=apex.curvature>0?-1:1;
    for(let k=-2;k<=2;k++){
      const s=track.sample(d+k*4.2),p=s.position.clone().addScaledVector(s.right,outSide*11.6);
      if(!space.place('tire-barrier',p.x,p.z,.95))continue;
      for(let tier=0;tier<2;tier++){
        const tire=new THREE.CylinderGeometry(.42,.42,.36,10);
        add(tire,tier===1?(k%2===0?tireRed:tireWhite):tireBlack,p.clone().add(new THREE.Vector3(0,.22+tier*.38,0)),s.yaw);
      }
    }
  }
  // 3D FIA red/white striped apex rumble curbs flush along flat corner edges (clear of forks/ramps/steep slopes).
  for(let d=12,idx=0;d<track.length-12;d+=2.6,idx++){
    const s=track.sample(d);
    if(Math.abs(s.curvature)<.0048||Math.abs(s.tangent.y)>.045||track.forkOffset(d)>0)continue;
    if(track.ramps.some(r=>Math.abs(d-track.length*r.fraction)<r.length+10))continue;
    const inSide=s.curvature>0?1:-1;
    const bounds=track.roadBounds(d);
    const edge=inSide>0?bounds.right-.38:bounds.left+.38;
    const pos=s.position.clone().addScaledVector(s.right,edge);
    pos.y+=.024;
    block(pos,s.yaw,0,0,0,.72,.032,2.48,idx%2===0?curbRed:curbWhite);
  }
  // Tall fabric banners leave the road and all starting-grid sightlines clear.
  const bannerMats={
    pos:new THREE.MeshStandardMaterial({map:signTexture('A / R','#ffae7e','GRAND TOUR'),roughness:.85,side:THREE.DoubleSide}),
    neg:new THREE.MeshStandardMaterial({map:signTexture('A / R','#b5e1e3','GRAND TOUR'),roughness:.85,side:THREE.DoubleSide}),
  };
  for(const distance of [-26,-10,10,26])for(const side of [-1,1]){
    const s=track.sample(distance),p=s.position.clone().addScaledVector(s.right,side*12.8);
    if(!space.place('event-banner',p.x,p.z,1))continue;
    block(p,s.yaw,0,3.2,0,.065,6.4,.065,steel);
    const flag=new THREE.PlaneGeometry(.75,3.6,4,12),positions=flag.attributes.position;
    for(let i=0;i<positions.count;i++)positions.setZ(i,Math.sin(positions.getY(i)*2.6)*.075);flag.computeVertexNormals();
    add(flag,side>0?bannerMats.pos:bannerMats.neg,p.clone().add(new THREE.Vector3(0,4.3,0)),s.yaw);
  }
  if(track.id==='coast'){
    // One original belvedere near the opening, on a checked, clear footprint.
    for(const distance of [50,70,110,150,200]){
      const s=track.sample(distance),base=s.position.clone().addScaledVector(s.right,-27),yaw=s.yaw,radius=13.5;
      if(!space.clear(base.x,base.z,radius)||space.placements.some(p=>Math.hypot(p.x-base.x,p.z-base.z)<p.radius+radius))continue;
      const ground=[[-5,-11],[5,-11],[-5,11],[5,11]].map(([x,z])=>new THREE.Vector3(x,0,z).applyAxisAngle(up,yaw).add(base)).map(p=>height(p.x,p.z));
      if(Math.max(...ground)-Math.min(...ground)>4)continue;
      base.y=Math.max(...ground)+.15;space.reserve('belvedere',base.x,base.z,radius);
      const foundation=Math.max(.4,base.y-Math.min(...ground));
      block(base,yaw,0,-foundation/2,0,10,foundation,24,cream);
      for(const z of [-10,-5,0,5,10])for(const x of [-4.5,4.5])block(base,yaw,x,2.2,z,.15,4.4,.15,wood);
      for(const x of [-4.5,4.5])block(base,yaw,x,4.4,0,.2,.22,23,wood);
      for(let z=-11;z<=11;z+=1.2)block(base,yaw,0,4.5,z,9.6,.10,.14,wood);
      block(base,yaw,0,4.6,-5,9.3,.04,9,cream);
      for(const z of [-9,-3,3,9]){
        block(base,yaw,-2,.65,z,1.5,.16,2.8,wood);for(const dz of [-.9,.9])block(base,yaw,-2,.3,z+dz,1.2,.6,.12,steel);
        for(const x of [-3.8,3.8])block(base,yaw,x,.35,z,1,.7,1,cream);
      }
      for(let i=0;i<12;i++){
        const local=new THREE.Vector3(3.2+(i%2)*.5,0,-9+i*1.6).applyAxisAngle(up,yaw).add(base);
        add(new THREE.CapsuleGeometry(.17,.48,2,6),i%3===0?amber:navy,local.clone().add(new THREE.Vector3(0,1.12,0)));
        add(new THREE.SphereGeometry(.13,8,5),skin,local.clone().add(new THREE.Vector3(0,1.65,0)));
        for(const x of [-.10,.10])block(local,yaw,x,.40,0,.12,.80,.14,navy);
      }
      break;
    }
  }
  for(const [material,geometries] of batches){const merged=mergeGeometries(geometries)!;geometries.forEach(g=>g.dispose());const group=spatialMesh(merged,material,true,240);group.name='circuit-detail';scene.add(group);}
  for(const mat of [...brakeMats.values(),bannerMats.pos,bannerMats.neg,tireBlack,tireRed,tireWhite,curbRed,curbWhite]){if(!batches.has(mat)){mat.map?.dispose();mat.dispose();}}
}
