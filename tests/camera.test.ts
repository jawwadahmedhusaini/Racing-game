import {it,expect} from 'vitest';
import {PerspectiveCamera,Vector3} from 'three';
import {RaceCamera} from '../src/game/camera';
import {RaceSimulation} from '../src/game/simulation';
import {Track} from '../src/game/track';
import {CARS} from '../src/game/content';
import {rampHeight} from '../src/game/ramp';
const track=new Track('coast');
function setup(circuit=track){return {director:new RaceCamera(),camera:new PerspectiveCamera(55,16/9,.1,3500),driver:new RaceSimulation({track:circuit,car:CARS[0],mode:'time',difficulty:'rookie',upgrade:0}).player};}
const position=(distance:number,lateral=0)=>{const s=track.sample(distance);return s.position.addScaledVector(s.right,lateral);};

function nearestRoadDistance(circuit:Track, lens:Vector3, driverDistance:number) {
 const offsetSquared=(distance:number)=>{
  const point=circuit.sample(distance).position;
  return (point.x-lens.x)**2+(point.z-lens.z)**2;
 };
 let start=driverDistance-20,end=driverDistance+20;
 for(let i=0;i<24;i++){
  const a=(2*start+end)/3,b=(start+2*end)/3;
  if(offsetSquared(a)<offsetSquared(b))end=b;
  else start=a;
 }
 return (start+end)/2;
}
it('camera changes never modify physics, and moving displacement does not accumulate when paused',()=>{
 const {director,camera,driver}=setup();driver.distance=150;driver.speed=70;const before=JSON.stringify(driver),p=position(150);for(let i=0;i<600;i++)director.update(camera,track,driver,p,1/60,i/60,0,false);const after=camera.position.clone();for(let i=0;i<300;i++)director.update(camera,track,driver,p,1/60,i/60,0,false);
 expect(camera.position.distanceTo(after)).toBeLessThan(.001);expect(JSON.stringify(driver)).toBe(before);expect(camera.position.distanceTo(p)).toBeLessThan(13);
});
it('reduced motion removes nitro field-of-view surges, roll and camera shake',()=>{
 const a=setup(),b=setup();a.driver.boost=2;a.driver.collision=.5;a.driver.drift=.8;a.driver.speed=60;Object.assign(b.driver,a.driver);
 for(let i=0;i<180;i++){a.director.update(a.camera,track,a.driver,position(0),1/60,i/60,0,true,true);b.director.update(b.camera,track,b.driver,position(0),1/60,i/60,0,true,false);}
 expect(a.camera.fov).toBeCloseTo(58,2);expect(a.director.roll).toBe(0);expect(b.camera.fov).toBeGreaterThan(68);expect(Math.abs(b.director.roll)).toBeGreaterThan(.005);
});
it('keeps the lens above the road and inside the safe corridor through every bend and reverse view',()=>{
 for(const circuit of [track,new Track('city')])for(const speed of [-10,50])for(const side of [-1,1]){
  const {director,camera,driver}=setup(circuit);
  driver.speed=speed;driver.lateral=side*7;driver.heading=side*.6;
  for(let d=0;d<circuit.length;d+=7){
   driver.distance=d;
   const road=circuit.sample(d),p=road.position.addScaledVector(road.right,driver.lateral);
   director.update(camera,circuit,driver,p,1/60,d,0,true);
   const distance=nearestRoadDistance(circuit,camera.position,d),underLens=circuit.sample(distance);
   const offset=camera.position.clone().sub(underLens.position),lateral=offset.dot(underLens.right);
   expect(Math.hypot(offset.x,offset.z)).toBeLessThanOrEqual(circuit.width/2-.89);
   expect(offset.y).toBeGreaterThanOrEqual(rampHeight(circuit,distance,lateral)+1.09);
  }
 }
});
it('compresses after landing then settles, and recovers cleanly after a distant reset',()=>{
 const {director,camera,driver}=setup();driver.landingImpact=1;director.update(camera,track,driver,position(0),.1,0,0,true);expect(director.compression).toBeGreaterThan(.5);
 driver.landingImpact=0;for(let i=0;i<120;i++)director.update(camera,track,driver,position(0),1/60,i/60,0,true);expect(director.compression).toBeLessThan(.001);
 driver.distance=1000;director.reset();director.update(camera,track,driver,position(1000),1/60,3,0,true);expect(camera.position.distanceTo(position(1000))).toBeLessThan(13);expect(new Vector3().copy(camera.position).length()).toBeGreaterThan(0);
});

it('eases braking and boost framing without a one-frame camera jump',()=>{
 const {director,camera,driver}=setup();
 driver.speed=55;
 for(let i=0;i<120;i++)director.update(camera,track,driver,position(0),1/60,i/60,0,true);
 const baselineFov=camera.fov;
 driver.boost=2;
 director.update(camera,track,driver,position(0),1/60,2,0,true);
 expect(camera.fov-baselineFov).toBeLessThan(.2);
 for(let i=0;i<60;i++)director.update(camera,track,driver,position(0),1/60,2+i/60,0,true);
 expect(camera.fov-baselineFov).toBeGreaterThan(5);

 driver.boost=0;driver.acceleration=-36;
 for(let i=0;i<120;i++)director.update(camera,track,driver,position(0),1/60,3+i/60,0,true);
 expect(camera.fov).toBeLessThan(baselineFov-.65);
});

