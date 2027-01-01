import * as THREE from 'three';

export interface InteriorParallaxOptions {
  tag: string;
  roomWidth?: number;
  roomHeight?: number;
  /** How strongly to blend procedural 3D rooms over any existing emissiveMap (0..1). */
  strength?: number;
  /** Warm bias (0 = cool/mixed office, 1 = warm tungsten apartments). */
  warmBias?: number;
}

/**
 * Ray-cast 3D interior-mapping shader for skyscraper glass facades.
 * Zero extra geometry or draw calls: projects a 3D box room (back wall, ceiling strip light,
 * floor, side walls, subtle blinds) behind every window pane plus Fresnel exterior glass sheen.
 */
export function applyInteriorParallaxShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  options: InteriorParallaxOptions,
) {
  const roomW = (options.roomWidth ?? 3.6).toFixed(2);
  const roomH = (options.roomHeight ?? 3.4).toFixed(2);
  const strength = (options.strength ?? .95).toFixed(3);
  const warmBias = (options.warmBias ?? .52).toFixed(3);

  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vCityWorldPos;\nvarying vec3 vCityWorldNormal;\nvarying vec2 vCityFaceUv;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */`
        #include <worldpos_vertex>
        vCityWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCityWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        vCityFaceUv = uv;
      `,
    );
    shader.fragmentShader = /* glsl */`
      varying vec3 vCityWorldPos;
      varying vec3 vCityWorldNormal;
      varying vec2 vCityFaceUv;

      float cityHash21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * .1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      vec4 cityInteriorRoom(vec3 worldPos, vec3 worldNormal, vec2 faceUv, out float glassMask) {
        vec3 N = normalize(worldNormal);
        float verticalWall = 1.0 - smoothstep(.30, .55, abs(N.y));
        if (verticalWall <= .001) {
          glassMask = 0.0;
          return vec4(0.0);
        }
        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 T = normalize(cross(up, N));
        vec3 B = cross(N, T);

        // Snap room grid cleanly to per-building face UVs so windows never get sliced mid-pane at corners.
        float uCoord = faceUv.x * (12.0 / ${roomW});
        float vCoord = faceUv.y * (24.0 / ${roomH});
        vec2 cell = floor(vec2(uCoord, vCoord));
        vec2 local = fract(vec2(uCoord, vCoord));

        // Solid architectural corner piers along vertical face edges & roofline parapet.
        float cornerEdge = smoothstep(.02, .11, faceUv.x) * (1.0 - smoothstep(.0, .10, fwidth(N.x) + fwidth(N.z)));
        float baseFloor = smoothstep(.04, .12, faceUv.y);
        // Crisp architectural spandrel floor slabs & vertical aluminum mullions.
        float paneX = smoothstep(.06, .10, local.x) * (1.0 - smoothstep(.90, .94, local.x));
        float paneY = smoothstep(.14, .19, local.y) * (1.0 - smoothstep(.90, .94, local.y));
        float centerBar = 1.0 - smoothstep(.018, .036, abs(local.x - .5)) * .55;
        glassMask = paneX * paneY * verticalWall * cornerEdge * baseFloor;
        if (glassMask <= .001) return vec4(0.0);

        // Ray-cast from camera into unit 3D room [0,1]^3 behind the facade pane.
        vec3 V = normalize(worldPos - cameraPosition);
        vec3 ray = vec3(dot(V, T), dot(V, B), max(.14, dot(V, -N)));
        vec3 pos = vec3(local.x, local.y, 0.0);
        float tx = (ray.x > 0.0 ? 1.0 - pos.x : -pos.x) / (abs(ray.x) > .001 ? ray.x : .001);
        float ty = (ray.y > 0.0 ? 1.0 - pos.y : -pos.y) / (abs(ray.y) > .001 ? ray.y : .001);
        float tz = 1.0 / ray.z;
        float tHit = min(min(tx, ty), tz);
        vec3 hit = clamp(pos + ray * tHit, 0.0, 1.0);

        // Per-room deterministic seed keyed by cell + facade plane offset.
        float planeId = floor(dot(worldPos, N) * .25);
        float seed = cityHash21(cell + vec2(planeId * 13.7, planeId * 5.3));
        float seed2 = cityHash21(cell * 1.7 + vec2(41.2, 19.8));
        float lit = step(.42, seed);

        // Room surface shading: ceiling light strip, back wall gradient + desk silhouette, floor & side walls.
        float isBack = step(.96, hit.z);
        float isCeil = step(.96, hit.y) * (1.0 - isBack);
        float isFloor = step(hit.y, .04) * (1.0 - isBack);
        float isSide = 1.0 - max(isBack, max(isCeil, isFloor));

        float depthShade = mix(1.0, .42, hit.z);
        float wallGrad = mix(.38, .92, hit.y);
        float deskBand = 1.0 - smoothstep(.24, .31, hit.y) * .32;
        float backRoom = wallGrad * (1.0 - deskBand * .22) * (.65 + .35 * smoothstep(.05, .35, abs(hit.x - .5)));
        float ceilFixture = smoothstep(.22, .42, hit.x) * (1.0 - smoothstep(.58, .78, hit.x))
          * smoothstep(.18, .35, hit.z) * (1.0 - smoothstep(.65, .88, hit.z));
        float ceilRoom = .48 + ceilFixture * 1.35;
        float floorRoom = .22 * depthShade;
        float sideRoom = mix(.34, .76, hit.y) * depthShade;

        float lum = isBack * backRoom + isCeil * ceilRoom + isFloor * floorRoom + isSide * sideRoom;
        // Subtle half-drawn Venetian blinds on some upper panes.
        float blinds = step(.68, seed2) * smoothstep(.52, .60, local.y) * (.55 + .45 * sin(local.y * 70.0));
        lum *= 1.0 - blinds * .52;

        // Warm tungsten, crisp office white, amber studio, or subtle cyan accent rooms.
        vec3 warmCol = mix(vec3(1.0, .64, .30), vec3(1.0, .82, .56), seed2);
        vec3 coolCol = mix(vec3(.52, .82, 1.0), vec3(.78, .90, 1.0), seed2);
        vec3 accentCol = vec3(.22, .86, 1.0);
        vec3 roomTint = mix(coolCol, warmCol, step(1.0 - ${warmBias}, fract(seed * 7.13)));
        if (seed > .93) roomTint = accentCol;

        vec3 litColor = roomTint * lum * (.52 + .65 * fract(seed * 3.7));
        vec3 unlitColor = vec3(.03, .055, .085) * (.45 + .55 * lum);
        vec3 roomColor = mix(unlitColor, litColor, lit) * (1.0 - centerBar * .15);
        return vec4(roomColor, glassMask);
      }
    ` + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      /* glsl */`
        #include <emissivemap_fragment>
        float cityGlassMask = 0.0;
        vec4 cityRoom = cityInteriorRoom(vCityWorldPos, vCityWorldNormal, vCityFaceUv, cityGlassMask);
        totalEmissiveRadiance = mix(totalEmissiveRadiance, totalEmissiveRadiance * .35 + cityRoom.rgb * 1.15, cityGlassMask * ${strength});
      `,
    ).replace(
      '#include <lights_fragment_end>',
      /* glsl */`
        #include <lights_fragment_end>
        if (cityGlassMask > .01) {
          vec3 cityV = normalize(cameraPosition - vCityWorldPos);
          vec3 cityN = normalize(vCityWorldNormal);
          float cityFresnel = pow(1.0 - max(dot(cityN, cityV), 0.0), 2.8);
          float skyBand = .5 + .5 * sin(vCityWorldPos.y * .045 + vCityWorldPos.x * .018);
          vec3 glassSheen = mix(vec3(.07, .22, .36), vec3(.16, .42, .54), skyBand);
          reflectedLight.indirectSpecular += glassSheen * cityFresnel * cityGlassMask * .62;
        }
      `,
    );
  };
  material.customProgramCacheKey = () => `apex-interior-parallax-${options.tag}`;
}

