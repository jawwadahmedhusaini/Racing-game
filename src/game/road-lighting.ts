import * as THREE from 'three';
import type {Quality} from './content';

const UP = new THREE.Vector3(0, 1, 0);
const FIXTURE_LIMIT = 4;
const FIXTURE_RANGE = 34;
const REFLECTION_DEFINE = 'APEX_ROAD_REFLECTIONS';

export interface RaceVehicleLighting {
  brake: number;
  dimensions: THREE.Vector3;
  roadPosition: THREE.Vector3;
  progress?: number;
  active?: boolean;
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

  constructor(private readonly light: THREE.DirectionalLight, direction: THREE.Vector3) {
    this.direction = direction.clone().normalize();
    this.horizontal = new THREE.Vector3().crossVectors(UP, this.direction).normalize();
    this.vertical = new THREE.Vector3().crossVectors(this.direction, this.horizontal);
  }

  update(position: THREE.Vector3) {
    const {shadow} = this.light;
    const {camera, mapSize} = shadow;
    const texelX = (camera.right - camera.left) / (camera.zoom * mapSize.x);
    const texelY = (camera.top - camera.bottom) / (camera.zoom * mapSize.y);
    const x = position.dot(this.horizontal);
    const y = position.dot(this.vertical);
    const target = this.light.target.position.copy(position);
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
    roadFixturePositions: {value: Array.from({length: FIXTURE_LIMIT}, () => new THREE.Vector4())},
    roadFixtureColors: {value: Array.from({length: FIXTURE_LIMIT}, () => new THREE.Color())},
  };

  private brake = 0;
  private previousTime: number | undefined;
  private reflections = false;

