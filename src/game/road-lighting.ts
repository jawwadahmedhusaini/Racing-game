import * as THREE from 'three';
import type {Quality} from './content';

const UP = new THREE.Vector3(0, 1, 0);
export const FIXTURE_LIMIT = 10;
export const MEDIUM_FIXTURE_LIMIT = 6;
export const FIXTURE_RANGE = 90;
export const RIVAL_LIGHT_LIMIT = 3;
const REFLECTION_DEFINE = 'APEX_ROAD_REFLECTIONS';

export interface RaceVehicleLighting {
  brake: number;
  dimensions: THREE.Vector3;
  roadPosition: THREE.Vector3;
  progress?: number;
  active?: boolean;
}

export interface RivalVehicleLighting {
  position: THREE.Vector3;
  forward: THREE.Vector3;
  brake: number;
  dimensions: THREE.Vector3;
  roadPosition: THREE.Vector3;
}

export interface RoadReflectionFixture {
  distance: number;
  position: THREE.Vector3;
  color: THREE.Color;
}

export class FollowShadow {
  private readonly direction: THREE.Vector3;
  private readonly horizontal: THREE.Vector3;
  private readonly vertical: THREE.Vector3;
  private readonly focus = new THREE.Vector3();

  constructor(private readonly light: THREE.DirectionalLight, direction: THREE.Vector3) {
    this.direction = direction.clone().normalize();
    this.horizontal = new THREE.Vector3().crossVectors(UP, this.direction).normalize();
    this.vertical = new THREE.Vector3().crossVectors(this.direction, this.horizontal);
  }

  update(position: THREE.Vector3, forward?: THREE.Vector3) {
    const {shadow} = this.light;
    const {camera, mapSize} = shadow;
    const texelX = (camera.right - camera.left) / (camera.zoom * mapSize.x);
    const texelY = (camera.top - camera.bottom) / (camera.zoom * mapSize.y);
    this.focus.copy(position);
    if (forward) {
      const hLen = Math.hypot(forward.x, forward.z);
      if (hLen > 0.01) {
        // Shift shadow coverage ahead of the car so crisp shadows reach ~96m down the track.
        this.focus.x += (forward.x / hLen) * 32;
        this.focus.z += (forward.z / hLen) * 32;
      }
    }
    const x = this.focus.dot(this.horizontal);
    const y = this.focus.dot(this.vertical);
    const target = this.light.target.position.copy(this.focus);
    // Keep the map aligned in light space, where camera movement otherwise shifts every shadow edge.
    target.addScaledVector(this.horizontal, Math.round(x / texelX) * texelX - x);
    target.addScaledVector(this.vertical, Math.round(y / texelY) * texelY - y);
    this.light.position.copy(target).addScaledVector(this.direction, 180);
    shadow.radius = THREE.MathUtils.clamp(.16 / texelX, 1.3, 5.5);
  }
}

export class RoadLighting {
  readonly uniforms = {
    roadLightOrigin: {value: new THREE.Vector3()},
    roadLightShape: {value: new THREE.Vector4()},
    roadLightStrengths: {value: new THREE.Vector4()},
    roadWeather: {value: new THREE.Vector2()},
    roadTime: {value: 0},
    roadFixturePositions: {value: Array.from({length: FIXTURE_LIMIT}, () => new THREE.Vector4())},
    roadFixtureColors: {value: Array.from({length: FIXTURE_LIMIT}, () => new THREE.Color())},
    roadRivalOrigins: {value: Array.from({length: RIVAL_LIGHT_LIMIT}, () => new THREE.Vector3())},
    roadRivalShapes: {value: Array.from({length: RIVAL_LIGHT_LIMIT}, () => new THREE.Vector4())},
    roadRivalStrengths: {value: Array.from({length: RIVAL_LIGHT_LIMIT}, () => new THREE.Vector4())},
  };

  private brake = 0;
  private previousTime: number | undefined;
  private reflections = false;
  private activeFixtureLimit = FIXTURE_LIMIT;

