import { DepthTexture, ShaderMaterial, UnsignedIntType, Vector2, type PerspectiveCamera, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const photoFilters = ['Original', 'Warm', 'Cool', 'Monochrome'] as const;
export type PhotoFilter = typeof photoFilters[number];

export interface PhotoLensSettings {
  filter: PhotoFilter;
  focusDistance: number;
  depthOfField: number;
}

const fragmentShader = /* glsl */`
  uniform sampler2D tDiffuse;
  uniform sampler2D sceneDepth;
  uniform vec2 texel;
  uniform float cameraNear;
  uniform float cameraFar;
  uniform float focusDistance;
  uniform float depthOfField;
  uniform int photoFilter;
  varying vec2 vUv;

  float viewDistance(vec2 uv) {
    float depth = texture2D(sceneDepth, uv).r;
    return cameraNear * cameraFar / (cameraFar - depth * (cameraFar - cameraNear));
  }

  vec3 focus(vec3 sharp) {
    float distance = viewDistance(vUv);
    float defocus = abs(1.0 - focusDistance / max(distance, cameraNear));
    float radius = depthOfField * smoothstep(.085, .86, defocus) * clamp(.015 / texel.y, 4.0, 22.0);
    if (radius < .55) return sharp;

    // Concentric taps approximate a circular aperture. Reject foreground samples
    // before they can pull an in-focus car's edges into the distant background.
    vec3 color = sharp;
    float totalWeight = 1.0;
    for (int tap = 0; tap < 12; tap++) {
      float index = float(tap) + .5;
      float angle = index * 2.39996323;
      vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(index / 12.0) * radius * texel;
      vec2 uv = clamp(vUv + offset, texel * .5, 1.0 - texel * .5);
      float weight = smoothstep(.62, .93, viewDistance(uv) / distance);
      color += texture2D(tDiffuse, uv).rgb * weight;
      totalWeight += weight;
    }
    return color / totalWeight;
  }

  void main() {
    vec3 color = texture2D(tDiffuse, vUv).rgb;
    if (depthOfField > 0.0) color = focus(color);
    float light = dot(color, vec3(.2126, .7152, .0722));
    if (photoFilter == 1) {
      color *= mix(vec3(1.08, 1.01, .83), vec3(1.14, 1.035, .89), smoothstep(.08, .8, light));
      color = mix(vec3(light), color, 1.07);
    } else if (photoFilter == 2) {
      color *= mix(vec3(.82, 1.035, 1.18), vec3(.94, 1.015, 1.14), smoothstep(.08, .8, light));
      color = mix(vec3(light), color, .92);
    } else if (photoFilter == 3) {
      float grey = dot(color, vec3(.31, .63, .06));
      color = vec3(grey * mix(.79, 1.12, smoothstep(.05, .58, grey)));
    }
    gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
  }
`;

/** Operates on linear scene color immediately before the game's output pass. */
export class PhotoLensPass extends ShaderPass {
  private readonly depthTargets = new Set<WebGLRenderTarget>();
  private settings: PhotoLensSettings | null = null;

  constructor(private readonly camera: PerspectiveCamera) {
    super(new ShaderMaterial({
      name: 'APEX Photo Lens',
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        tDiffuse: { value: null }, sceneDepth: { value: null }, texel: { value: new Vector2(1, 1) },
        cameraNear: { value: .1 }, cameraFar: { value: 3500 }, focusDistance: { value: 8 },
        depthOfField: { value: 0 }, photoFilter: { value: 0 },
      },
      vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader,
    }));
    this.enabled = false;
  }

  setLens(settings: PhotoLensSettings | null) {
    this.settings = settings;
    this.enabled = settings !== null;
    this.needsSwap = !!settings && (settings.depthOfField > 0 || settings.filter !== 'Original');
    if (!settings?.depthOfField) this.releaseDepth();
  }

  /** Call before RenderPass draws so that it writes depth alongside scene color. */
  prepare(target: WebGLRenderTarget) {
    if (!this.settings?.depthOfField || target.depthTexture) return;
    target.dispose();
    target.depthTexture = new DepthTexture(target.width, target.height, UnsignedIntType);
    this.depthTargets.add(target);
  }

  override setSize(width: number, height: number) {
    this.uniforms.texel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget, delta: number, maskActive: boolean) {
    const settings = this.settings;
    if (!settings || !this.needsSwap) return;
    this.uniforms.sceneDepth.value = readBuffer.depthTexture;
    this.uniforms.cameraNear.value = this.camera.near;
    this.uniforms.cameraFar.value = this.camera.far;
    this.uniforms.focusDistance.value = settings.focusDistance;
    this.uniforms.depthOfField.value = readBuffer.depthTexture ? settings.depthOfField : 0;
    this.uniforms.photoFilter.value = photoFilters.indexOf(settings.filter);
    super.render(renderer, writeBuffer, readBuffer, delta, maskActive);
  }

  private releaseDepth() {
    this.uniforms.sceneDepth.value = null;
    for (const target of this.depthTargets) {
      // Disposing the target releases its depth texture and reconnects the
      // standard depth renderbuffer when the composer next allocates it.
      target.dispose();
      target.depthTexture = null;
    }
    this.depthTargets.clear();
  }

  override dispose() {
    this.releaseDepth();
    super.dispose();
  }
}
