import * as THREE from 'three';
import {footprint} from './contact';
import type {Quality} from './content';
import {BoostEffects} from './effects-boost';
import {ParticleBatch, type ParticleKind} from './effects-particles';
import type {Driver} from './simulation';

export type EffectSurface = 'dry' | 'dust' | 'wet';

interface EffectSettings {
  surface?: EffectSurface;
  reducedMotion?: boolean;
  showSpeedStreaks?: boolean;
}

const emissionScale: Record<Quality, number> = {low: .38, medium: .64, high: 1, ultra: 1.23};
const tireKinds: Record<EffectSurface, ParticleKind> = {dry: 'smoke', dust: 'dust', wet: 'spray'};
const sides = [-1, 1] as const;
const skidCapacity = 400;
const skidRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

export class Effects {
  readonly particles: ParticleBatch;
  readonly skids: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  skidCursor = 0;

  private readonly boost: BoostEffects;
  private readonly right = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();
  private readonly roadRotation = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly origin = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly lastSkid = new THREE.Vector3();
  private readonly stamp = new THREE.Object3D();
  private hasSkid = false;
  private tireCarry = 0;
  private sparkCarry = 0;
  private reducedMotion = false;

  constructor(scene: THREE.Scene, private quality: Quality = 'high') {
    this.particles = new ParticleBatch(scene, quality);
    this.boost = new BoostEffects(scene, quality);
    this.skids = new THREE.InstancedMesh(new THREE.PlaneGeometry(.24, .85), new THREE.MeshBasicMaterial({
      color: '#10151b', transparent: true, opacity: .36, depthWrite: false,
    }), skidCapacity);
    this.skids.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skids.count = 0;
    this.skids.frustumCulled = false;
    scene.add(this.skids);
  }

  setQuality(quality: Quality) {
    if (quality === this.quality) return;
    this.quality = quality;
    this.particles.setQuality(quality);
    this.boost.setQuality(quality);
  }

  setReducedMotion(reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
    if (reducedMotion) this.boost.suppressMotion();
  }

  settle(dt:number){
    this.particles.advance(dt);
    this.particles.syncDraw();
    this.boost.settle(dt);
  }

  update(dt: number, driver: Driver, position: THREE.Vector3, yaw: number, pitch = 0, roadNormal?: THREE.Vector3, settings: EffectSettings = {}) {
    const {surface = 'dry', showSpeedStreaks = true} = settings;
    this.particles.advance(dt);
    this.orient(yaw, pitch, roadNormal);
    const onRoad = driver.airborne < .1 && driver.rampLift < .1;
    const speed = driver.speed;
    const skidding = onRoad && speed > 15 && (Math.abs(driver.drift) > .18 || driver.brakeInput > .65 && Math.abs(driver.sideSpeed) > 3.5);
    this.updateSkids(position, skidding);
    this.emitTires(dt, driver, position, surface, onRoad, skidding);
    this.emitScrape(dt, driver, position, onRoad);
    this.particles.syncDraw();
    this.boost.update(dt, driver, position, this.right, this.normal, this.forward, settings.reducedMotion ?? this.reducedMotion, showSpeedStreaks);
  }

