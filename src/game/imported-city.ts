import * as THREE from 'three';
import {loadModel} from './model-loader';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {publicUrl} from './urls';
import {abortable} from './preparation';
import {spatialMesh} from './batching';
import {applyInteriorParallaxShader} from './city-shaders';
import type {Track} from './track';
import type {RoadSpace} from './road-space';

// One shared source pack, requested only when preparing Neon Harbor. World instances own
// their merged geometry/materials; the source textures remain cached across races.
let source:Promise<THREE.Group>|undefined;
let craneSource:Promise<THREE.Group|null>|undefined;
let madisonSource:Promise<THREE.Group|null>|undefined;

export async function addImportedCity(scene:THREE.Scene,track:Track,space:RoadSpace,signal?:AbortSignal){
  source??=loadModel(publicUrl('assets/harbor-architecture.glb')).then(g=>{g.scene.updateMatrixWorld(true);return g.scene;}).catch(error=>{source=undefined;throw error;});
  craneSource??=loadModel(publicUrl('assets/harbor-gantry-crane.glb')).then(g=>{g.scene.updateMatrixWorld(true);return g.scene;}).catch(()=>null);
  madisonSource??=loadModel(publicUrl('assets/harbor-madison-tower.glb')).then(g=>{g.scene.updateMatrixWorld(true);return g.scene;}).catch(()=>null);
  const [template,craneTemplate,madisonTemplate]=await Promise.all([
    signal?abortable(source,signal):source,
    signal?abortable(craneSource,signal):craneSource,
    signal?abortable(madisonSource,signal):madisonSource,
  ]);
  const names=['Harbor_Arcade','Crown_Tower','Terrace_House','Spire_Tower'];
  const buckets=new Map<THREE.Material,{material:THREE.Material;parts:THREE.BufferGeometry[]}>();let placed=0;

  const stampObject=(object:THREE.Object3D,transform:THREE.Matrix4,enhanceMaterial?:(src:THREE.Material,cloned:THREE.Material)=>void)=>{
    object.traverse(o=>{
      if(!(o instanceof THREE.Mesh))return;
      const original=o.material as THREE.Material;
      let bucket=buckets.get(original);
      if(!bucket){
        const cloned=original.clone();
        enhanceMaterial?.(original,cloned);
        bucket={material:cloned,parts:[]};
      }
      const geometry=o.geometry.clone().applyMatrix4(o.matrixWorld).applyMatrix4(transform);
      for(const attr of Object.keys(geometry.attributes))if(!['position','normal','uv'].includes(attr))geometry.deleteAttribute(attr);
      if(!geometry.attributes.uv)geometry.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count*2),2));
      if(!geometry.attributes.normal)geometry.computeVertexNormals();
      bucket.parts.push(geometry.index?geometry.toNonIndexed():geometry);if(geometry.index)geometry.dispose();buckets.set(original,bucket);
    });
  };

  const enhanceArchitecture=(original:THREE.Material,cloned:THREE.Material)=>{
    if(cloned instanceof THREE.MeshStandardMaterial){
      if(original.name==='Raytrace warm windows'){
        cloned.roughness=.22;cloned.metalness=.52;cloned.emissiveIntensity=1.25;
        applyInteriorParallaxShader(cloned,{tag:'imported-warm',roomWidth:4.2,roomHeight:3.6,strength:.72,warmBias:.82});
      }else if(original.name==='Raytrace cool windows'||original.name==='Madison_Glass'){
        cloned.roughness=.20;cloned.metalness=.56;cloned.emissiveIntensity=1.25;
        applyInteriorParallaxShader(cloned,{tag:original.name==='Madison_Glass'?'madison-glass':'imported-cool',roomWidth:4.2,roomHeight:3.6,strength:.78,warmBias:.35});
      }else if(original.name==='Raytrace glazing'){
        cloned.roughness=.14;cloned.metalness=.74;cloned.envMapIntensity=1.35;
      }
    }
  };

  // Hero Gantry Portica cranes along the Neon Harbor freight docks.
  if(craneTemplate){
    const craneBox=new THREE.Box3().setFromObject(craneTemplate),craneSize=craneBox.getSize(new THREE.Vector3());
    const craneRadius=Math.hypot(craneSize.x,craneSize.z)/2;
    for(const d of [185,410,695]){
      const s=track.sample(d),p=s.position.clone().addScaledVector(s.right,-(craneRadius+19));p.y=-2;
      if(!space.reserve('harbor-gantry-crane',p.x,p.z,craneRadius+1))continue;
      const transform=new THREE.Matrix4().compose(p,new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.yaw+Math.PI/2),new THREE.Vector3(1,1,1));
      stampObject(craneTemplate,transform);
      placed++;
    }
  }

  // Hero 383 Madison Avenue skyscrapers anchoring the Neon Harbor skyline.
  if(madisonTemplate){
    const mBox=new THREE.Box3().setFromObject(madisonTemplate),mSize=mBox.getSize(new THREE.Vector3());
    const mRadius=Math.hypot(mSize.x,mSize.z)/2;
    for(const [d,side] of [[310,1],[860,1],[1680,-1],[2240,1]] as const){
      const s=track.sample(d),p=s.position.clone().addScaledVector(s.right,side*(mRadius+26));p.y=-2;
      if(p.x>185||p.z<-478||!space.reserve('harbor-madison-tower',p.x,p.z,mRadius+2))continue;
      const transform=new THREE.Matrix4().compose(p,new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.yaw),new THREE.Vector3(1,1,1));
      stampObject(madisonTemplate,transform,enhanceArchitecture);
      placed++;
    }
  }

  for(let distance=20,index=0;distance<track.length;distance+=125,index++)for(const side of [-1,1]){
    const building=template.getObjectByName(names[index%names.length])!;
    const box=new THREE.Box3().setFromObject(building),size=box.getSize(new THREE.Vector3()),radius=Math.hypot(size.x,size.z)/2;
    const s=track.sample(distance),p=s.position.clone().addScaledVector(s.right,side*(radius+19));p.y=-2;
    if(p.x>185||p.z < -478||!space.reserve('imported-building',p.x,p.z,radius+1))continue;
    const transform=new THREE.Matrix4().compose(p,new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.yaw),new THREE.Vector3(1,1,1));
    stampObject(building,transform,enhanceArchitecture);
    placed++;
  }
  for(const {material,parts} of buckets.values()){
    const geometry=mergeGeometries(parts);parts.forEach(p=>p.dispose());
    if(geometry){const group=spatialMesh(geometry,material,true,280);group.name='imported-architecture';scene.add(group);}else material.dispose();
  }
  scene.userData.importedBuildings=placed;
}
