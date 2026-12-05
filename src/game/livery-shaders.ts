import type {Color, MeshStandardMaterial, WebGLProgramParametersWithUniforms} from 'three';

// Three keeps the shader callback and cache key on the material. Save the factory
// hooks so removing the last graphic also removes the shader variant.
export function materialShader(
  material: MeshStandardMaterial,
  key: string,
  modify: (shader: WebGLProgramParametersWithUniforms) => void,
) {
  const originalCompile = material.onBeforeCompile;
  const originalKey = material.customProgramCacheKey;
  const originalSignature = originalKey.call(material);
  const compile: typeof material.onBeforeCompile = (shader, renderer) => {
    originalCompile.call(material, shader, renderer);
    modify(shader);
  };
  const cacheKey = () => `${originalSignature}|${key}`;
  let active = false;

  return (enabled: boolean) => {
    if (active === enabled) return;
    material.onBeforeCompile = enabled ? compile : originalCompile;
    material.customProgramCacheKey = enabled ? cacheKey : originalKey;
    material.needsUpdate = true;
    active = enabled;
  };
}

const artwork = /* glsl */ `
  varying vec3 vLiveryPosition;
  varying vec3 vLiveryNormal;
  uniform vec3 liveryCenter;
  uniform vec3 liveryHalfSize;
  uniform int liveryStripe;
  uniform vec3 liveryStripeColor;
  uniform int liveryDecal;

  float liveryInk(float d) {
    float edge = max(.005, fwidth(d) * .65);
    return 1.0 - smoothstep(-edge, edge, d);
  }

  float liveryLine(vec2 p, vec2 a, vec2 b, float width) {
    vec2 ab = b - a;
    return length(p - a - ab * clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0)) - width;
  }

  vec4 liveryMark(vec2 p) {
    const vec3 chalk = vec3(.91, .90, .82);
    const vec3 charcoal = vec3(.013, .020, .030);
    const vec3 orange = vec3(.96, .156, .041);

    // Original game insignia, with a summit, crossbar and warm offset stroke.
    if (liveryDecal == 1) {
      vec2 q = abs(p) - vec2(.81, .44);
      float badge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - .035;
      float peak = min(liveryLine(p, vec2(-.62, -.26), vec2(-.18, .27), .055),
                       liveryLine(p, vec2(-.18, .27), vec2(.27, -.26), .055));
      float crossbar = liveryLine(p, vec2(-.41, -.12), vec2(.03, -.12), .041);
      float dash = liveryLine(p, vec2(.35, -.26), vec2(.67, .22), .059);
      vec3 color = mix(charcoal, chalk, liveryInk(min(peak, crossbar)));
      return vec4(mix(color, orange, liveryInk(dash)), liveryInk(badge));
    }

    if (liveryDecal == 2) {
      vec2 q = vec2(p.x + .27 - p.y * .12, p.y);
      float zero = abs(length(q / vec2(.18, .31)) - 1.0) * .18 - .036;
      float seven = min(liveryLine(p, vec2(.08, .28), vec2(.43, .28), .040),
                        liveryLine(p, vec2(.43, .28), vec2(.19, -.28), .040));
      float ring = abs(length(p) - .75) - .022;
      return vec4(mix(chalk, charcoal, liveryInk(min(ring, min(zero, seven)))), liveryInk(length(p) - .85));
    }

    float forward = liveryInk(liveryLine(vec2(abs(p.x), p.y), vec2(0.0, .58), vec2(.65, .08), .10));
    float trailing = liveryInk(liveryLine(vec2(abs(p.x), p.y), vec2(0.0, .13), vec2(.65, -.37), .095));
    return vec4(mix(orange, chalk, forward), max(forward, trailing));
  }
`;

