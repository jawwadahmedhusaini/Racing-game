import * as THREE from 'three';
import {expect,it} from 'vitest';
import {RoadSpace} from '../src/game/road-space';
import {addRouteScenery,routeTheme} from '../src/game/route-scenery';
import {Track} from '../src/game/track';

const landmarkFootprints={
  alpine:['alpine-quarry','snow-shed-post','alpine-overlook'],
  canyon:['sandstone-mesa','sandstone-arch-foot','red-mesa-settlement'],
  forest:['blackpine-timber-yard','covered-bridge-post','blackpine-grove'],
  desert:['saltline-solar-field','saltline-observatory','saltline-antenna'],
} as const;

for(const id of ['alpine','canyon','forest','desert'] as const){
  it(`places every ${id} landmark and keeps its scenery clear of the road and shortcut`,()=>{
    const track=new Track(id),space=new RoadSpace(track),scene=new THREE.Scene();
    const terrain=track.samples.filter((_,i)=>i%9===0).map(s=>s.position);
    const ground=(x:number,z:number)=>{
      let best=Infinity,height=0;
      for(const p of terrain){
        const distance=(x-p.x)**2+(z-p.z)**2;
        if(distance<best){best=distance;height=p.y-.7;}
      }
      return height;
    };
    addRouteScenery(scene,track,space,ground);
    expect(routeTheme(id)).toBeDefined();
    for(const kind of landmarkFootprints[id])expect(space.placements.some(p=>p.kind===kind),kind).toBe(true);
    const scenery=scene.getObjectByName(`${id}-scenery`)!;
    expect(scenery.children.length).toBeGreaterThan(1);
    if(id!=='desert'){
      scene.updateMatrixWorld(true);
      const center=track.setPieces[1]*track.length,up=new THREE.Vector3(0,1,0);
      for(const lateral of [-7.5,0,7.5]){
        const sample=track.sample(center),origin=sample.position.addScaledVector(sample.right,lateral);
        const ray=new THREE.Raycaster(origin,up,0,40);
        const crossing=ray.intersectObject(scenery)[0];
        expect(crossing?.distance,'clearance beneath the road span').toBeGreaterThan(8);
      }
    }
    for(let distance=0;distance<track.length;distance+=2.5){
      const s=track.sample(distance),bounds=track.roadBounds(distance);
      const intersection=space.placements.find(o=>{
        const dx=o.x-s.position.x,dz=o.z-s.position.z;
        const lateral=THREE.MathUtils.clamp(dx*s.right.x+dz*s.right.z,bounds.left,bounds.right);
        return (dx-s.right.x*lateral)**2+(dz-s.right.z*lateral)**2<o.radius**2;
      });
      expect(intersection).toBeUndefined();
    }
  });
}