  constructor(
    private readonly wetPreset: boolean,
    private readonly fixtures: readonly RoadReflectionFixture[] = [],
    private readonly trackLength = 1,
    private readonly headlampPreset = wetPreset ? 1 : .08,
    private readonly urbanReflections = wetPreset,
  ) {}

  attach(material: THREE.MeshPhysicalMaterial) {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = ('varying vec3 vRoadWorld;\n' + shader.vertexShader).replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
      shader.fragmentShader = (roadLightingShader + shader.fragmentShader)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + roadWetSurface(this.wetPreset))
        .replace('#include <normal_fragment_maps>', /* glsl */`
          #include <normal_fragment_maps>
          vec3 roadMicroNormal = normal;
          if (${this.wetPreset ? 'true' : 'roadWeather.x > 0.0'}) {
            float flatten = max(roadPuddleMask * .76, roadWeather.x * .42);
            normal = normalize(mix(normal, nonPerturbedNormal, flatten));
            if (roadWeather.x > .15 && roadPuddleMask > .15) {
              vec2 rCell = floor(vRoadWorld.xz * 2.1);
              vec2 rLocal = fract(vRoadWorld.xz * 2.1) - .5;
              float rSeed = roadHash(rCell);
              float rPhase = fract(roadTime * (.95 + rSeed * .55) + rSeed * 6.2831);
              float rDist = length(rLocal);
              float ring = sin((rDist - rPhase * .45) * 34.0) * exp(-rDist * 8.0) * (1.0 - rPhase);
              normal = normalize(normal + vec3(rLocal.x, rLocal.y, 0.0) * ring * roadPuddleMask * roadWeather.x * .16);
            }
          }
        `)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + roadLightingContribution(this.wetPreset, this.urbanReflections));
    };
    material.customProgramCacheKey = () => `${this.wetPreset ? 'apex-wet' : 'apex-dry'}-${this.urbanReflections ? 'urban' : 'rural'}-road-v7`;
  }

  setWeather(wetness: number, spray = 0) {
    this.uniforms.roadWeather.value.set(THREE.MathUtils.clamp(wetness, 0, 1), THREE.MathUtils.clamp(spray, 0, 1));
  }

  setQuality(material: THREE.MeshPhysicalMaterial, quality: Quality) {
    const enabled = (this.wetPreset || this.uniforms.roadWeather.value.x > 0) && quality !== 'low';
    this.activeFixtureLimit = quality === 'medium' ? MEDIUM_FIXTURE_LIMIT : FIXTURE_LIMIT;
    if (this.reflections === enabled) return;
    this.reflections = enabled;
    const defines = material.defines ??= {};
    if (enabled) defines[REFLECTION_DEFINE] = 1;
    else delete defines[REFLECTION_DEFINE];
    material.needsUpdate = true;
  }

  updateVehicle(time: number, position: THREE.Vector3, forward: THREE.Vector3, vehicle?: RaceVehicleLighting) {
    this.uniforms.roadTime.value = time;
    const {roadLightOrigin, roadLightShape, roadLightStrengths} = this.uniforms;
    if (!vehicle || vehicle.active === false) {
      this.brake = 0;
      this.previousTime = undefined;
      roadLightStrengths.value.set(0, 0, 0, 0);
      return;
    }
    const dt = this.previousTime === undefined || time < this.previousTime ? 1 / 60 : Math.min(time - this.previousTime, .1);
    this.previousTime = time;
    this.brake = THREE.MathUtils.damp(this.brake, THREE.MathUtils.clamp(vehicle.brake, 0, 1), 22, dt);
    const contact = 1 - THREE.MathUtils.smoothstep(position.y - vehicle.roadPosition.y, .55, 4.2);
    const horizontal = Math.hypot(forward.x, forward.z) || 1;
    roadLightOrigin.value.set(position.x, vehicle.roadPosition.y, position.z);
    roadLightShape.value.set(forward.x / horizontal, forward.z / horizontal, vehicle.dimensions.z * .48, vehicle.dimensions.x * .35);
    const headlamps = THREE.MathUtils.lerp(this.headlampPreset, 1, this.uniforms.roadWeather.value.x);
    roadLightStrengths.value.set(this.brake * contact, contact * headlamps, forward.y / horizontal, contact);
  }

  updateRivals(rivals: readonly RivalVehicleLighting[] = []) {
    const origins = this.uniforms.roadRivalOrigins.value;
    const shapes = this.uniforms.roadRivalShapes.value;
    const strengths = this.uniforms.roadRivalStrengths.value;
    const headlamps = THREE.MathUtils.lerp(this.headlampPreset, 1, this.uniforms.roadWeather.value.x);
    for (let index = 0; index < RIVAL_LIGHT_LIMIT; index++) {
      const rival = rivals[index];
      if (!rival) {
        strengths[index].set(0, 0, 0, 0);
        continue;
      }
      const contact = 1 - THREE.MathUtils.smoothstep(rival.position.y - rival.roadPosition.y, .55, 4.2);
      const horizontal = Math.hypot(rival.forward.x, rival.forward.z) || 1;
      origins[index].set(rival.position.x, rival.roadPosition.y, rival.position.z);
      shapes[index].set(rival.forward.x / horizontal, rival.forward.z / horizontal, rival.dimensions.z * .48, rival.dimensions.x * .35);
      strengths[index].set(THREE.MathUtils.clamp(rival.brake, 0, 1) * contact, contact * headlamps, rival.forward.y / horizontal, contact);
    }
  }

  updateFixtures(progress: number) {
    if (!this.reflections) return;
    const distance = ((progress % this.trackLength) + this.trackLength) % this.trackLength;
    const positions = this.uniforms.roadFixturePositions.value;
    const colors = this.uniforms.roadFixtureColors.value;
    const limit = this.activeFixtureLimit;
    const nearby: {fixture: RoadReflectionFixture; separation: number}[] = [];
    for (const fixture of this.fixtures) {
      const offset = Math.abs(fixture.distance - distance);
      const separation = Math.min(offset, this.trackLength - offset);
      if (separation < FIXTURE_RANGE) nearby.push({fixture, separation});
    }
    nearby.sort((a, b) => a.separation - b.separation);
    // When two fixtures trade the last slot, both fade to zero at the crossover.
    const cutoff = nearby[limit]?.separation ?? FIXTURE_RANGE;
    for (let index = 0; index < FIXTURE_LIMIT; index++) {
      const source = index < limit ? nearby[index] : undefined;
      if (!source) {
        positions[index].w = 0;
        continue;
      }
      const {x, y, z} = source.fixture.position;
      const strength = 1 - THREE.MathUtils.smoothstep(source.separation, cutoff * (42 / FIXTURE_RANGE), cutoff);
      positions[index].set(x, y, z, strength);
      colors[index].copy(source.fixture.color);
    }
  }
}

