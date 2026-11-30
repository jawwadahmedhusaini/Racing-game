import {it,expect} from 'vitest';
import {Scene,Vector3,Matrix4,InstancedBufferGeometry,Mesh} from 'three';
import {Effects} from '../src/game/effects';
import {RaceSimulation} from '../src/game/simulation';
import {CARS} from '../src/game/content';
import {Track} from '../src/game/track';
function driver(){return new RaceSimulation({track:new Track('coast'),car:CARS[0],mode:'time',difficulty:'rookie',upgrade:0}).player;}
it('lays tire marks at 20 m/s and 60 Hz by accumulating distance between stamps',()=>{
  const fx=new Effects(new Scene()),d=driver();d.drift=.6;d.speed=20;
  for(let i=0;i<60;i++)fx.update(1/60,d,new Vector3(0,2,i/3),0);
  expect(fx.skidCursor).toBeGreaterThan(40);expect(fx.skidCursor).toBeLessThan(70);fx.dispose();
});
it('places paired marks on the pitched road and stops stamping while airborne',()=>{
  const fx=new Effects(new Scene()),d=driver();d.drift=.6;d.speed=20;const pitch=.2;
  fx.update(1/60,d,new Vector3(0,10,0),0,pitch);const matrix=new Matrix4();fx.skids.getMatrixAt(0,matrix);
  expect(matrix.elements[13]).toBeCloseTo(10+.06*Math.cos(pitch)+1.4*Math.sin(pitch),4);
  d.airborne=2;fx.update(1/60,d,new Vector3(0,12,10),0);expect(fx.skidCursor).toBe(2);fx.dispose();
});
it('keeps sideways drift stamps coplanar with a sloping road',()=>{
  const fx=new Effects(new Scene()),d=driver();d.drift=1;d.speed=25;const normal=new Vector3(0,1,-.2).normalize(),center=new Vector3(0,10,0);
  fx.update(1/60,d,center,Math.PI/2,0,normal);const matrix=new Matrix4();fx.skids.getMatrixAt(0,matrix);const stamp=new Vector3().setFromMatrixPosition(matrix),stampNormal=new Vector3(0,0,1).transformDirection(matrix);
  expect(stampNormal.dot(normal)).toBeCloseTo(1,5);expect(stamp.sub(center).dot(normal)).toBeCloseTo(.06,5);fx.dispose();
});

it.each([['high', 2048], ['ultra', 2560], ['medium', 640], ['low', 224]] as const)(
  'limits %s to a single GPU batch, then reclaims expired particle slots', (quality, capacity) => {
    const scene = new Scene();
    const fx = new Effects(scene, quality);
    const position = new Vector3(), velocity = new Vector3(0, 1, -8);
    expect(fx.diagnostics().particleCapacity).toBe(capacity);
    for (let i = 0; i < 2700; i++) {
      position.x = (i % 90) / 10;
      position.z = -Math.floor(i / 90);
      fx.particles.emit('smoke', position, velocity, i % 2 ? 0.8 : 0.3, 0.5);
    }
    fx.update(0, driver(), position, 0);
    const meshes = scene.children.filter((child): child is Mesh => child instanceof Mesh && child.geometry instanceof InstancedBufferGeometry && child.visible);
    expect(meshes).toHaveLength(1);
    expect((meshes[0].geometry as InstancedBufferGeometry).instanceCount).toBe(capacity);
    expect(fx.diagnostics().liveParticles).toBe(capacity);
    fx.update(0.5, driver(), position, 0);
    expect(fx.diagnostics().liveParticles).toBe(capacity / 2);
    fx.particles.emit('spark', position, velocity, 0.3, 0.2);
    fx.update(0, driver(), position, 0);
    expect(fx.diagnostics().liveParticles).toBe(capacity / 2 + 1);
    fx.update(1, driver(), position, 0);
    expect(fx.diagnostics().liveParticles).toBe(0);
    expect(fx.diagnostics().peakParticles).toBe(capacity);
    fx.dispose();
    expect(scene.children).toHaveLength(0);
  }
);

it('clips the live batch immediately when switching to a lower quality', () => {
  const fx = new Effects(new Scene(), 'high');
  const position = new Vector3(), velocity = new Vector3(0, 1, 0);
  expect(fx.diagnostics().particleCapacity).toBe(2048);
  for (let i = 0; i < 800; i++) fx.particles.emit('smoke', position, velocity, 1, 0.5);
  fx.update(0, driver(), position, 0);
  fx.setQuality('low');
  expect(fx.diagnostics().liveParticles).toBe(224);
  fx.setQuality('high');
  fx.update(0, driver(), position, 0);
  expect(fx.diagnostics().liveParticles).toBe(224);
  fx.dispose();
});

