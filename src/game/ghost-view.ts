import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createCar,loadVehicleAsset} from './car';
import {CARS,playableSuccessor,type CourseKey} from './content';
import {ghostAt,readGhost,type GhostLap} from './ghost';
import type {Track} from './track';
import {publicUrl} from './urls';

export interface RaceGhost {
  lap:GhostLap;
  label:string;
  mesh:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  update(track:Track,elapsed:number,playerDistance:number):void;
  dispose():void;
}

export async function loadGhost(track:CourseKey,personal:GhostLap|undefined,signal:AbortSignal):Promise<RaceGhost|null>{
  try{
    const response=personal?null:await fetch(publicUrl(`assets/ghosts/${track}.json`),{signal});
    if(response&&!response.ok)return null;
    const lap=personal??(response&&readGhost(await response.json(),track));
    const spec=lap&&CARS.find(car=>car.id===playableSuccessor(lap.car));
    if(!lap||!spec||signal.aborted)return null;
    await loadVehicleAsset(spec,true);
    if(signal.aborted)return null;
    const model=createCar(spec,spec.color,true),parts:THREE.BufferGeometry[]=[];
    let geometry:THREE.BufferGeometry|null;
    try{
      model.group.updateMatrixWorld(true);
      model.group.traverseVisible(object=>{
        if(!(object instanceof THREE.Mesh)||model.flames.includes(object))return;
        const part=object.geometry.index?object.geometry.toNonIndexed():object.geometry.clone();
        for(const key of Object.keys(part.attributes))if(key!=='position')part.deleteAttribute(key);
        part.applyMatrix4(object.matrixWorld);
        parts.push(part);
      });
      geometry=parts.length?mergeGeometries(parts):null;
    }finally{
      parts.forEach(part=>part.dispose());model.dispose();
    }
    if(!geometry)return null;
    const material=new THREE.MeshBasicMaterial({color:'#73dcf5',transparent:true,opacity:.4,depthWrite:false});
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name='Time Attack Ghost';mesh.visible=false;mesh.renderOrder=2;
    return {lap,label:personal?'PERSONAL GHOST':'DEVELOPER GHOST',mesh,update(track,elapsed,playerDistance){
      const pose=ghostAt(lap,elapsed);
      mesh.visible=pose!==null&&Math.abs(pose.distance-playerDistance)<180;
      if(!pose||!mesh.visible)return;
      const distance=Math.abs(pose.distance-playerDistance);
      material.opacity=THREE.MathUtils.lerp(.16,.42,THREE.MathUtils.smoothstep(distance,2,10));
      const road=track.sample(pose.distance);
      mesh.position.copy(road.position).addScaledVector(road.right,pose.lateral);
      mesh.position.y+=pose.height+.04;
      mesh.rotation.set(-Math.asin(road.tangent.y),road.yaw+pose.heading,0,'YXZ');
    },dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
  }catch{
    return null;
  }
}