const roadLightingShader = /* glsl */`
  varying vec3 vRoadWorld;
  uniform vec3 roadLightOrigin;
  uniform vec4 roadLightShape;
  uniform vec4 roadLightStrengths;
  uniform vec2 roadWeather;
  uniform float roadTime;
  uniform vec3 roadRivalOrigins[${RIVAL_LIGHT_LIMIT}];
  uniform vec4 roadRivalShapes[${RIVAL_LIGHT_LIMIT}];
  uniform vec4 roadRivalStrengths[${RIVAL_LIGHT_LIMIT}];

  float roadHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float roadNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), u.x),
      mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float roadFbm(vec2 p) {
    float value = roadNoise(p) * .56;
    value += roadNoise(p * 2.13 + vec2(17.3, 9.1)) * .29;
    value += roadNoise(p * 4.41 + vec2(5.7, 31.4)) * .15;
    return value;
  }

  vec3 roadVehicleDiffuse(vec3 origin, vec4 shape, vec4 strengths, float wetBoost) {
    if (strengths.w <= 0.0) return vec3(0.0);
    vec3 offset = vRoadWorld - origin;
    vec2 fwd = shape.xy;
    vec2 across = vec2(-fwd.y, fwd.x);
    float lon = dot(offset.xz, fwd);
    float lat = dot(offset.xz, across);
    if (abs(lon) > 46.0 || abs(lat) > 9.5) return vec3(0.0);
    float heightMask = 1.0 - smoothstep(.24, 1.25, abs(offset.y - lon * strengths.z));
    // Soft twin-cone xenon headlamp wash that overlaps cleanly ahead of the nose without hard polka-dot edges.
    float headDist = lon - shape.z;
    float headForward = smoothstep(-.15, 3.8, headDist) * exp(-max(0.0, headDist) * .066);
    float headSpread = .68 + max(0.0, headDist) * .175;
    float lampSep = shape.w + max(0.0, headDist) * .038;
    float leftCone = exp(-pow((lat + lampSep) / headSpread, 2.0) * 1.45);
    float rightCone = exp(-pow((lat - lampSep) / headSpread, 2.0) * 1.45);
    float centerFill = exp(-pow(lat / (headSpread * 1.25), 2.0) * 1.2) * .45;
    float headPool = headForward * min(1.35, (leftCone + rightCone) * .72 + centerFill);
    // Soft crimson rear taillight wash; stays faintly visible at night and flares strongly under braking.
    float tailDist = -lon - shape.z;
    float tailBack = smoothstep(-.25, .65, tailDist) * exp(-max(0.0, tailDist) * .36);
    float tailSpread = .52 + max(0.0, tailDist) * .26;
    float tailL = exp(-pow((lat + shape.w) / tailSpread, 2.0) * 1.6);
    float tailR = exp(-pow((lat - shape.w) / tailSpread, 2.0) * 1.6);
    float tailLevel = strengths.x * 1.45 + strengths.y * (.18 + wetBoost * .16);
    float tailPool = tailBack * min(1.35, tailL + tailR);
    return heightMask * (
      vec3(.80, .90, 1.0) * headPool * strengths.y * .78
      + vec3(1.0, .05, .025) * tailPool * tailLevel
    );
  }

  #ifdef ${REFLECTION_DEFINE}
    uniform vec4 roadFixturePositions[${FIXTURE_LIMIT}];
    uniform vec3 roadFixtureColors[${FIXTURE_LIMIT}];

    // Soft anisotropic specular reflection along wet asphalt; exponential decay avoids hard circular splats.
    float roadReflection(vec3 source, vec3 ray, vec3 across, vec3 along, vec2 blur, float range) {
      vec3 offset = source - vRoadWorld;
      float distanceAlongRay = dot(offset, ray);
      if (distanceAlongRay <= 0.0 || distanceAlongRay >= range) return 0.0;
      vec2 spread = blur + distanceAlongRay * vec2(.014, .105);
      vec2 miss = vec2(dot(offset, across), dot(offset, along)) / spread;
      float core = exp(-dot(miss, miss) * 2.15);
      float tail = exp(-dot(miss, miss) * .55) * .24;
      return (core + tail) * (1.0 - smoothstep(range * .56, range, distanceAlongRay));
    }

    vec3 roadVehicleReflection(vec3 origin, vec4 shape, vec4 strengths, vec3 roadRay, vec3 rayAcross, vec3 rayAlong, float puddle) {
      if (strengths.w <= 0.0) return vec3(0.0);
      vec3 offset = vRoadWorld - origin;
      vec2 fwd = shape.xy;
      vec2 across = vec2(-fwd.y, fwd.x);
      float lon = dot(offset.xz, fwd);
      if (abs(lon) < shape.z - .2 || abs(lon) > 22.0) return vec3(0.0);
      bool front = lon > 0.0;
      float lampEnd = front ? shape.z : -shape.z;
      vec2 lampCenter = origin.xz + lampEnd * fwd;
      vec2 lampSide = across * shape.w;
      float lampHeight = origin.y + .54 + lampEnd * strengths.z;
      vec2 left = lampCenter - lampSide;
      vec2 right = lampCenter + lampSide;
      // Elongated vertical streaks in puddles rather than compact oval dots on flat tarmac.
      vec2 streakBlur = mix(vec2(.28, 1.05), vec2(.18, .72), puddle);
      float lampRefl =
        roadReflection(vec3(left.x, lampHeight, left.y), roadRay, rayAcross, rayAlong, streakBlur, 16.0)
        + roadReflection(vec3(right.x, lampHeight, right.y), roadRay, rayAcross, rayAlong, streakBlur, 16.0);
      vec3 lampColor = front
        ? vec3(.68, .84, 1.0) * (.22 * strengths.y)
        : vec3(1.0, .055, .025) * (.18 * strengths.y + .72 * strengths.x);
      return lampColor * lampRefl * strengths.w * mix(.32, 1.0, puddle);
    }
  #endif
`;