export function projectPaintArtwork(shader: WebGLProgramParametersWithUniforms) {
  shader.vertexShader = /* glsl */ `
    varying vec3 vLiveryPosition;
    varying vec3 vLiveryNormal;
  ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
    #include <begin_vertex>
    vLiveryPosition = position;
    vLiveryNormal = objectNormal;
  `);

  shader.fragmentShader = artwork + shader.fragmentShader
    .replace('#include <map_fragment>', /* glsl */ `
      #include <map_fragment>
      vec3 liveryPosition = vLiveryPosition - liveryCenter;
      vec3 liveryNormal = normalize(vLiveryNormal);
      float liveryOpacity = 0.0;
      float liveryTexture = 1.0;
      #ifdef USE_MAP
        liveryTexture = dot(sampledDiffuseColor.rgb, vec3(.2126, .7152, .0722));
      #endif

      if (liveryStripe > 0) {
        float x = abs(liveryPosition.x) / liveryHalfSize.x;
        float stripeDistance = liveryStripe == 1 ? x - .115 : abs(x - .098) - .061;
        float upper = smoothstep(.01, .46, liveryNormal.y);
        float end = smoothstep(.49, .83, abs(liveryNormal.z)) * smoothstep(-.90, -.63, liveryPosition.y / liveryHalfSize.y);
        float stripe = liveryInk(stripeDistance) * max(upper, end);
        diffuseColor.rgb = mix(diffuseColor.rgb, liveryStripeColor * liveryTexture, stripe);
        liveryOpacity = stripe;
      }

      if (liveryDecal > 0) {
        vec2 hood = (liveryPosition.xz - vec2(liveryHalfSize.x * .33, liveryHalfSize.z * .62)) / .30;
        vec2 door = (vec2(-liveryPosition.z * sign(liveryNormal.x), liveryPosition.y) - vec2(.04, -liveryHalfSize.y * .22)) / .24;
        vec4 hoodMark = liveryMark(hood);
        vec4 doorMark = liveryMark(door);
        hoodMark.a *= smoothstep(.34, .66, liveryNormal.y);
        doorMark.a *= smoothstep(.68, .90, abs(liveryNormal.x)) * smoothstep(.48, .78, abs(liveryPosition.x) / liveryHalfSize.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, hoodMark.rgb * liveryTexture, hoodMark.a);
        diffuseColor.rgb = mix(diffuseColor.rgb, doorMark.rgb * liveryTexture, doorMark.a);
        liveryOpacity = max(liveryOpacity, max(hoodMark.a, doorMark.a));
      }
    `)
    .replace('#include <roughnessmap_fragment>', /* glsl */ `
      #include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, .37, liveryOpacity * .85);
    `)
    .replace('#include <metalnessmap_fragment>', /* glsl */ `
      #include <metalnessmap_fragment>
      metalnessFactor = mix(metalnessFactor, .17, liveryOpacity);
    `);
}

export function texturedWheelAccent(material: MeshStandardMaterial, color: Color) {
  // These two legacy models share the wheel material with the tire and rotor.
  // Select their alloy UV islands while preserving the surrounding atlas.
  const bmw = material.name === 'BMW wheel';
  const mask = bmw
    ? 'step(.51, vMapUv.x) * step(vMapUv.y, .51)'
    : '1.0 - smoothstep(.95, 1.02, length((vMapUv - vec2(.446, .155)) / vec2(.164, .177)))';

  return materialShader(material, bmw ? 'livery-bmw-alloy' : 'livery-lf-alloy', shader => {
    shader.uniforms.liveryWheelColor = {value: color};
    shader.fragmentShader = 'uniform vec3 liveryWheelColor;\n' + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      #include <map_fragment>
      #ifdef USE_MAP
        float liveryAlloy = ${mask};
        float alloyShade = dot(sampledDiffuseColor.rgb, vec3(.2126, .7152, .0722));
        diffuseColor.rgb = mix(diffuseColor.rgb, liveryWheelColor * mix(.60, 1.0, sqrt(alloyShade)), liveryAlloy);
      #endif
    `);
  });
}
