import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {STARTER_CAR_ID,type CarSpec} from './content';
import {publicUrl} from './urls';
import {random} from './materials';
import {wingGeometry} from './aero';
import {AssetCache} from './asset-cache';
import {addVertexSurface,VertexSurfaceMaterial} from './batching';
import {reshapeGeometry,reshapePoint} from './vehicle-shape';
export interface CarModel {group:THREE.Group;body:THREE.Group;wheels:THREE.Group[];dimensions:THREE.Vector3;paint:THREE.MeshPhysicalMaterial;brake:THREE.MeshStandardMaterial;headlamps:THREE.MeshStandardMaterial;flames:THREE.Mesh[];setView:(cockpit:boolean,mounted:boolean)=>void;update:(speed:number,steer:number,drift:number,boost:number,braking:boolean,time:number,acceleration?:number,landing?:number)=>void;dispose:()=>void;}
interface VehicleAsset {template:THREE.Group;prepared:Map<string,CarModel>;}
export function vehicleAssetKey(spec:CarSpec,racing=false){return `${spec.asset??(spec.id==='bmw-m3'?'bmw-m3':spec.shape==='grandtourer'?'solstice-gt':'concept-car')}${racing?'-lod':''}.glb`;}
function disposeAsset(asset:VehicleAsset){
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
  for(const group of [asset.template,...[...asset.prepared.values()].map(c=>c.group)])group.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}});
  for(const m of materials)for(const value of Object.values(m))if(value instanceof THREE.Texture)textures.add(value);
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());asset.prepared.clear();
}
const assets=new AssetCache<VehicleAsset>(async file=>{const model=await new GLTFLoader().loadAsync(publicUrl(`assets/${file}`));model.scene.updateMatrixWorld(true);return {template:model.scene,prepared:new Map()};},disposeAsset);
export async function loadVehicleAsset(spec:CarSpec,racing=false){await assets.load(vehicleAssetKey(spec,racing));}
export function trimVehicleCache(keep:string[]=[]){assets.trim(2,keep);}
export function vehicleCacheStats(){return assets.stats();}

const rearSurfaces=new Map<string,number>();
export function createCar(spec:CarSpec,color=spec.color,racing=false,rival=false):CarModel {
  const lease=assets.acquire(vehicleAssetKey(spec,racing)),asset=lease.value;let source=asset.prepared.get(spec.id);
  try{
    if(!source){source=buildCar(spec,asset.template,spec.color,racing);asset.prepared.set(spec.id,source);}
    if(rival){
      const key=`${spec.id}:rival`;
      let prepared=asset.prepared.get(key);
      if(!prepared){prepared={...source,group:buildRivalLOD(source)};asset.prepared.set(key,prepared);}
      source=prepared;
    }
  }catch(error){lease.release();throw error;}
  const group=source.group.clone(true),materials=new Map<THREE.Material,THREE.Material>();
  group.traverse(o=>{if(o instanceof THREE.Mesh){const clone=(m:THREE.Material)=>{let own=materials.get(m);if(!own){own=m.clone();materials.set(m,own);}return own;};o.material=Array.isArray(o.material)?o.material.map(clone):clone(o.material);}});
  const paint=materials.get(source.paint) as THREE.MeshPhysicalMaterial;paint.color.set(color);
  for(const [original,own] of materials)if(original.name.startsWith('Interior 3'))(own as THREE.MeshStandardMaterial).color.set(color).multiplyScalar(.55);
  return animateCar(group,group.getObjectByName('vehicle-body') as THREE.Group,source.wheels.map(w=>group.getObjectByName(w.name) as THREE.Group),source.dimensions.clone(),paint,materials.get(source.brake) as THREE.MeshStandardMaterial,materials.get(source.headlamps) as THREE.MeshStandardMaterial,spec.suspension,group.getObjectsByProperty('name','boost-flame') as THREE.Mesh[],()=>{materials.forEach(m=>m.dispose());lease.release();});
}

