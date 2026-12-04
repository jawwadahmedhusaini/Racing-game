import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {WeatherEffects} from '../src/game/weather';

const frame = {weather: 'rain', quality: 'high', mounted: false, reducedMotion: false, speed: 50} as const;

describe('race weather effects', () => {
  it('limits streak and windshield batches by quality and camera mode', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const effects = new WeatherEffects(scene, 'forest');
    const rain = scene.getObjectByName('rain-streaks') as THREE.Mesh;
    const drops = scene.getObjectByName('windshield-drops') as THREE.Mesh;

    expect(effects.update(0, camera, {...frame, weather: 'day'}).wetness).toBe(0);
    expect(rain.visible).toBe(false);
    effects.update(.1, camera, {...frame, quality: 'low', mounted: true});
    expect(rain.visible).toBe(true);
    expect(drops.visible).toBe(true);
    const low = rain.geometry.drawRange.count + drops.geometry.drawRange.count;
    effects.update(.2, camera, {...frame, mounted: true});
    expect(rain.geometry.drawRange.count + drops.geometry.drawRange.count).toBeGreaterThan(2 * low);
    effects.update(.3, camera, frame);
    expect(drops.visible).toBe(false);
    effects.update(.4, camera, {...frame, mounted: true, reducedMotion: true});
    expect(rain.visible).toBe(true);
    expect(drops.visible).toBe(false);
    effects.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('builds a wet film gradually, varies spray with speed and clears at race reset', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const effects = new WeatherEffects(scene, 'forest');
    const state = effects.update(0, camera, {...frame, speed: 0});
    expect(state.wetness).toBeGreaterThan(0);
    expect(state.wetness).toBeLessThan(.1);
    expect(state.spray).toBe(0);
    for (let step = 1; step <= 20; step++) effects.update(step * .1, camera, frame);
    expect(state.wetness).toBeGreaterThan(.95);
    expect(state.spray).toBeGreaterThan(.5);
    effects.update(2.1, camera, {...frame, active: false});
    expect(state.spray).toBe(0);
    expect(state.wetness).toBeGreaterThan(.95);
    effects.update(2.2, camera, {...frame, weather: 'dusk'});
    expect(state.wetness).toBeGreaterThan(0);
    expect(state.wetness).toBeLessThan(.95);
    effects.reset();
    expect(state).toEqual({wetness: 0, spray: 0, lightning: 0});
    expect(scene.children.every(object => !object.visible)).toBe(true);
  });

  it('eases in a distant Saltline strike and suppresses it with reduced motion', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const saltline = new WeatherEffects(scene, 'desert');
    const forest = new WeatherEffects(new THREE.Scene(), 'forest');
    const bolt = scene.getObjectByName('storm-lightning')!;
    let maximum = 0;
    for (let step = 0; step < 400; step++) {
      const time = step / 60;
      const {lightning} = saltline.update(time, camera, frame);
      maximum = Math.max(maximum, lightning);
      if (time < 6.4) expect(lightning).toBe(0);
      expect(forest.update(time, camera, frame).lightning).toBe(0);
    }
    expect(maximum).toBeGreaterThan(.5);
    expect(bolt.visible).toBe(true);
    expect(saltline.update(6.67, camera, {...frame, reducedMotion: true}).lightning).toBe(0);
    expect(bolt.visible).toBe(false);
    for (let step = 401; step < 1200; step++) {
      expect(saltline.update(step / 60, camera, {...frame, reducedMotion: true}).lightning).toBe(0);
    }
  });
});
