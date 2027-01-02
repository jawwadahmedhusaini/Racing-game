import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {GUARDRAIL_HEIGHT,HARBOR_UNDERPASS,isHarborUnderpass,Track} from './track';
import {TRACKS} from './content';
import {asphaltMaterial,hasSurface,terrainMaterial,tiled,surface,random,signTexture} from './materials';
import {addTrees} from './vegetation';
import {spatialInstances,spatialMesh,VertexSurfaceMaterial} from './batching';
import {addLandmarks} from './landmarks';
import {addImportedCity} from './imported-city';
import {addImportedCanyonCliffs} from './imported-canyon';
import {addImportedCoastalCliffs} from './imported-coast';
import {addHarbor,HARBOR_FIXTURE_SPACING,isHarborFreightSection,isHarborWaterfront} from './harbor';
import {RoadSpace} from './road-space';
import {HeightField} from './heightfield';
import {addCircuitDetail} from './circuit-detail';
import {FollowShadow,RoadLighting,type RaceVehicleLighting,type RivalVehicleLighting,type RoadReflectionFixture} from './road-lighting';
import {addRouteScenery,routeTheme} from './route-scenery';
import {addRouteFeatures,routeTerrain} from './route-geometry';
import {WeatherEffects,type Weather} from './weather';
import {applyInteriorParallaxShader,createVolumetricLightCones} from './city-shaders';

type WorldWeatherFrame={camera:THREE.PerspectiveCamera;speed:number;mounted:boolean;reducedMotion:boolean;active:boolean;intensity:number};

