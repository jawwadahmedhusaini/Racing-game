import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {loadModel} from './model-loader';
import {publicUrl} from './urls';
import {abortable} from './preparation';
import {spatialMesh} from './batching';
import type {Track} from './track';
import type {RoadSpace} from './road-space';

let coastalCliffSource:Promise<THREE.Group|null>|undefined;

/** Places photogrammetry-scanned Mediterranean limestone coastal cliffs along Costa Aurelia headlands. */
export async function addImportedCoastalCliffs(
  scene:THREE.Scene,
  track:Track,
  space:RoadSpace,
  groundHeight:(x:number,z:number)=>number,
  signal?:AbortSignal,
){
  coastalCliffSource??=loadModel(publicUrl('assets/coastal-cliff.glb'))
    .then(g=>{g.scene.updateMatrixWorld(true);return g.scene;})
    .catch(()=>null);
  const template=await (signal?abortable(coastalCliffSource,signal):coastalCliffSource);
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
          cloned.roughness=.90;
          cloned.metalness=.02;
          cloned.normalScale=new THREE.Vector2(1.1,1.1);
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

  // Frame Costa Aurelia's uphill cliff cuts and coastal headlands with generous road clearance.
  const placements:[number,number,number,number,number][]=[
    [.11, -1, 36, 1.35, 0.4],
    [.23, -1, 38, 1.55, 2.1],
    [.36,  1, 36, 1.40, 3.8],
    [.49, -1, 37, 1.50, 1.2],
    [.64, -1, 38, 1.45, 4.9],
    [.82, -1, 36, 1.30, 2.9],
  ];
  let placed=0;
  for(const [fraction,side,offset,scale,yawOffset] of placements){
    const s=track.sample(fraction*track.length);
    if(s.position.x>120)continue;
    const p=s.position.clone().addScaledVector(s.right,side*offset);
    if(!space.reserve('coastal-cliff',p.x,p.z,13*scale))continue;
    p.y=groundHeight(p.x,p.z)-2.6;
    const transform=new THREE.Matrix4().compose(
      p,
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.yaw+yawOffset),
      new THREE.Vector3(scale*1.15,scale,scale*1.15),
    );
    stamp(transform);
    placed++;
  }

  for(const {material,parts} of buckets.values()){
    const geometry=mergeGeometries(parts);
    parts.forEach(p=>p.dispose());
    if(geometry){
      const group=spatialMesh(geometry,material,true,320);
      group.name='coastal-cliffs';
      scene.add(group);
    }else{
      material.dispose();
    }
  }
  scene.userData.importedCoastalCliffs=placed;
}