/** Preserve the moving parents and silhouettes while combining opaque rival trim at distance. */
function buildRivalLOD(source:CarModel){
  const group=source.group.clone(true);
  const body=group.getObjectByName(source.body.name)!;
  const wheels=source.wheels.map(wheel=>group.getObjectByName(wheel.name)!);
  const trimMaterial=new RivalTrimMaterial({side:THREE.DoubleSide});
  const pixels=new Map<THREE.Texture,ImageData>();
  for(const parent of [body,...wheels.map(wheel=>wheel.children[0])]){
    const parts=parent.children.filter((object):object is THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>=>{
      if(!(object instanceof THREE.Mesh)||!(object.material instanceof THREE.MeshStandardMaterial))return false;
      const material=object.material,name=material.name;
      return !material.transparent&&material.depthWrite&&material.alphaTest===0&&object.name!=='reverse-lamp'&&
        material!==source.brake&&material!==source.headlamps&&name!=='Glass'&&
        !name.startsWith('Paint 1')&&!name.startsWith('Interior 3');
    });
    if(parts.length<2)continue;
    const geometries=parts.map(mesh=>bakeRivalTrim(mesh,pixels));
    const merged=mergeGeometries(geometries)!;
    geometries.forEach(geometry=>geometry.dispose());
    const lod=new THREE.LOD(),near=new THREE.Group(),far=new THREE.Mesh(merged,trimMaterial);
    lod.userData.batchAO=true;
    far.name='rival-trim';far.receiveShadow=true;
    merged.computeBoundingBox();merged.computeBoundingSphere();
    near.add(...parts);lod.addLevel(near);lod.addLevel(far,18,.15);
    parent.add(lod);
  }
  return group;
}

class RivalTrimMaterial extends VertexSurfaceMaterial {
  override onBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms){
    super.onBeforeCompile(shader);
    shader.vertexShader=`attribute vec3 bakedEmission; varying vec3 vBakedEmission;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nvBakedEmission = bakedEmission;',
    );
    shader.fragmentShader=`varying vec3 vBakedEmission;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += vBakedEmission;',
    );
  }
}

function bakeRivalTrim(mesh:THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>,pixels:Map<THREE.Texture,ImageData>){
  mesh.updateMatrix();
  const source=mesh.geometry;
  const geometry=(source.index?source.toNonIndexed():source.clone()).applyMatrix4(mesh.matrix);
  const material=mesh.material,count=geometry.attributes.position.count;
  addVertexSurface(geometry,material);
  const color=geometry.attributes.color,emission=new THREE.Float32BufferAttribute(new Float32Array(count*3),3);
  const uv=new THREE.Vector2(),sampledColor=new THREE.Color();
  const sample=(texture:THREE.Texture,index:number)=>{
    const attribute=geometry.getAttribute(texture.channel?`uv${texture.channel}`:'uv');
    if(!attribute)return sampledColor.setRGB(1,1,1);
    let data=pixels.get(texture);
    if(!data){
      const image=texture.image as (CanvasImageSource & {width:number;height:number})|null;
      if(!image?.width||!image.height)return sampledColor.setRGB(1,1,1);
      const canvas=document.createElement('canvas');canvas.width=Math.min(image.width,128);canvas.height=Math.min(image.height,128);
      const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      data=ctx.getImageData(0,0,canvas.width,canvas.height);
      pixels.set(texture,data);
      texture.updateMatrix();
    }
    texture.transformUv(uv.set(attribute.getX(index),attribute.getY(index)));
    const x=Math.min(data.width-1,Math.floor(uv.x*data.width)),y=Math.min(data.height-1,Math.floor(uv.y*data.height));
    const offset=(y*data.width+x)*4;
    return sampledColor.setRGB(data.data[offset]/255,data.data[offset+1]/255,data.data[offset+2]/255,texture.colorSpace);
  };
  for(let index=0;index<count;index++){
    if(material.map){
      const c=sample(material.map,index).multiply(material.color);
      color.setXYZ(index,c.r,c.g,c.b);
    }
    const e=material.emissive;
    if(e.r>0||e.g>0||e.b>0){
      const c=material.emissiveMap?sample(material.emissiveMap,index).multiply(e):sampledColor.copy(e);
      c.multiplyScalar(material.emissiveIntensity);
      emission.setXYZ(index,c.r,c.g,c.b);
    }
  }
  for(const name of Object.keys(geometry.attributes))if(!['position','normal','color','surfaceFactors'].includes(name))geometry.deleteAttribute(name);
  geometry.setAttribute('bakedEmission',emission);
  return geometry;
}