export interface World {
  roadSpace: RoadSpace;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  update(time: number, position: THREE.Vector3, forward?: THREE.Vector3, vehicle?: RaceVehicleLighting, atmosphere?: WorldWeatherFrame, rivals?: readonly RivalVehicleLighting[]): void;
  dispose():void;
}
const UP=new THREE.Vector3(0,1,0);
const FORWARD=new THREE.Vector3(0,0,1);
const streetLightColor=(distance:number)=>isHarborWaterfront(distance)?'#8ed8ed':['#91caff','#ffc290','#7bdae9'][Math.floor(distance/120)%3];
const smooth=(a:number,b:number,x:number)=>{const t=THREE.MathUtils.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
export async function createWorld(track:Track,checkpoint:(label:string)=>Promise<void>=async()=>{},signal?:AbortSignal,driveTrack=track):Promise<World> {
  const night=track.id==='city',scene=new THREE.Scene(),rng=random(night?312:809),half=track.width/2,roadSpace=new RoadSpace(track);
  const theme=routeTheme(track.id);
  scene.userData.authoredCircuit=!!theme;
  const weather:Weather=driveTrack.weather!=='default'?driveTrack.weather:driveTrack.rainy?'rain':night?'night':track.id==='coast'||track.id==='alpine'?'day':'dusk';
  const customConditions=driveTrack.weather!=='default'||driveTrack.rainy;
  const weatherEffects=new WeatherEffects(scene,track.id);
  try {
  await checkpoint('Sculpting the landscape…');
  const fog=customConditions&&weather==='night'?'#121d32':customConditions&&weather==='rain'?'#768b93':theme?.fog??(night?'#172436':'#a7b7bd');
  const lightingDark=weather==='night';
  scene.background=new THREE.Color(fog);scene.fog=new THREE.FogExp2(fog,weather==='rain'?.0024:theme?.fogDensity??(night?.00185:.00092));scene.environmentIntensity=night?1.18:weather==='rain'?.92:.94;
  const ambient=new THREE.HemisphereLight(theme?.ambientSky??(night?'#a1bfed':'#b8d3ee'),theme?.ambientGround??(night?'#1e2029':'#6c644e'),lightingDark?.46:weather==='rain'?.54:.58);
  if(customConditions&&lightingDark){ambient.color.set('#a1bbf5');ambient.groundColor.set('#273450');}
  scene.add(ambient);
  const trackSunDirs:Record<string,[number,number,number]>={
    coast:[-.68,.34,-.64],
    city:[-.55,.42,-.72],
    alpine:[-.48,.66,-.58],
    canyon:[-.76,.28,-.58],
    forest:[-.42,.62,-.66],
    desert:[-.82,.20,-.53],
  };
  const sunVec=trackSunDirs[track.id]??[-.65,.48,-.5];
  const sunDirection=new THREE.Vector3(sunVec[0],sunVec[1],sunVec[2]).normalize();
  const sunLevel=lightingDark?.85:weather==='rain'?1.10:Math.min(2.95,theme?.sunIntensity??2.9);
  const sun=new THREE.DirectionalLight(lightingDark?'#9bbbed':weather==='rain'?'#d5e1ef':theme?.sun??'#ffe4bd',sunLevel);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-58,right:58,top:64,bottom:-58,near:5,far:480});sun.shadow.bias=-.00012;sun.shadow.normalBias=.032;scene.add(sun,sun.target);
  const followShadow = new FollowShadow(sun, sunDirection);
  const upperCol=new THREE.Color(lightingDark?'#0b1426':weather==='rain'?'#52667a':weather==='dusk'?'#535e86':theme?.sky??'#4f86c2');
  const lowerCol=new THREE.Color(lightingDark?'#2d415a':weather==='rain'?'#8fa0a8':weather==='dusk'?theme?.horizon??'#e4a97d':theme?.horizon??'#cedbeb');
  const fogCol=new THREE.Color(fog);
  const sunTint=new THREE.Color(lightingDark?'#8cb4ef':weather==='rain'?'#d5dfe8':theme?.sun??'#ffdfb0');
  const skyMat=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,fog:false,
    uniforms:{
      uSkyMap:{value:null as THREE.Texture|null},
      uHasMap:{value:0},
      uUpper:{value:upperCol},
      uLower:{value:lowerCol},
      uHorizon:{value:fogCol},
      uSunDir:{value:sunDirection.clone()},
      uSunColor:{value:sunTint},
      uSunStrength:{value:lightingDark?0.0:weather==='rain'?0.22:1.65},
      uExposure:{value:lightingDark?0.42:weather==='rain'?0.68:weather==='dusk'?0.92:1.05},
      uTint:{value:new THREE.Color(lightingDark?'#7ea0d4':weather==='rain'?'#a8bac6':'#ffffff')},
    },
    vertexShader:/* glsl */`
      varying vec3 vDir;
      void main(){
        vDir=normalize(position);
        vec4 mvPosition=modelViewMatrix*vec4(position,1.0);
        gl_Position=projectionMatrix*mvPosition;
      }
    `,
    fragmentShader:/* glsl */`
      uniform sampler2D uSkyMap;
      uniform float uHasMap;
      uniform vec3 uUpper;
      uniform vec3 uLower;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunStrength;
      uniform float uExposure;
      uniform vec3 uTint;
      varying vec3 vDir;
      void main(){
        vec3 d=normalize(vDir);
        float elev=clamp(d.y,0.0,1.0);
        vec3 fallback=mix(uLower,uUpper,pow(elev,0.46));
        vec3 col=fallback;
        if(uHasMap>0.5){
          float u=atan(d.z,d.x)/(2.0*3.14159265)+0.5;
          float v=asin(clamp(d.y,-1.0,1.0))/3.14159265+0.5;
          // Sample equirectangular photographic skybox with subtle upward remap so horizon sits cleanly above terrain.
          float sampleV=mix(0.505,0.995,clamp(v*2.0-1.0,0.0,1.0));
          vec3 photo=texture2D(uSkyMap,vec2(u,sampleV)).rgb;
          col=photo*uTint*uExposure;
        }
        // Subtle HDR solar disc and Mie scattering halo aligned to the real DirectionalLight sun.
        if(uSunStrength>0.01){
          float sunDot=max(dot(d,normalize(uSunDir)),0.0);
          float mie=pow(sunDot,10.0)*0.22+pow(sunDot,96.0)*0.65;
          float disc=smoothstep(0.9991,0.99975,sunDot)*2.2;
          col+=uSunColor*(mie+disc)*uSunStrength*smoothstep(-0.02,0.08,d.y);
        }
        // Seamless aerial blend into horizon fog below ~4 deg elevation (eliminates lower-hemisphere ground photo seams).
        float horizonBlend=smoothstep(-0.01,0.11,d.y);
        col=mix(uHorizon,col,horizonBlend);
        gl_FragColor=vec4(col,1.0);
      }
    `,
  });
  const skyDome=new THREE.Mesh(new THREE.SphereGeometry(2900,48,28),skyMat);
  skyDome.name='sky-dome';skyDome.userData.skipAO=true;skyDome.frustumCulled=false;
  scene.add(skyDome);
  scene.userData.applySkyMap=(tex:THREE.Texture)=>{
    skyMat.uniforms.uSkyMap.value=tex;
    skyMat.uniforms.uHasMap.value=1;
  };
  const water=theme?undefined:createWater(night,sunDirection);if(water)scene.add(water);
  const forestRiver=track.id==='forest'?createForestRiver(track,sunDirection):undefined;if(forestRiver)scene.add(forestRiver);
  const nearest=(x:number,z:number)=>nearestRoad(track,x,z);
  const rawHeight=(x:number,z:number)=>{
    if(night)return -2;
    const dx=(x+250)/450,dz=(z+50)/590;
    let h=-25+Math.max(0,1-dx*dx-dz*dz)*105;
    h+=Math.exp(-((x+680)**2/95000+(z-30)**2/260000))*180;
    h+=(Math.sin(x*.018+Math.sin(z*.013)*2)*Math.sin(z*.021)+Math.sin(x*.041-z*.029)*.35)*13;
    h+=Math.sin(x*.133+z*.09)*Math.sin(z*.111)*2.3;
    const n=nearest(x,z),isBridge=n.sample.position.x>145;
    const blend=1-smooth(24,68,n.distance),floor=n.sample.position.y-.65;h=THREE.MathUtils.lerp(h,isBridge?Math.min(h,floor):floor,blend);
    return h;
  };
  let groundHeight=rawHeight;
  if(theme){
    const land=routeTerrain(track,theme,nearest);groundHeight=land.groundHeight;scene.add(land.ground);
  }else if(!night){
    const grid=new THREE.PlaneGeometry(1900,1700,240,220);grid.rotateX(-Math.PI/2);const a=grid.attributes.position;
    for(let i=0;i<a.count;i++){const x=a.getX(i)-130,z=a.getZ(i);a.setXYZ(i,x,groundHeight(x,z),z);grid.attributes.uv.setXY(i,x*.095,z*.095);if(i%4000===0)await checkpoint('Sculpting the landscape…');}grid.computeVertexNormals();
    const heights=new Float32Array(a.count);for(let i=0;i<a.count;i++)heights[i]=a.getY(i);
    const field=new HeightField(-1080,-850,1900,1700,240,220,heights);groundHeight=(x,z)=>field.height(x,z)??rawHeight(x,z);
    const terrain=spatialMesh(grid,terrainMaterial(),false,320);terrain.name='terrain';scene.add(terrain);
  }else{
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(1120,1196),new THREE.MeshStandardMaterial({color:'#283438',map:tiled('ground-color.png',70),normalMap:tiled('ground-normal.png',70),roughness:.8}));ground.name='terrain';ground.rotation.x=-Math.PI/2;ground.position.set(-340,-2,126);ground.receiveShadow=true;scene.add(ground);
  }
  await checkpoint('Laying the road and barriers…');
  const coastStone=track.id==='coast'&&hasSurface('../biomes/med-plaster-diff.webp');
  const concrete=new THREE.MeshStandardMaterial({
    color:night?'#79828a':coastStone?'#ddd4c2':'#d0cabd',
    map:tiled(coastStone?'../biomes/med-plaster-diff.webp':'ground-color.png',1),
    normalMap:tiled(coastStone?'../biomes/med-plaster-norm.webp':'ground-normal.png',1),
    normalScale:new THREE.Vector2(coastStone?.24:.12,coastStone?.24:.12),
    roughness:.92,
  });
  const barrierMat=barrierConcreteMaterial(night,track.id);
  const metal=new THREE.MeshStandardMaterial({color:track.id==='forest'?'#7c868a':'#949c9e',metalness:.75,roughness:.38});
  const darkMetal=new THREE.MeshStandardMaterial({color:track.id==='forest'?'#3b2d22':'#283036',metalness:track.id==='forest'?.2:.65,roughness:track.id==='forest'?.82:.4});
  const white=new THREE.MeshStandardMaterial({color:'#e7e3d6',roughness:.86});
  const reflectionFixtures: RoadReflectionFixture[] = [];
  const roadLighting = new RoadLighting(night, reflectionFixtures, track.length, lightingDark ? 1 : .08, night);
  const isAlpine=track.id==='alpine',isDesert=track.id==='desert',isCanyon=track.id==='canyon';
  const asphalt = asphaltMaterial(track.length, track.width, night, roadLighting);
  if(isAlpine){asphalt.clearcoat=.24;asphalt.clearcoatRoughness=.32;asphalt.roughness=.78;}
  const edgeOffset=(side:number)=>(distance:number)=>side*track.forkOffset(distance)*(track.shortcut?.side===side?1:0);
  const leftOffset=edgeOffset(-1),rightOffset=edgeOffset(1);
  const road=ribbon(track,-half,half,.015,asphalt,leftOffset,rightOffset);scene.add(road);
  const wallMaterial=concrete.clone();wallMaterial.side=THREE.DoubleSide;
  const gutterMaterial=night?new THREE.MeshStandardMaterial({color:'#1c252d',roughness:.58,metalness:.08}):undefined;
  const sidewalkMat=night?new THREE.MeshStandardMaterial({color:'#57616a',map:tiled('ground-color.png',2),normalMap:tiled('ground-normal.png',2),normalScale:new THREE.Vector2(.22,.22),roughness:.84}):undefined;
  const harborCurbMat=night?new THREE.MeshStandardMaterial({color:'#d8a63c',roughness:.66,metalness:.12}):undefined;
  const forestShoulder=track.id==='forest'&&hasSurface('../biomes/forest-floor-diff.webp');
  const alpineShoulder=isAlpine&&hasSurface('../biomes/alpine-snow-diff.webp');
  const canyonShoulder=isCanyon&&hasSurface('../biomes/canyon-sandstone-diff.webp');
  const desertShoulder=isDesert&&hasSurface('../biomes/salt-crust-diff.webp');
  const shoulderDiff=forestShoulder?'../biomes/forest-floor-diff.webp'
    :alpineShoulder?'../biomes/alpine-snow-diff.webp'
    :canyonShoulder?'../biomes/canyon-sandstone-diff.webp'
    :desertShoulder?'../biomes/salt-crust-diff.webp':'ground-color.png';
  const shoulderNorm=forestShoulder?'../biomes/forest-floor-norm.webp'
    :alpineShoulder?'../biomes/alpine-snow-norm.webp'
    :canyonShoulder?'../biomes/canyon-sandstone-norm.webp'
    :desertShoulder?'../biomes/salt-crust-norm.webp':'ground-normal.png';
  const shoulderColor=isCanyon?(canyonShoulder?'#d89f80':'#ab6d4c'):isAlpine?'#dce6ee':track.id==='forest'?(forestShoulder?'#96a088':'#5a6148'):isDesert?'#ded4cc':'#beb39c';
  const shoulderMaterial=!night?new THREE.MeshStandardMaterial({
    color:shoulderColor,
    map:tiled(shoulderDiff,1),
    normalMap:tiled(shoulderNorm,1),
    normalScale:new THREE.Vector2(forestShoulder||canyonShoulder?.65:.42,forestShoulder||canyonShoulder?.65:.42),
    roughness:desertShoulder?.55:alpineShoulder?.72:forestShoulder?.82:.94,polygonOffset:true,polygonOffsetFactor:1,
  }):undefined;
  for(const side of [-1,1]){
    const offset=side<0?leftOffset:rightOffset;
    scene.add(ribbon(track,side<0?-half-1:half,side<0?-half:half+1,-.04,concrete,offset,offset));
    if(!isDesert)scene.add(wallRibbon(track,side*(half+1),-.15,-2.3,wallMaterial,offset));
    scene.add(ribbon(track,side*(half-.42)-.075,side*(half-.42)+.075,.036,white,offset,offset));
    if(gutterMaterial)scene.add(ribbon(track,side<0?-half-.08:half-.34,side<0?-half+.34:half+.08,.026,gutterMaterial,offset,offset));
    if(sidewalkMat&&harborCurbMat){
      // Raised concrete city sidewalks & painted harbor curbs along Neon Harbor's outer deck edges.
      scene.add(ribbon(track,side<0?-half-3.4:half+1.0,side<0?-half-1.0:half+3.4,.18,sidewalkMat,offset,offset));
      scene.add(ribbon(track,side<0?-half-1.08:half+.92,side<0?-half-.92:half+1.08,.21,harborCurbMat,offset,offset));
    }
    if(shoulderMaterial){
      const shoulder=shoulderRibbon(track,side,half+.95,half+3.65,groundHeight,shoulderMaterial,offset);
      if(shoulder)scene.add(shoulder);
    }
  }
  const laneMarks:THREE.Matrix4[]=[],jerseys:THREE.Matrix4[]=[],posts:THREE.Matrix4[]=[],piers:THREE.Matrix4[]=[],caps:THREE.Matrix4[]=[],reflectors:THREE.Matrix4[]=[],joints:THREE.Matrix4[]=[];
  for(let d=0;d<track.length;d+=11){const s=track.sample(d);for(const x of [-4.25,0,4.25])laneMarks.push(at(s,x,.04,new THREE.Vector3(.13,.012,4.4)));}
  const isTimberGuard=track.id==='forest';
  for(let d=0;d<track.length;d+=4.1){const s=track.sample(d);for(const side of [-1,1]){
    // Outer lanes travel farther through a bend; scale panels to keep the barrier continuous.
    const extension=(side===-1?leftOffset:rightOffset)(d);
    const spanLen=4.16*Math.max(.6,1+s.curvature*(side*(half+.45)+extension));
    if(isDesert){
      // Open Bonneville salt-flat horizon: sleek spaced motorsport pylons instead of opaque highway walls.
      if(Math.floor(d/4.1)%4===0){
        posts.push(at(s,side*(half+.48)+extension,.52,new THREE.Vector3(.26,1.04,.26)));
        reflectors.push(at(s,side*(half+.48)+extension,.96,new THREE.Vector3(.28,.18,.28)));
      }
      continue;
    }
    const seaBridgeView=track.id==='coast'&&s.position.x>140&&side===1;
    // Packed snowbanks on Glacier Pass, open railing on Costa Aurelia sea bridge, timber/W-beam on Blackpine.
    const barrierH=isAlpine?.92:seaBridgeView?.68:isTimberGuard?.78:1.06;
    const barrierY=isAlpine?.46:seaBridgeView?.36:isTimberGuard?.58:.54;
    const barrierW=isAlpine?.96:isTimberGuard?.30:.55;
    jerseys.push(at(s,side*(half+.45)+extension,barrierY,new THREE.Vector3(barrierW,barrierH,spanLen)));
    if(isTimberGuard||Math.floor(d/4.1)%3===0){
      posts.push(at(s,side*(half+.45)+extension,isAlpine?1.08:isTimberGuard?.62:1.26,new THREE.Vector3(isAlpine?.08:isTimberGuard?.14:.055,isAlpine?1.75:isTimberGuard?1.24:.72,isAlpine?.08:isTimberGuard?.14:.065)));
      if(Math.floor(d/4.1)%3===0)reflectors.push(at(s,side*(half+.12)+extension,isAlpine?1.78:.77,new THREE.Vector3(isAlpine?.12:.07,isAlpine?.26:.08,isAlpine?.12:.2)));
    }
  }}
  for(let d=0;d<track.length;d+=32){const s=track.sample(d);if(night||s.position.x>135){const base=night&&s.position.z>-472?-2:-11,height=s.position.y-2.2-base;for(const side of [-1,1])piers.push(matrix(new THREE.Vector3(s.position.x+s.right.x*side*5.7,base+height/2,s.position.z+s.right.z*side*5.7),new THREE.Vector3(1.8,height,2.7),s.yaw));caps.push(at(s,0,-2.5,new THREE.Vector3(track.width+1,.8,3.8)));joints.push(at(s,0,.032,new THREE.Vector3(track.width,.012,.07)));}}
  instanced(scene,new THREE.BoxGeometry(),white,laneMarks,false);
  const snowbankMat=isAlpine?new THREE.MeshStandardMaterial({
    color:'#e4edf4',
    map:tiled(alpineShoulder?'../biomes/alpine-snow-diff.webp':'ground-color.png',1),
    normalMap:tiled(alpineShoulder?'../biomes/alpine-snow-norm.webp':'ground-normal.png',1),
    normalScale:new THREE.Vector2(.45,.45),roughness:.74,
  }):barrierMat;
  const postMat=isDesert?new THREE.MeshStandardMaterial({color:'#d94726',roughness:.58,metalness:.1})
    :isAlpine?new THREE.MeshStandardMaterial({color:'#f07b24',roughness:.62})
    :isTimberGuard?darkMetal:metal;
  if(jerseys.length)instanced(scene,isTimberGuard?new THREE.BoxGeometry():jerseyGeometry(),snowbankMat,jerseys,true);
  instanced(scene,isDesert?new THREE.CylinderGeometry(.25,.65,1,8):new THREE.BoxGeometry(),postMat,posts,true);
  instanced(scene,new THREE.BoxGeometry(),concrete,[...piers,...caps],true);
  instanced(scene,new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:'#15191b',roughness:.9}),joints,false);
  const reflectorGroup=instanced(scene,new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:isDesert?'#ffffff':isAlpine?'#ff8822':isTimberGuard?'#ffb84d':'#f4d5a2'}),reflectors,false);
  reflectorGroup?.traverse(o=>{o.userData.lowDetail=true;});
  if(!isDesert&&!isAlpine)for(const side of [-1,1]){const offset=side===-1?leftOffset:rightOffset;scene.add(ribbon(track,side*(half+.45)-.045,side*(half+.45)+.045,GUARDRAIL_HEIGHT,metal,offset,offset));}
  // Tire wear, patch seams and road drains give the tarmac scale without a noisy overlay.
  const skidMat=new THREE.MeshBasicMaterial({color:'#0b1014',transparent:true,opacity:night?.06:.09,depthWrite:false});
  for(const x of [-6.1,-5.0,-1.0,.1,4.1,5.2])scene.add(ribbon(track,x,x+.17,.037,skidMat));
  const drainMat=new THREE.MeshStandardMaterial({color:'#30383b',metalness:.65,roughness:.65}),drains:THREE.Matrix4[]=[];
  for(let d=30;d<track.length;d+=43){const s=track.sample(d);for(const side of [-1,1])for(let j=0;j<7;j++)drains.push(at(s,side*(half-.18),.04,new THREE.Vector3(.25,.015,.035),j*.10));}
  const drainGroup=instanced(scene,new THREE.BoxGeometry(),drainMat,drains,false);
  drainGroup?.traverse(o=>{o.userData.lowDetail=true;o.userData.detailDistance=110;});

  // Expansion seams use the road's own slope and skip ramp approach zones.
  const expansionJoints:THREE.Matrix4[]=[];
  for(let d=65;d<track.length;d+=127){
    if(track.ramps.some(r=>Math.abs(d-track.length*r.fraction)<r.length+12))continue;
    expansionJoints.push(at(track.sample(d),0,.041,new THREE.Vector3(track.width-.5,.003,.018)));
  }
  const expansionGroup=instanced(scene,new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({
    color:'#34373a',roughness:.96,polygonOffset:true,polygonOffsetFactor:-2
  }),expansionJoints,false);
  expansionGroup?.traverse(o=>{o.userData.lowDetail=true;});
  await checkpoint('Installing circuit lighting…');
  const poleTransforms:THREE.Matrix4[]=[],armTransforms:THREE.Matrix4[]=[],bulbs:THREE.Matrix4[]=[];
  const coneTransforms:THREE.Matrix4[]=[],coneColors:THREE.Color[]=[];
  // Leave Bonneville Saltline open to the sunset sky without urban streetlamp clutter.
  if(!isDesert)for(let d=18;d<track.length;d+=night?38:64){if(night&&isHarborUnderpass(d,track.length))continue;const s=track.sample(d);for(const side of night?[-1,1]:[1]){
    poleTransforms.push(at(s,side*(half+1.5),4.3,new THREE.Vector3(.12,8.6,.12)));
    armTransforms.push(at(s,side*(half+.35),8.4,new THREE.Vector3(2.5,.10,.12)));
    const bulb = at(s,side*(half-.8),8.32,new THREE.Vector3(.85,.07,.34));
    bulbs.push(bulb);
    if (night) {
      const fixturePos = new THREE.Vector3().setFromMatrixPosition(bulb);
      const fixtureColor = new THREE.Color(streetLightColor(d));
      reflectionFixtures.push({distance: d, position: fixturePos, color: fixtureColor});
      coneTransforms.push(matrix(fixturePos, new THREE.Vector3(1.05, 1.02, 1.05), 0));
      coneColors.push(fixtureColor);
    }
  }}
  const {start,end,clearance}=HARBOR_UNDERPASS;
  if (night) {
    const color = new THREE.Color('#ffc089');
    for (let d = start; d < end; d += HARBOR_FIXTURE_SPACING) {
      const distance = (d + Math.min(d + HARBOR_FIXTURE_SPACING, end)) / 2;
      const {position} = track.sample(distance);
      position.y += clearance - .65;
      reflectionFixtures.push({distance, position, color});
      coneTransforms.push(matrix(position, new THREE.Vector3(1.55, (clearance - .6) / 8, 1.55), 0));
      coneColors.push(color);
    }
  }
  const volumetricCones=night&&coneTransforms.length?createVolumetricLightCones(coneTransforms,coneColors):undefined;
  if(volumetricCones)scene.add(volumetricCones);
  instanced(scene,new THREE.CylinderGeometry(.7,1,1,10),darkMetal,poleTransforms,true);instanced(scene,new THREE.BoxGeometry(),darkMetal,armTransforms,true);
  instanced(scene,new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:'#fff2d9',emissive:night?'#ffcf8c':'#ffffff',emissiveIntensity:night?4:.3,roughness:.2}),bulbs,false);

  addCircuitDetail(scene,track,roadSpace,groundHeight);
  await checkpoint('Building the surroundings…');
  if(theme){
    await checkpoint('Building the circuit landmarks…');
    if(!track.practice)addRouteScenery(scene,track,roadSpace,groundHeight);
    if(track.id==='forest'){
      const trunks:THREE.Matrix4[]=[];
      const trees=random(9401);
      for(let d=10;d<track.length;d+=29){
        const s=track.sample(d);
        for(const side of [-1,1]){
          const p=s.position.clone().addScaledVector(s.right,side*(21+trees()*9));
          if(!roadSpace.place('textured-forest-tree',p.x,p.z,6))continue;
          p.y=groundHeight(p.x,p.z);
          trunks.push(matrix(p,new THREE.Vector3(1,1.35,1).multiplyScalar(.85+trees()*.45),trees()*Math.PI*2));
        }
      }
      addTrees(scene,trunks,[]);
    }
    if(track.id==='canyon'){await checkpoint('Sculpting Red Mesa cliff formations…');await addImportedCanyonCliffs(scene,track,roadSpace,groundHeight,signal);}
  }else if(night){await checkpoint('Loading harbor architecture…');addHarbor(scene,track,roadSpace);await addImportedCity(scene,track,roadSpace,signal);await checkpoint('Dressing the waterfront…');addCity(scene,track,rng,roadSpace);addHarborStreetProps(scene,track,rng,roadSpace);}else{
    addVillas(scene,track,groundHeight,rng,roadSpace);
    await checkpoint('Sculpting coastal headlands…');
    await addImportedCoastalCliffs(scene,track,roadSpace,groundHeight,signal);
    await checkpoint('Planting roadside scenery…');
    addPalms(scene,track,rng,roadSpace,groundHeight);
    addRoadsideDetail(scene,track,groundHeight,rng,roadSpace);
    await checkpoint('Growing the coastal forest…');
    const near:THREE.Matrix4[]=[],far:THREE.Matrix4[]=[];
    for(let d=25;d<track.length;d+=27){const s=track.sample(d);if(s.position.x>130)continue;for(const side of [-1,1]){
      const p=s.position.clone().addScaledVector(s.right,side*(20+rng()*16));p.y=groundHeight(p.x,p.z);if(p.y<0||p.y>s.position.y+22||!roadSpace.place('tree',p.x,p.z,7))continue;
      near.push(matrix(p,new THREE.Vector3(1,1.05+rng()*.5,1).multiplyScalar(.75+rng()*.45),rng()*Math.PI*2));
    }}
    for(let i=0;i<260;i++){const x=-680+rng()*830,z=-620+rng()*1200,n=nearest(x,z),y=groundHeight(x,z);if(y<8||y>180||n.distance<35||!roadSpace.place('distant-tree',x,z,9))continue;far.push(matrix(new THREE.Vector3(x,y,z),new THREE.Vector3(1,1.1,1).multiplyScalar(.75+rng()*.65),rng()*6.28));}
    addTrees(scene,near,far);
    addMarina(scene);
  }
  await checkpoint('Finishing the starting grid…');
  if(!theme)addLandmarks(scene,track,groundHeight,roadSpace);
  addGantry(scene,track,night);
  addRouteFeatures(scene,track,driveTrack,night);
  // Clearly visible braking references before the tighter bends.
  const boardPosts:THREE.Matrix4[]=[],leftBoards:THREE.Matrix4[]=[],rightBoards:THREE.Matrix4[]=[];
  for(let d=65;d<track.length;d+=95){const s=track.sample(d);if(Math.abs(s.curvature)<.004||night&&isHarborFreightSection(d))continue;const side=s.curvature>0?1:-1;
    const pos=s.position.clone().addScaledVector(s.right,side*(half+1.2));pos.y+=2.25;
    (s.curvature>0?leftBoards:rightBoards).push(matrix(pos,new THREE.Vector3(1,1,1),s.yaw+Math.PI));
    boardPosts.push(at(s,side*(half+1.2),1.05,new THREE.Vector3(.10,2.1,.10)));
  }
  for(const [boards,label] of [[leftBoards,'‹ ‹ ‹'],[rightBoards,'› › ›']] as const){
    if(!boards.length)continue;
    const map=signTexture(label,'#e8bd63','BRAKE · TURN IN');
    instanced(scene,new THREE.PlaneGeometry(4.4,1.45),new THREE.MeshStandardMaterial({map,emissiveMap:map,side:THREE.DoubleSide,roughness:.85,emissive:'#ffffff',emissiveIntensity:night?.2:0}),boards,false);
  }
  instanced(scene,new THREE.BoxGeometry(),darkMetal,boardPosts,true);
  const streetLights:THREE.SpotLight[]=[];
  if(night){
    for(let i=0;i<3;i++){const light=new THREE.SpotLight('#ffd29d',380,44,1.02,1,2);scene.add(light,light.target);streetLights.push(light);}
  }
  // Real dynamic twin-beam player headlight SpotLights illuminating barriers, rivals, tunnels, and trees.
  const playerHeadlamps=[
    new THREE.SpotLight('#e6f3ff',0,72,0.56,0.68,1.5),
    new THREE.SpotLight('#e6f3ff',0,72,0.56,0.68,1.5),
  ];
  for(const lamp of playerHeadlamps)scene.add(lamp,lamp.target);
  const headlampRight=new THREE.Vector3();
  // Combine equal-material road strips before cell culling, avoiding a draw per tire stripe.
  await checkpoint('Optimizing the circuit…');
  const ribbons=new Map<THREE.Material,THREE.BufferGeometry[]>();
  for(const group of [...scene.children])if(group.userData.roadRibbon){
    group.traverse(o=>{if(o instanceof THREE.Mesh){const material=o.material as THREE.Material,parts=ribbons.get(material)??[];parts.push(o.geometry);ribbons.set(material,parts);}});scene.remove(group);
  }
  for(const [material,parts] of ribbons){
    const merged=mergeGeometries(parts);
    parts.forEach(geometry=>geometry.dispose());
    if(merged)scene.add(spatialMesh(merged,material,false,300));
  }
  const details:THREE.InstancedMesh[]=[],lowDetails:THREE.Object3D[]=[];
  scene.traverse(o=>{
    if(o instanceof THREE.InstancedMesh&&o.userData.detailDistance)details.push(o);
    if(o.userData.lowDetail)lowDetails.push(o);
  });
  return {scene,sun,roadSpace,dispose(){weatherEffects.dispose();disposeWorldScene(scene);},update(time,position,forward=FORWARD,vehicle,atmosphere,rivals){
    if(water)water.material.uniforms.time.value=time;
    if(forestRiver)forestRiver.material.uniforms.time.value=time;
    const chevronTime=scene.userData.harborChevronTime as {value:number}|undefined;
    if(chevronTime)chevronTime.value=time;
    const quality=scene.userData.quality??'high';
    if(volumetricCones)volumetricCones.visible=quality!=='low';
    if(!atmosphere){const wetness=driveTrack.wetness(0);weatherEffects.reset(wetness);roadLighting.setWeather(wetness);}
    else {
      const {camera,...motion}=atmosphere;
      const effect=weatherEffects.update(time,camera,{...motion,weather,quality});
      roadLighting.setWeather(effect.wetness,effect.spray);
      sun.intensity=sunLevel+effect.lightning*.32;
    }
    const lowPreset=quality==='low';
    for(const item of lowDetails)item.visible=!lowPreset;
    for(const mesh of details){
      if(lowPreset&&mesh.userData.lowDetail){mesh.visible=false;continue;}
      const radius=mesh.boundingSphere?.radius??0,center=mesh.boundingSphere?.center;
      if(center)mesh.visible=center.distanceTo(position)<(lowPreset?45:quality==='medium'?95:130)+radius;
    }
    followShadow.update(vehicle?.roadPosition ?? position, forward);
    roadLighting.setQuality(asphalt,quality);
    roadLighting.updateVehicle(time, position, forward, vehicle);
    roadLighting.updateRivals(rivals);
    let inTunnel=false;
    if(night){
      const progress=THREE.MathUtils.euclideanModulo(vehicle?.progress ?? nearest(position.x,position.z).progress, track.length);
      roadLighting.updateFixtures(progress);
      const nearTunnel=progress>=start-13&&progress<=end+13;
      inTunnel=nearTunnel;
      const poolSpacing=HARBOR_FIXTURE_SPACING*2;
      const tunnelFixture=start+HARBOR_FIXTURE_SPACING/2;
      const lastFixture=Math.floor((end-tunnelFixture)/poolSpacing);
      const tunnelBase=THREE.MathUtils.clamp(Math.round((progress-tunnelFixture)/poolSpacing)-1,0,lastFixture-2);
      const streetSlot=Math.round((progress-18)/38);
      streetLights.forEach((light,i)=>{
        const d=nearTunnel?tunnelFixture+(tunnelBase+i)*poolSpacing:18+(streetSlot+i-1)*38;
        const wrapped=((d%track.length)+track.length)%track.length;
        const sample=track.sample(d);
        light.position.copy(sample.position).addScaledVector(sample.right,nearTunnel?0:half-.8);
        light.position.y+=nearTunnel?clearance-.68:8.2;
        light.color.set(nearTunnel?'#ffc089':streetLightColor(wrapped));
        // Smooth distance-envelope crossfade prevents abrupt lighting pops when lights reassign.
        const distAhead=Math.abs(d-progress);
        const fade=nearTunnel?1:THREE.MathUtils.clamp(1-Math.max(0,(distAhead-22)/36),0,1);
        light.intensity=(nearTunnel?1080:410)*fade*fade;
        light.angle=nearTunnel?.78:1.06;
        light.target.position.copy(sample.position);
      });
    }
    const beamIntensity=lowPreset||!vehicle||vehicle.active===false?0:inTunnel?115:lightingDark?92:weather==='rain'?62:weather==='dusk'?38:0;
    headlampRight.crossVectors(forward,UP).normalize();
    const noseOffset=(vehicle?.dimensions.z??4.6)*.44;
    const lampSpread=(vehicle?.dimensions.x??2.0)*.36;
    for(let i=0;i<2;i++){
      const lamp=playerHeadlamps[i],side=i===0?-1:1;
      lamp.intensity=beamIntensity;
      if(beamIntensity>0){
        lamp.position.copy(position).addScaledVector(forward,noseOffset).addScaledVector(headlampRight,side*lampSpread);
        lamp.position.y+=.64;
        lamp.target.position.copy(lamp.position).addScaledVector(forward,26).addScaledVector(headlampRight,side*1.2);
        lamp.target.position.y-=1.1;
      }
    }
  }};
  }catch(error){weatherEffects.dispose();disposeWorldScene(scene);throw error;}
}

