import * as THREE from 'three';
import type {RenderSystem} from '../../src/game/renderer';

// Working-set estimate for the current Three.js asset formats. Count initialized
// Three.js targets separately and deduplicate texture sources and shared buffers.
export function estimateWorkingSet(render:RenderSystem){
  const renderer=render.renderer;
  const textures=new Set<THREE.Texture>();
  const renderTargets=new Set<THREE.RenderTarget>([
    render.composer.renderTarget1,render.composer.renderTarget2,
    render.ao.gtaoRenderTarget,render.ao.pdRenderTarget,
    render.bloom.renderTargetBright,...render.bloom.renderTargetsHorizontal,...render.bloom.renderTargetsVertical,
  ]);
  const ao=render.ao as typeof render.ao & {normalRenderTarget?:THREE.WebGLRenderTarget};
  if(ao.normalRenderTarget)renderTargets.add(ao.normalRenderTarget);
  const probe=render.probes.get(render.scene);
  if(probe)renderTargets.add(probe);
  for(const texture of [render.scene.environment,render.scene.background,render.ao.gtaoNoiseTexture,render.ao.pdNoiseTexture]){
    if(texture instanceof THREE.Texture)textures.add(texture);
  }

  const geometryArrays=new Set<ArrayBufferView>();
  const attribute=(value:THREE.BufferAttribute|THREE.InterleavedBufferAttribute)=>{
    geometryArrays.add('data' in value?value.data.array:value.array);
  };
  const material=(value:THREE.Material)=>{
    for(const property of Object.values(value))if(property instanceof THREE.Texture)textures.add(property);
    if(value instanceof THREE.ShaderMaterial){
      for(const uniform of Object.values(value.uniforms))if(uniform.value instanceof THREE.Texture)textures.add(uniform.value);
    }
  };
  render.scene.traverse(object=>{
    if(object instanceof THREE.Light&&'shadow' in object){
      const shadow=(object as THREE.DirectionalLight).shadow;
      if(shadow.map)renderTargets.add(shadow.map);
      if(shadow.mapPass)renderTargets.add(shadow.mapPass);
    }
    if(!(object instanceof THREE.Mesh||object instanceof THREE.Points||object instanceof THREE.Line))return;
    const geometry:THREE.BufferGeometry=object.geometry;
    for(const property of Object.values(geometry.attributes))attribute(property);
    if(object.geometry.index)attribute(object.geometry.index);
    if(object instanceof THREE.InstancedMesh){
      attribute(object.instanceMatrix);
      if(object.instanceColor)attribute(object.instanceColor);
    }
    for(const entry of Array.isArray(object.material)?object.material:[object.material])material(entry);
  });

  const pixelBytes=(texture:THREE.Texture)=>{
    const channels=texture.format===THREE.RedFormat?1:texture.format===THREE.RGFormat?2:4;
    const component=texture.type===THREE.FloatType?4:texture.type===THREE.HalfFloatType?2:1;
    return channels*component;
  };
  const gl=renderer.getContext() as WebGL2RenderingContext;
  const sampleLimit=gl.getParameter(gl.MAX_SAMPLES) as number;
  let targetBytes=0;
  for(const target of renderTargets){
    if(!renderer.properties.has(target))continue;
    const area=target.width*target.height*target.depth;
    let color=0;
    for(const texture of target.textures){
      textures.delete(texture);
      color+=pixelBytes(texture);
    }
    if(target.depthTexture)textures.delete(target.depthTexture);
    const depth=target.depthBuffer?4:0;
    targetBytes+=area*(color+depth)*(1+Math.min(target.samples,sampleLimit));
  }

  const seen=new Map<THREE.Texture['source'],Set<string>>();
  let textureBytes=0;
  for(const texture of textures){
    if(!renderer.properties.has(texture))continue;
    const image=texture.image as {width?:number;height?:number;depth?:number}|null;
    const key=[texture.format,texture.type,texture.colorSpace,texture.generateMipmaps,texture.flipY,texture.premultiplyAlpha,texture.minFilter,texture.magFilter,texture.wrapS,texture.wrapT,texture.anisotropy].join(':');
    const variants=seen.get(texture.source)??new Set<string>();
    if(variants.has(key)||!image?.width||!image.height)continue;
    variants.add(key);seen.set(texture.source,variants);
    if(texture instanceof THREE.CompressedTexture && texture.mipmaps?.length){
      for(const level of texture.mipmaps)textureBytes+=level.data.byteLength;
      continue;
    }
    textureBytes+=Math.ceil(image.width*image.height*(image.depth??1)*pixelBytes(texture)*(texture.generateMipmaps?4/3:1));
  }
  let geometryBytes=0;
  for(const array of geometryArrays)geometryBytes+=array.byteLength;
  const size=renderer.getDrawingBufferSize(new THREE.Vector2());
  const defaultSamples=gl.getParameter(gl.SAMPLES) as number;
  const framebufferBytes=size.x*size.y*8*(1+defaultSamples);
  return {bytes:geometryBytes+textureBytes+targetBytes+framebufferBytes,
    geometryBytes,textureBytes,targetBytes,framebufferBytes,
    scope:'Active scene and initialized renderer targets, estimated. Excludes inactive caches, driver overhead, and browser compositor.'};
}
