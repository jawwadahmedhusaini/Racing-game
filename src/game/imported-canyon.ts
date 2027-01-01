import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {loadModel} from './model-loader';
import {publicUrl} from './urls';
import {abortable} from './preparation';
import {spatialMesh} from './batching';
import type {Track} from './track';
import type {RoadSpace} from './road-space';

let cliffSource:Promise<THREE.Group|null>|undefined;

/** Places photogrammetry-scanned layered desert cliff formations along Red Mesa's canyon walls. */
export async function addImportedCanyonCliffs(
  scene:THREE.Scene,
  track:Track,
  space:RoadSpace,
  groundHeight:(x:number,z:number)=>number,
  signal?:AbortSignal,
){
  cliffSource??=loadModel(publicUrl('assets/red-mesa-cliff.glb'))
    .then(g=>{g.scene.updateMatrixWorld(true);return g.scene;})
    .catch(()=>null);
  const template=await (signal?abortable(cliffSource,signal):cliffSource);
  if(!template)return;

  const buckets=new Map<THREE.Material,{material:THREE.Material;parts:THREE.BufferGeometry[]}>();
  const stamp=(transform:THREE.Matrix4)=>{
    template.traverse(o=>{
      if(!(o instanceof THREE.Mesh))return;
      const original=o.material as THREE.Material;
      let bucket=buckets.get(original);
      if(!bucket){
        const cloned=original.clone();
        if(cloned instanceof THREE.MeshStandardMaterial){
          cloned.roughness=.92;
          cloned.metalness=.02;
          cloned.normalScale=new THREE.Vector2(1.15,1.15);
        }
        bucket={material:cloned,parts:[]};
        buckets.set(original,bucket);
      }
      const geometry=o.geometry.clone().applyMatrix4(o.matrixWorld).applyMatrix4(transform);
      for(const attr of Object.keys(geometry.attributes))if(!['position','normal','uv'].includes(attr))geometry.deleteAttribute(attr);
      if(!geometry.attributes.uv)geometry.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count*2),2));
      if(!geometry.attributes.normal)geometry.computeVertexNormals();
      bucket.parts.push(geometry.index?geometry.toNonIndexed():geometry);
      if(geometry.index)geometry.dispose();
    });
  };

  // Place hero canyon cliff formations framing key straights and sweeping bends with strict road clearance.
  const placements:[number,number,number,number,number][]=[
    [.085, 1, 34, 1.35, 0.2],
    [.175,-1, 36, 1.55, 1.9],
    [.295, 1, 38, 1.60, 3.6],
    [.455,-1, 35, 1.45, 0.9],
    [.615, 1, 37, 1.50, 2.7],
    [.815,-1, 36, 1.40, 4.4],
  ];
  let placed=0;
  for(const [fraction,side,offset,scale,yawOffset] of placements){
    const s=track.sample(fraction*track.length);
    const p=s.position.clone().addScaledVector(s.right,side*offset);
    if(!space.reserve('red-mesa-cliff',p.x,p.z,14*scale))continue;
    p.y=groundHeight(p.x,p.z)-1.8;
    const transform=new THREE.Matrix4().compose(
      p,
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.yaw+yawOffset),
      new THREE.Vector3(scale,scale*1.15,scale),
    );
    stamp(transform);
    placed++;
  }

  for(const {material,parts} of buckets.values()){
    const geometry=mergeGeometries(parts);
    parts.forEach(p=>p.dispose());
    if(geometry){
      const group=spatialMesh(geometry,material,true,320);
      group.name='red-mesa-cliffs';
      scene.add(group);
    }else{
      material.dispose();
    }
  }
  scene.userData.importedCliffs=placed;
}