it.each([
  ['dry', 0, 0, 0],
  ['dry', 0.6, 0, 0],
  ['dust', 0, 0, 0],
  ['wet', 0, 0, 0],
  ['dry', 0, 0.8, 0],
  ['wet', 0.6, 0.8, 2],
] as const)('emits for %s with drift %s, scrape %s and airtime %s', (surface, drift, scrape, airborne) => {
  const fx = new Effects(new Scene());
  const d = driver(), position = new Vector3();
  Object.assign(d, {speed: 35, drift, scrape, airborne});
  for (let i = 0; i < 24; i++) {
    position.z = i * d.speed / 60;
    fx.update(1 / 60, d, position, 0, 0, undefined, {surface});
  }
  const kinds = fx.diagnostics().particleKinds;
  expect(kinds.smoke > 0).toBe(surface === 'dry' && drift > 0 && !airborne);
  expect(kinds.dust > 0).toBe(surface === 'dust' && !airborne);
  expect(kinds.spray > 0).toBe(surface === 'wet' && !airborne);
  expect(kinds.spark > 0).toBe(scrape > 0 && !airborne);
  fx.dispose();
});

it('raises tyre output with slip during a wet-road drift', () => {
  const coast = new Effects(new Scene()), drift = new Effects(new Scene());
  const d = driver(), position = new Vector3();
  d.speed = 45;
  for (let i = 0; i < 24; i++) {
    position.z = i * d.speed / 60;
    d.drift = 0;
    coast.update(1 / 60, d, position, 0, 0, undefined, {surface: 'wet'});
    d.drift = 0.8;
    drift.update(1 / 60, d, position, 0, 0, undefined, {surface: 'wet'});
  }
  expect(drift.diagnostics().particleKinds.spray).toBeGreaterThan(coast.diagnostics().particleKinds.spray);
  coast.dispose();
  drift.dispose();
});

it('keeps a bounded boost trail and fires the shockwave ring once per activation', () => {
  const fx = new Effects(new Scene(), 'low');
  const d = driver(), position = new Vector3();
  d.speed = 75;
  d.boost = 1;
  for (let i = 0; i < 60; i++) {
    position.z += d.speed / 60;
    fx.update(1 / 60, d, position, 0);
  }
  const normal = fx.diagnostics();
  expect(normal.ribbonSegments).toBeGreaterThan(4);
  expect(normal.ribbonSegments).toBeLessThanOrEqual(20);
  expect(normal.shockwave).toBe(false);
  d.boost = 2;
  position.z += d.speed / 60;
  fx.update(1 / 60, d, position, 0);
  expect(fx.diagnostics().shockwave).toBe(true);
  expect(fx.diagnostics().speedStreaks).toBeGreaterThan(0);
  for (let i = 0; i < 60; i++) {
    position.z += d.speed / 60;
    fx.update(1 / 60, d, position, 0);
  }
  expect(fx.diagnostics().shockwave).toBe(false);
  expect(fx.diagnostics().ribbonSegments).toBeGreaterThan(0);
  d.boost = 0;
  fx.update(1, d, position, 0);
  expect(fx.diagnostics().ribbonSegments).toBe(0);
  fx.dispose();
});

it('immediately suppresses the active ring and streaks when reduced motion is enabled', () => {
  const fx = new Effects(new Scene());
  const d = driver(), position = new Vector3();
  d.speed = 85;
  d.boost = 2;
  fx.update(1 / 60, d, position, 0);
  expect(fx.diagnostics().shockwave).toBe(true);
  fx.setReducedMotion(true);
  expect(fx.diagnostics().shockwave).toBe(false);
  expect(fx.diagnostics().speedStreaks).toBe(0);
  expect(fx.diagnostics().ribbonSegments).toBeGreaterThan(0);
  position.z += d.speed / 60;
  fx.update(1 / 60, d, position, 0, 0, undefined, {reducedMotion: false, showSpeedStreaks: false});
  expect(fx.diagnostics().speedStreaks).toBe(0);
  expect(fx.diagnostics().shockwave).toBe(false);
  fx.dispose();
});

it('accumulates ribbon travel across small frame steps', () => {
  const fx = new Effects(new Scene(), 'low');
  const d = driver(), position = new Vector3();
  d.speed = 35;
  d.boost = 1;
  for (let i = 0; i < 180; i++) {
    position.z += d.speed / 180;
    fx.update(1 / 180, d, position, 0);
  }
  expect(fx.diagnostics().ribbonSegments).toBeGreaterThan(4);
  fx.dispose();
});

it('clears motion streaks and lets existing particles and ribbons decay after a finish',()=>{
  const fx=new Effects(new Scene(),'high'),d=driver(),position=new Vector3();
  d.speed=80;d.boost=2;
  for(let i=0;i<35;i++){
    position.z+=1.3;
    fx.update(1/60,d,position,0,0,undefined,{surface:'wet'});
  }
  expect(fx.diagnostics().speedStreaks).toBeGreaterThan(0);
  expect(fx.diagnostics().ribbonSegments).toBeGreaterThan(0);
  fx.settle(1/60);
  expect(fx.diagnostics().speedStreaks).toBe(0);
  expect(fx.diagnostics().shockwave).toBe(false);
  for(let i=0;i<60;i++)fx.settle(1/60);
  expect(fx.diagnostics().ribbonSegments).toBe(0);
  expect(fx.diagnostics().liveParticles).toBe(0);
  fx.dispose();
});