// Car Concept by Eric Chadwick / DGG (CC BY 4.0), adapted for this game.
// Model preparation and license details are in scripts/prepare-car.py and ASSET_LICENSES.md.
function buildCar(spec:CarSpec,template:THREE.Group,color=spec.color,racing=false):CarModel {
  const original=!!spec.asset||spec.shape==='grandtourer';
  const group=new THREE.Group(),body=new THREE.Group();group.name=spec.name;body.name='vehicle-body';group.add(body);
  const materials=new Map<THREE.Material,THREE.Material>();
  const wheelMaterials=new Map<THREE.Material,THREE.Material>();
  let paint!:THREE.MeshPhysicalMaterial,brake!:THREE.MeshStandardMaterial,headlamps!:THREE.MeshStandardMaterial;
  const wheelNames=['WheelRearL','WheelRearR','WheelFrontL','WheelFrontR'];
  const wheels=wheelNames.map(name=>{const source=template!.getObjectByName(name)!;const g=new THREE.Group();g.name=name;source.getWorldPosition(g.position);const spin=new THREE.Group();g.add(spin);group.add(g);return g;});
  const buckets=new Map<string,{mat:THREE.Material;geos:THREE.BufferGeometry[];parent:THREE.Object3D}>();
  template.traverse(o=>{
    if(!(o instanceof THREE.Mesh))return;
    let wheelParent:THREE.Object3D|null=o;while(wheelParent&&!wheelNames.includes(wheelParent.name))wheelParent=wheelParent.parent;
    const wheelIndex=wheelParent?wheelNames.indexOf(wheelParent.name):-1;
    const sourceMaterials=Array.isArray(o.material)?o.material:[o.material];
    // glTF material primitives are separate meshes in this loader.
    const source=sourceMaterials[0];
    // Orion also uses its alloy material on the exhaust. A wheel accent should leave the body trim alone.
    const copies=wheelIndex>=0&&source.name==='Rim2'?wheelMaterials:materials;
    let mat=copies.get(source) as THREE.MeshPhysicalMaterial|undefined;
    if(!mat){mat=source.clone() as THREE.MeshPhysicalMaterial;copies.set(source,mat);mat.envMapIntensity=1;mat.aoMapIntensity=.7;
      if(source.name.startsWith('Paint 1')){mat.color.set(color);mat.metalness=.72;mat.roughness=.27;mat.clearcoat=1;mat.clearcoatRoughness=.09;mat.normalScale?.setScalar(.065);paint=mat;}
      if(source.name==='Paint 1 BMW'){mat.metalness=.59;mat.roughness=racing?.275:.242;mat.clearcoatRoughness=.15;}
      if(source.name.startsWith('Paint 2')){mat.color.set('#222a30');mat.metalness=.45;mat.roughness=.32;}
      if(source.name==='Glass'){mat.color.set(racing?'#1c2c35':'#455c66');mat.metalness=.22;mat.roughness=.075;mat.transmission=0;mat.transparent=!racing;mat.opacity=racing ? 1 : spec.id===STARTER_CAR_ID ? .62 : .73;mat.depthWrite=racing;mat.envMapIntensity=1.25;mat.aoMap=null;mat.normalMap=null;}
      if(!spec.asset&&spec.id==='bmw-m3'&&source.name==='Glass'){
        mat.color.set(racing?'#232b31':'#52636b');mat.metalness=.12;mat.roughness=.11;mat.opacity=racing?1:.66;
      }
      if(source.name==='BMW headlamp cover')mat.depthWrite=false;
      if(source.name.startsWith('Interior 3'))mat.color.set(color).multiplyScalar(.55);
      if(source.name==='Reverse'){mat.emissive.set('#deefff');mat.emissiveIntensity=0;}
      if(source.name==='Brakelight'){
        mat.emissive.set('#ff1733');mat.emissiveIntensity=2.8;brake=mat;
        if(!spec.asset&&spec.id==='bmw-m3'){mat.userData.tailIntensity=1.35;mat.userData.stopIntensity=4.8;mat.emissiveIntensity=1.35;}
      }
      if(source.name==='Headlight'){mat.emissive.set('#cbebff');mat.emissiveIntensity=3.5;headlamps=mat;}
      if(source.name==='Rim2'){if(spec.id!==STARTER_CAR_ID)mat.color.set(spec.shape==='track'?'#b9a273':'#98a8b7');mat.roughness=.24;}
    }
    const geo=o.geometry.clone().applyMatrix4(o.matrixWorld);
    if(wheelIndex>=0){const center=wheels[wheelIndex].position;geo.translate(-center.x,-center.y,-center.z);}
    // Normalize attributes for batching while retaining the baked AO UV channel.
    for(const name of Object.keys(geo.attributes))if(!['position','normal','uv','uv1'].includes(name))geo.deleteAttribute(name);
    const count=geo.attributes.position.count;if(!geo.attributes.uv)geo.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(count*2),2));if(!geo.attributes.uv1)geo.setAttribute('uv1',geo.attributes.uv.clone());if(!geo.attributes.normal)geo.computeVertexNormals();
    const parent=wheelIndex<0?body:o.name.includes('BrakePad')?wheels[wheelIndex]:wheels[wheelIndex].children[0];
    const key=`${mat.uuid}:${parent.uuid}`,bucket=buckets.get(key)??{mat,geos:[],parent};bucket.geos.push(geo.index?geo.toNonIndexed():geo);if(geo.index)geo.dispose();buckets.set(key,bucket);
  });
  for(const {mat,geos,parent} of buckets.values()){const geo=mergeGeometries(geos);if(geo){const mesh=new THREE.Mesh(geo,mat);mesh.name=mat===paint?'body-shell':mat.name==='Reverse'?'reverse-lamp':'vehicle-part';mesh.castShadow=mat.name!=='BMW headlamp cover';mesh.receiveShadow=true;parent.add(mesh);}geos.forEach(g=>g.dispose());}
  paint??=new THREE.MeshPhysicalMaterial({color,metalness:.75,roughness:.26});brake??=new THREE.MeshStandardMaterial({emissive:'#ff1733'});headlamps??=new THREE.MeshStandardMaterial({emissive:'#ffffff'});
  const carbonMap=carbonTexture(),carbon=new THREE.MeshPhysicalMaterial({map:carbonMap,color:'#515b62',metalness:.3,roughness:.35,clearcoat:.7,clearcoatRoughness:.22});
  const detail=(size:number[],pos:number[],material:THREE.Material=carbon)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(...size as [number,number,number]),material);m.position.set(...pos as [number,number,number]);m.castShadow=true;body.add(m);return m;};
  // Distinct touring, long-tail and track aero packages on the licensed concept chassis.
  if(!original&&spec.shape!=='flow'){
    const width=spec.shape==='track'?2.32:2.08,height=spec.shape==='track'?1.19:.99;
    for(const side of [-1,1]){const support=detail([.032,.28,.11],[side*.63,height-.14,-1.68]);support.rotation.x=-.27;}
    const wing=new THREE.Mesh(wingGeometry(width,.38),carbon);wing.position.set(0,height,-1.79);wing.castShadow=true;body.add(wing);
    for(const side of [-1,1]){
      const shape=new THREE.Shape();shape.moveTo(-.18,-.06);shape.lineTo(.17,-.025);shape.quadraticCurveTo(.22,.10,.12,.12);shape.lineTo(-.15,.10);shape.lineTo(-.21,.01);shape.closePath();
      const geometry=new THREE.ExtrudeGeometry(shape,{depth:.018,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:.006,bevelThickness:.004,curveSegments:8});
      const endplate=new THREE.Mesh(geometry,carbon);endplate.rotation.y=Math.PI/2;endplate.position.set(side*width/2,height+.07,-1.79);endplate.castShadow=true;body.add(endplate);
    }
  }
  if(spec.shape==='track'){detail([2.02,.04,.30],[0,.13,2.18]);for(const side of [-1,1])detail([.13,.06,1.7],[side*1.075,.13,-.1]);}
  if(!original){
  // Fit the rear lighting and vent trim to the actual body surface, including its curved shoulders.
  body.updateMatrixWorld(true);
  const rearMeshes=body.children.filter((o):o is THREE.Mesh=>o instanceof THREE.Mesh),ray=new THREE.Raycaster();
  const rearPoint=(x:number,y:number,offset=.025)=>{
    const key=`${racing}:${x.toFixed(6)}:${y.toFixed(6)}`,cached=rearSurfaces.get(key);if(cached!==undefined)return new THREE.Vector3(x,y,cached-offset);
    ray.set(new THREE.Vector3(x,y,-3),new THREE.Vector3(0,0,1));
    const hit=ray.intersectObjects(rearMeshes,false)[0],z=hit?.point.z??-1.88;rearSurfaces.set(key,z);return new THREE.Vector3(x,y,z-offset);
  };
  const trimPoints:number[]=[],trimUvs:number[]=[],trimIndices:number[]=[];
  for(let i=0;i<=32;i++)for(let j=0;j<=8;j++){
    trimPoints.push(...rearPoint(-.98+i/32*1.96,.48+j/8*.24,.032).toArray());trimUvs.push(i/32,j/8);
    if(i<32&&j<8){const a=i*9+j;trimIndices.push(a,a+9,a+1,a+1,a+9,a+10);}
  }
  const trimGeo=new THREE.BufferGeometry();trimGeo.setAttribute('position',new THREE.Float32BufferAttribute(trimPoints,3));trimGeo.setAttribute('uv',new THREE.Float32BufferAttribute(trimUvs,2));trimGeo.setIndex(trimIndices);trimGeo.computeVertexNormals();
  const ventCanvas=document.createElement('canvas');ventCanvas.width=256;ventCanvas.height=64;const vc=ventCanvas.getContext('2d')!;vc.fillStyle='#23292c';vc.fillRect(0,0,256,64);vc.strokeStyle='#090d10';vc.lineWidth=2;
  for(let y=0;y<70;y+=8)for(let x=-4;x<260;x+=9){const cx=x+(y%16?4.5:0);vc.beginPath();for(let i=0;i<6;i++){const a=i*Math.PI/3;vc.lineTo(cx+Math.cos(a)*4,y+Math.sin(a)*4);}vc.closePath();vc.stroke();}
  const ventMap=new THREE.CanvasTexture(ventCanvas);ventMap.colorSpace=THREE.SRGBColorSpace;ventMap.anisotropy=8;
  const trim=new THREE.Mesh(trimGeo,new THREE.MeshStandardMaterial({map:ventMap,metalness:.3,roughness:.55,side:THREE.DoubleSide}));body.add(trim);
  const ledPieces:THREE.BufferGeometry[]=[];
  for(const side of [-1,1]){
    const points=Array.from({length:13},(_,i)=>rearPoint(side*(.16+i/12*.78),.675+Math.pow(i/12,3)*.018,.048));
    ledPieces.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),24,.013,6,false));
  }
  const ledGeometry=mergeGeometries(ledPieces)!;ledPieces.forEach(g=>g.dispose());body.add(new THREE.Mesh(ledGeometry,brake));
  for(const x of [-.7,-.35,0,.35,.7])detail([.018,.12,.23],[x,.14,-1.85]);
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=64;const ctx=canvas.getContext('2d')!;ctx.fillStyle='#111c23';ctx.fillRect(0,0,256,64);ctx.fillStyle='#d8e4e7';ctx.font='500 29px Rajdhani, sans-serif';ctx.textAlign='center';ctx.fillText('APEX / RUSH',128,43);const plateMap=new THREE.CanvasTexture(canvas);plateMap.colorSpace=THREE.SRGBColorSpace;
  const plate=new THREE.Mesh(new THREE.PlaneGeometry(.42,.11),new THREE.MeshStandardMaterial({map:plateMap,roughness:.65}));plate.position.set(0,.31,-1.90);plate.rotation.y=Math.PI;body.add(plate);
  const reverseMaterial=new THREE.MeshStandardMaterial({color:'#b8c4ce',emissive:'#deefff',emissiveIntensity:0});
  for(const side of [-1,1]){const lamp=detail([.13,.035,.025],[side*.34,.32,-1.93],reverseMaterial);lamp.name='reverse-lamp';}
  }
  const flames:THREE.Mesh[]=[];for(const side of [-1,1])for(let i=0;i<2;i++){
    const m=new THREE.Mesh(new THREE.ConeGeometry(i?.045:.09,i?.85:1.35,8),new THREE.MeshBasicMaterial({color:i?'#ffffff':'#53c5ff',transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false}));m.position.set(side*(spec.exhaust?.[0]??(original?.69:.63)),spec.exhaust?.[1]??(original?.29:.26),spec.exhaust?spec.exhaust[2]-(i?.425:.675):(i?-2.34:-2.55)-(original?.45:0));m.rotation.x=-Math.PI/2;m.visible=false;m.name='boost-flame';body.add(m);flames.push(m);
  }
  const shadowCanvas=document.createElement('canvas');shadowCanvas.width=shadowCanvas.height=64;const context=shadowCanvas.getContext('2d')!,gradient=context.createRadialGradient(32,32,8,32,32,32);gradient.addColorStop(0,'rgba(0,0,0,.7)');gradient.addColorStop(1,'transparent');context.fillStyle=gradient;context.fillRect(0,0,64,64);const shadowTexture=new THREE.CanvasTexture(shadowCanvas);const shadow=new THREE.Mesh(new THREE.PlaneGeometry(3.3,5.6),new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.025;group.add(shadow);
  if(!original&&spec.shape!=='wedge'){
    body.traverse(object=>{if(!(object instanceof THREE.Mesh)||flames.includes(object))return;object.updateMatrix();object.geometry.applyMatrix4(object.matrix);object.position.set(0,0,0);object.rotation.set(0,0,0);object.scale.setScalar(1);object.updateMatrix();reshapeGeometry(object.geometry,spec.shape);});
    wheels.forEach(w=>reshapePoint(w.position,spec.shape));flames.forEach(f=>reshapePoint(f.position,spec.shape));
    shadow.scale.set(spec.shape==='track'?1.1:1,spec.shape==='flow'?1.12:1,1);
  }
  group.scale.setScalar(1);
  const shell=body.getObjectByName('body-shell') as THREE.Mesh;const dimensions=new THREE.Box3().setFromBufferAttribute(shell.geometry.attributes.position as THREE.BufferAttribute).getSize(new THREE.Vector3());
  return animateCar(group,body,wheels,dimensions,paint,brake,headlamps,spec.suspension,flames,()=>{throw new Error('Prepared vehicle templates live for the page lifetime.');});
}

