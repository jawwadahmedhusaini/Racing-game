import * as THREE from 'three';
import type {Quality, RaceWeather, TrackId} from './content';
import {random} from './materials';

export type Weather = Exclude<RaceWeather, 'default'>;

interface WeatherFrame {
  weather: Weather;
  quality: Quality;
  mounted: boolean;
  reducedMotion: boolean;
  speed: number;
  intensity?:number;
  active?: boolean;
}

interface WeatherState {
  wetness: number;
  spray: number;
  lightning: number;
}

const streakCounts: Record<Quality, number> = {low: 72, medium: 144, high: 240, ultra: 320};
const dropCounts: Record<Quality, number> = {low: 8, medium: 14, high: 20, ultra: 26};
const firstStrike = 6.5;
const strikeDuration = .68;
const boltSegments = 11;
const quadCorners = [[-1, 0], [1, 0], [-1, 1], [1, 0], [1, 1], [-1, 1]];

// Seed a small number of quads once. Their particles move in the vertex shaders.
function precipitationGeometry(count: number, seed: number, windshield = false) {
  const rng = random(seed);
  const positions: number[] = [], corners: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = rng(), y = rng(), phase = rng();
    // Leave the center of the windshield clear and collect drops along the sides.
    const side = (x < .5 ? -1 : 1) * (.26 + .71 * Math.abs(2 * x - 1));
    for (const corner of quadCorners) {
      positions.push(windshield ? side : x, windshield ? -.64 + y * 1.52 : y, phase);
      corners.push(...corner);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corners, 2));
  return geometry;
}

export class WeatherEffects {
  private readonly state: WeatherState = {wetness: 0, spray: 0, lightning: 0};
  private readonly rain = new THREE.Mesh(precipitationGeometry(streakCounts.ultra, 64327), new THREE.ShaderMaterial({
    uniforms: {
      rainOpacity: {value: 0}, fall: {value: 0}, travel: {value: 0},
      rainVelocity: {value: new THREE.Vector3()},
    },
    vertexShader: rainVertex,
    fragmentShader: rainFragment,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  }));

  private readonly windshield = new THREE.Mesh(precipitationGeometry(dropCounts.ultra, 85219, true), new THREE.ShaderMaterial({
    uniforms: {rainOpacity: {value: 0}, dropTime: {value: 0}, speed: {value: 0}, aspectRatio: {value: 1}},
    vertexShader: dropVertex,
    fragmentShader: dropFragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  }));

  private readonly bolt?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly inverseCamera = new THREE.Quaternion();
  private readonly boltForward = new THREE.Vector3();
  private readonly boltAcross = new THREE.Vector3();
  private readonly boltOrigin = new THREE.Vector3();
  private previousTime?: number;
  private stormAge = 0;
  private nextStrike = firstStrike;
  private strikeAge = Infinity;
  private stormRandom = random(32917);

