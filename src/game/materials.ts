import * as THREE from 'three';
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
import {publicUrl} from './urls';
import type {TrackId} from './content';
import type {RoadLighting} from './road-lighting';

const surfaces = new Map<string, THREE.Texture>();
const sharedSurfaces=['ground-color.png','ground-normal.png','water-normal.png','../road/asphalt-diff.jpg','../road/asphalt-rough.jpg','../road/asphalt-norm.jpg'];
const coastSurfaces=['ground-rough.png','grass-color.png','foliage-color.png','foliage-normal.png','bark-color.jpg','bark-normal.png','../biomes/med-plaster-diff.webp','../biomes/med-plaster-norm.webp','../biomes/terracotta-roof-diff.webp','../biomes/terracotta-roof-norm.webp'];
const forestSurfaces=['ground-rough.png','grass-color.png','foliage-color.png','foliage-normal.png','bark-color.jpg','bark-normal.png','../biomes/forest-floor-diff.webp','../biomes/forest-floor-norm.webp','../biomes/forest-floor-rough.webp'];
const alpineSurfaces=['foliage-color.png','foliage-normal.png','../biomes/alpine-snow-diff.webp','../biomes/alpine-snow-norm.webp','../biomes/alpine-rock-diff.webp','../biomes/alpine-rock-norm.webp'];
const canyonSurfaces=['../biomes/canyon-sandstone-diff.webp','../biomes/canyon-sandstone-norm.webp'];
const desertSurfaces=['../biomes/salt-crust-diff.webp','../biomes/salt-crust-norm.webp'];
const pendingSurfaces=new Map<string,Promise<void>>();

let compressed:KTX2Loader|undefined;
export function configureSurfaceLoader(renderer:THREE.WebGLRenderer) {
  if (!import.meta.env.PROD || typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return;
  compressed?.dispose();
  const loader = new KTX2Loader().setWorkerLimit(2).detectSupport(renderer);
  compressed = Object.values(loader.workerConfig).some(Boolean) ? loader : undefined;
}
async function loadSurface(loader:THREE.TextureLoader, name:string) {
  const url = publicUrl('assets/surfaces/'+name);
  if (!import.meta.env.PROD) return loader.loadAsync(url);
  if (name.startsWith('../road/') || name.startsWith('../biomes/')) return loader.loadAsync(url);
  const stem = url.slice(0,url.lastIndexOf('.'));
  if (compressed) {
    try { return await compressed.loadAsync(stem+'.ktx2'); }
    catch { /* Image fallback also works when worker creation or WASM is restricted. */ }
  }
  return loader.loadAsync(stem+'.webp');
}
export async function loadSurfaceAssets(track:TrackId) {
  const loader=new THREE.TextureLoader();
  const extra=track==='coast'?coastSurfaces
    :track==='forest'?forestSurfaces
    :track==='alpine'?alpineSurfaces
    :track==='canyon'?canyonSurfaces
    :track==='desert'?desertSurfaces:[];
  const names=extra.length?[...sharedSurfaces,...extra]:sharedSurfaces;
  await Promise.all(names.map(name=>{
    if(surfaces.has(name))return;
    const pending=pendingSurfaces.get(name);
    if(pending)return pending;
    const request=loadSurface(loader,name).then(texture=>{
      texture.colorSpace=(name.includes('color')||name.includes('diff'))?THREE.SRGBColorSpace:THREE.NoColorSpace;
      texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
      texture.anisotropy=8;
      surfaces.set(name,texture);
    }).finally(()=>pendingSurfaces.delete(name));
    pendingSurfaces.set(name,request);
    return request;
  }));
}
export function hasSurface(name: string) { return surfaces.has(name); }
export function surface(name: string) { const texture=surfaces.get(name);if(!texture)throw new Error(`Surface not loaded: ${name}`);return texture; }
export function tiled(name: string, x: number, y=x) { const texture=surface(name).clone();texture.repeat.set(x,y);texture.userData.worldTexture=true;return texture; }
export function random(seed: number) {return () => {seed=(Math.imul(1664525,seed)+1013904223)|0;return (seed>>>0)/4294967296;};}

/** Aggregate albedo, relief and patchy roughness share the same physical texel scale. */
export function asphaltMaterial(length: number, width: number, wet: boolean, lighting: RoadLighting) {
  const map=surface('../road/asphalt-diff.jpg').clone();
  const roughnessMap=surface('../road/asphalt-rough.jpg').clone();
  let normalMap:THREE.Texture;
  if(hasSurface('../road/asphalt-norm.jpg')){
    normalMap=surface('../road/asphalt-norm.jpg').clone();
  }else{
    const size=256,rng=random(781),heights=new Float32Array(size*size);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++) heights[y*size+x]=rng()*.72+Math.sin(x*.09+y*.08)*.2;
    const normalCanvas=document.createElement('canvas');normalCanvas.width=normalCanvas.height=size;
    const nc=normalCanvas.getContext('2d')!,np=nc.createImageData(size,size);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const dx=heights[y*size+(x+1)%size]-heights[y*size+(x+size-1)%size];
      const dy=heights[((y+1)%size)*size+x]-heights[((y+size-1)%size)*size+x];
      np.data.set([THREE.MathUtils.clamp(Math.round(128+dx*82),0,255),THREE.MathUtils.clamp(Math.round(128+dy*82),0,255),238,255],(y*size+x)*4);
    }
    nc.putImageData(np,0,0);
    normalMap=new THREE.CanvasTexture(normalCanvas);
  }
  map.colorSpace=THREE.SRGBColorSpace;
  for(const texture of [map,normalMap,roughnessMap]){
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.repeat.set(width/6.5,length/6.5);
    texture.anisotropy=8;
    texture.userData.worldTexture=true;
  }
  const material=new THREE.MeshPhysicalMaterial({
    map,normalMap,normalScale:new THREE.Vector2(wet?.28:.24,wet?.28:.24),roughnessMap,
    roughness:wet?.68:.96,metalness:0,clearcoat:wet?.36:0,
    clearcoatRoughness:.24,envMapIntensity:wet?.95:.52,
  });
  lighting.attach(material);
  return material;
}

