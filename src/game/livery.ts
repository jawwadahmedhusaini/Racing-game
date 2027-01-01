import {Box3, Color, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Vector3} from 'three';
import type {CarModel} from './car';
import {materialShader, projectPaintArtwork, texturedWheelAccent} from './livery-shaders';

export const liveryFinishes = ['gloss', 'matte', 'metallic', 'pearlescent'] as const;
export const liveryStripes = ['none', 'single', 'double'] as const;
export const liveryDecals = ['none', 'apex', 'roundel', 'chevrons'] as const;

export interface Livery {
  color: string;
  finish: typeof liveryFinishes[number];
  stripe: typeof liveryStripes[number];
  stripeColor: string;
  wheelColor: string | null;
  decal: typeof liveryDecals[number];
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function defaultLivery(color: string): Livery {
  return {color: isColor(color) ? color : '#f2f1eb', finish: 'metallic', stripe: 'none', stripeColor: '#f2f1eb', wheelColor: null, decal: 'none'};
}

export function readLivery(value: unknown): Livery | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const {color, finish, stripe, stripeColor, wheelColor, decal} = value as Record<string, unknown>;
  if (!isColor(color)) return null;
  const defaults = defaultLivery(color);
  return {
    color,
    finish: liveryFinishes.find(item => item === finish) ?? defaults.finish,
    stripe: liveryStripes.find(item => item === stripe) ?? defaults.stripe,
    stripeColor: isColor(stripeColor) ? stripeColor : defaults.stripeColor,
    wheelColor: isColor(wheelColor) ? wheelColor : null,
    decal: liveryDecals.find(item => item === decal) ?? defaults.decal,
  };
}

const finishes = {
  gloss: {metalness: .17, roughness: .19, clearcoat: 1, clearcoatRoughness: .09, iridescence: 0},
  matte: {metalness: .06, roughness: .73, clearcoat: 0, clearcoatRoughness: .65, iridescence: 0},
  pearlescent: {metalness: .45, roughness: .23, clearcoat: 1, clearcoatRoughness: .11, iridescence: .68},
};

const wheelUpgradeColors = [null, null, '#b5c6cc', '#d4ac78', '#aab6cb', '#ded7c8'];
const decalIndex = {none: 0, apex: 1, roundel: 2, chevrons: 3};
const stripeIndex = {none: 0, single: 1, double: 2};

interface ColorBinding {
  material: MeshStandardMaterial;
  factoryColor: Color;
}

interface WheelBinding extends ColorBinding {
  tint: Color;
  texturedAccent?: (enabled: boolean) => void;
}

function bindPaint(material: MeshPhysicalMaterial, uniforms: Record<string, {value: unknown}>) {
  const factoryColor = material.color.clone();
  const factoryFinish = {
    metalness: material.metalness, roughness: material.roughness, clearcoat: material.clearcoat,
    clearcoatRoughness: material.clearcoatRoughness, iridescence: material.iridescence,
  };
  const toggleArtwork = materialShader(material, 'livery-paint', shader => {
    Object.assign(shader.uniforms, uniforms);
    projectPaintArtwork(shader);
  });
  return (livery: Livery | null, artwork: boolean) => {
    material.color.copy(factoryColor);
    if (livery) material.color.set(livery.color);
    Object.assign(material, livery && livery.finish !== 'metallic' ? finishes[livery.finish] : factoryFinish);
    toggleArtwork(artwork);
  };
}

function createBindings(car: CarModel) {
  const bodyPaint = new Set([car.paint]);
  const accentPaint = new Set<MeshPhysicalMaterial>();
  const interior = new Map<MeshStandardMaterial, Color>();
  const wheels = new Map<MeshStandardMaterial, WheelBinding>();
  const calipers = new Map<MeshStandardMaterial, Color>();
  const bounds = new Box3();

  car.body.traverse(part => {
    if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
    const material = part.material;
    if (material.name.startsWith('Interior 3')) interior.set(material, material.color.clone());
    if (!(material instanceof MeshPhysicalMaterial)) return;
    if (material.name.startsWith('Paint 2')) accentPaint.add(material);
    if (material !== car.paint && !material.name.startsWith('Paint 1')) return;
    bodyPaint.add(material);
    // buildCar bakes the painted meshes into chassis space before grouping them.
    part.geometry.computeBoundingBox();
    bounds.union(part.geometry.boundingBox!);
  });

  for (const wheel of car.wheels) wheel.traverse(part => {
    if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
    const material = part.material;
    if (material.name === 'Brake' || /caliper/i.test(material.name)) calipers.set(material, material.color.clone());
    const atlas = material.name === 'BMW wheel' || material.name === 'LF wheels';
    const isRim = material.name === 'Rim2' || /^(EXT_RIM|Jantes|rim\.|t_rims_|Wheel$)/i.test(material.name);
    if ((!atlas && !isRim) || wheels.has(material)) return;
    const tint = new Color();
    wheels.set(material, {material, factoryColor: material.color.clone(), tint, texturedAccent: atlas ? texturedWheelAccent(material, tint) : undefined});
  });

  const center = bounds.getCenter(new Vector3());
  const halfSize = bounds.getSize(new Vector3()).multiplyScalar(.5).max(new Vector3(.01, .01, .01));
  const uniforms = {
    liveryCenter: {value: center}, liveryHalfSize: {value: halfSize},
    liveryStripe: {value: 0}, liveryStripeColor: {value: new Color()}, liveryDecal: {value: 0},
  };
  const paint = [...bodyPaint].map(material => bindPaint(material, uniforms));
  const accents = [...accentPaint].map(material => bindPaint(material, uniforms));
  return {uniforms, paint, accents, interior, wheels, calipers};
}

const bindings = new WeakMap<CarModel, ReturnType<typeof createBindings>>();

export function applyLivery(car: CarModel, livery: Livery | null, visualStage = 0) {
  const stage = Math.max(0, Math.min(wheelUpgradeColors.length - 1, Math.floor(visualStage) || 0));
  let state = bindings.get(car);
  if (!state) {
    if (!livery && !stage) return;
    state = createBindings(car);
    bindings.set(car, state);
  }

  const stripe = livery ? stripeIndex[livery.stripe] : 0;
  const decal = livery ? decalIndex[livery.decal] : 0;
  state.uniforms.liveryStripe.value = stripe;
  state.uniforms.liveryDecal.value = decal;
  if (livery) state.uniforms.liveryStripeColor.value.set(livery.stripeColor);
  state.paint.forEach(apply => apply(livery, stripe > 0 || decal > 0));
  state.accents.forEach(apply => apply(null, stripe > 0));

  for (const [material, factoryColor] of state.interior) {
    if (livery) material.color.set(livery.color).multiplyScalar(.55);
    else material.color.copy(factoryColor);
  }
  for (const [material, factoryColor] of state.calipers) {
    material.color.copy(factoryColor);
    if (stage) material.color.set(stage < 3 ? '#e55738' : '#f2a347');
  }

  // Give wheels with a single combined tire mesh an upgrade cue too.
  const wheelColor = livery?.wheelColor ?? wheelUpgradeColors[stage] ?? (stage && !state.calipers.size ? '#b5c6cc' : null);
  for (const {material, factoryColor, tint, texturedAccent} of state.wheels.values()) {
    material.color.copy(factoryColor);
    if (wheelColor) {
      tint.set(wheelColor);
      if (!texturedAccent) material.color.copy(tint);
    }
    texturedAccent?.(wheelColor !== null);
  }
}
