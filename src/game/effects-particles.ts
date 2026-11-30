import * as THREE from 'three';
import type {Quality} from './content';

const capacities: Record<Quality, number> = {low: 224, medium: 640, high: 2048, ultra: 2560};
const kinds = ['smoke', 'dust', 'spray', 'spark'] as const;
export type ParticleKind = typeof kinds[number];
const kindIndex: Record<ParticleKind, number> = {smoke: 0, dust: 1, spray: 2, spark: 3};
const stride = 10;
const timingOffset = 6;
const kindOffset = 9;

const vertexShader = /* glsl */`
  attribute vec3 particleOrigin;
  attribute vec3 particleVelocity;
  attribute vec4 particleDetails;
  uniform float elapsed;
  varying vec2 vQuad;
  varying float vProgress;
  varying float vKind;
  varying float vSeed;

  void main() {
    float age = max(0.0, elapsed - particleDetails.x);
    float progress = clamp(age / particleDetails.y, 0.0, 1.0);
    float kind = particleDetails.w;
    vec3 center = particleOrigin + particleVelocity * age;
    vec2 corner = position.xy * particleDetails.z;
    vec4 viewCenter;

    if (kind >= 2.0) {
      float gravity = kind > 2.5 ? 13.0 : 5.4;
      center.y -= gravity * age * age * 0.5;
      vec3 velocity = particleVelocity - vec3(0.0, gravity * age, 0.0);
      vec2 direction = (viewMatrix * vec4(velocity, 0.0)).xy;
      direction = normalize(direction + vec2(0.0001, 0.0));
      viewCenter = viewMatrix * vec4(center, 1.0);
      corner.y *= (kind > 2.5 ? 5.2 : 2.7) * (1.0 - progress * 0.45);
      corner = vec2(direction.y, -direction.x) * corner.x + direction * corner.y;
    } else {
      viewCenter = viewMatrix * vec4(center, 1.0);
      corner *= 1.0 + progress * (kind > 0.5 ? 1.8 : 2.7);
    }

    viewCenter.xy += corner;
    gl_Position = projectionMatrix * viewCenter;
    vQuad = position.xy * 2.0;
    vProgress = progress;
    vKind = kind;
    vSeed = particleOrigin.x * 1.73 + particleOrigin.z * 1.07 + particleDetails.y * 9.7;
  }
`;

