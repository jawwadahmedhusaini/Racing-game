import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {RaceCamera} from '../src/game/camera';
import {bonnetMount, bumperMount, cameraNames, cockpitMount} from '../src/game/camera-mounts';
import {CARS} from '../src/game/content';
import {Effects} from '../src/game/effects';
import {planOpponent} from '../src/game/opponents';
import {RaceSimulation} from '../src/game/simulation';
import {Track} from '../src/game/track';

describe('v7.0 Stage 6 camera, AI & rival VFX', () => {
  const track = new Track('coast');

  it('provides calibrated bonnet, cockpit, and bumper mounts for all 7 flagship supercars', () => {
    expect(cameraNames).toContain('Bumper');
    const flagships = [
      'veneno', 'porsche-992-gt3', 'ferrari-296-gt3', 'terzo-millennio',
      'ford-mustang-gt3', 'ferrari-laferrari', 'lamborghini-revuelto',
    ];
    for (const id of flagships) {
      const b = bonnetMount(id, {y: 1.1, z: 4.8});
      const c = cockpitMount(id);
      const bm = bumperMount(id, {y: 1.1, z: 4.8});
      expect(b[2]).toBeGreaterThan(1.2);
      expect(c[1]).toBeGreaterThan(0.8);
      expect(bm[2]).toBeGreaterThan(2.2);
      expect(bm[1]).toBeLessThan(0.65);
    }
  });

  it('supports Bumper cam, Look-Back reversal, outward drift swing, and apex head-look', () => {
    const director = new RaceCamera();
    const camera = new THREE.PerspectiveCamera(55, 16 / 9, .1, 3500);
    const sim = new RaceSimulation({track, car: CARS[0], mode: 'time', difficulty: 'pro', upgrade: 0});
    const d = sim.player;
    d.distance = 80;
    d.speed = 65;
    const s = track.sample(d.distance);
    const pos = s.position.clone();
    const bodyForward = s.tangent.clone().normalize();
    const bumper = pos.clone().addScaledVector(bodyForward, 2.5).add(new THREE.Vector3(0, .54, 0));

    // Bumper cam attaches near bumper socket with wider speed FOV
    director.update(camera, track, d, pos, 1 / 60, 0, 5, true, false, {bumper, bodyForward});
    expect(camera.position.distanceTo(bumper)).toBeLessThan(.25);
    expect(camera.fov).toBeGreaterThanOrEqual(64);

    // Look-Back flips camera direction rearward
    director.update(camera, track, d, pos, 1 / 60, .05, 0, true, false, {lookBack: true});
    const lookDir = camera.getWorldDirection(new THREE.Vector3());
    expect(lookDir.dot(bodyForward)).toBeLessThan(-.85);

    // Outward drift swing and cockpit apex head-look respond smoothly
    d.drift = .8;
    d.steer = .7;
    for (let i = 0; i < 40; i++) director.update(camera, track, d, pos, 1 / 60, .1 + i / 60, 0, true, false);
    expect(director.driftSwing).toBeGreaterThan(.5);
    expect(director.headLook).toBeGreaterThan(.08);
  });

  it('maintains side-by-side lane clearance when wheel-to-wheel with another car', () => {
    const sim = new RaceSimulation({track, car: CARS[0], mode: 'quick', difficulty: 'pro', upgrade: 0});
    const a = sim.drivers[1];
    const b = sim.drivers[0];
    a.distance = 120;
    b.distance = 120.5;
    a.speed = 55;
    b.speed = 55;
    a.lateral = 2.6;
    b.lateral = 0.0;
    const plan = planOpponent(a, sim.drivers, track, -2.5);
    expect(Math.abs(plan.lane - b.lateral)).toBeGreaterThanOrEqual(2.3);
  });

  it('emits shared-batch particles for drifting, wet, and scraping AI rivals', () => {
    const scene = new THREE.Scene();
    const effects = new Effects(scene, 'high');
    const sim = new RaceSimulation({track, car: CARS[0], mode: 'quick', difficulty: 'pro', upgrade: 0});
    const rival = sim.drivers[1];
    rival.speed = 52;
    rival.drift = .75;
    rival.scrape = .8;
    const before = effects.diagnostics().liveParticles;
    for (let i = 0; i < 12; i++) effects.emitRival(1 / 60, rival, new THREE.Vector3(0, 0, 0), 0, 'wet');
    expect(effects.diagnostics().liveParticles).toBeGreaterThan(before);
    effects.dispose();
  });
});
