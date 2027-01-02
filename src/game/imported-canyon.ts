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

  const templateBox=new THREE.Box3().setFromObject(template);
  const templateSize=templateBox.getSize(new THREE.Vector3());
  const templateRadius=Math.hypot(templateSize.x*.5,templateSize.z*.5);

  // Place multi-scale hero canyon cliff clusters framing key straights and sweeping bends with strict road clearance.
  const placements:[number,number,number,number,number][]=[
    [.035, 1, 38, 1.25, 0.7],
    [.085, 1, 42, 1.45, 0.2],
    [.130,-1, 40, 1.20, 4.1],
    [.175,-1, 44, 1.55, 1.9],
    [.240, 1, 48, 1.70, 5.2],
    [.295, 1, 44, 1.50, 3.6],
    [.385,-1, 46, 1.60, 2.3],
    [.455,-1, 42, 1.35, 0.9],
    [.530, 1, 45, 1.55, 5.8],
    [.615, 1, 43, 1.40, 2.7],
    [.685,-1, 42, 1.30, 1.4],
    [.760, 1, 46, 1.55, 3.9],
    [.815,-1, 42, 1.35, 4.4],
    [.910, 1, 44, 1.45, 0.5],
  ];
  let placed=0;
  for(const [fraction,side,offset,scale,yawOffset] of placements){
    const s=track.sample(fraction*track.length);
    const radius=templateRadius*scale+5;
    const dist=Math.max(offset,radius+14);
    const p=s.position.clone().addScaledVector(s.right,side*dist);
    if(!space.reserve('red-mesa-cliff',p.x,p.z,radius))continue;
    p.y=groundHeight(p.x,p.z)-1.9;
    const transform=new THREE.Matrix4().compose(
      p,
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.yaw+yawOffset),
      new THREE.Vector3(scale,scale*1.18,scale),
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