const roadWetSurface = (wetPreset: boolean) => /* glsl */`
  float roadWetness = 0.0;
  float roadPuddleMask = 0.0;
  float roadSprayFilm = 0.0;
  if (${wetPreset ? 'true' : 'roadWeather.x > 0.0'}) {
    // Multi-octave organic puddles with darkened damp rims and coarse dry aggregate between pools.
    float macroPuddle = roadFbm(vRoadWorld.xz * .048);
    float microBreakup = roadNoise(vRoadWorld.xz * .29);
    float puddleField = macroPuddle * .82 + microBreakup * .18;
    float puddleCore = smoothstep(.51, .64, puddleField);
    float dampHalo = smoothstep(.35, .54, puddleField);
    float wetLevel = ${wetPreset ? 'mix(.84, 1.0, roadWeather.x)' : 'roadWeather.x'};
    roadPuddleMask = ${wetPreset ? 'mix(puddleCore, max(puddleCore, .74), roadWeather.x * .65)' : 'puddleCore * roadWeather.x'};
    roadWetness = clamp(mix(dampHalo * .58, 1.0, roadPuddleMask) * wetLevel, 0.0, 1.0);
    float targetRoughness = mix(.78, mix(.42, .14, roadPuddleMask), dampHalo);
    roughnessFactor *= mix(1.0, targetRoughness, wetLevel);
    // Wet tarmac absorbs light strongly inside standing water and along damp puddle borders.
    float darkTint = mix(1.0, mix(.84, .58, roadPuddleMask), dampHalo * wetLevel);
    diffuseColor.rgb *= darkTint;
    if (roadWeather.y > 0.0 && roadLightStrengths.w > 0.0) {
      vec3 offset = vRoadWorld - roadLightOrigin;
      float trailing = -dot(offset.xz, roadLightShape.xy) - roadLightShape.z;
      float lane = abs(dot(offset.xz, vec2(-roadLightShape.y, roadLightShape.x)));
      roadSprayFilm = roadWeather.y * roadLightStrengths.w * smoothstep(-.4, .75, trailing)
        * (1.0 - smoothstep(2.5, 9.0, trailing)) * (1.0 - smoothstep(.1, .55, abs(lane - roadLightShape.w)))
        * (1.0 - smoothstep(.25, .95, abs(offset.y + (trailing + roadLightShape.z) * roadLightStrengths.z)));
      roughnessFactor *= 1.0 - roadSprayFilm * .18;
    }
  }
`;