  /** Emit shared-batch tire smoke, wet rooster-tail spray, and scrape sparks for nearby AI rivals. */
  emitRival(dt: number, driver: Driver, position: THREE.Vector3, yaw: number, surface: EffectSurface) {
    if (this.quality === 'low' || driver.airborne >= .1 || driver.rampLift >= .1) return;
    const speed = Math.abs(driver.speed);
    if (speed <= 16) return;
    this.orient(yaw, 0);
    const scale = emissionScale[this.quality] * .45;
    const step = Math.min(.05, dt);
    const drifting = Math.abs(driver.drift) > .22 || Math.abs(driver.sideSpeed) > 4.2;
    if (surface === 'wet' || drifting) {
      const kind = surface === 'wet' ? 'spray' : surface === 'dust' ? 'dust' : 'smoke';
      const chance = step * (surface === 'wet' ? 85 * Math.min(1, speed / 75) : 95 * Math.min(1, Math.abs(driver.drift) + .35)) * scale;
      const pairs = Math.floor(chance) + (Math.random() < (chance % 1) ? 1 : 0);
      for (let i = 0; i < Math.min(3, pairs); i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.origin.copy(position)
          .addScaledVector(this.right, side * .92)
          .addScaledVector(this.forward, -1.4)
          .addScaledVector(this.normal, .14);
        const back = (kind === 'spray' ? 4.5 : 1.5) + Math.random() * (kind === 'spray' ? 6.5 : 2.5);
        this.velocity.copy(this.forward).multiplyScalar(-Math.sign(driver.speed) * back)
          .addScaledVector(this.right, side * Math.random() * 1.8)
          .addScaledVector(this.normal, .45 + Math.random() * (kind === 'spray' ? 2.1 : .9));
        this.particles.emit(kind, this.origin, this.velocity, kind === 'spray' ? .26 + Math.random() * .32 : .55 + Math.random() * .55, kind === 'spray' ? .08 + Math.random() * .08 : .26 + Math.random() * .32);
      }
    }
    if (driver.scrape > .28) {
      const sparkCount = Math.min(4, Math.ceil(step * 120 * driver.scrape * scale));
      const contactSide = driver.scrapeSide || Math.sign(driver.lateral || 1);
      const side = -Math.sign(contactSide);
      const edge = side * footprint(driver).width;
      for (let i = 0; i < sparkCount; i++) {
        this.origin.copy(position).addScaledVector(this.right, edge)
          .addScaledVector(this.forward, (Math.random() - .5) * 2.2)
          .addScaledVector(this.normal, .24 + Math.random() * .16);
        this.velocity.copy(this.forward).multiplyScalar(-Math.sign(driver.speed) * (6 + Math.random() * 10))
          .addScaledVector(this.right, -side * Math.random() * 2.6)
          .addScaledVector(this.normal, 1.1 + Math.random() * 2.6);
        this.particles.emit('spark', this.origin, this.velocity, .14 + Math.random() * .2, .06 + Math.random() * .07);
      }
    }
    this.particles.syncDraw();
  }

  diagnostics() {
    return {...this.particles.diagnostics(), ...this.boost.diagnostics()};
  }

  dispose() {
    this.particles.dispose();
    this.boost.dispose();
    this.skids.removeFromParent();
    this.skids.geometry.dispose();
    this.skids.material.dispose();
    this.skids.dispose();
  }

  private orient(yaw: number, pitch: number, roadNormal?: THREE.Vector3) {
    if (roadNormal) {
      this.normal.copy(roadNormal);
      this.forward.set(Math.sin(yaw), 0, Math.cos(yaw)).projectOnPlane(this.normal).normalize();
      this.right.crossVectors(this.normal, this.forward).normalize();
      this.roadRotation.setFromRotationMatrix(this.basis.makeBasis(this.right, this.normal, this.forward));
      return;
    }
    this.roadRotation.setFromEuler(this.euler.set(pitch, yaw, 0));
    this.right.set(1, 0, 0).applyQuaternion(this.roadRotation);
    this.normal.set(0, 1, 0).applyQuaternion(this.roadRotation);
    this.forward.set(0, 0, 1).applyQuaternion(this.roadRotation);
  }

