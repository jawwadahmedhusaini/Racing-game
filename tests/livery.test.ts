import {expect, it} from 'vitest';
import * as THREE from 'three';
import {type CarModel} from '../src/game/car';
import {applyLivery, defaultLivery, readLivery, type Livery} from '../src/game/livery';

function vehicle(rimName = 'Rim2') {
  const group = new THREE.Group();
  const body = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({color: '#669480', roughness: .26, metalness: .69, clearcoat: 1, clearcoatRoughness: .1});
  const shell = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 4.6).translate(0, .8, .2), paint);
  const glass = new THREE.MeshStandardMaterial({name: 'Glass', color: '#253047'});
  const trim = new THREE.MeshStandardMaterial({name: 'Rim2', color: '#edf4f8'});
  const rim = new THREE.MeshStandardMaterial({name: rimName, color: '#b4bec6'});
  const tire = new THREE.MeshStandardMaterial({name: 'Tire', color: '#252525'});
  const caliper = new THREE.MeshStandardMaterial({name: 'Caliper', color: '#653645'});
  const wheel = new THREE.Group();
  const spin = new THREE.Group();
  const rimMesh = new THREE.Mesh(new THREE.CylinderGeometry(.27, .27, .14), rim);

  body.add(shell, new THREE.Mesh(new THREE.BoxGeometry(), glass), new THREE.Mesh(new THREE.BoxGeometry(), trim));
  spin.add(rimMesh, new THREE.Mesh(new THREE.CylinderGeometry(.37, .37, .2), tire));
  wheel.add(spin, new THREE.Mesh(new THREE.BoxGeometry(), caliper));
  group.add(body, wheel);
  const car: CarModel = {
    group, body, wheels: [wheel], dimensions: new THREE.Vector3(2, 1.2, 4.6), paint,
    brake: new THREE.MeshStandardMaterial(), headlamps: new THREE.MeshStandardMaterial(), flames: [],
    setView() {}, setLighting() {}, update() {}, dispose() {},
  };
  return {car, shell, glass, trim, rim, tire, caliper, spin, rimMesh};
}

function compile(material: THREE.Material) {
  const source = THREE.ShaderLib.physical;
  const shader = {...source, uniforms: {...source.uniforms}} as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, null!);
  return shader;
}

const custom: Livery = {
  color: '#56327e', finish: 'pearlescent', stripe: 'double', stripeColor: '#faab55', wheelColor: '#efb399', decal: 'roundel',
};

it('reads complete liveries and normalizes invalid options with a valid base paint', () => {
  expect(readLivery(custom)).toEqual(custom);
  expect(readLivery({...custom, color: 'rebeccapurple'})).toBeNull();
  expect(readLivery(null)).toBeNull();
  expect(readLivery([])).toBeNull();
  expect(readLivery({color: '#56327e', finish: 'satin', stripe: 'all', stripeColor: 4, wheelColor: 'x', decal: null}))
    .toEqual(defaultLivery('#56327e'));
  expect(defaultLivery('invalid').color).toBe('#f2f1eb');
});

it('keeps factory finishes and composes the livery on the body and moving wheel materials', () => {
  const {car, shell, glass, trim, rim, tire, spin, rimMesh} = vehicle();
  const factoryProgram = car.paint.customProgramCacheKey();
  const factoryVersion = car.paint.version;
  applyLivery(car, null);
  expect(car.paint.version).toBe(factoryVersion);
  expect(car.paint.customProgramCacheKey()).toBe(factoryProgram);

  applyLivery(car, custom);
  expect(car.paint.color.getHexString()).toBe('56327e');
  expect(car.paint.iridescence).toBeGreaterThan(.5);
  expect(rim.color.getHexString()).toBe('efb399');
  expect(tire.color.getHexString()).toBe('252525');
  expect(glass.color.getHexString()).toBe('253047');
  expect(trim.color.getHexString()).toBe('edf4f8');
  expect(rimMesh.parent).toBe(spin);
  expect(shell.parent).toBe(car.body);

  const shader = compile(car.paint);
  expect(shader.vertexShader).toContain('vLiveryPosition = position');
  expect(shader.fragmentShader).toContain('liveryMark(hood)');
  expect(shader.uniforms.liveryCenter.value.toArray()).toEqual([0, expect.closeTo(.8), expect.closeTo(.2)]);
  expect(shader.uniforms.liveryStripe.value).toBe(2);
  expect(shader.uniforms.liveryDecal.value).toBe(2);

  const version = car.paint.version;
  applyLivery(car, {...custom, stripe: 'single', decal: 'chevrons'});
  expect(car.paint.version).toBe(version);
  expect(shader.uniforms.liveryStripe.value).toBe(1);
  expect(shader.uniforms.liveryDecal.value).toBe(3);

  applyLivery(car, {...custom, finish: 'matte', stripe: 'none', decal: 'none'});
  expect(car.paint.roughness).toBeGreaterThan(.65);
  expect(car.paint.clearcoat).toBe(0);
  expect(car.paint.customProgramCacheKey()).toBe(factoryProgram);
  applyLivery(car, null);
  expect(car.paint.color.getHexString()).toBe('669480');
  expect(car.paint.iridescence).toBe(0);
  expect(car.paint.roughness).toBe(.26);
  expect(rim.color.getHexString()).toBe('b4bec6');
});

it('applies reversible hardware stages and masks the legacy shared wheel atlas', () => {
  const {car, rim, caliper, tire} = vehicle('BMW wheel');
  const factoryProgram = rim.customProgramCacheKey();
  applyLivery(car, null, 3);
  expect(car.paint.color.getHexString()).toBe('669480');
  expect(caliper.color.getHexString()).not.toBe('653645');
  expect(tire.color.getHexString()).toBe('252525');

  const shader = compile(rim);
  expect(shader.fragmentShader).toContain('liveryAlloy');
  expect(shader.uniforms.liveryWheelColor.value.getHexString()).toBe('d4ac78');
  applyLivery(car, custom, 3);
  expect(shader.uniforms.liveryWheelColor.value.getHexString()).toBe('efb399');
  applyLivery(car, null);
  expect(rim.customProgramCacheKey()).toBe(factoryProgram);
  expect(caliper.color.getHexString()).toBe('653645');
});