export function terrainMaterial() {
  const material=new THREE.MeshStandardMaterial({color:'#d3c8b1',roughness:1,roughnessMap:surface('ground-rough.png'),normalMap:surface('ground-normal.png'),normalScale:new THREE.Vector2(.64,.64)});
  material.onBeforeCompile=shader=>{
    shader.uniforms.rockSurface={value:surface('ground-color.png')};
    shader.uniforms.grassSurface={value:surface('grass-color.png')};
    shader.uniforms.uHazeColor={value:new THREE.Color('#c2d7e4')};
    shader.vertexShader='varying vec3 vTerrainWorld; varying vec3 vTerrainNormal;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvTerrainWorld=(modelMatrix*vec4(position,1.)).xyz;vTerrainNormal=normalize(mat3(modelMatrix)*normal);');
    shader.fragmentShader='uniform sampler2D rockSurface; uniform sampler2D grassSurface; uniform vec3 uHazeColor; varying vec3 vTerrainWorld; varying vec3 vTerrainNormal;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 weights=pow(abs(normalize(vTerrainNormal)),vec3(4.));weights/=max(.001,weights.x+weights.y+weights.z);
      vec3 rock=texture2D(rockSurface,vTerrainWorld.zy*.095).rgb*weights.x+texture2D(rockSurface,vTerrainWorld.xz*.095).rgb*weights.y+texture2D(rockSurface,vTerrainWorld.xy*.095).rgb*weights.z;
      vec3 rockMacro=texture2D(rockSurface,vTerrainWorld.xz*.016).rgb;
      rock=mix(rock,rockMacro,.24);
      float strata=.88+.16*smoothstep(-.55,.65,sin(vTerrainWorld.y*.85+sin(vTerrainWorld.x*.024+vTerrainWorld.z*.019)*2.4));
      rock*=mix(strata,1.,smoothstep(.65,.92,vTerrainNormal.y));
      vec3 grass=texture2D(grassSurface,vTerrainWorld.xz*.065).rgb*vec3(.78,.72,.49);
      vec3 dryGrass=grass*vec3(1.12,.98,.78);
      float macroPatch=.5+.5*sin(vTerrainWorld.x*.013+sin(vTerrainWorld.z*.015)*1.7)*cos(vTerrainWorld.z*.011);
      grass=mix(grass,dryGrass,smoothstep(.35,.78,macroPatch)*.55);
      float cover=smoothstep(.62,.92,vTerrainNormal.y)*smoothstep(-4.,18.,vTerrainWorld.y);
      float variation=.84+.11*sin(vTerrainWorld.x*.021+sin(vTerrainWorld.z*.017)*2.)+.06*sin(vTerrainWorld.x*.13+vTerrainWorld.z*.11);
      diffuseColor.rgb*=mix(rock*1.18,grass,cover*(.56+.20*sin(vTerrainWorld.z*.037)*sin(vTerrainWorld.x*.031)))*variation;
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
      #include <fog_fragment>
      float aerialDist=smoothstep(150.,920.,length(cameraPosition-vTerrainWorld));
      float aerialElev=1.-smoothstep(15.,180.,vTerrainWorld.y)*.32;
      gl_FragColor.rgb=mix(gl_FragColor.rgb,uHazeColor,clamp(aerialDist*aerialElev*.40,0.,.44));
    `);
  };
  material.customProgramCacheKey=()=> 'apex-triplanar-terrain-v3';
  return material;
}

export function signTexture(text: string, accent='#ff633b', sub='APEX MOTORSPORT') {
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=256;const c=canvas.getContext('2d')!;
  c.fillStyle='#101a20';c.fillRect(0,0,1024,256);c.fillStyle=accent;c.fillRect(0,0,14,256);c.fillRect(0,240,1024,16);
  c.textAlign='center';c.fillStyle='#eff2eb';c.font='700 92px Rajdhani, sans-serif';c.fillText(text,512,137);c.fillStyle=accent;c.font='500 28px Inter, sans-serif';c.fillText(sub,512,195);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8;return texture;
}
