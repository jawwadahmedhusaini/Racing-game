import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Sky } from 'three/addons/objects/Sky.js';
import type { Quality, TrackId } from './content';
import { publicUrl } from './urls';
import {configureSurfaceLoader} from './materials';
import {ResolutionGovernor} from './performance';
import {SpeedPass} from './speed-pass';
import {PhotoLensPass,type PhotoLensSettings} from './photo-lens';
import {postTiers,speedLook} from './speed-look';

// Transparent effects and leaf cards should not become solid silhouettes in the AO buffer.
class ContactAOPass extends GTAOPass {
  scale=.42;
  private readonly aoCenter=new THREE.Vector3();
  private readonly aoBox=new THREE.Box3();
  private readonly aoHidden:THREE.Object3D[]=[];
  private readonly aoLods:{lod:THREE.LOD;autoUpdate:boolean;near:boolean;far:boolean}[]=[];
  override setSize(width:number,height:number){
    super.setSize(Math.max(1,Math.round(width*this.scale)),Math.max(1,Math.round(height*this.scale)));
  }
  override render(renderer:THREE.WebGLRenderer,writeBuffer:THREE.WebGLRenderTarget,readBuffer:THREE.WebGLRenderTarget,deltaTime:number,maskActive:boolean){
    const hidden=this.aoHidden,center=this.aoCenter,box=this.aoBox,lods=this.aoLods;
    hidden.length=0;lods.length=0;
    const shadows=renderer.shadowMap.enabled;
    const camPos=this.camera.position;
    this.scene.traverse(object=>{
      if(object instanceof THREE.LOD&&object.userData.batchAO){
        const near=object.levels[0].object,far=object.levels[1].object;
        lods.push({lod:object,autoUpdate:object.autoUpdate,near:near.visible,far:far.visible});
        // GTAO uses the original position and normal data in the merged trim, independent of its finish.
        near.visible=false;far.visible=true;object.autoUpdate=false;
      }
      if(!(object instanceof THREE.Mesh)||!object.visible)return;
      const mat=object.material;
      let skipMat=false;
      if(Array.isArray(mat)){
        for(let i=0;i<mat.length;i++){if(mat[i].transparent||mat[i].alphaTest>0){skipMat=true;break;}}
      }else if(mat.transparent||mat.alphaTest>0){
        skipMat=true;
      }
      const bounds=object instanceof THREE.InstancedMesh?object:object.geometry;
      const sphere=bounds.boundingSphere;
      const distant=bounds.boundingBox
        ? box.copy(bounds.boundingBox).applyMatrix4(object.matrixWorld).distanceToPoint(camPos)>90
        : sphere&&center.copy(sphere.center).applyMatrix4(object.matrixWorld).distanceTo(camPos)>90+sphere.radius*object.matrixWorld.getMaxScaleOnAxis();
      if(object instanceof Sky||object.userData.skipAO||distant||skipMat){hidden.push(object);object.visible=false;}
    });
    // The GTAO normal material does not sample shadow maps. Keep the maps from the color pass.
    renderer.shadowMap.enabled=false;
    try {super.render(renderer,writeBuffer,readBuffer,deltaTime,maskActive);}finally{
      renderer.shadowMap.enabled=shadows;
      for(let i=0;i<hidden.length;i++)hidden[i].visible=true;
      for(let i=0;i<lods.length;i++){
        const {lod,autoUpdate,near,far}=lods[i];
        lod.autoUpdate=autoUpdate;lod.levels[0].object.visible=near;lod.levels[1].object.visible=far;
      }
      hidden.length=0;lods.length=0;
    }
  }
}

