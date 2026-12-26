import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {FIXTURE_LIMIT, FollowShadow, MEDIUM_FIXTURE_LIMIT, RoadLighting} from '../src/game/road-lighting';

describe('race road lighting', () => {
  it('clears the braking pool when the car is removed and fades as it leaves the road', () => {
    const lighting = new RoadLighting(true);
    const position = new THREE.Vector3(3, 8, 5);
    const forward = new THREE.Vector3(0, 0, 1);
    const vehicle = {
      brake: 1,
      dimensions: new THREE.Vector3(2, 1.3, 4.4),
      roadPosition: position.clone(),
    };

    lighting.updateVehicle(0, position, forward, vehicle);
    lighting.updateVehicle(.1, position, forward, vehicle);
    expect(lighting.uniforms.roadLightStrengths.value.x).toBeGreaterThan(.7);
    lighting.updateVehicle(.2, position.clone().add(new THREE.Vector3(0, 6, 0)), forward, vehicle);
    expect(lighting.uniforms.roadLightStrengths.value.toArray().slice(0, 2)).toEqual([0, 0]);
    lighting.updateVehicle(.3, position, forward, {...vehicle, active: false});
    expect(lighting.uniforms.roadLightStrengths.value.toArray().slice(0, 2)).toEqual([0, 0]);
  });

  it('compiles local reflections for wet asphalt on medium, high, and ultra only', () => {
    const wet = new RoadLighting(true);
    const dry = new RoadLighting(false);
    const wetMaterial = new THREE.MeshPhysicalMaterial();
    const dryMaterial = new THREE.MeshPhysicalMaterial();
    for (const quality of ['low', 'medium', 'high', 'ultra'] as const) {
      wet.setQuality(wetMaterial, quality);
      dry.setQuality(dryMaterial, quality);
      expect(wetMaterial.defines?.APEX_ROAD_REFLECTIONS === 1).toBe(quality !== 'low');
      expect(dryMaterial.defines?.APEX_ROAD_REFLECTIONS).toBeUndefined();
    }
  });

  it('adds rain and tire spray to the live road shader without replacing its material', () => {
    const lighting = new RoadLighting(false);
    const material = new THREE.MeshPhysicalMaterial();
    lighting.attach(material);
    const physical = THREE.ShaderLib.physical;
    const shader = {...physical, uniforms: THREE.UniformsUtils.clone(physical.uniforms)} as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);

    lighting.setWeather(.65, .24);
    lighting.setQuality(material, 'high');
    expect(shader.uniforms.roadWeather.value.toArray()).toEqual([.65, .24]);
    expect(shader.fragmentShader).toContain('roughnessFactor *= 1.0 - roadSprayFilm');
    expect(material.defines?.APEX_ROAD_REFLECTIONS).toBe(1);
    lighting.setQuality(material, 'low');
    expect(material.defines?.APEX_ROAD_REFLECTIONS).toBeUndefined();
    lighting.setWeather(0);
    lighting.setQuality(material, 'high');
    expect(shader.uniforms.roadWeather.value.toArray()).toEqual([0, 0]);
    expect(material.defines?.APEX_ROAD_REFLECTIONS).toBeUndefined();
  });

  it('fades nearby fixture slots to zero across the circuit seam', () => {
    const wet = new RoadLighting(true, [
      {distance: 195, position: new THREE.Vector3(2, 8, 3), color: new THREE.Color('#ffc089')},
    ], 200);
    wet.setQuality(new THREE.MeshPhysicalMaterial(), 'high');
    const [slot] = wet.uniforms.roadFixturePositions.value;

    wet.updateFixtures(0);
    expect(slot.toArray()).toEqual([2, 8, 3, 1]);
    wet.updateFixtures(60);
    expect(slot.w).toBeGreaterThan(0);
    expect(slot.w).toBeLessThan(1);
    wet.updateFixtures(95);
    expect(slot.w).toBe(0);
  });

  it('keeps the nearest fixtures bounded by quality tier (6 on medium, 10 on high)', () => {
    const distances = [40, 50, 60, 70, 80, 90, 100, 105, 115, 125, 135, 145];
    const lighting = new RoadLighting(true, distances.map(distance => ({
      distance, position: new THREE.Vector3(distance, 8, 0), color: new THREE.Color('#ffc089'),
    })), 240);
    const mat = new THREE.MeshPhysicalMaterial();

    lighting.setQuality(mat, 'medium');
    lighting.updateFixtures(100);
    const medActive = lighting.uniforms.roadFixturePositions.value.filter(slot => slot.w > 0);
    expect(medActive.length).toBe(MEDIUM_FIXTURE_LIMIT);
    expect(medActive[0].x).toBe(100);
    expect(medActive[0].w).toBe(1);

    lighting.setQuality(mat, 'high');
    lighting.updateFixtures(100);
    const highActive = lighting.uniforms.roadFixturePositions.value.filter(slot => slot.w > 0);
    expect(highActive.length).toBe(FIXTURE_LIMIT);
    expect(highActive[0].x).toBe(100);
    expect(highActive[0].w).toBe(1);
  });

  it('feeds changing player and rival light values to the asphalt shader', () => {
    const lighting = new RoadLighting(true);
    const material = new THREE.MeshPhysicalMaterial();
    lighting.attach(material);
    const physical = THREE.ShaderLib.physical;
    const shader = {...physical, uniforms: THREE.UniformsUtils.clone(physical.uniforms)} as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);

    const position = new THREE.Vector3(3, 8, 5);
    lighting.updateVehicle(0, position, new THREE.Vector3(0, 0, 1), {
      brake: 1, dimensions: new THREE.Vector3(2, 1.3, 4.4), roadPosition: position.clone(),
    });
    lighting.updateRivals([{
      position: new THREE.Vector3(6, 8, 12),
      forward: new THREE.Vector3(0, 0, 1),
      brake: 1,
      dimensions: new THREE.Vector3(2, 1.2, 4.5),
      roadPosition: new THREE.Vector3(6, 8, 12),
    }]);

    expect(shader.uniforms.roadLightOrigin.value.toArray()).toEqual([3, 8, 5]);
    expect(shader.uniforms.roadLightStrengths.value.x).toBeGreaterThan(0);
    expect(shader.uniforms.roadRivalOrigins.value[0].toArray()).toEqual([6, 8, 12]);
    expect(shader.uniforms.roadRivalStrengths.value[0].w).toBe(1);
    expect(shader.uniforms.roadRivalStrengths.value[1].w).toBe(0);

    lighting.updateRivals([]);
    expect(shader.uniforms.roadRivalStrengths.value[0].w).toBe(0);
  });

  it('keeps the shadow projection still within one texel and moves in whole texels', () => {
    const sun = new THREE.DirectionalLight();
    sun.shadow.mapSize.set(64, 64);
    const shadow = new FollowShadow(sun, new THREE.Vector3(0, 1, 1).normalize());
    const reference = new THREE.Vector3(0, 1, 0);
    const project = (a: number) => {
      shadow.update(new THREE.Vector3(a, 0, 0));
      sun.updateMatrixWorld();
      sun.target.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      return reference.clone().applyMatrix4(sun.shadow.matrix).x;
    };
    const texel = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x;

    expect(project(texel * .35)).toBeCloseTo(project(0), 8);
    expect(Math.abs(project(texel) - project(0))).toBeCloseTo(1 / 64, 8);
  });
});