const fragmentShader = /* glsl */`
  varying vec2 vQuad;
  varying float vProgress;
  varying float vKind;
  varying float vSeed;

  void main() {
    float radius = length(vQuad);
    float fade = 1.0 - vProgress;
    vec3 tint;
    float alpha;

    if (vKind > 2.5) {
      float core = 1.0 - smoothstep(0.12, 0.55, radius);
      tint = mix(vec3(1.6, 0.27, 0.025), vec3(4.5, 2.6, 0.95), core);
      alpha = (1.0 - smoothstep(0.12, 1.0, radius)) * fade;
    } else if (vKind > 1.5) {
      tint = vec3(0.54, 0.73, 0.89);
      alpha = (1.0 - smoothstep(0.05, 0.9, radius)) * fade * 0.48;
    } else {
      float billow = 0.10 * sin(vQuad.x * 6.3 + vSeed) * cos(vQuad.y * 7.1 - vSeed);
      float edge = 1.0 - smoothstep(0.08, 0.95, radius + billow);
      tint = vKind > 0.5 ? vec3(0.48, 0.33, 0.19) : vec3(0.45, 0.51, 0.59);
      alpha = edge * edge * fade * (vKind > 0.5 ? 0.34 : 0.40);
    }

    gl_FragColor = vec4(tint, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** One draw call for live quads. Only spawns and compaction touch instance data on the CPU. */
export class ParticleBatch {
  private readonly data = new Float32Array(capacities.ultra * stride);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, stride).setUsage(THREE.DynamicDrawUsage);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material = new THREE.ShaderMaterial({
    uniforms: {elapsed: {value: 0}}, vertexShader, fragmentShader,
    transparent: true, depthWrite: false,
  });
  private readonly mesh = new THREE.Mesh(this.geometry, this.material);
  private readonly counts: Record<ParticleKind, number> = {smoke: 0, dust: 0, spray: 0, spark: 0};
  private elapsed = 0;
  private live = 0;
  private peak = 0;
  private capacity: number;
  private dirtyFirst = Infinity;
  private dirtyLast = -1;

  constructor(scene: THREE.Scene, quality: Quality) {
    this.capacity = capacities[quality];
    this.buffer.onUpload(() => this.buffer.clearUpdateRanges());
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    ], 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.setAttribute('particleOrigin', new THREE.InterleavedBufferAttribute(this.buffer, 3, 0));
    this.geometry.setAttribute('particleVelocity', new THREE.InterleavedBufferAttribute(this.buffer, 3, 3));
    this.geometry.setAttribute('particleDetails', new THREE.InterleavedBufferAttribute(this.buffer, 4, timingOffset));
    this.geometry.instanceCount = 0;
    this.mesh.name = 'track-particles';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  setQuality(quality: Quality) {
    this.capacity = capacities[quality];
    while (this.live > this.capacity) this.remove(this.live - 1);
    this.syncDraw();
  }

  emit(kind: ParticleKind, position: THREE.Vector3, velocity: THREE.Vector3, life: number, size: number) {
    if (this.live >= this.capacity) return;
    const slot = this.live++;
    const start = slot * stride;
    position.toArray(this.data, start);
    velocity.toArray(this.data, start + 3);
    this.data[start + timingOffset] = this.elapsed;
    this.data[start + timingOffset + 1] = life;
    this.data[start + timingOffset + 2] = size;
    this.data[start + kindOffset] = kindIndex[kind];
    this.counts[kind]++;
    this.peak = Math.max(this.peak, this.live);
    this.markDirty(slot);
  }

  advance(dt: number) {
    this.elapsed += dt;
    this.material.uniforms.elapsed.value = this.elapsed;
    let slot = 0;
    while (slot < this.live) {
      const timing = slot * stride + timingOffset;
      if (this.elapsed >= this.data[timing] + this.data[timing + 1]) this.remove(slot);
      else slot++;
    }
  }

  syncDraw() {
    this.geometry.instanceCount = this.live;
    this.mesh.visible = this.live > 0;
    if (this.dirtyLast >= this.dirtyFirst) {
      const uploadLast = Math.min(this.live - 1, this.dirtyLast);
      if (uploadLast >= this.dirtyFirst) {
        const start = this.dirtyFirst * stride;
        const end = (uploadLast + 1) * stride;
        const pending = this.buffer.updateRanges[0];
        if (pending) {
          const pendingEnd = pending.start + pending.count;
          pending.start = Math.min(pending.start, start);
          pending.count = Math.max(pendingEnd, end) - pending.start;
        } else {
          this.buffer.addUpdateRange(start, end - start);
        }
        this.buffer.needsUpdate = true;
      }
      this.dirtyFirst = Infinity;
      this.dirtyLast = -1;
    }
  }

  diagnostics() {
    return {
      particleCapacity: this.capacity, liveParticles: this.live, peakParticles: this.peak,
      particleKinds: {...this.counts},
    };
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private remove(slot: number) {
    const start = slot * stride;
    this.counts[kinds[this.data[start + kindOffset]]]--;
    const tail = --this.live;
    if (slot === tail) return;
    this.data.copyWithin(start, tail * stride, (tail + 1) * stride);
    this.markDirty(slot);
  }

  private markDirty(slot: number) {
    this.dirtyFirst = Math.min(this.dirtyFirst, slot);
    this.dirtyLast = Math.max(this.dirtyLast, slot);
  }
}