  constructor(scene: THREE.Scene, trackId: TrackId) {
    this.rain.name = 'rain-streaks';
    this.windshield.name = 'windshield-drops';
    this.rain.renderOrder = 4;
    this.windshield.renderOrder = 100;
    for (const mesh of [this.rain, this.windshield]) {
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.userData.skipAO = true;
      scene.add(mesh);
    }
    if (trackId === 'desert') {
      // Tapered volumetric plasma lightning ribbon (6 vertices / 2 triangles per segment) with glowing halo.
      const geometry = new THREE.BufferGeometry();
      const vertices = new THREE.Float32BufferAttribute(new Float32Array(boltSegments * 18), 3);
      const uvs = new THREE.Float32BufferAttribute(new Float32Array(boltSegments * 12), 2);
      for (let i = 0; i < boltSegments; i++) {
        uvs.setXY(i * 6 + 0, 0, 0); uvs.setXY(i * 6 + 1, 1, 0); uvs.setXY(i * 6 + 2, 0, 1);
        uvs.setXY(i * 6 + 3, 1, 0); uvs.setXY(i * 6 + 4, 1, 1); uvs.setXY(i * 6 + 5, 0, 1);
      }
      geometry.setAttribute('position', vertices.setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('uv', uvs);
      this.bolt = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        uniforms: {uEnergy: {value: 0}},
        transparent: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec2 vBoltUv;void main(){vBoltUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: `
          uniform float uEnergy;
          varying vec2 vBoltUv;
          void main(){
            float d=abs(vBoltUv.x*2.0-1.0);
            float core=smoothstep(.42,.0,d);
            float halo=pow(clamp(1.0-d,0.0,1.0),2.4)*.68;
            vec3 col=mix(vec3(.45,.72,1.0),vec3(1.8,1.95,2.2),core);
            float alpha=(core+halo)*uEnergy;
            if(alpha<=.005)discard;
            gl_FragColor=vec4(col*alpha,alpha);
          }
        `,
      }));
      this.bolt.name = 'storm-lightning';
      this.bolt.frustumCulled = false;
      this.bolt.visible = false;
      this.bolt.userData.skipAO = true;
      scene.add(this.bolt);
    }
  }

  update(time: number, camera: THREE.PerspectiveCamera, frame: WeatherFrame): Readonly<WeatherState> {
    const {weather, quality, mounted, reducedMotion, speed, active = true} = frame;
    const dt = this.previousTime === undefined ? 1 / 60 : THREE.MathUtils.clamp(time - this.previousTime, 0, .1);
    this.previousTime = time;
    const raining = weather === 'rain';
    const target=raining?frame.intensity??1:0;
    const wetness = THREE.MathUtils.damp(this.state.wetness, target, raining ? 2.8 : 1.65, dt);
    this.state.wetness = wetness > .999 ? 1 : wetness < .001 ? 0 : wetness;
    const drivingSpeed = active ? Math.abs(speed) : 0;
    this.state.spray = this.state.wetness * THREE.MathUtils.smoothstep(drivingSpeed, 9, 65);
    this.state.lightning = this.updateLightning(camera, dt, raining && active && !reducedMotion);

    this.rain.visible = raining;
    this.windshield.visible = raining && mounted && !reducedMotion;
    if (!raining) return this.state;

    const rain = this.rain.material.uniforms;
    const speedFactor = reducedMotion ? 0 : Math.min(drivingSpeed / 70, 1.5);
    const movement = active ? dt : 0;
    rain.fall.value = (rain.fall.value + movement * (reducedMotion ? .18 : .35)) % 1;
    rain.travel.value = (rain.travel.value + movement * (.08 + speedFactor * .72)) % 1;
    rain.rainOpacity.value = this.state.wetness * (reducedMotion ? .44 : 1);
    camera.getWorldQuaternion(this.inverseCamera).invert();
    rain.rainVelocity.value.set(1.7, -15.5, -.7).applyQuaternion(this.inverseCamera);
    rain.rainVelocity.value.z += speedFactor * 25;
    const streaks = streakCounts[quality];
    this.rain.geometry.setDrawRange(0, 6 * (reducedMotion ? Math.floor(streaks * .64) : streaks));

    if (this.windshield.visible) {
      const drops = this.windshield.material.uniforms;
      drops.rainOpacity.value = this.state.wetness;
      drops.dropTime.value += movement;
      drops.speed.value = Math.min(drivingSpeed / 70, 1);
      drops.aspectRatio.value = camera.aspect;
      this.windshield.geometry.setDrawRange(0, 6 * dropCounts[quality]);
    }
    return this.state;
  }

  reset(wetness=0) {
    this.previousTime = undefined;
    this.resetLightning();
    this.stormRandom = random(32917);
    this.state.wetness = wetness;
    this.state.spray = this.state.lightning = 0;
    this.rain.visible = this.windshield.visible = false;
    this.rain.material.uniforms.fall.value = this.rain.material.uniforms.travel.value = 0;
    this.windshield.material.uniforms.dropTime.value = 0;
  }

  dispose() {
    for (const object of [this.rain, this.windshield, this.bolt]) {
      if (!object) continue;
      object.removeFromParent();
      object.geometry.dispose();
      object.material.dispose();
    }
  }

  private resetLightning() {
    this.stormAge = 0;
    this.nextStrike = firstStrike;
    this.strikeAge = Infinity;
    if (this.bolt) this.bolt.visible = false;
  }

  private updateLightning(camera: THREE.PerspectiveCamera, dt: number, enabled: boolean) {
    if (!this.bolt) return 0;
    if (!enabled) {
      this.resetLightning();
      return 0;
    }
    this.stormAge += dt;
    this.strikeAge += dt;
    if (this.stormAge >= this.nextStrike) {
      this.buildBolt(camera, this.bolt.geometry.attributes.position);
      this.strikeAge = this.stormAge - this.nextStrike;
      this.nextStrike += 13 + 7 * this.stormRandom();
    }
    const energy = THREE.MathUtils.smoothstep(this.strikeAge, 0, .15)
      * (1 - THREE.MathUtils.smoothstep(this.strikeAge, .19, strikeDuration));
    this.bolt.visible = energy > 0;
    this.bolt.material.uniforms.uEnergy.value = energy;
    return energy;
  }

  private buildBolt(camera: THREE.PerspectiveCamera, vertices: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
    const rng = this.stormRandom;
    camera.getWorldDirection(this.boltForward);
    this.boltForward.setY(0).normalize();
    this.boltAcross.set(-this.boltForward.z, 0, this.boltForward.x);
    camera.getWorldPosition(this.boltOrigin).addScaledVector(this.boltForward, 420)
      .addScaledVector(this.boltAcross, (rng() - .5) * 220);
    const seg = (index: number, ax: number, ay: number, bx: number, by: number, halfW: number) => {
      const {x, y, z} = this.boltOrigin;
      const sx = this.boltAcross.x, sz = this.boltAcross.z;
      const base = index * 6;
      const set = (o: number, across: number, height: number) =>
        vertices.setXYZ(base + o, x + sx * across, y + height, z + sz * across);
      set(0, ax - halfW, ay); set(1, ax + halfW, ay); set(2, bx - halfW * .82, by);
      set(3, ax + halfW, ay); set(4, bx + halfW * .82, by); set(5, bx - halfW * .82, by);
    };
    let across = 0, height = 148, branchAcross = 0, branchHeight = 0;
    for (let i = 0; i < 8; i++) {
      if (i === 3) {
        branchAcross = across;
        branchHeight = height;
      }
      const nextAcross = across + (rng() - .5) * 34;
      const nextHeight = height - (12 + rng() * 9);
      seg(i, across, height, nextAcross, nextHeight, 4.4 - i * .32);
      across = nextAcross;
      height = nextHeight;
    }
    for (let i = 8; i < boltSegments; i++) {
      const nextAcross = branchAcross - (10 + rng() * 16);
      const nextHeight = branchHeight - (8 + rng() * 9);
      seg(i, branchAcross, branchHeight, nextAcross, nextHeight, 2.4 - (i - 8) * .45);
      branchAcross = nextAcross;
      branchHeight = nextHeight;
    }
    vertices.needsUpdate = true;
  }
}