  private updateSkids(position: THREE.Vector3, skidding: boolean) {
    if (!skidding) {
      this.hasSkid = false;
      return;
    }
    if (this.hasSkid && position.distanceToSquared(this.lastSkid) <= .65 ** 2) return;
    this.stamp.quaternion.copy(this.roadRotation).multiply(skidRotation);
    for (const side of sides) {
      this.stamp.position.set(side * .95, .06, -1.4).applyQuaternion(this.roadRotation).add(position);
      this.stamp.updateMatrix();
      this.skids.setMatrixAt(this.skidCursor++ % skidCapacity, this.stamp.matrix);
    }
    this.skids.count = Math.min(this.skidCursor, skidCapacity);
    this.skids.instanceMatrix.needsUpdate = true;
    this.hasSkid = true;
    this.lastSkid.copy(position);
  }

  private emitTires(dt: number, driver: Driver, position: THREE.Vector3, surface: EffectSurface, onRoad: boolean, skidding: boolean) {
    const speed = Math.abs(driver.speed);
    if (!onRoad || speed <= 12 || surface === 'dry' && !skidding) {
      this.tireCarry = 0;
      return;
    }
    const speedFactor = Math.min(1, speed / 75);
    const slip = Math.min(1, Math.abs(driver.drift) + Math.abs(driver.sideSpeed) / 24 + (driver.wheelSpin ?? 0) * .55);
    const roadRate = surface === 'wet' ? 210 : surface === 'dust' ? 145 : 0;
    this.tireCarry += Math.min(.1, dt) * (roadRate * speedFactor + slip * 280) * emissionScale[this.quality];
    const pairs = Math.floor(this.tireCarry / 2);
    this.tireCarry -= pairs * 2;
    const kind = tireKinds[surface];
    for (const side of sides) {
      for (let index = 0; index < pairs; index++) {
        this.origin.copy(position)
          .addScaledVector(this.right, side * (.9 + Math.random() * .1))
          .addScaledVector(this.forward, -1.25 - Math.random() * .45)
          .addScaledVector(this.normal, .11 + Math.random() * .16);
        const backSpeed = (kind === 'spray' ? 4 : 1) + speedFactor * (2 + Math.random() * (kind === 'spray' ? 9 : 3));
        this.velocity.copy(this.forward).multiplyScalar(-Math.sign(driver.speed) * backSpeed)
          .addScaledVector(this.right, side * Math.random() * (kind === 'spray' ? 3.5 : 1.8) + driver.sideSpeed * .08)
          .addScaledVector(this.normal, .4 + Math.random() * (kind === 'spray' ? 2.4 : 1.0));
        const variation = Math.random();
        const life = kind === 'spray' ? .24 + variation * .42 : .54 + variation * (kind === 'dust' ? 1.32 : .79);
        const size = kind === 'spray' ? .06 + Math.random() * .09 : .25 + Math.random() * .38;
        this.particles.emit(kind, this.origin, this.velocity, life, size);
      }
    }
  }

  private emitScrape(dt: number, driver: Driver, position: THREE.Vector3, onRoad: boolean) {
    if (!onRoad || Math.abs(driver.speed) <= 12 || driver.scrape <= .2) {
      this.sparkCarry = 0;
      return;
    }
    this.sparkCarry += Math.min(.1, dt) * 275 * driver.scrape * emissionScale[this.quality];
    const count = Math.floor(this.sparkCarry);
    this.sparkCarry -= count;
    const contactSide = driver.scrapeSide || Math.sign(driver.lateral || 1);
    const side = -Math.sign(contactSide);
    const edge = side * footprint(driver).width;
    for (let index = 0; index < count; index++) {
      this.origin.copy(position).addScaledVector(this.right, edge)
        .addScaledVector(this.forward, (Math.random() - .5) * 2.4)
        .addScaledVector(this.normal, .22 + Math.random() * .16);
      this.velocity.copy(this.forward).multiplyScalar(-Math.sign(driver.speed) * (7 + Math.random() * 12))
        .addScaledVector(this.right, -side * Math.random() * 3)
        .addScaledVector(this.normal, 1 + Math.random() * 3);
      this.particles.emit('spark', this.origin, this.velocity, .13 + Math.random() * .24, .06 + Math.random() * .08);
    }
  }
}