const roadLightingContribution = (wetPreset: boolean, urbanReflections: boolean) => /* glsl */`
  if (roadWeather.x > 0.0 || ${wetPreset ? 'true' : 'false'}) {
    reflectedLight.indirectSpecular *= 1.0 + roadPuddleMask * .55 + roadWeather.x * .38 + roadSprayFilm * .20;
    // Softly compress point-source SpotLight specular spikes so puddles reflect stretched pillars rather than circular bloom blobs.
    reflectedLight.directSpecular = reflectedLight.directSpecular / (vec3(1.0) + reflectedLight.directSpecular * .85);
  }
  vec3 vehicleDiffuse = roadVehicleDiffuse(roadLightOrigin, roadLightShape, roadLightStrengths, roadWetness);
  for (int r = 0; r < ${RIVAL_LIGHT_LIMIT}; r++) {
    vehicleDiffuse += roadVehicleDiffuse(roadRivalOrigins[r], roadRivalShapes[r], roadRivalStrengths[r], roadWetness);
  }
  reflectedLight.directDiffuse += diffuseColor.rgb * vehicleDiffuse;

  #ifdef ${REFLECTION_DEFINE}
    vec3 roadToCamera = cameraPosition - vRoadWorld;
    float roadViewDistance2 = dot(roadToCamera, roadToCamera);
    if (roadViewDistance2 < 9600.0) {
      vec3 roadView = normalize(roadToCamera);
      vec3 flatRoadNormal = transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
      vec3 microRoadNormal = transformDirectionByInverseViewMatrix(roadMicroNormal, viewMatrix);
      // Mirror-smooth inside puddles, subtly broken up by asphalt micro-grain on damp tarmac.
      vec3 roadNormal = normalize(mix(microRoadNormal, flatRoadNormal, mix(.34, .88, roadPuddleMask)));
      vec3 roadRay = reflect(-roadView, roadNormal);
      vec3 rayAcross = cross(flatRoadNormal, roadRay);
      rayAcross *= inversesqrt(max(dot(rayAcross, rayAcross), .0001));
      vec3 rayAlong = cross(roadRay, rayAcross);
      float grazing = 1.0 - max(0.0, dot(flatRoadNormal, roadView));
      float fresnel = pow(grazing, 2.35);
      float distanceFade = 1.0 - smoothstep(2200.0, 9600.0, roadViewDistance2);
      float reflectionMask = distanceFade * mix(.18, .92, fresnel)
        * (mix(.22, 1.0, roadPuddleMask) + roadWetness * .24 + roadSprayFilm * .22)
        * ${wetPreset ? '1.0' : 'roadWeather.x'};

      vec3 localReflection = vec3(0.0);
      for (int i = 0; i < ${FIXTURE_LIMIT}; i++) {
        vec4 fixture = roadFixturePositions[i];
        if (fixture.w > 0.0) {
          vec2 fixtureBlur = mix(vec2(.34, 1.55), vec2(.20, .92), roadPuddleMask);
          localReflection += roadFixtureColors[i] * fixture.w
            * roadReflection(fixture.xyz, roadRay, rayAcross, rayAlong, fixtureBlur, 78.0) * .42;
        }
      }

      ${urbanReflections ? /* glsl */`
      // Ambient neon skyline color reflection bands along wet pools in Neon Harbor.
      float horizonBand = smoothstep(-.04, .18, roadRay.y) * (1.0 - smoothstep(.16, .52, roadRay.y));
      float az = atan(roadRay.z, roadRay.x);
      float skylinePulse = .5 + .5 * sin(az * 5.0 + vRoadWorld.x * .009 + vRoadWorld.z * .007);
      float accentPulse = .5 + .5 * sin(az * 9.0 - vRoadWorld.z * .014 + 1.4);
      vec3 neonCyan = vec3(.07, .48, .76);
      vec3 neonAmber = vec3(.78, .38, .12);
      vec3 neonMagenta = vec3(.58, .12, .54);
      vec3 skylineGlow = mix(neonCyan, neonAmber, smoothstep(.28, .76, skylinePulse));
      skylineGlow = mix(skylineGlow, neonMagenta, smoothstep(.72, .96, accentPulse) * .42);
      localReflection += skylineGlow * horizonBand * mix(.08, .36, roadPuddleMask) * fresnel;
      ` : /* glsl */`
      // Natural overcast sky & horizon cloud reflection in rural wet puddles (no city neon).
      float skyHorizon = smoothstep(-.02, .22, roadRay.y) * (1.0 - smoothstep(.25, .75, roadRay.y));
      localReflection += vec3(.24, .29, .34) * skyHorizon * mix(.05, .20, roadPuddleMask) * fresnel;
      `}

      // Player and nearby rivals cast elongated wet-tarmac headlight & taillight reflections.
      localReflection += roadVehicleReflection(roadLightOrigin, roadLightShape, roadLightStrengths, roadRay, rayAcross, rayAlong, roadPuddleMask);
      for (int r = 0; r < ${RIVAL_LIGHT_LIMIT}; r++) {
        localReflection += roadVehicleReflection(roadRivalOrigins[r], roadRivalShapes[r], roadRivalStrengths[r], roadRay, rayAcross, rayAlong, roadPuddleMask);
      }
      reflectedLight.indirectSpecular += localReflection * reflectionMask;
    }
  #endif
`;