const rainVertex = /* glsl */`
  attribute vec2 corner;
  uniform float fall;
  uniform float travel;
  uniform vec3 rainVelocity;
  varying vec2 vCorner;
  varying float vRainFade;

  void main() {
    float depth = 3.0 + 46.0 * pow(fract(position.z - travel), 1.6);
    vec2 tangent = 1.0 / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    vec2 aperture = vec2(position.x, fract(position.y - fall)) * 2.38 - 1.19;
    vec3 center = vec3(aperture * tangent * depth, -depth);
    vec3 delta = rainVelocity * (.032 + .037 * position.z);
    vec4 head = projectionMatrix * vec4(center + delta * .5, 1.0);
    vec4 tail = projectionMatrix * vec4(center - delta * .5, 1.0);
    float aspect = tangent.x / tangent.y;
    vec2 direction = (head.xy / head.w - tail.xy / tail.w) * vec2(aspect, 1.0);
    vec2 across = vec2(-direction.y / aspect, direction.x) / max(length(direction), .0001);
    gl_Position = mix(tail, head, corner.y);
    gl_Position.xy += across * corner.x * .0019 * gl_Position.w;
    vRainFade = smoothstep(3.0, 5.0, depth) * (1.0 - smoothstep(27.0, 49.0, depth));
    vCorner = corner;
  }
`;

const rainFragment = /* glsl */`
  uniform float rainOpacity;
  varying vec2 vCorner;
  varying float vRainFade;

  void main() {
    float taper = sin(vCorner.y * 3.14159) * (1.0 - abs(vCorner.x));
    gl_FragColor = vec4(.33, .48, .62, .43 * taper * vRainFade * rainOpacity);
    #include <colorspace_fragment>
  }
`;

const dropVertex = /* glsl */`
  attribute vec2 corner;
  uniform float dropTime;
  uniform float speed;
  uniform float aspectRatio;
  varying vec2 vDrop;
  varying float vDropFade;

  void main() {
    float size = fract(position.z * 7.19);
    float age = fract(position.z + dropTime * (.08 + size * .12));
    vec2 center = position.xy + age * vec2(sign(position.x) * .038, mix(-.14, .19, speed));
    vDrop = vec2(corner.x, corner.y * 2.0 - 1.0);
    vec2 scale = mix(.010, .036, size) * vec2(1.0 / aspectRatio, mix(1.18, 1.7, speed));
    gl_Position = vec4(center + vDrop * scale, 0.0, 1.0);
    vDropFade = smoothstep(0.0, .08, age) * (1.0 - smoothstep(.63, 1.0, age));
  }
`;

const dropFragment = /* glsl */`
  uniform float rainOpacity;
  varying vec2 vDrop;
  varying float vDropFade;

  void main() {
    float radius = length(vDrop);
    float body = 1.0 - smoothstep(.69, 1.0, radius);
    float rim = body * smoothstep(.43, .84, radius);
    vec2 highlight = vDrop - vec2(-.30, .43);
    float glint = body * exp(-13.0 * dot(highlight, highlight));
    vec3 color = mix(vec3(.023, .046, .069), vec3(.74, .87, .94), glint);
    gl_FragColor = vec4(color, (.12 * body + .30 * rim + .50 * glint) * vDropFade * rainOpacity);
    #include <colorspace_fragment>
  }
`;