export class RenderSystem {
  renderer: THREE.WebGLRenderer;
  camera=new THREE.PerspectiveCamera(40,1,.1,3500);
  scene=new THREE.Scene();
  composer: EffectComposer;
  renderPass: RenderPass;
  bloom: UnrealBloomPass;
  ao: ContactAOPass;
  speedPass: SpeedPass;
  private readonly photoLens=new PhotoLensPass(this.camera);
  quality: Quality='high';
  private raceTrack:TrackId|null=null;
  private readonly hdrPost:boolean;
  environment?: THREE.Texture;skyBackground?:THREE.Texture;
  private readonly trackEnvironments=new Map<TrackId,THREE.Texture>();
  private readonly trackSkies=new Map<TrackId,THREE.Texture>();
  private readonly pendingTrackEnvironments=new Map<TrackId,Promise<void>>();
  probes=new WeakMap<THREE.Scene,THREE.WebGLRenderTarget>();
  ready: Promise<void>;
  width=1; height=1;governor=new ResolutionGovernor();
  constructor(container:HTMLElement) {
    this.renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    configureSurfaceLoader(this.renderer);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFShadowMap;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.96;
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.info.autoReset=false;
    this.renderer.domElement.id='game-canvas';this.renderer.domElement.setAttribute('aria-label','3D racing game');container.append(this.renderer.domElement);
    this.hdrPost=this.renderer.extensions.has('EXT_color_buffer_float')||this.renderer.extensions.has('EXT_color_buffer_half_float');
    const gl=this.renderer.getContext();
    const dbg=gl.getExtension('WEBGL_debug_renderer_info');
    const gpu=dbg?String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)):String(gl.getParameter(gl.RENDERER));
    const software=/swiftshader|llvmpipe|software/i.test(gpu);
    const msaaSamples=this.renderer.capabilities.isWebGL2&&!software?4:0;
    const target=new THREE.WebGLRenderTarget(1,1,{
      type:this.hdrPost?THREE.HalfFloatType:THREE.UnsignedByteType,
      samples:msaaSamples,
    });
    this.composer=new EffectComposer(this.renderer,target);
    this.composer.setPixelRatio(1);
    this.renderPass=new RenderPass(this.scene,this.camera);this.composer.addPass(this.renderPass);
    this.ao=new ContactAOPass(this.scene,this.camera,1,1);this.ao.blendIntensity=.45;
    this.ao.updateGtaoMaterial({radius:1.2,distanceExponent:1.5,thickness:1.5,distanceFallOff:.8,scale:1,samples:12,screenSpaceRadius:false});
    this.ao.updatePdMaterial({radius:3,rings:2,samples:8});this.composer.addPass(this.ao);
    this.bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.14,.48,1.98);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.photoLens);
    this.speedPass=new SpeedPass();
    this.composer.addPass(this.speedPass);
    this.ready=this.hdrPost?this.loadEnvironment():Promise.resolve();
    this.setQuality(this.quality);window.addEventListener('resize',()=>this.resize());
  }
  get usePost(){
    const tier=postTiers[this.quality];
    return this.photoLens.enabled||this.effectLevel<2&&this.hdrPost&&tier.compose&&(this.raceTrack!==null||this.bloom.enabled);
  }
  private activeEnvironment(){
    return (this.raceTrack?this.trackEnvironments.get(this.raceTrack):undefined)??this.environment??null;
  }
  private loadTrackEnvironment(track:TrackId){
    if(!this.hdrPost)return Promise.resolve();
    if(this.trackEnvironments.has(track)&&this.trackSkies.has(track))return Promise.resolve();
    const existing=this.pendingTrackEnvironments.get(track);
    if(existing)return existing;
    const hdrFiles:Record<TrackId,string>={
      city:'assets/hdri/shanghai_bund_1k.hdr',
      coast:'assets/hdri/golden_gate_hills_1k.hdr',
      alpine:'assets/hdri/alps_field_1k.hdr',
      canyon:'assets/hdri/goegap_1k.hdr',
      desert:'assets/hdri/belfast_sunset_puresky_1k.hdr',
      forest:'assets/hdri/lilienstein_1k.hdr',
    };
    const skyFiles:Record<TrackId,string>={
      city:'assets/sky/shanghai_bund.webp',
      coast:'assets/sky/golden_gate_hills.webp',
      alpine:'assets/sky/alps_field.webp',
      canyon:'assets/sky/goegap.webp',
      desert:'assets/sky/belfast_sunset_puresky.webp',
      forest:'assets/sky/lilienstein.webp',
    };
    const job=(async()=>{
      const texLoader=new THREE.TextureLoader();
      const [hdrResult,skyResult]=await Promise.allSettled([
        this.trackEnvironments.has(track)?Promise.resolve(null):new HDRLoader().loadAsync(publicUrl(hdrFiles[track])),
        this.trackSkies.has(track)?Promise.resolve(null):texLoader.loadAsync(publicUrl(skyFiles[track])),
      ]);
      if(hdrResult.status==='fulfilled'&&hdrResult.value){
        const hdr=hdrResult.value;
        const pmrem=new THREE.PMREMGenerator(this.renderer);
        try{
          const env=pmrem.fromEquirectangular(hdr).texture;
          this.trackEnvironments.set(track,env);
        }finally{hdr.dispose();pmrem.dispose();}
      }
      if(skyResult.status==='fulfilled'&&skyResult.value){
        const sky=skyResult.value;
        sky.colorSpace=THREE.SRGBColorSpace;
        sky.mapping=THREE.EquirectangularReflectionMapping;
        sky.minFilter=THREE.LinearMipmapLinearFilter;
        sky.magFilter=THREE.LinearFilter;
        sky.anisotropy=4;
        this.trackSkies.set(track,sky);
      }
      if(this.raceTrack===track){
        const env=this.trackEnvironments.get(track);
        if(env&&!this.probes.has(this.scene))this.scene.environment=env;
        const sky=this.trackSkies.get(track);
        const applySky=this.scene.userData.applySkyMap as ((t:THREE.Texture)=>void)|undefined;
        if(sky&&applySky)applySky(sky);
      }
    })().finally(()=>{this.pendingTrackEnvironments.delete(track);});
    this.pendingTrackEnvironments.set(track,job);
    return job;
  }
  async prepareTrackEnvironment(track:TrackId,scene:THREE.Scene){
    await this.loadTrackEnvironment(track);
    const env=this.trackEnvironments.get(track);
    if(env)scene.environment=env;
    const sky=this.trackSkies.get(track);
    const applySky=scene.userData.applySkyMap as ((t:THREE.Texture)=>void)|undefined;
    if(sky&&applySky)applySky(sky);
  }
  private async loadEnvironment(){
    const pmrem=new THREE.PMREMGenerator(this.renderer);
    const room=new RoomEnvironment();
    this.environment=pmrem.fromScene(room,.04).texture;
    room.dispose();
    this.scene.environment=this.environment;
    try{
      const hdr=await new HDRLoader().loadAsync(publicUrl('assets/venice_sunset_1k.hdr'));
      const old=this.environment;
      this.environment=pmrem.fromEquirectangular(hdr).texture;
      if(!this.probes.has(this.scene))this.scene.environment=this.activeEnvironment();
      old.dispose();
      hdr.mapping=THREE.EquirectangularReflectionMapping;
      this.skyBackground=hdr;
    }catch{ /* Keep the generated showroom environment if the HDR fails to load. */ }
    finally{pmrem.dispose();}
  }
  setRaceTrack(track:TrackId|null){
    if(this.raceTrack===track)return;
    this.raceTrack=track;
    if(track)void this.loadTrackEnvironment(track);
    if(!this.probes.has(this.scene))this.scene.environment=this.activeEnvironment();
    this.updateSpeed(0,0,0,0,false,false);
    this.resize();
  }
  updateSpeed(speed:number,boost:number,slip:number,time:number,reducedMotion:boolean,moving:boolean){
    this.speedPass.update(this.raceTrack,speedLook(speed,boost,slip,reducedMotion,moving),time);
  }
  setScene(scene:THREE.Scene) {
    this.scene=scene;
    scene.environment=this.probes.get(scene)?.texture??this.activeEnvironment();
    if(this.raceTrack){
      const sky=this.trackSkies.get(this.raceTrack);
      const applySky=scene.userData.applySkyMap as ((t:THREE.Texture)=>void)|undefined;
      if(sky&&applySky)applySky(sky);
    }
    this.renderPass.scene=scene;this.ao.scene=scene;
  }
  releaseScene(scene:THREE.Scene){
    const probe=this.probes.get(scene);
    if(!probe)return;
    this.probes.delete(scene);
    if(scene.environment===probe.texture)scene.environment=this.activeEnvironment();
    probe.dispose();
  }
  captureEnvironment(scene:THREE.Scene,position:THREE.Vector3,hidden:THREE.Object3D[]=[]){
    if(!this.hdrPost||this.probes.has(scene))return;
    const size=this.quality==='low'?128:256;
    const target=new THREE.WebGLCubeRenderTarget(size,{type:THREE.HalfFloatType}),camera=new THREE.CubeCamera(.25,1500,target);
    camera.position.copy(position);const shadows=this.renderer.shadowMap.enabled,probeOnly:THREE.Object3D[]=[],skipped:THREE.Object3D[]=[...hidden];
    scene.traverse(o=>{if(o.userData.probeOnly)probeOnly.push(o);if(o.userData.skipProbe&&!skipped.includes(o))skipped.push(o);});
    const visibility=skipped.map(o=>o.visible);
    const generator=new THREE.PMREMGenerator(this.renderer);
    try{
      skipped.forEach(o=>o.visible=false);probeOnly.forEach(o=>o.visible=true);this.renderer.shadowMap.enabled=false;
      scene.updateMatrixWorld(true);camera.update(this.renderer,scene);
      const probe=generator.fromCubemap(target.texture);this.probes.set(scene,probe);scene.environment=probe.texture;
    }finally{skipped.forEach((o,i)=>o.visible=visibility[i]);probeOnly.forEach(o=>o.visible=false);this.renderer.shadowMap.enabled=shadows;target.dispose();generator.dispose();}
  }
  async captureEnvironmentStaged(scene:THREE.Scene,position:THREE.Vector3,checkpoint:(label:string)=>Promise<void>){
    if(!this.hdrPost||this.probes.has(scene))return;
    const size=this.quality==='low'?128:256;
    const renderer=this.renderer,target=new THREE.WebGLCubeRenderTarget(size,{type:THREE.HalfFloatType});
    const cube=new THREE.CubeCamera(.25,1500,target);cube.position.copy(position);cube.coordinateSystem=renderer.coordinateSystem;cube.updateCoordinateSystem();cube.updateMatrixWorld(true);
    const oldTarget=renderer.getRenderTarget(),oldFace=renderer.getActiveCubeFace(),oldMip=renderer.getActiveMipmapLevel(),shadows=renderer.shadowMap.enabled;
    const skipped:THREE.Object3D[]=[];scene.traverse(o=>{if(o.userData.skipProbe)skipped.push(o);});
    const visibility=skipped.map(o=>o.visible);
    const generator=new THREE.PMREMGenerator(renderer);target.texture.generateMipmaps=false;
    try{
      skipped.forEach(o=>o.visible=false);
      renderer.shadowMap.enabled=false;scene.updateMatrixWorld(true);
      for(let face=0;face<6;face++){
        await checkpoint(`Lighting the circuit · ${face+1} / 6`);
        renderer.setRenderTarget(target,face);renderer.render(scene,cube.children[face] as THREE.Camera);renderer.setRenderTarget(oldTarget,oldFace,oldMip);
      }
      await checkpoint('Finishing the reflections…');
      const probe=generator.fromCubemap(target.texture);this.probes.set(scene,probe);scene.environment=probe.texture;
    }finally{skipped.forEach((o,i)=>o.visible=visibility[i]);renderer.setRenderTarget(oldTarget,oldFace,oldMip);renderer.shadowMap.enabled=shadows;target.dispose();generator.dispose();}
  }
  setQuality(quality:Quality) {
    this.quality=quality;
    this.governor.maxEffectLevel=matchMedia('(pointer:coarse)').matches&&quality!=='low'?2:0;
    this.resetAdaptive();
  }
  private get effectLevel(){return this.governor.batterySaver?2:this.governor.effectLevel;}
  get effectsQuality():Quality {
    return this.effectLevel>0?'low':this.quality;
  }
  private applyFrameBudget(){
    const tier=postTiers[this.quality];
    this.renderer.shadowMap.enabled=this.quality!=='low'&&this.effectLevel<2;
    this.bloom.enabled=this.hdrPost&&tier.bloom&&this.effectLevel===0;
    this.ao.enabled=this.hdrPost&&tier.ao>0&&this.effectLevel===0;
    this.ao.scale=tier.ao;
    this.resize();
  }
  resetAdaptive(){this.governor.reset();this.applyFrameBudget();}
  setAdaptive(enabled:boolean){this.governor.enabled=enabled;this.resetAdaptive();}
  setBatterySaver(enabled:boolean){
    if(this.governor.batterySaver===enabled)return;
    this.governor.batterySaver=enabled;
    this.resetAdaptive();
  }
  sampleFrame(seconds:number,active:boolean){
    if(this.governor.sample(seconds,active))this.applyFrameBudget();
  }
  updateResolution(){
    const ratios={low:.75,medium:1,high:1.5,ultra:2};
    const pixels=this.quality==='ultra'?3840*2160:2560*1440;
    const cap=Math.sqrt(pixels/Math.max(1,innerWidth*innerHeight));
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,this.governor.batterySaver?Math.min(1,ratios[this.quality]):ratios[this.quality],cap)*this.governor.scale);
  }
  resize(){
    this.updateResolution();
    this.width=Math.max(1,innerWidth);this.height=Math.max(1,innerHeight);
    this.camera.aspect=this.width/this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width,this.height);
    // Composer targets use drawing-buffer dimensions and remain 1 x 1 on the direct path.
    const ratio=this.renderer.getPixelRatio();
    this.composer.setSize(this.usePost?Math.round(this.width*ratio):1,this.usePost?Math.round(this.height*ratio):1);
  }
  setPhotoLens(settings:PhotoLensSettings|null){
    const enabled=this.photoLens.enabled;
    this.photoLens.setLens(settings);
    if(enabled!==this.photoLens.enabled)this.resize();
  }
  render() {
    this.renderer.info.reset();
    if(this.photoLens.enabled)this.photoLens.prepare(this.composer.readBuffer);
    if(this.usePost)this.composer.render();
    else this.renderer.render(this.scene,this.camera);
  }
}

export {createShowroom} from './pit-bay';
