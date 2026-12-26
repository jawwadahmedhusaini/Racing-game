import * as THREE from 'three';
import {footprint} from './contact';
import type {Quality} from './content';
import type {Driver} from './simulation';

const tiers = {
  low: {ribbon: 10, streaks: 10}, medium: {ribbon: 16, streaks: 17},
  high: {ribbon: 24, streaks: 24}, ultra: {ribbon: 32, streaks: 32},
} satisfies Record<Quality, {ribbon: number; streaks: number}>;
const ribbonSlots = tiers.ultra.ribbon + 1;
const ribbonLife = .52;
const shockwaveLife = .57;
const additive = {transparent: true, depthWrite: false, blending: THREE.AdditiveBlending};

const ribbonVertex = /* glsl */`
  attribute float opacity;
  attribute float mode;
  varying float vAcross;
  varying float vOpacity;
  varying float vMode;
  void main() {
    vAcross = uv.x;
    vOpacity = opacity;
    vMode = mode;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ribbonFragment = /* glsl */`
  varying float vAcross;
  varying float vOpacity;
  varying float vMode;
  void main() {
    float across = abs(vAcross);
    float core = 1.0 - smoothstep(0.0, 0.28, across);
    float glow = (1.0 - smoothstep(0.0, 1.0, across)) * 0.72;
    float pulse = 0.86 + 0.14 * sin(vOpacity * 24.0 + across * 6.0);
    vec3 tint = vMode > 1.5 ? vec3(2.3, 0.86, 0.14) : mix(vec3(0.08, 0.92, 2.2), vec3(1.12, 0.20, 2.35), vMode);
    gl_FragColor = vec4(mix(tint, vec3(2.8, 3.1, 3.4), core) * pulse, (core * 0.62 + glow) * vOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const shockwaveFragment = /* glsl */`
  uniform float progress;
  varying vec2 vUv;
  void main() {
    float radius = length(vUv - 0.5) * 2.0;
    float edge = abs(radius - 0.83);
    float primary = 1.0 - smoothstep(0.0, 0.036, edge);
    float glow = (1.0 - smoothstep(0.016, 0.16, edge)) * 0.36;
    float echo = (1.0 - smoothstep(0.0, 0.026, abs(radius - 0.66))) * progress * 0.52;
    float fade = 1.0 - progress;
    gl_FragColor = vec4(mix(vec3(0.32, 0.22, 1.9), vec3(1.75, 0.85, 2.8), primary), (primary + glow + echo) * fade * fade * 0.80);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const streakVertex = /* glsl */`
  attribute float seed;
  uniform float elapsed;
  uniform float strength;
  varying vec2 vQuad;
  varying float vFade;
  void main() {
    float angle = seed * 2.399963;
    vec2 direction = vec2(cos(angle), sin(angle));
    float lane = fract(seed * 0.618034);
    float travel = fract(elapsed * (0.55 + strength + lane * 0.22) + lane);
    float radius = 0.49 + travel * 0.92;
    vec2 tangent = vec2(-direction.y, direction.x);
    float streakLength = (0.035 + lane * 0.042) * (0.4 + travel) * (0.45 + strength);
    vec2 corner = direction * position.x * streakLength + tangent * position.y * (0.0012 + lane * 0.0014);
    vec2 screen = direction * radius + corner;
    gl_Position = vec4(screen.x, screen.y - 0.08, -0.8, 1.0);
    vQuad = position.xy * 2.0;
    vFade = sin(travel * 3.141593) * strength * (0.11 + lane * 0.22);
  }
`;

const streakFragment = /* glsl */`
  uniform float shock;
  varying vec2 vQuad;
  varying float vFade;
  void main() {
    float taper = 1.0 - smoothstep(0.0, 1.0, abs(vQuad.x));
    float core = 1.0 - smoothstep(0.0, 1.0, abs(vQuad.y));
    gl_FragColor = vec4(mix(vec3(0.31, 0.54, 0.76), vec3(0.81, 0.48, 1.0), shock), taper * core * vFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface RibbonSample {
  center: THREE.Vector3;
  right: THREE.Vector3;
  time: number;
  mode: number;
}

/** Reuses one mesh and a fixed history of exhaust positions for both ribbons. */
class ExhaustRibbons {
  private readonly history: RibbonSample[] = Array.from({length: ribbonSlots}, () => ({
    center: new THREE.Vector3(), right: new THREE.Vector3(), time: 0, mode: 0,
  }));
  private readonly geometry = new THREE.BufferGeometry();
  private readonly positions = new THREE.BufferAttribute(new Float32Array(ribbonSlots * 12), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly opacity = new THREE.BufferAttribute(new Float32Array(ribbonSlots * 4), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly modes = new THREE.BufferAttribute(new Float32Array(ribbonSlots * 4), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly material = new THREE.ShaderMaterial({...additive, vertexShader: ribbonVertex, fragmentShader: ribbonFragment, side: THREE.DoubleSide, forceSinglePass: true});
  private readonly mesh = new THREE.Mesh(this.geometry, this.material);
  private readonly anchor = new THREE.Vector3();
  private readonly lastPlaced = new THREE.Vector3();
  private readonly tip = new THREE.Vector3();
  private readonly vertex = new THREE.Vector3();
  private first = 0;
  private count = 0;
  private elapsed = 0;
  private active = false;
  private exhaustWidth = .69;

  constructor(scene: THREE.Scene, private limit: number) {
    const indices: number[] = [];
    const uv: number[] = [];
    for (let i = 0; i < ribbonSlots; i++) {
      uv.push(-1, 0, 1, 0, -1, 0, 1, 0);
      if (i === ribbonSlots - 1) continue;
      const vertex = i * 4;
      indices.push(vertex, vertex + 1, vertex + 4, vertex + 4, vertex + 1, vertex + 5);
      indices.push(vertex + 2, vertex + 3, vertex + 6, vertex + 6, vertex + 3, vertex + 7);
    }
    this.geometry.setIndex(indices);
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geometry.setAttribute('opacity', this.opacity);
    this.geometry.setAttribute('mode', this.modes);
    this.mesh.name = 'nitro-ribbons';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  get segments() {
    return Math.max(0, this.count - 1) * 2;
  }

  settle(dt:number){
    this.elapsed+=dt;
    this.active=false;
    this.prune();
    this.sync();
  }

  setLimit(limit: number) {
    this.limit = limit;
    this.prune();
    this.sync();
  }

  update(dt: number, driver: Driver, position: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, forward: THREE.Vector3) {
    this.elapsed += dt;
    if (driver.boost > 0) {
      const exhaust = driver.spec.exhaust;
      this.exhaustWidth = exhaust?.[0] ?? .69;
      this.anchor.copy(position).addScaledVector(up, exhaust?.[1] ?? .29)
        .addScaledVector(forward, (exhaust?.[2] ?? -footprint(driver).length) - .15);
      const last = this.sample(this.count - 1);
      const distance = this.count ? last.center.distanceToSquared(this.anchor) : Infinity;
      if (!this.active || distance > (Math.abs(driver.speed) * dt + 8) ** 2 || this.count === 0) {
        this.first = this.count = 0;
        this.tip.copy(this.anchor).addScaledVector(forward, -.62);
        this.add(this.tip, right, driver.boost);
        this.add(this.anchor, right, driver.boost);
      } else if (this.lastPlaced.distanceToSquared(this.anchor) > .32 ** 2) {
        this.add(this.anchor, right, driver.boost);
      } else {
        last.center.copy(this.anchor);
        last.right.copy(right);
        last.time = this.elapsed;
        last.mode = driver.boost;
      }
    }
    this.active = driver.boost > 0;
    this.prune();
    this.sync();
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private sample(index: number) {
    return this.history[(this.first + index + ribbonSlots) % ribbonSlots];
  }

  private dropOldest() {
    this.first = (this.first + 1) % ribbonSlots;
    this.count--;
  }

  private add(center: THREE.Vector3, right: THREE.Vector3, mode: number) {
    if (this.count === this.limit + 1) this.dropOldest();
    const sample = this.sample(this.count++);
    sample.center.copy(center);
    sample.right.copy(right);
    sample.time = this.elapsed;
    sample.mode = mode;
    this.lastPlaced.copy(center);
  }

  private prune() {
    while (this.count > this.limit + 1 || this.count > 0 && this.elapsed - this.sample(0).time >= ribbonLife) this.dropOldest();
  }

  private sync() {
    this.mesh.visible = this.segments > 0;
    this.geometry.setDrawRange(0, this.segments * 6);
    if (!this.mesh.visible) return;
    for (let i = 0; i < this.count; i++) {
      const sample = this.sample(i);
      const age = Math.max(0, 1 - (this.elapsed - sample.time) / ribbonLife);
      const fade = age * (.04 + .68 * i / (this.count - 1));
      const width = (.16 + sample.mode * .055) * (.55 + (1 - age) * .8);
      for (let vertex = 0; vertex < 4; vertex++) {
        const side = vertex < 2 ? -1 : 1;
        const edge = vertex % 2 === 0 ? -1 : 1;
        const slot = i * 4 + vertex;
        this.vertex.copy(sample.center).addScaledVector(sample.right, side * this.exhaustWidth + edge * width);
        this.vertex.toArray(this.positions.array, slot * 3);
        this.opacity.array[slot] = fade;
        this.modes.array[slot] = sample.mode === 2 ? 1 : sample.mode === 3 ? 2 : 0;
      }
    }
    this.positions.needsUpdate = this.opacity.needsUpdate = this.modes.needsUpdate = true;
  }
}

export class BoostEffects {
  private readonly ribbons: ExhaustRibbons;
  private readonly streakGeometry = new THREE.InstancedBufferGeometry();
  private readonly streakMaterial = new THREE.ShaderMaterial({
    ...additive, depthTest: false, vertexShader: streakVertex, fragmentShader: streakFragment,
    uniforms: {elapsed: {value: 0}, strength: {value: 0}, shock: {value: 0}},
  });
  private readonly streaks = new THREE.Mesh(this.streakGeometry, this.streakMaterial);
  private readonly ringGeometry = new THREE.PlaneGeometry(2, 2);
  private readonly ringMaterial = new THREE.ShaderMaterial({
    ...additive, side: THREE.DoubleSide, forceSinglePass: true, fragmentShader: shockwaveFragment,
    uniforms: {progress: {value: 0}},
    vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  });
  private readonly ring = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
  private readonly ringVelocity = new THREE.Vector3();
  private readonly localZ = new THREE.Vector3(0, 0, 1);
  private shockwaveAge = shockwaveLife;
  private previousBoost = 0;
  private streakLimit: number;

  constructor(scene: THREE.Scene, quality: Quality) {
    this.ribbons = new ExhaustRibbons(scene, tiers[quality].ribbon);
    this.streakLimit = tiers[quality].streaks;
    this.streakGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
      -.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0,
    ], 3));
    this.streakGeometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.streakGeometry.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({length: tiers.ultra.streaks}, (_, i) => i + 1), 1));
    this.streakGeometry.instanceCount = 0;
    this.streaks.name = 'speed-streaks';
    this.streaks.renderOrder = 10;
    this.streaks.frustumCulled = false;
    this.streaks.visible = false;
    this.ring.name = 'nitro-shockwave';
    this.ring.renderOrder = 4;
    this.ring.frustumCulled = false;
    this.ring.visible = false;
    scene.add(this.streaks, this.ring);
  }

  setQuality(quality: Quality) {
    this.ribbons.setLimit(tiers[quality].ribbon);
    this.streakLimit = tiers[quality].streaks;
    this.setStreakCount(this.streakMaterial.uniforms.strength.value);
  }

  suppressMotion() {
    this.shockwaveAge = shockwaveLife;
    this.ring.visible = false;
    this.streakMaterial.uniforms.strength.value = 0;
    this.setStreakCount(0);
  }

  settle(dt:number){
    this.ribbons.settle(dt);
    this.suppressMotion();
  }

  update(dt: number, driver: Driver, position: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, forward: THREE.Vector3, reducedMotion: boolean, showStreaks: boolean) {
    this.ribbons.update(dt, driver, position, right, up, forward);
    if (reducedMotion) {
      this.suppressMotion();
    } else {
      this.updateRing(dt, driver, position, up, forward);
      const speedStrength = THREE.MathUtils.smoothstep(Math.abs(driver.speed), 50, 92);
      const boostStrength = driver.boost === 2 ? .62 : driver.boost === 3 ? .44 : driver.boost > 0 ? .25 : 0;
      const strength = showStreaks ? Math.min(1, speedStrength * .72 + boostStrength) : 0;
      this.streakMaterial.uniforms.elapsed.value += dt;
      this.streakMaterial.uniforms.strength.value = strength;
      this.streakMaterial.uniforms.shock.value = driver.boost === 2 ? 1 : 0;
      this.setStreakCount(strength);
    }
    this.previousBoost = driver.boost;
  }

  diagnostics() {
    return {ribbonSegments: this.ribbons.segments, shockwave: this.ring.visible, speedStreaks: this.streakGeometry.instanceCount};
  }

  dispose() {
    this.ribbons.dispose();
    this.streaks.removeFromParent();
    this.streakGeometry.dispose();
    this.streakMaterial.dispose();
    this.ring.removeFromParent();
    this.ringGeometry.dispose();
    this.ringMaterial.dispose();
  }

  private setStreakCount(strength: number) {
    const count = Math.round(this.streakLimit * strength);
    this.streakGeometry.instanceCount = count;
    this.streaks.visible = count > 0;
  }

  private updateRing(dt: number, driver: Driver, position: THREE.Vector3, up: THREE.Vector3, forward: THREE.Vector3) {
    if (driver.boost === 2 && this.previousBoost !== 2) {
      this.shockwaveAge = 0;
      this.ring.position.copy(position).addScaledVector(up, .19);
      this.ring.quaternion.setFromUnitVectors(this.localZ, up);
      this.ringVelocity.copy(forward).multiplyScalar(driver.speed * .68);
    } else if (this.shockwaveAge < shockwaveLife) {
      this.shockwaveAge += dt;
      this.ring.position.addScaledVector(this.ringVelocity, dt);
    }
    this.ring.visible = this.shockwaveAge < shockwaveLife;
    if (!this.ring.visible) return;
    const progress = this.shockwaveAge / shockwaveLife;
    this.ringMaterial.uniforms.progress.value = progress;
    this.ring.scale.setScalar(2.8 + 19 * (1 - (1 - progress) ** 2));
  }
}