it('widens shockwave to 75 degrees with a separate, narrower nitro view',()=>{
 const {director,camera,driver}=setup(),p=position(0);
 driver.speed=100;driver.boost=1;
 for(let i=0;i<180;i++)director.update(camera,track,driver,p,1/60,i/60,0,true);
 expect(camera.fov).toBeGreaterThan(66);expect(camera.fov).toBeLessThan(73);
 driver.boost=2;
 for(let i=0;i<180;i++)director.update(camera,track,driver,p,1/60,3+i/60,0,true);
 expect(camera.fov).toBeCloseTo(75,2);expect(camera.fov).toBeLessThanOrEqual(75);
});

it('attaches bonnet and cockpit views to their world-space sockets',()=>{
 const {director,camera,driver}=setup(),p=position(0);
 const bodyForward=new Vector3(.3,.2,1).normalize();
 const bonnet=p.clone().addScaledVector(bodyForward,1.5).add(new Vector3(0,1.2,0));
 const cockpit=p.clone().add(new Vector3(.3,1.35,-.4));
 const sockets={bonnet,cockpit,bodyForward};
 for(const [mode,socket] of [[3,bonnet],[4,cockpit]] as const){
  director.update(camera,track,driver,p,1/60,0,mode,true,false,sockets);
  expect(camera.position.distanceTo(socket)).toBeLessThan(.01);
  expect(camera.getWorldDirection(new Vector3()).dot(bodyForward)).toBeGreaterThan(.995);
 }
});

it('moves the grid camera from a front-quarter view to the selected chase view',()=>{
 const {director,camera,driver}=setup(),p=position(0),s=track.sample(0);
 director.update(camera,track,driver,p,1/60,0,0,false,false,{intro:0});
 const front=camera.position.clone().sub(p);
 expect(front.dot(s.tangent)).toBeGreaterThan(3);
 expect(Math.abs(front.dot(s.right))).toBeGreaterThan(2);
 director.update(camera,track,driver,p,1/60,3,0,false,false,{intro:1});
 expect(camera.position.clone().sub(p).dot(s.tangent)).toBeLessThan(-6);
});

it('sweeps from chase to the front quarter at the finish and keeps the car framed',()=>{
 const {director,camera,driver}=setup(),p=position(0),s=track.sample(0);
 director.update(camera,track,driver,p,1/60,0,0,false,false,{finish:0});
 expect(camera.position.clone().sub(p).dot(s.tangent)).toBeLessThan(-6);
 director.update(camera,track,driver,p,1/60,1,0,false,false,{finish:1});
 expect(camera.position.clone().sub(p).dot(s.tangent)).toBeGreaterThan(3);
 const towardCar=p.clone().sub(camera.position).normalize();
 expect(camera.getWorldDirection(new Vector3()).dot(towardCar)).toBeGreaterThan(.97);
});

it('starts the finish sweep from the damped chase view',()=>{
 const finishing=setup(),regular=setup(),p=position(0);
 for(const {director,camera,driver} of [finishing,regular]){
  driver.speed=60;
  director.update(camera,track,driver,p,1/60,0,0,true);
  driver.heading=.6;
  for(let i=1;i<=5;i++)director.update(camera,track,driver,p,1/60,i/60,0,true);
 }
 finishing.director.update(finishing.camera,track,finishing.driver,p,1/60,.1,0,false,false,{finish:0});
 regular.director.update(regular.camera,track,regular.driver,p,1/60,.1,0,false);
 expect(finishing.camera.position.distanceTo(regular.camera.position)).toBeLessThan(.01);
 expect(finishing.camera.quaternion.angleTo(regular.camera.quaternion)).toBeLessThan(.01);
});

it('eases away from a low cockpit socket at the start of the finish sweep',()=>{
 const {director,camera,driver}=setup(),p=position(0);
 const cockpit=p.clone().add(new Vector3(0,.9,0));
 director.update(camera,track,driver,p,1/60,0,4,false,false,{cockpit,finish:0});
 const first=camera.position.clone();
 director.update(camera,track,driver,p,1/60,1/60,4,false,false,{cockpit,finish:.01});
 expect(camera.position.distanceTo(first)).toBeLessThan(.05);
});

it('returns to the chosen driving view immediately when reduced motion is enabled',()=>{
 const {director,camera,driver}=setup(),p=position(0);
 const regular=setup();
 driver.boost=2;driver.speed=100;driver.collision=.25;
 Object.assign(regular.driver,driver);
 director.update(camera,track,driver,p,1/60,0,0,true,false,{finish:1});
 director.update(camera,track,driver,p,1/60,1,0,true,true,{finish:1});
 regular.director.update(regular.camera,track,regular.driver,p,1/60,2,0,true,true);
 expect(camera.position.distanceTo(regular.camera.position)).toBeLessThan(.001);
 expect(camera.quaternion.angleTo(regular.camera.quaternion)).toBeLessThan(.001);
 expect(camera.fov).toBe(58);
});