  constructor(
    private readonly wetPreset: boolean,
    private readonly fixtures: readonly RoadReflectionFixture[] = [],
    private readonly trackLength = 1,
    private readonly headlampPreset=wetPreset ? 1 : .08,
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
          if (roadWeather.x > .0) normal = normalize(mix(normal, nonPerturbedNormal, roadWeather.x * .55));
        `)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + roadLightingContribution(this.wetPreset));
    };
    material.customProgramCacheKey = () => this.wetPreset ? 'apex-wet-preset-road' : 'apex-road';
  }

  setWeather(wetness: number, spray = 0) {
    this.uniforms.roadWeather.value.set(THREE.MathUtils.clamp(wetness, 0, 1), THREE.MathUtils.clamp(spray, 0, 1));
  }

  setQuality(material: THREE.MeshPhysicalMaterial, quality: Quality) {
    const enabled = (this.wetPreset || this.uniforms.roadWeather.value.x > 0) && (quality === 'high' || quality === 'ultra');
    if (this.reflections === enabled) return;
    this.reflections = enabled;
    const defines = material.defines ??= {};
    if (enabled) defines[REFLECTION_DEFINE] = 1;
    else delete defines[REFLECTION_DEFINE];
    material.needsUpdate = true;
  }

  updateVehicle(time: number, position: THREE.Vector3, forward: THREE.Vector3, vehicle?: RaceVehicleLighting) {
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

  updateFixtures(progress: number) {
    if (!this.reflections) return;
    const distance = ((progress % this.trackLength) + this.trackLength) % this.trackLength;
    const positions = this.uniforms.roadFixturePositions.value;
    const colors = this.uniforms.roadFixtureColors.value;
    const nearby: {fixture: RoadReflectionFixture; separation: number}[] = [];
    for (const fixture of this.fixtures) {
      const offset = Math.abs(fixture.distance - distance);
      const separation = Math.min(offset, this.trackLength - offset);
      if (separation < FIXTURE_RANGE) nearby.push({fixture, separation});
    }
    nearby.sort((a, b) => a.separation - b.separation);
    // When two fixtures trade the last slot, both fade to zero at the crossover.
    const cutoff = nearby[FIXTURE_LIMIT]?.separation ?? FIXTURE_RANGE;
    for (let index = 0; index < FIXTURE_LIMIT; index++) {
      const source = nearby[index];
      if (!source) {
        positions[index].w = 0;
        continue;
      }
      const {x, y, z} = source.fixture.position;
      const strength = 1 - THREE.MathUtils.smoothstep(source.separation, cutoff * (18 / FIXTURE_RANGE), cutoff);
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

  float roadBeam(float lateral, float lampSeparation, float width) {
    return 1.0 - smoothstep(.04, width, abs(abs(lateral) - lampSeparation));
  }

  #ifdef ${REFLECTION_DEFINE}
    uniform vec4 roadFixturePositions[${FIXTURE_LIMIT}];
    uniform vec3 roadFixtureColors[${FIXTURE_LIMIT}];

    // The reflected view ray is tested against a broadened emitter, using the local road plane.
    // Roughness stretches the highlight along the ray and leaves the asphalt grain visible.
    float roadReflection(vec3 source, vec3 ray, vec3 across, vec3 along, vec2 blur, float range) {
      vec3 offset = source - vRoadWorld;
      float distanceAlongRay = dot(offset, ray);
      if (distanceAlongRay <= 0.0 || distanceAlongRay >= range) return 0.0;
      vec2 spread = blur + distanceAlongRay * vec2(.019, .061);
      vec2 miss = vec2(dot(offset, across), dot(offset, along)) / spread;
      return (1.0 - smoothstep(.025, 1.0, dot(miss, miss)))
        * (1.0 - smoothstep(range * .57, range, distanceAlongRay));
    }
  #endif
`;

const roadWetSurface = (wetPreset: boolean) => /* glsl */`
  float roadWetness = 0.0;
  float roadSprayFilm = 0.0;
  if (${wetPreset ? 'true' : 'roadWeather.x > 0.0'}) {
    // Meter-scale grain stays visible through the broader patches of standing water.
    float variation = .5 + .23 * sin(vRoadWorld.x * .065 + sin(vRoadWorld.z * .047) * 1.8)
      + .2 * sin(vRoadWorld.z * .083 + vRoadWorld.x * .029);
    float wetPatches = 1.0 - smoothstep(.25, .75, variation);
    roadWetness = ${wetPreset ? 'mix(wetPatches, 1.0, roadWeather.x * .68)' : 'wetPatches * roadWeather.x'};
    float presetRoughness = ${wetPreset ? 'mix(.82, .24, wetPatches)' : '1.0'};
    roughnessFactor *= mix(presetRoughness, mix(.57, .19, wetPatches), roadWeather.x);
    diffuseColor.rgb *= mix(1.0, mix(.83, .65, wetPatches), roadWeather.x);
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

const roadLightingContribution = (wetPreset: boolean) => /* glsl */`
  if (roadWeather.x > 0.0) {
    reflectedLight.indirectSpecular *= 1.0 + roadWeather.x * .55 + roadSprayFilm * .20;
  }
  vec3 roadOffset = vRoadWorld - roadLightOrigin;
  vec2 roadForward = roadLightShape.xy;
  vec2 roadAcross = vec2(-roadForward.y, roadForward.x);
  float roadLongitudinal = dot(roadOffset.xz, roadForward);
  float roadLateral = dot(roadOffset.xz, roadAcross);
  if (roadLightStrengths.w > 0.0 && abs(roadLongitudinal) < 41.0 && abs(roadLateral) < 7.0) {
    float roadHeight = 1.0 - smoothstep(.22, 1.15, abs(roadOffset.y - roadLongitudinal * roadLightStrengths.z));
    float headDistance = roadLongitudinal - roadLightShape.z;
    float headPool = smoothstep(.35, 4.2, headDistance) * (1.0 - smoothstep(13.5, 37.0, headDistance));
    headPool *= roadBeam(roadLateral, roadLightShape.w + .025 * max(0.0, headDistance), .57 + .115 * max(0.0, headDistance));
    float tailDistance = -roadLongitudinal - roadLightShape.z;
    float tailPool = smoothstep(-.18, .7, tailDistance) * (1.0 - smoothstep(1.6, 6.1, tailDistance));
    tailPool *= roadBeam(roadLateral, roadLightShape.w, .34 + .22 * max(0.0, tailDistance));
    reflectedLight.directDiffuse += diffuseColor.rgb * roadHeight * (
      vec3(.68, .82, 1.0) * headPool * roadLightStrengths.y * .94
      + vec3(1.0, .037, .017) * tailPool * roadLightStrengths.x * 1.48);
  }

  #ifdef ${REFLECTION_DEFINE}
    vec3 roadToCamera = cameraPosition - vRoadWorld;
    float roadViewDistance2 = dot(roadToCamera, roadToCamera);
    if (roadViewDistance2 < 3600.0) {
      vec3 roadView = normalize(roadToCamera);
      vec3 roadNormal = transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
      vec3 roadRay = reflect(-roadView, roadNormal);
      vec3 rayAcross = cross(roadNormal, roadRay);
      rayAcross *= inversesqrt(max(dot(rayAcross, rayAcross), .0001));
      vec3 rayAlong = cross(roadRay, rayAcross);
      float grazing = 1.0 - max(0.0, dot(roadNormal, roadView));
      float reflectionMask = (1.0 - smoothstep(900.0, 3600.0, roadViewDistance2))
        * mix(.21, .78, grazing * grazing) * (mix(.28, 1.0, roadWetness) + roadSprayFilm * .20)
        * ${wetPreset ? '1.0' : 'roadWeather.x'};
      vec3 localReflection = vec3(0.0);
      for (int i = 0; i < ${FIXTURE_LIMIT}; i++) {
        vec4 fixture = roadFixturePositions[i];
        if (fixture.w > 0.0) {
          localReflection += roadFixtureColors[i] * fixture.w
            * roadReflection(fixture.xyz, roadRay, rayAcross, rayAlong, vec2(.41, .71), 34.0) * .46;
        }
      }
      if (roadLightStrengths.w > 0.0 && abs(roadLongitudinal) > roadLightShape.z - .35) {
        bool front = roadLongitudinal > 0.0;
        float lampEnd = front ? roadLightShape.z : -roadLightShape.z;
        vec2 lampCenter = roadLightOrigin.xz + lampEnd * roadForward;
        vec2 lampSide = roadAcross * roadLightShape.w;
        float lampHeight = roadLightOrigin.y + .54 + lampEnd * roadLightStrengths.z;
        vec2 left = lampCenter - lampSide;
        vec2 right = lampCenter + lampSide;
        float lampReflection =
          roadReflection(vec3(left.x, lampHeight, left.y), roadRay, rayAcross, rayAlong, vec2(.19, .32), 9.0)
          + roadReflection(vec3(right.x, lampHeight, right.y), roadRay, rayAcross, rayAlong, vec2(.19, .32), 9.0);
        vec3 lampColor = front ? vec3(.54, .72, 1.0) * .39
          : vec3(1.0, .042, .018) * (.20 + .78 * roadLightStrengths.x);
        localReflection += lampColor * lampReflection * roadLightStrengths.w;
      }
      totalEmissiveRadiance += min(vec3(.42), localReflection * reflectionMask);
    }
  #endif
`;