function animateCar(group:THREE.Group,body:THREE.Group,wheels:THREE.Group[],dimensions:THREE.Vector3,paint:THREE.MeshPhysicalMaterial,brake:THREE.MeshStandardMaterial,headlamps:THREE.MeshStandardMaterial,suspension:CarSpec['suspension'],flames:THREE.Mesh[],dispose:()=>void):CarModel {
  let wheelAngle=0,previousTime=0,heaveVelocity=0;
  const glazing=body.children.filter(part=>part instanceof THREE.Mesh&&part.material.name==='Glass');
  const headlampIntensity=headlamps.emissiveIntensity;
  const reverse=group.getObjectByName('reverse-lamp') as THREE.Mesh;
  const tailIntensity=brake.userData.tailIntensity??2.4;
  const stopIntensity=brake.userData.stopIntensity??6;
  return {group,body,wheels,dimensions,paint,brake,headlamps,flames,dispose,setView(cockpit,mounted){
    glazing.forEach(part=>{part.visible=!cockpit;});
    headlamps.emissiveIntensity=mounted?Math.min(headlampIntensity,.55):headlampIntensity;
  },update(speed,steer,drift,boost,braking,time,acceleration=0,landing=0){
    const delta=previousTime?Math.max(0,Math.min(.1,time-previousTime)):1/60;
    previousTime=time;
    wheelAngle+=speed*delta/(suspension?.wheelRadius??.38);
    wheels.forEach((wheel,index)=>{
      wheel.children[0].rotation.x=wheelAngle;
      if(index>=2)wheel.rotation.y=-steer*.26;
    });
    const settle=1-Math.exp(-delta*9);
    const roll=-steer*Math.min(Math.abs(speed)/600,.045)-drift*.02;
    const pitch=THREE.MathUtils.clamp(-acceleration*.001,-.035,.025);
    body.rotation.z=THREE.MathUtils.lerp(body.rotation.z,roll,settle);
    body.rotation.x=THREE.MathUtils.lerp(body.rotation.x,pitch,settle);
    if(suspension){
      // Integrate chassis heave in small steps while the wheel pivots stay planted.
      const substeps=Math.max(1,Math.ceil(delta*120));
      const step=delta/substeps;
      const compression=-Math.min(1,landing)*suspension.travel;
      for(let i=0;i<substeps;i++){
        heaveVelocity+=(260*(compression-body.position.y)-24*heaveVelocity)*step;
        body.position.y+=heaveVelocity*step;
      }
    }else{
      body.position.y=THREE.MathUtils.lerp(body.position.y,-landing*.045,settle);
    }
    brake.emissiveIntensity=braking&&speed>=0?stopIntensity:tailIntensity;
    if(reverse)(reverse.material as THREE.MeshStandardMaterial).emissiveIntensity=speed<-.1?5:0;
    flames.forEach((f,i)=>{f.visible=boost>0;f.scale.y=(.75+Math.sin(time*70+i)*.15)*(boost===2?1.65:boost===3?1.28:1);(f.material as THREE.MeshBasicMaterial).color.set(i%2?'#ffffff':boost===2?'#b56bff':boost===3?'#ffc267':'#53c5ff');});
  }};
}

function carbonTexture(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const c=canvas.getContext('2d')!,pixels=c.createImageData(256,256),rng=random(919);
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){const vertical=(Math.floor(x/8)+Math.floor(y/8))%2===0,strand=(vertical?x:y)%8,value=55+Math.sin(strand/8*Math.PI)*27+rng()*5;pixels.data.set([value*.91,value*.96,value,255],(y*256+x)*4);}
  c.putImageData(pixels,0,0);const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(4,1);texture.anisotropy=8;return texture;
}