/**
 * Single-draw-call instanced volumetric light cones for Neon Harbor streetlights & tunnel lamps.
 * Edge-softened by view-angle Fresnel and vertical attenuation so cones dissolve smoothly in mist.
 */
export function createVolumetricLightCones(
  transforms: readonly THREE.Matrix4[],
  colors: readonly THREE.Color[],
) {
  const geo = new THREE.CylinderGeometry(.22, 3.35, 8.0, 12, 1, true);
  // Anchor apex at y=0 so each instance sits directly beneath its lamp bulb.
  geo.translate(0, -4.0, 0);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {},
    vertexShader: /* glsl */`
      varying vec2 vConeUv;
      varying vec3 vConeWorldPos;
      varying vec3 vConeWorldNormal;
      varying vec3 vConeColor;
      void main() {
        vConeUv = uv;
        #ifdef USE_INSTANCING
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vConeWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vConeWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif
        #ifdef USE_INSTANCING_COLOR
          vConeColor = instanceColor;
        #else
          vConeColor = vec3(1.0, .82, .62);
        #endif
        vConeWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vConeUv;
      varying vec3 vConeWorldPos;
      varying vec3 vConeWorldNormal;
      varying vec3 vConeColor;
      void main() {
        vec3 toCam = cameraPosition - vConeWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, .001);
        float edge = pow(abs(dot(normalize(vConeWorldNormal), V)), 1.75);
        // Smooth bright halo near fixture top fading gracefully down to asphalt.
        float vertical = pow(clamp(vConeUv.y, 0.0, 1.0), 1.75) * smoothstep(1.0, .90, vConeUv.y);
        float core = smoothstep(.76, .96, vConeUv.y) * smoothstep(1.0, .95, vConeUv.y) * .45;
        float distFade = smoothstep(3.5, 11.0, dist) * (1.0 - smoothstep(125.0, 250.0, dist));
        float alpha = (vertical + core) * edge * distFade * .20;
        if (alpha <= .001) discard;
        gl_FragColor = vec4(vConeColor * alpha, alpha);
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(geo, material, transforms.length);
  for (let i = 0; i < transforms.length; i++) {
    mesh.setMatrixAt(i, transforms[i]);
    mesh.setColorAt(i, colors[i] ?? new THREE.Color('#ffcf8c'));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.name = 'harbor-volumetric-cones';
  mesh.userData.skipAO = true;
  mesh.userData.skipProbe = true;
  return mesh;
}

/**
 * Animated scrolling LED directional chevron strip for the Floodgate 01 underpass walls.
 */
export function createTunnelChevronMaterial() {
  const time = {value: 0};
  const material = new THREE.ShaderMaterial({
    uniforms: {uTime: time},
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        // Crisp motorsport chevrons scrolling forward along the mounted underpass LED rail.
        float yCentered = abs(vUv.y - .5) * 2.0;
        float phase = fract(vUv.x * 64.0 - uTime * 2.1 + yCentered * .42);
        float chevron = smoothstep(.18, .25, phase) * (1.0 - smoothstep(.38, .46, phase));
        float wave = .62 + .38 * sin(vUv.x * 18.85 - uTime * 3.5);
        float vMask = 1.0 - smoothstep(.72, .96, yCentered);
        vec3 col = mix(vec3(1.0, .62, .22), vec3(1.0, .84, .52), chevron);
        float alpha = chevron * vMask * wave * .78;
        if (alpha <= .01) discard;
        gl_FragColor = vec4(col * 1.25 * alpha, alpha);
      }
    `,
  });
  return {material, time};
}