function disposeWorldScene(scene:THREE.Scene){
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
  scene.traverse(o=>{
    if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}
    if(o instanceof THREE.DirectionalLight)o.shadow.dispose();
  });
  for(const material of materials)for(const value of Object.values(material)){
    if(value instanceof THREE.CanvasTexture||value instanceof THREE.Texture&&value.userData.worldTexture)textures.add(value);
  }
  textures.forEach(texture=>texture.dispose());geometries.forEach(geometry=>geometry.dispose());
  materials.forEach(material=>material.dispose());scene.clear();
}

function nearestRoad(track:Track,x:number,z:number){
  let best=Infinity,progress=0;
  for(let i=0;i<track.count;i+=12){const a=track.samples[i].position,b=track.samples[(i+12)%track.count].position,dx=b.x-a.x,dz=b.z-a.z,t=THREE.MathUtils.clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1),d=(x-a.x-dx*t)**2+(z-a.z-dz*t)**2;if(d<best){best=d;progress=(i+12*t)/track.count*track.length;}}
  return {distance:Math.sqrt(best),progress,sample:track.sample(progress)};
}
function matrix(position:THREE.Vector3,scale:THREE.Vector3,yaw=0){return new THREE.Matrix4().compose(position,new THREE.Quaternion().setFromAxisAngle(UP,yaw),scale);}
function at(s:ReturnType<Track['sample']>,lateral:number,height:number,scale:THREE.Vector3,forward=0){
  const position=s.position.clone().addScaledVector(s.right,lateral).addScaledVector(s.tangent,forward).add(new THREE.Vector3(0,height,0));
  return new THREE.Matrix4().compose(position,new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.asin(s.tangent.y),s.yaw,0,'YXZ')),scale);
}
function instanced(scene:THREE.Scene,geo:THREE.BufferGeometry,material:THREE.Material,transforms:THREE.Matrix4[],cast=false,colors?:THREE.Color[],cellSize=280){
  if(!transforms.length){geo.dispose();return;}
  const group=spatialInstances(geo,material,transforms,cast,colors,cellSize);scene.add(group);return group;
}
const noEdgeOffset=(_distance:number)=>0;
function ribbon(track:Track,left:number,right:number,height:number,material:THREE.Material,leftOffset=noEdgeOffset,rightOffset=noEdgeOffset){
  const p:number[]=[],uv:number[]=[],ix:number[]=[];
  for(let i=0;i<=track.count;i++){const s=track.samples[i%track.count],d=i/track.count*track.length;for(const [u,x] of [[0,left+leftOffset(d)],[1,right+rightOffset(d)]]){const v=s.position.clone().addScaledVector(s.right,x);p.push(v.x,v.y+height,v.z);uv.push(u,i/track.count);}if(i<track.count){const a=i*2;ix.push(a,a+1,a+2,a+2,a+1,a+3);}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();const group=spatialMesh(g,material,false,100);group.userData.roadRibbon=true;return group;
}
function wallRibbon(track:Track,side:number,top:number,bottom:number,material:THREE.Material,offset=noEdgeOffset){
  const p:number[]=[],uv:number[]=[],ix:number[]=[];for(let i=0;i<=track.count;i++){const s=track.samples[i%track.count],v=s.position.clone().addScaledVector(s.right,side+offset(i/track.count*track.length));for(const h of [top,bottom]){p.push(v.x,v.y+h,v.z);uv.push(i/track.count*track.length/5,h===top?0:1);}if(i<track.count){const a=i*2;ix.push(a,a+1,a+2,a+2,a+1,a+3);}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();const group=spatialMesh(g,material,false,100);group.userData.roadRibbon=true;return group;
}
function shoulderRibbon(track:Track,side:number,inner:number,outer:number,height:(x:number,z:number)=>number,material:THREE.Material,offset=noEdgeOffset){
  const p:number[]=[],uv:number[]=[],ix:number[]=[],grounded:boolean[]=[];
  for(let i=0;i<=track.count;i++){
    const s=track.samples[i%track.count],d=i/track.count*track.length,ext=offset(d);
    const inPos=s.position.clone().addScaledVector(s.right,side*inner+ext);
    const outPos=s.position.clone().addScaledVector(s.right,side*outer+ext);
    const groundY=height(outPos.x,outPos.z),drop=s.position.y-groundY;
    grounded.push(drop<2.2);
    const inY=s.position.y-.14;
    const outY=Math.max(s.position.y-1.35,Math.min(s.position.y-.16,groundY+.04));
    const vCoord=d/4.5;
    if(side<0){
      p.push(outPos.x,outY,outPos.z,inPos.x,inY,inPos.z);
      uv.push(0,vCoord,.7,vCoord);
    }else{
      p.push(inPos.x,inY,inPos.z,outPos.x,outY,outPos.z);
      uv.push(0,vCoord,.7,vCoord);
    }
    if(i>0&&grounded[i-1]&&grounded[i]){const a=(i-1)*2;ix.push(a,a+1,a+2,a+2,a+1,a+3);}
  }
  if(!ix.length)return undefined;
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();
  const group=spatialMesh(g,material,false,100);group.userData.roadRibbon=true;return group;
}
function jerseyGeometry(){
  const shape=new THREE.Shape();shape.moveTo(-.5,-.5);shape.lineTo(.5,-.5);shape.lineTo(.3,-.22);shape.lineTo(.18,.5);shape.lineTo(-.18,.5);shape.lineTo(-.3,-.22);shape.closePath();
  const g=new THREE.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false});g.translate(0,0,-.5);
  // Map U along panel length (z) and V from base to top (y) so scuffs and grime align consistently.
  const pos=g.attributes.position,uv=g.attributes.uv;
  for(let i=0;i<pos.count;i++)uv.setXY(i,pos.getZ(i)+.5,pos.getY(i)+.5);
  return g;
}
function barrierConcreteMaterial(night:boolean,trackId='coast'){
  const w=512,h=256,canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d')!,rng=random(night?8821:trackId==='forest'?5521:4419);
  if(trackId==='forest'){
    // Weathered Pacific Northwest galvanized W-beam steel & cedar rail timber finish.
    ctx.fillStyle='#5c4a3a';ctx.fillRect(0,0,w,h);
    // Horizontal galvanized steel W-beam corrugated ribbon across the middle face.
    const beam=ctx.createLinearGradient(0,h*.18,0,h*.78);
    beam.addColorStop(0,'#98a2a6');beam.addColorStop(.26,'#c2cbce');beam.addColorStop(.50,'#6e787d');beam.addColorStop(.74,'#b4bec2');beam.addColorStop(1,'#586266');
    ctx.fillStyle=beam;ctx.fillRect(0,h*.18,w,h*.60);
    for(let i=0;i<1600;i++){
      ctx.fillStyle=`rgba(34,26,18,${(.04+rng()*.09).toFixed(3)})`;
      ctx.fillRect(rng()*w,rng()*h,2+rng()*6,1+rng()*2);
    }
    ctx.fillStyle='rgba(20,26,22,.46)';ctx.fillRect(0,h*.78,w,h*.22);
    const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
    return new THREE.MeshStandardMaterial({
      map,normalMap:tiled('ground-normal.png',1),normalScale:new THREE.Vector2(.22,.22),roughness:.58,metalness:.42,
    });
  }
  ctx.fillStyle=night?'#6e7880':trackId==='coast'?'#d8d0c0':'#cdc6b8';ctx.fillRect(0,0,w,h);
  // Subtle concrete aggregate speckling and formwork banding.
  for(let i=0;i<2400;i++){
    const v=rng()>.5?255:0;
    ctx.fillStyle=`rgba(${v},${v},${v},${(.03+rng()*.07).toFixed(3)})`;
    ctx.fillRect(rng()*w,rng()*h,1+rng()*3,1+rng()*2);
  }
  // Dark road-spray moisture grime along the gutter base.
  const baseGrime=ctx.createLinearGradient(0,h,0,h*.62);
  baseGrime.addColorStop(0,night?'rgba(10,15,20,.68)':'rgba(46,42,36,.42)');
  baseGrime.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=baseGrime;ctx.fillRect(0,h*.62,w,h*.38);
  // Tire-scuff rubber streaks along wheel-impact height (40%-62% from bottom => y ~ 0.38..0.60).
  for(let i=0;i<18;i++){
    const sy=h*(.36+rng()*.24),sx=rng()*w,len=45+rng()*140;
    ctx.fillStyle=`rgba(12,14,16,${(.14+rng()*.20).toFixed(2)})`;
    ctx.fillRect(sx,sy,len,2+rng()*6);
  }
  // Vertical modular precast panel joints & crisp top concrete bevel highlight.
  ctx.fillStyle='rgba(8,12,16,.38)';
  ctx.fillRect(0,0,4,h);ctx.fillRect(w-4,0,4,h);
  ctx.fillStyle='rgba(255,255,255,.14)';ctx.fillRect(0,0,w,10);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  return new THREE.MeshStandardMaterial({
    map,normalMap:tiled('ground-normal.png',1),normalScale:new THREE.Vector2(.16,.16),roughness:night?.82:.90,
  });
}
function createWater(night:boolean,sun:THREE.Vector3){
  const material=new THREE.ShaderMaterial({uniforms:{time:{value:0},normalMap:{value:surface('water-normal.png')},sunDir:{value:sun},night:{value:night?1:0}},vertexShader:'varying vec3 vWorld;void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}',fragmentShader:`
    varying vec3 vWorld;uniform sampler2D normalMap;uniform float time;uniform vec3 sunDir;uniform float night;
    void main(){
      vec2 uv=vWorld.xz*.022;
      vec3 a=texture2D(normalMap,uv+vec2(time*.008,time*.003)).xyz*2.-1.;
      vec3 b=texture2D(normalMap,uv*2.15-vec2(time*.005,time*.013)).xyz*2.-1.;
      vec3 c=texture2D(normalMap,uv*5.2+vec2(time*.014,-time*.009)).xyz*2.-1.;
      vec3 N=normalize(vec3((a.x*.48+b.x*.35+c.x*.17)*.34,1.,(a.y*.48+b.y*.35+c.y*.17)*.34));
      vec3 V=normalize(cameraPosition-vWorld);
      float ndv=max(dot(N,V),0.);
      float f=.028+.972*pow(1.-ndv,4.6);
      vec3 R=reflect(-V,N);
      vec3 daySky=mix(vec3(.66,.78,.88),vec3(.14,.38,.64),pow(max(R.y,0.),.42));
      vec3 nightSky=mix(vec3(.075,.125,.205),vec3(.010,.022,.052),pow(max(R.y,0.),.48));
      vec3 sky=mix(daySky,nightSky,night);
      // Coastal depth absorption & animated Riviera shoreline surf foam around the headland.
      float islandR=length((vWorld.xz-vec2(-250.,-50.))/vec2(450.,590.));
      float shallow=1.-smoothstep(.82,1.22,islandR);
      vec3 dayDeep=mix(vec3(.012,.14,.25),vec3(.04,.38,.44),shallow);
      vec3 deep=mix(dayDeep,vec3(.004,.016,.028),night);
      vec3 color=mix(deep,sky,f*.88);
      if(night<.5){
        float surfBand=smoothstep(.80,.92,islandR)*(1.-smoothstep(.94,1.06,islandR));
        float wave=sin(islandR*85.-time*2.6+a.x*3.2+b.y*2.4);
        float foam=surfBand*smoothstep(.25,.88,wave+c.x*.45)*.78;
        color=mix(color,vec3(.88,.93,.96),foam);
      }
      if(night>.5){
        // Shimmering vertical neon skyline reflection pillars across the harbor bay.
        float az=atan(R.z,R.x)+N.x*2.4+N.z*1.3;
        float bandA=pow(.5+.5*sin(az*14.+1.1),6.);
        float bandB=pow(.5+.5*sin(az*23.-2.4),8.);
        float bandC=pow(.5+.5*sin(az*31.+.7),10.);
        float rippleBreak=smoothstep(-.25,.85,sin(vWorld.x*.08+vWorld.z*.06+time*1.6+N.x*9.));
        float horizonVis=smoothstep(-.02,.18,R.y)*(1.-smoothstep(.15,.46,R.y));
        vec3 neon=vec3(.08,.76,1.)*bandA*.72+vec3(1.,.54,.18)*bandB*.82+vec3(.88,.20,.92)*bandC*.55;
        neon*=mix(.55,1.25,rippleBreak)*horizonVis*(.28+f*.95);
        float bayDist=length(cameraPosition.xz-vWorld.xz);
        color+=neon*(1.-smoothstep(450.,1900.,bayDist));
      }
      vec3 H=normalize(V+sunDir);
      float spec=pow(max(dot(N,H),0.),mix(280.,140.,night));
      float glitter=pow(max(dot(N,normalize(V+normalize(vec3(-sunDir.x,.32,-sunDir.z)))),0.),90.);
      color+=mix(vec3(3.4,2.85,1.95),vec3(.42,.58,.86),night)*spec;
      color+=mix(vec3(.45,.42,.34),vec3(.14,.32,.48),night)*glitter*.25;
      float dist=length(cameraPosition-vWorld);
      float fog=1.-exp(-pow(dist*mix(.00078,.00092,night),2.));
      color=mix(color,mix(vec3(.56,.68,.74),vec3(.065,.105,.165),night),fog);
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `});
  const water=new THREE.Mesh(new THREE.PlaneGeometry(7000,7000),material);water.rotation.x=-Math.PI/2;water.position.y=-10;water.userData.skipAO=true;return water;
}
/** Animated Pacific Northwest rushing river flowing through Blackpine's timber valley basin. */
function createForestRiver(track:Track,sun:THREE.Vector3){
  const bounds=new THREE.Box3().setFromPoints(track.samples.map(s=>s.position));
  const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
  // Keep river safely below lowest road elevation so it fills valleys & passes cleanly beneath bridges.
  const riverY=bounds.min.y-4.2;
  const material=new THREE.ShaderMaterial({
    uniforms:{time:{value:0},normalMap:{value:surface('water-normal.png')},sunDir:{value:sun}},
    vertexShader:'varying vec3 vWorld;void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}',
    fragmentShader:`
      varying vec3 vWorld;uniform sampler2D normalMap;uniform float time;uniform vec3 sunDir;
      void main(){
        vec2 flow=vec2(time*.085,time*.035);
        vec2 uv=vWorld.xz*.045;
        vec3 a=texture2D(normalMap,uv+flow).xyz*2.-1.;
        vec3 b=texture2D(normalMap,uv*2.3+flow*1.45+vec2(.3,.7)).xyz*2.-1.;
        vec3 N=normalize(vec3((a.x*.6+b.x*.4)*.42,1.,(a.y*.6+b.y*.4)*.42));
        vec3 V=normalize(cameraPosition-vWorld);
        float ndv=max(dot(N,V),0.);
        float f=.04+.96*pow(1.-ndv,4.2);
        vec3 riverBed=vec3(.045,.095,.085);
        vec3 canopySky=mix(vec3(.24,.34,.31),vec3(.56,.68,.70),f);
        vec3 color=mix(riverBed,canopySky,f*.85);
        // Rushing whitewater rapids & foam streaks flowing downstream.
        float rapid=smoothstep(.42,.88,sin(vWorld.x*.14+vWorld.z*.08-time*3.2+a.x*3.5)*(.5+.5*b.y));
        color=mix(color,vec3(.78,.86,.86),rapid*.34);
        vec3 H=normalize(V+sunDir);
        color+=vec3(1.5,1.55,1.45)*pow(max(dot(N,H),0.),140.)*.75;
        float dist=length(cameraPosition-vWorld);
        float fog=1.-exp(-pow(dist*.00155,2.));
        color=mix(color,vec3(.54,.62,.61),fog);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(size.x+640,size.z+640),material);
  mesh.rotation.x=-Math.PI/2;
  mesh.position.set(center.x,riverY,center.z);
  mesh.name='blackpine-river';
  mesh.userData.skipAO=true;
  return mesh;
}
function startLineTexture(night:boolean){
  const w=1024,h=192,canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d')!,rng=random(4049);
  const cols=16,rows=2,cw=w/cols,ch=120,y0=36;
  // Crisp thin painted white framing stripes fore and aft of the checker strip.
  ctx.fillStyle=night?'rgba(210,218,224,.72)':'rgba(232,228,216,.78)';
  ctx.fillRect(0,22,w,6);
  ctx.fillRect(0,y0+ch+8,w,6);
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const light=(c+r)%2===0;
    ctx.fillStyle=light?(night?'rgba(218,224,228,.82)':'rgba(234,230,218,.86)'):(night?'rgba(14,18,24,.72)':'rgba(26,30,34,.70)');
    ctx.fillRect(c*cw,y0+r*(ch/rows),cw,ch/rows);
  }
  // Longitudinal tire wear streaks and chipped aggregate let the underlying asphalt read through.
  ctx.globalCompositeOperation='destination-out';
  for(const xFrac of [.16,.24,.44,.52,.72,.80]){
    const gx=xFrac*w,grad=ctx.createLinearGradient(gx-38,0,gx+38,0);
    grad.addColorStop(0,'rgba(0,0,0,0)');grad.addColorStop(.5,'rgba(0,0,0,.42)');grad.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=grad;ctx.fillRect(gx-38,0,76,h);
  }
  for(let i=0;i<1600;i++){
    ctx.fillStyle=`rgba(0,0,0,${(.08+rng()*.26).toFixed(2)})`;
    ctx.fillRect(rng()*w,rng()*h,1+rng()*3,1+rng()*3);
  }
  ctx.globalCompositeOperation='source-over';
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=8;
  return tex;
}
function addGantry(scene:THREE.Scene,track:Track,night:boolean){
  const s=track.sample(0),group=new THREE.Group();group.position.copy(s.position);group.rotation.y=s.yaw;scene.add(group);
  const trackMeta=TRACKS.find(t=>t.id===track.id);
  const accents:Record<string,string>={
    coast:'#ff7649',city:'#7cdaee',alpine:'#7ec8ff',canyon:'#f08b49',forest:'#6cd49a',desert:'#ffba5a',
  };
  const accent=accents[track.id]??'#ff7649';
  const subtitle=trackMeta?`${trackMeta.name} · ${trackMeta.subtitle}`:'APEX RUSH · GRAND TOUR';
  const metal=new THREE.MeshStandardMaterial({color:'#1d252b',metalness:.74,roughness:.32});
  const truss=new THREE.MeshStandardMaterial({color:'#35414a',metalness:.68,roughness:.38});
  const ledRed=new THREE.MeshStandardMaterial({color:'#2a0c0e',emissive:'#ff2233',emissiveIntensity:night?3.2:1.6,roughness:.25});
  for(const x of [-10.35,10.35]){
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.22,.30,7.8,12),metal);pole.position.set(x,3.9,0);pole.castShadow=true;group.add(pole);
    const strut=new THREE.Mesh(new THREE.BoxGeometry(.18,7.4,.75),truss);strut.position.set(x,3.7,-.42);strut.castShadow=true;group.add(strut);
    const plinth=new THREE.Mesh(new THREE.BoxGeometry(.95,.85,1.2),truss);plinth.position.set(x,.42,-.18);plinth.castShadow=true;group.add(plinth);
  }
  // Motorsport overhead truss beam + 5-pod FIA race-start light gantry bar.
  const topBeam=new THREE.Mesh(new THREE.BoxGeometry(21.4,.28,.58),truss);topBeam.position.set(0,7.95,0);topBeam.castShadow=true;group.add(topBeam);
  for(let i=-2;i<=2;i++){
    const pod=new THREE.Mesh(new THREE.BoxGeometry(.65,.42,.26),metal);pod.position.set(i*1.6,5.55,.22);group.add(pod);
    const lens=new THREE.Mesh(new THREE.SphereGeometry(.11,10,8),ledRed);lens.position.set(i*1.6,5.55,.35);group.add(lens);
  }
  const gantryMap=signTexture('APEX / RUSH',accent,subtitle);
  const backMap=signTexture(trackMeta?.name??'APEX / RUSH',accent,'FINISH');
  const sign=new THREE.Mesh(new THREE.BoxGeometry(21.2,1.95,.38),[
    metal,metal,metal,metal,
    new THREE.MeshStandardMaterial({map:gantryMap,emissiveMap:gantryMap,emissive:'#ffffff',emissiveIntensity:night?.42:.12}),
    new THREE.MeshStandardMaterial({map:backMap,emissiveMap:backMap,emissive:'#ffffff',emissiveIntensity:night?.28:.08}),
  ]);
  sign.position.y=6.85;sign.castShadow=true;group.add(sign);
  const startMat=new THREE.MeshStandardMaterial({
    map:startLineTexture(night),transparent:true,depthWrite:false,
    roughness:night?.46:.84,metalness:0,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-2,
  });
  const startLine=new THREE.Mesh(new THREE.PlaneGeometry(track.width-.85,2.55),startMat);
  startLine.position.copy(s.position).add(new THREE.Vector3(0,.042,0));
  startLine.rotation.set(-Math.PI/2-Math.asin(s.tangent.y),s.yaw,0,'YXZ');
  startLine.receiveShadow=true;
  startLine.userData.skipAO=true;
  scene.add(startLine);
}
function addPalms(scene:THREE.Scene,track:Track,rng:()=>number,roadSpace:RoadSpace,height:(x:number,z:number)=>number){
  const trunks:THREE.Matrix4[]=[],fronds:THREE.Matrix4[]=[],cypressTrunks:THREE.Matrix4[]=[],cypressCrowns:THREE.Matrix4[]=[];
  for(let d=30;d<track.length;d+=58){const s=track.sample(d);if(s.position.x>130)continue;for(const side of [-1,1]){if(rng()>.7)continue;const p=s.position.clone().addScaledVector(s.right,side*12.6);p.y=height(p.x,p.z)-.05;if(!roadSpace.place('palm',p.x,p.z,.4))continue;const h=8+rng()*4;trunks.push(matrix(p.clone().add(new THREE.Vector3(0,h/2,0)),new THREE.Vector3(.34,h,.34),rng()*6));for(let i=0;i<9;i++)fronds.push(matrix(p.clone().add(new THREE.Vector3(0,h,0)),new THREE.Vector3(1,1,1).multiplyScalar(.85+rng()*.25),i*Math.PI*2/9));}}
  // Slender Mediterranean Italian Cypress trees lining Costa Aurelia hillsides.
  for(let d=42;d<track.length;d+=44){const s=track.sample(d);if(s.position.x>120)continue;for(const side of [-1,1]){if(rng()>.58)continue;const p=s.position.clone().addScaledVector(s.right,side*(15.5+rng()*14));p.y=height(p.x,p.z);if(p.y<1||!roadSpace.place('cypress',p.x,p.z,1.4))continue;const h=9+rng()*5.5;cypressTrunks.push(matrix(p.clone().add(new THREE.Vector3(0,1.2,0)),new THREE.Vector3(.26,2.6,.26),rng()*6));cypressCrowns.push(matrix(p.clone().add(new THREE.Vector3(0,h*.56+1.1,0)),new THREE.Vector3(1.15+rng()*.35,h*.82,1.15+rng()*.35),rng()*6));}}
  instanced(scene,new THREE.CylinderGeometry(.55,1,1,10,8),new THREE.MeshStandardMaterial({map:tiled('bark-color.jpg',1,4),color:'#c2b397',roughness:.96}),trunks,true);
  const p:number[]=[],ix:number[]=[];
  const tri=(a:number[],b:number[],c:number[])=>{const i=p.length/3;p.push(...a,...b,...c);ix.push(i,i+1,i+2);};
  for(let i=1;i<24;i++){const t=i/24,z=t*4.7,y=Math.sin(t*Math.PI)*.5-t*t*1.8,len=Math.sin(t*Math.PI)*1.05;for(const side of [-1,1]){const a=[0,y,z-.07],b=[side*len,y-.17,z+.55],c=[0,y+.02,z+.12];tri(a,b,c);}}
  const leaf=new THREE.BufferGeometry();leaf.setAttribute('position',new THREE.Float32BufferAttribute(p,3));leaf.setIndex(ix);leaf.computeVertexNormals();instanced(scene,leaf,new THREE.MeshStandardMaterial({color:'#536a36',side:THREE.DoubleSide,roughness:.82}),fronds,true);
  if(cypressCrowns.length){
    instanced(scene,new THREE.CylinderGeometry(.45,.75,1,7),new THREE.MeshStandardMaterial({color:'#5a4738',roughness:.95}),cypressTrunks,true);
    const cypMat=new THREE.MeshStandardMaterial({
      color:'#334d2c',roughness:.86,
      ...(hasSurface('foliage-color.png')?{map:tiled('foliage-color.png',2,5)}:{}),
      ...(hasSurface('foliage-normal.png')?{normalMap:tiled('foliage-normal.png',2,5),normalScale:new THREE.Vector2(.55,.55)}:{}),
    });
    instanced(scene,new THREE.ConeGeometry(1,1,10,4),cypMat,cypressCrowns,true);
  }
}
function addRoadsideDetail(scene:THREE.Scene,track:Track,height:(x:number,z:number)=>number,rng:()=>number,roadSpace:RoadSpace){
  const rocks:THREE.Matrix4[]=[],rockColors:THREE.Color[]=[],tufts:THREE.Matrix4[]=[],grassColors:THREE.Color[]=[];
  for(let d=18;d<track.length;d+=12){const s=track.sample(d);if(s.position.x>130)continue;
    for(const side of [-1,1]){
      if(rng()<.7){const p=s.position.clone().addScaledVector(s.right,side*(20+rng()*10));p.y=height(p.x,p.z);if(p.y>0){const size=1.3+rng()*3.4,scale=new THREE.Vector3(size*(1+rng()),size*.75,size*(.8+rng())),yaw=rng()*6.28,color=new THREE.Color().setHSL(.09,.12,.52+rng()*.22),radius=Math.max(scale.x,scale.z);if(roadSpace.place('rock',p.x,p.z,radius)){p.y=Math.min(p.y,height(p.x-radius*.6,p.z),height(p.x+radius*.6,p.z),height(p.x,p.z-radius*.6),height(p.x,p.z+radius*.6))+size*.32;rocks.push(matrix(p,scale,yaw));rockColors.push(color);}}}
      for(let i=0;i<24;i++){const p=s.position.clone().addScaledVector(s.right,side*(11.5+rng()*15)).addScaledVector(s.tangent,(rng()-.5)*12);p.y=height(p.x,p.z)-.08;if(p.y<0||!roadSpace.clear(p.x,p.z,1))continue;tufts.push(matrix(p,new THREE.Vector3(.55+rng()*.6,.35+rng()*.6,.55+rng()*.6),rng()*6.28));grassColors.push(new THREE.Color().setHSL(.12+rng()*.08,.22+rng()*.18,.22+rng()*.18));}
    }
  }
  const rock=new THREE.IcosahedronGeometry(1,2).toNonIndexed(),positions=rock.attributes.position;
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
    const angle=Math.atan2(x,z);
    const strata=.90+.12*Math.sin(y*8.5+angle*1.5)+.09*Math.cos(angle*3-y*4);
    const ridge=1+.08*Math.abs(Math.sin(angle*2.5+y*2));
    const py=y<-.38?-.38+(y+.38)*.35:y;
    positions.setXYZ(i,x*strata*ridge,py*(.92+.08*Math.cos(angle*4)),z*strata*ridge);
  }
  rock.computeVertexNormals();
  instanced(scene,rock,new THREE.MeshStandardMaterial({map:tiled('ground-color.png',2),normalMap:tiled('ground-normal.png',2),normalScale:new THREE.Vector2(.7,.7),roughnessMap:tiled('ground-rough.png',2),roughness:1}),rocks,true,rockColors);
  const p:number[]=[],ix:number[]=[];
  for(let i=0;i<5;i++){const a=i*2.399,bend=.2+i*.03,base=p.length/3;for(const [w,y,b] of [[-.07,0,0],[.07,0,0],[-.035,.5,bend],[.035,.5,bend],[0,1,bend*1.5]])p.push(Math.cos(a)*w+Math.sin(a)*b,y,Math.sin(a)*w+Math.cos(a)*b);ix.push(base,base+2,base+1,base+1,base+2,base+3,base+2,base+4,base+3);}
  const grass=new THREE.BufferGeometry();grass.setAttribute('position',new THREE.Float32BufferAttribute(p,3));grass.setIndex(ix);grass.computeVertexNormals();
  const plants=instanced(scene,grass,new THREE.MeshStandardMaterial({side:THREE.DoubleSide,roughness:1}),tufts,false,grassColors);plants?.traverse(o=>{o.userData.skipAO=true;o.userData.detailDistance=130;o.userData.lowDetail=true;});
}
function addVillas(scene:THREE.Scene,track:Track,height:(x:number,z:number)=>number,rng:()=>number,roadSpace:RoadSpace){
  const walls:THREE.Matrix4[]=[],roof:THREE.Matrix4[]=[],windows:THREE.Matrix4[]=[],frames:THREE.Matrix4[]=[],shutters:THREE.Matrix4[]=[],colors:THREE.Color[]=[];
  const rivieraPalette=['#e9d9be','#e6c39c','#dfbaa4','#efe6d5','#d8b58e','#e2c8ad'];
  for(let d=45;d<track.length;d+=70){const s=track.sample(d);if(s.position.x>75)continue;const side=rng()>.5?1:-1,p=s.position.clone().addScaledVector(s.right,side*(37+rng()*26));p.y=height(p.x,p.z);if(p.y<0||p.y>s.position.y+35)continue;const w=8+rng()*7,h=6+rng()*6,depth=7+rng()*5;if(!roadSpace.place('villa',p.x,p.z,Math.hypot(w+1,depth+1)/2))continue;
    let lowest=p.y;for(const x of [-w/2,w/2])for(const z of [-depth/2,depth/2]){const corner=new THREE.Vector3(x,0,z).applyAxisAngle(UP,s.yaw).add(p);lowest=Math.min(lowest,height(corner.x,corner.z));}const foundation=p.y-lowest+.15;
    walls.push(matrix(p.clone().add(new THREE.Vector3(0,(h-foundation)/2,0)),new THREE.Vector3(w,h+foundation,depth),s.yaw));colors.push(new THREE.Color(rivieraPalette[Math.floor(rng()*rivieraPalette.length)]));roof.push(matrix(p.clone().add(new THREE.Vector3(0,h+.75,0)),new THREE.Vector3(w+1.3,2.2,depth+1.3),s.yaw));
    for(const face of [-1,1])for(let x=-w/2+1.8;x<w/2;x+=2.5)for(let y=2;y<h-.5;y+=3){
      const point=new THREE.Vector3(x,y,face*(depth/2+.03)).applyAxisAngle(UP,s.yaw).add(p);
      windows.push(matrix(point,new THREE.Vector3(1.15,1.65,.07),s.yaw));
      frames.push(matrix(point.clone().add(new THREE.Vector3(0,-.9,0)),new THREE.Vector3(1.48,.16,.34),s.yaw));
      for(const sh of [-.74,.74]){
        const sp=new THREE.Vector3(x+sh,y,face*(depth/2+.05)).applyAxisAngle(UP,s.yaw).add(p);
        shutters.push(matrix(sp,new THREE.Vector3(.30,1.62,.06),s.yaw));
      }
    }
  }
  const hasPlaster=hasSurface('../biomes/med-plaster-diff.webp');
  const hasTerra=hasSurface('../biomes/terracotta-roof-diff.webp');
  instanced(scene,new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({
    map:tiled(hasPlaster?'../biomes/med-plaster-diff.webp':'ground-color.png',2),
    normalMap:tiled(hasPlaster?'../biomes/med-plaster-norm.webp':'ground-normal.png',2),
    normalScale:new THREE.Vector2(hasPlaster?.38:.08,hasPlaster?.38:.08),
    roughness:.88,
  }),walls,true,colors);
  const shape=new THREE.Shape();shape.moveTo(-.5,0);shape.lineTo(0,.5);shape.lineTo(.5,0);shape.closePath();const rg=new THREE.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false});rg.translate(0,0,-.5);
  instanced(scene,rg,new THREE.MeshStandardMaterial({
    color:hasTerra?'#e8c4b0':'#a45e3d',
    map:tiled(hasTerra?'../biomes/terracotta-roof-diff.webp':'bark-color.jpg',3,2),
    ...(hasTerra&&hasSurface('../biomes/terracotta-roof-norm.webp')?{normalMap:tiled('../biomes/terracotta-roof-norm.webp',3,2),normalScale:new THREE.Vector2(.65,.65)}:{}),
    roughness:.84,
  }),roof,true);
  instanced(scene,new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:'#1d3a46',metalness:.58,roughness:.18}),windows,false);
  instanced(scene,new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:'#e5dcc7',roughness:.88}),frames,true);
  instanced(scene,new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:'#3c5e4e',roughness:.82}),shutters,false);
}
/** Dockside bollards, industrial drums, and glowing safety pylons along Neon Harbor sidewalks. */
function addHarborStreetProps(scene:THREE.Scene,track:Track,rng:()=>number,roadSpace:RoadSpace){
  const bollards:THREE.Matrix4[]=[],drums:THREE.Matrix4[]=[],drumColors:THREE.Color[]=[],pylons:THREE.Matrix4[]=[],pylonColors:THREE.Color[]=[];
  const half=track.width/2;
  const drumPalette=['#266c86','#b84c2b','#354a5a','#c88d2c'];
  for(let d=24;d<track.length;d+=28){
    if(isHarborUnderpass(d,track.length))continue;
    const s=track.sample(d);
    for(const side of [-1,1]){
      const ext=side*track.forkOffset(d)*(track.shortcut?.side===side?1:0);
      const lane=side*(half+2.5)+ext;
      const bx=s.position.x+s.right.x*lane,bz=s.position.z+s.right.z*lane;
      if(!roadSpace.clear(bx,bz,.45))continue;
      bollards.push(at(s,lane,.52,new THREE.Vector3(.22,.82,.22)));
      pylons.push(at(s,lane,.92,new THREE.Vector3(.16,.14,.16)));
      pylonColors.push(new THREE.Color(streetLightColor(d)));
      if(rng()<.36){
        const cluster=side*(half+3.2)+ext;
        const dx=s.position.x+s.right.x*cluster,dz=s.position.z+s.right.z*cluster;
        if(roadSpace.clear(dx,dz,.65)){
          drums.push(at(s,cluster,.58,new THREE.Vector3(.58,.86,.58),(rng()-.5)*4));
          drumColors.push(new THREE.Color(drumPalette[Math.floor(rng()*drumPalette.length)]));
        }
      }
    }
  }
  const bGroup=instanced(scene,new THREE.CylinderGeometry(.5,.65,1,8),new THREE.MeshStandardMaterial({color:'#2c353d',metalness:.62,roughness:.44}),bollards,true);
  const pGroup=instanced(scene,new THREE.CylinderGeometry(.5,.5,1,8),new THREE.MeshBasicMaterial(),pylons,false,pylonColors);
  const dGroup=instanced(scene,new THREE.CylinderGeometry(.5,.5,1,10),new THREE.MeshStandardMaterial({metalness:.36,roughness:.58}),drums,true,drumColors);
  for(const g of [bGroup,pGroup,dGroup])g?.traverse(o=>{o.userData.lowDetail=true;o.userData.detailDistance=140;});
}
function addCity(scene:THREE.Scene,track:Track,rng:()=>number,roadSpace:RoadSpace){
  const styles:THREE.BufferGeometry[][]=[[],[],[]],ledges:THREE.Matrix4[]=[],rooftops:THREE.Matrix4[]=[],baseBlocks:THREE.Matrix4[]=[],crowns:THREE.Matrix4[]=[],crownColors:THREE.Color[]=[];
  const antennas:THREE.Matrix4[]=[],beacons:THREE.Matrix4[]=[];
  const block=(px:number,pz:number,y:number,w:number,h:number,d:number,style:number,color:THREE.Color)=>{
    const geo=new THREE.BoxGeometry(w,h,d);geo.translate(px,y+h/2,pz);const uv=geo.attributes.uv;
    for(let i=0;i<uv.count;i++){const face=Math.floor(i/4),horizontal=face<2?d:w;uv.setXY(i,uv.getX(i)*horizontal/12,uv.getY(i)*h/24);}
    const cs=[];for(let i=0;i<geo.attributes.position.count;i++)cs.push(color.r,color.g,color.b);geo.setAttribute('color',new THREE.Float32BufferAttribute(cs,3));styles[style].push(geo);
  };
  for(let x=-560;x<150;x+=62)for(let z=-480;z<490;z+=64){
    const px=x+rng()*12,pz=z+rng()*10,n=nearestRoad(track,px,pz);if(n.distance<30)continue;
    const style=Math.floor(rng()*3),w=18+rng()*15,d=18+rng()*15,h=24+Math.pow(rng(),1.6)*135;if(!roadSpace.place('building',px,pz,Math.hypot(w+2,d+2)/2))continue;
    const color=new THREE.Color().setHSL(style===1?.095:.57,.10+rng()*.12,.64+rng()*.22);
    // Stepped crowns, recessed upper floors and three facade families break up the skyline.
    if(h>80&&style!==1){
      block(px,pz,-2,w,h*.66,d,style,color);block(px,pz,h*.66-2,w*.82,h*.24,d*.82,style,color);block(px,pz,h*.9-2,w*.61,h*.1,d*.61,style,color);
      for(const [y,scale] of [[h*.66,1.02],[h*.9,.84],[h,.63]])ledges.push(matrix(new THREE.Vector3(px,y-1.9,pz),new THREE.Vector3(w*scale,.6,d*scale)));
      for(const side of [-1,1]){crowns.push(matrix(new THREE.Vector3(px+side*w*.32,h-1.35,pz),new THREE.Vector3(.1,.18,d*.64)));crownColors.push(new THREE.Color(style===0?'#8cd5dc':'#e9ba88'));}
    }else{
      block(px,pz,-2,w,h,d,style,color);ledges.push(matrix(new THREE.Vector3(px,h-1.85,pz),new THREE.Vector3(w+.8,.55,d+.8)));
      if(style===1)for(let y=10;y<h;y+=9)ledges.push(matrix(new THREE.Vector3(px,y-2,pz),new THREE.Vector3(w+.3,.2,d+.3)));
    }
    rooftops.push(matrix(new THREE.Vector3(px,h+.5,pz),new THREE.Vector3(w*.25,3,d*.25)));
    baseBlocks.push(matrix(new THREE.Vector3(px,.5,pz),new THREE.Vector3(w+2,5,d+2)));
    if(style===2&&h>95){
      antennas.push(matrix(new THREE.Vector3(px,h+6,pz),new THREE.Vector3(1,1,1)));
      beacons.push(matrix(new THREE.Vector3(px,h+13,pz),new THREE.Vector3(1,1,1)));
    }
  }
  styles.forEach((geometries,style)=>{
    const maps=facadeTextures(style),material=new THREE.MeshPhysicalMaterial({map:maps.color,emissiveMap:maps.light,roughnessMap:maps.roughness,emissive:'#ffffff',emissiveIntensity:1.5,vertexColors:true,roughness:1,metalness:style===1?.16:.52,clearcoat:style===1?.15:.48,clearcoatRoughness:.12});
    applyInteriorParallaxShader(material,{
      tag:`city-${style}`,
      roomWidth:style===1?3.1:3.8,
      roomHeight:style===1?3.1:3.5,
      strength:.86,
      warmBias:style===1?.74:style===0?.48:.34,
    });
    const geometry=mergeGeometries(geometries);geometries.forEach(g=>g.dispose());if(geometry)scene.add(spatialMesh(geometry,material,true,300));
  });
  instanced(scene,new THREE.CylinderGeometry(.08,.18,14,6),new THREE.MeshStandardMaterial({color:'#8a959c',metalness:.7,roughness:.4}),antennas);
  instanced(scene,new THREE.SphereGeometry(.22,6,4),new THREE.MeshBasicMaterial({color:new THREE.Color(3,.06,.015)}),beacons);
  const trimTransforms:THREE.Matrix4[]=[],trimColors:THREE.Color[]=[],trimFactors:THREE.Vector2[]=[];
  for(const [transforms,color,roughness,metalness] of [
    [ledges,'#687780',.55,.35],[rooftops,'#353f49',.7,0],[baseBlocks,'#5e6466',.8,0],
  ] as const){
    const tint=new THREE.Color(color),factors=new THREE.Vector2(roughness,metalness);
    for(const transform of transforms){trimTransforms.push(transform);trimColors.push(tint);trimFactors.push(factors);}
  }
  scene.add(spatialInstances(new THREE.BoxGeometry(),new VertexSurfaceMaterial({vertexColors:false}),trimTransforms,true,trimColors,300,trimFactors));
  instanced(scene,new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:new THREE.Color(2,2,2)}),crowns,false,crownColors);
  const billboardMats=['NOVA / MOTORS','AFTER / HOURS','APEX / RUSH','PURE / VELOCITY'].map((title,index)=>{
    const map=signTexture(title,index%2?'#e6b67c':'#6ed7e6','NEON HARBOR');
    return new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:'#ffffff',emissiveIntensity:1,side:THREE.DoubleSide});
  });
  const billboardBuckets:THREE.Matrix4[][]=[[],[],[],[]];
  for(let i=0;i<8;i++){const s=track.sample(i/8*track.length+35),p=s.position.clone().addScaledVector(s.right,i%2?33:-33);if(!roadSpace.place('billboard',p.x,p.z,6.6))continue;billboardBuckets[i%4].push(matrix(p.clone().add(new THREE.Vector3(0,12,0)),new THREE.Vector3(1,1,1),s.yaw+Math.PI));}
  billboardBuckets.forEach((transforms,index)=>{
    if(transforms.length)instanced(scene,new THREE.PlaneGeometry(13,5),billboardMats[index],transforms,false);
    else {billboardMats[index].map?.dispose();billboardMats[index].dispose();}
  });
}
function facadeTextures(style:number){
  const c=document.createElement('canvas');c.width=384;c.height=768;
  const ctx=c.getContext('2d')!,e=c.cloneNode() as HTMLCanvasElement,ec=e.getContext('2d')!,r=c.cloneNode() as HTMLCanvasElement,rc=r.getContext('2d')!,rng=random(917+style*133);
  ctx.fillStyle=['#334957','#777467','#233f50'][style];ctx.fillRect(0,0,c.width,c.height);ec.fillStyle='#000';ec.fillRect(0,0,e.width,e.height);rc.fillStyle='#b8b8b8';rc.fillRect(0,0,r.width,r.height);
  for(let y=0;y<768;y+=96)for(let x=0;x<384;x+=96){
    const lit=rng()>(style===1?.42:.60),inset=style===1?18:6,width=96-inset*2,height=style===1?65:79;
    ctx.fillStyle=lit?'#969b96':['#264555','#344148','#1b354c'][style];ctx.fillRect(x+inset,y+8,width,height);
    rc.fillStyle=style===1?'#777777':'#474747';rc.fillRect(x+inset,y+8,width,height);
    if(lit){
      const gradient=ec.createLinearGradient(0,y,0,y+90);gradient.addColorStop(0,rng()>.35?'#a69b84':'#8ca7af');gradient.addColorStop(1,'#4b473d');ec.fillStyle=gradient;ec.fillRect(x+inset,y+8,width,height);
      // Recessed ceilings, individual blinds and furniture give lit rooms depth.
      ec.fillStyle='#262c30';ec.fillRect(x+inset,y+8,width,8+rng()*9);
      if(rng()>.6){ec.fillStyle='#6c6d62';ec.fillRect(x+inset,y+21,width,18+rng()*15);}
      ec.fillStyle='#292e30';for(let k=0;k<3;k++)if(rng()>.4)ec.fillRect(x+inset+5+k*width/3,y+height-10,7,15+rng()*7);
    }
    for(const target of [ctx,ec]){target.fillStyle=target===ctx?'#1a2933':'#10171c';target.fillRect(x+47,y+8,2,height);}
    ctx.fillStyle=style===1?'#9c9887':'#6c7d86';ctx.fillRect(x,y+91,96,style===1?5:2);ctx.fillStyle='#172b38';ctx.fillRect(x,0,2,768);
  }
  const color=new THREE.CanvasTexture(c),light=new THREE.CanvasTexture(e),roughness=new THREE.CanvasTexture(r);
  for(const t of [color,light,roughness]){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;}color.colorSpace=light.colorSpace=THREE.SRGBColorSpace;return {color,light,roughness};
}
function addMarina(scene:THREE.Scene){
  const hullMaterial=new THREE.MeshStandardMaterial({color:'#dddcd2',roughness:.35,metalness:.15}),glass=new THREE.MeshStandardMaterial({color:'#233e49',metalness:.55,roughness:.15});
  const hulls:THREE.Matrix4[]=[],cabins:THREE.Matrix4[]=[],decks:THREE.Matrix4[]=[];
  const rotY=new THREE.Quaternion().setFromAxisAngle(UP,.25);
  const hullGeo=new THREE.CapsuleGeometry(1,6,3,8);hullGeo.rotateX(Math.PI/2);
  for(let i=0;i<7;i++){
    const base=new THREE.Vector3(280+i*17,-9.65,-125+(i%2)*22);
    hulls.push(new THREE.Matrix4().compose(base,rotY,new THREE.Vector3(1,.95,.55)));
    cabins.push(new THREE.Matrix4().compose(new THREE.Vector3(0,.8,-.4).applyQuaternion(rotY).add(base),rotY,new THREE.Vector3(1.5,.95,2.8)));
    decks.push(new THREE.Matrix4().compose(new THREE.Vector3(0,1.35,-.5).applyQuaternion(rotY).add(base),rotY,new THREE.Vector3(1.85,.12,3.2)));
  }
  instanced(scene,hullGeo,hullMaterial,hulls,false,undefined,400);
  instanced(scene,new THREE.BoxGeometry(),glass,cabins,false,undefined,400);
  instanced(scene,new THREE.BoxGeometry(),hullMaterial,decks,false,undefined,400);
}

/** Development audit: actual terrain triangles and independently measured scenery footprints. */
export function auditRoad(world:World,track:Track){
  track=world.roadSpace.track;
  world.scene.updateMatrixWorld(true);
  const terrain=world.scene.getObjectByName('terrain'),ray=new THREE.Raycaster(),violations:{kind:string;distance:number;lateral?:number;clearance:number}[]=[];
  let samples=0,minTerrainClearance=Infinity,minSceneryClearance=Infinity;
  if(terrain)for(let d=0;d<track.length;d+=3)for(const lateral of auditLanes(track,d)){
    const sample=track.sample(d),p=sample.position.clone().addScaledVector(sample.right,lateral);ray.set(new THREE.Vector3(p.x,1000,p.z),new THREE.Vector3(0,-1,0));
    const hit=ray.intersectObject(terrain,true)[0];if(hit){const clearance=p.y-hit.point.y;minTerrainClearance=Math.min(minTerrainClearance,clearance);if(clearance<.05)violations.push({kind:'terrain',distance:d,lateral,clearance});}samples++;
  }
  for(const item of world.roadSpace.placements){
    let distance=Infinity;for(const s of track.samples)distance=Math.min(distance,Math.hypot(item.x-s.position.x,item.z-s.position.z));
    const clearance=distance-track.width/2-item.radius;minSceneryClearance=Math.min(minSceneryClearance,clearance);if(clearance<1.9)violations.push({kind:item.kind,distance,clearance});
  }
  let minimumUnderpassClearance=Infinity;
  const roof=world.scene.getObjectByName('harbor-underpass-roof');
  if(roof){
    for(let d=HARBOR_UNDERPASS.start+1;d<HARBOR_UNDERPASS.end;d+=2)for(const lateral of [-track.width/2,0,track.width/2]){
      const sample=track.sample(d);
      ray.set(sample.position.addScaledVector(sample.right,lateral),UP);
      const hit=ray.intersectObject(roof,true)[0];
      const clearance=hit?.distance??0;
      minimumUnderpassClearance=Math.min(minimumUnderpassClearance,clearance);
      if(clearance<HARBOR_UNDERPASS.clearance-.2)violations.push({kind:'underpass-roof',distance:d,lateral,clearance});
    }
  }
  const kinds:Record<string,number>={};for(const p of world.roadSpace.placements)kinds[p.kind]=(kinds[p.kind]??0)+1;
  return {track:track.id,samples,kinds,placements:world.roadSpace.placements.length,minTerrainClearance:Number.isFinite(minTerrainClearance)?minTerrainClearance:null,minSceneryClearance,minUnderpassClearance:Number.isFinite(minimumUnderpassClearance)?minimumUnderpassClearance:null,violations};
}
function auditLanes(track:Track,distance:number){
  const range=track.roadBounds(distance),lanes=[-9,-4.5,0,4.5,9];
  if(range.left<-9)lanes.push(range.left,(range.left-9)/2);
  if(range.right>9)lanes.push(range.right,(range.right+9)/2);
  return lanes;
}
