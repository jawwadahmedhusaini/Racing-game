import * as THREE from 'three';
import {spatialMesh} from './batching';
import {hasSurface,signTexture,tiled} from './materials';
import {rampGeometry,rampHeight} from './ramp';
import {GUARDRAIL_HEIGHT,type Track,type TrackSample} from './track';
import type {RouteTheme} from './route-scenery';

export function routeTerrain(track:Track, theme:RouteTheme, nearest:(x:number,z:number)=>{distance:number;sample:TrackSample;progress:number}){
  const bounds=new THREE.Box3().setFromPoints(track.samples.map(sample=>sample.position)).expandByScalar(320);
  const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const rocky=track.id==='alpine'||track.id==='canyon';
  const groundHeight=(x:number,z:number)=>{
    const near=nearest(x,z);
    const coarse=Math.sin(x*.011+Math.sin(z*.009)*1.1)*Math.cos(z*.010);
    const grain=Math.sin(x*.046+z*.018)*Math.cos(z*.035-x*.016);
    const beyond=Math.max(0,near.distance-25);
    const fade=1-Math.exp(-beyond*.017);
    let mountains=0;
    if(track.id==='alpine'){
      // Multi-octave ridged alpine peaks replace the smooth sine-cubed cones with realistic craggy ridges.
      const r1=1-Math.abs(Math.sin(x*.0068+z*.0048+Math.sin(z*.0042)*1.3));
      const r2=1-Math.abs(Math.sin(x*.0165-z*.0125+Math.cos(x*.011)*.8));
      const r3=1-Math.abs(Math.sin(x*.034+z*.029));
      const crag=Math.pow(r1,2.2)*.64+Math.pow(r2,1.8)*.26+r3*.10;
      mountains=Math.min(1,beyond/165)*crag*124;
    }else if(track.id==='desert'){
      // Continuous sculpted Bonneville mountain range encircling the salt flat beyond 150m.
      const rim=THREE.MathUtils.smoothstep(beyond,135,310);
      const ridgeA=1-Math.abs(Math.sin(x*.0052+z*.0038+Math.cos(z*.0031)*1.4));
      const ridgeB=1-Math.abs(Math.sin(x*.013-z*.0095));
      mountains=rim*(ridgeA*ridgeA*42+ridgeB*14+8);
    }
    const relief=rocky?coarse*(track.id==='alpine'?34:32)+grain*6.5+mountains:
      track.id==='forest'?coarse*19+grain*2.5:coarse*2.6+grain*.45+mountains;
    const floor=track.id==='desert'?2:near.sample.position.y-(rocky?13:7);
    return THREE.MathUtils.lerp(near.sample.position.y-.96,floor+relief,fade);
  };
  const grid=new THREE.PlaneGeometry(size.x,size.z,155,133);
  grid.rotateX(-Math.PI/2);
  const positions=grid.attributes.position,uv=grid.attributes.uv;
  const light=new THREE.Color(theme.groundLight),dark=new THREE.Color(theme.groundDark),color=new THREE.Color();
  const colors=new Float32Array(positions.count*3);
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i)+center.x,z=positions.getZ(i)+center.z;
    positions.setXYZ(i,x,groundHeight(x,z),z);
    uv.setXY(i,x*.071,z*.071);
    const blend=.58+Math.sin(x*.014+Math.cos(z*.017))*Math.cos(z*.012)*.28+Math.sin(x*.059+z*.042)*.11;
    color.copy(dark).lerp(light,blend).toArray(colors,i*3);
  }
  grid.setAttribute('color',new THREE.BufferAttribute(colors,3));
  grid.computeVertexNormals();
  const forestMaps=track.id==='forest'&&hasSurface('../biomes/forest-floor-diff.webp');
  const alpineSnow=track.id==='alpine'&&hasSurface('../biomes/alpine-snow-diff.webp');
  const alpineRock=track.id==='alpine'&&hasSurface('../biomes/alpine-rock-diff.webp');
  const canyonMaps=track.id==='canyon'&&hasSurface('../biomes/canyon-sandstone-diff.webp');
  const desertMaps=track.id==='desert'&&hasSurface('../biomes/salt-crust-diff.webp');
  const diffName=forestMaps?'../biomes/forest-floor-diff.webp'
    :alpineSnow?'../biomes/alpine-snow-diff.webp'
    :canyonMaps?'../biomes/canyon-sandstone-diff.webp'
    :desertMaps?'../biomes/salt-crust-diff.webp':'ground-color.png';
  const normName=forestMaps?'../biomes/forest-floor-norm.webp'
    :alpineSnow?'../biomes/alpine-snow-norm.webp'
    :canyonMaps?'../biomes/canyon-sandstone-norm.webp'
    :desertMaps?'../biomes/salt-crust-norm.webp':'ground-normal.png';
  const material=new THREE.MeshStandardMaterial({
    map:tiled(diffName,1),
    normalMap:tiled(normName,1),
    ...(forestMaps&&hasSurface('../biomes/forest-floor-rough.webp')?{roughnessMap:tiled('../biomes/forest-floor-rough.webp',1)}:{}),
    normalScale:new THREE.Vector2(forestMaps||canyonMaps?.86:desertMaps?.74:.68,forestMaps||canyonMaps?.86:desertMaps?.74:.68),
    roughness:desertMaps?.62:alpineSnow?.68:forestMaps?.82:.94,
    metalness:desertMaps?.02:0,
    vertexColors:true,
  });
  material.onBeforeCompile=shader=>{
    shader.uniforms.uHazeColor={value:new THREE.Color(theme.horizon)};
    if(alpineRock)shader.uniforms.uAlpineRock={value:tiled('../biomes/alpine-rock-diff.webp',1)};
    shader.vertexShader='varying vec3 vCircuitGround; varying vec3 vCircuitNormal;\n'+shader.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nvCircuitGround=(modelMatrix*vec4(position,1.0)).xyz; vCircuitNormal=mat3(modelMatrix)*normal;');
    const terrain=track.id==='alpine'?`
      vec3 nrm=normalize(vCircuitNormal);
      float drift=14.0*sin(vCircuitGround.x*.032+vCircuitGround.z*.018)+6.0*cos(vCircuitGround.x*.075-vCircuitGround.z*.062);
      float snow=smoothstep(.40,.84,nrm.y)*smoothstep(-16.0,46.0,vCircuitGround.y+drift);
      float slateBand=.80+.20*smoothstep(-.5,.7,sin(vCircuitGround.y*.95+vCircuitGround.x*.03));
      ${alpineRock?`
        vec3 crag=texture2D(uAlpineRock,vCircuitGround.zy*.11).rgb*weights.x
          +texture2D(uAlpineRock,vCircuitGround.xz*.11).rgb*weights.y
          +texture2D(uAlpineRock,vCircuitGround.xy*.11).rgb*weights.z;
        vec3 cragCol=crag*vec3(.56,.62,.69)*slateBand;
        vec3 snowCol=mix(vec3(.82,.88,.93),photograph*vec3(.92,.96,1.0),.62);
        diffuseColor.rgb=mix(cragCol,snowCol,snow);
      `:`
        diffuseColor.rgb*=mix(slateBand,1.,snow);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.74,.81,.86)*(tint*.22+.78),snow*.88);
      `}
    `:track.id==='canyon'?`
      vec3 nrm=normalize(vCircuitNormal);
      float warp=sin(vCircuitGround.x*.029+vCircuitGround.z*.017)*2.1+cos(vCircuitGround.z*.041)*1.1;
      float bandA=smoothstep(-.65,.72,sin(vCircuitGround.y*1.15+warp));
      float bandB=smoothstep(-.45,.82,sin(vCircuitGround.y*2.85-warp*.7));
      vec3 strataTint=mix(vec3(.80,.58,.46),vec3(1.12,.92,.76),bandA)*mix(.86,1.08,bandB);
      float flatDust=smoothstep(.76,.96,nrm.y);
      ${canyonMaps?`
        vec3 sandCol=photograph*mix(vec3(1.18,.78,.58),vec3(1.06,.86,.70),flatDust);
        diffuseColor.rgb=mix(diffuseColor.rgb*.55,sandCol,.76)*mix(strataTint,vec3(.98,.88,.78),flatDust*.48);
      `:`
        diffuseColor.rgb*=mix(strataTint,vec3(.96,.88,.80),flatDust*.42);
      `}
    `:track.id==='forest'?`
      vec3 nrm=normalize(vCircuitNormal);
      float rockFace=1.-smoothstep(.56,.85,nrm.y);
      float mossPatch=.5+.5*sin(vCircuitGround.x*.028+cos(vCircuitGround.z*.025)*1.8);
      vec3 floorCol=photograph*mix(vec3(.72,.84,.64),vec3(.88,.82,.70),mossPatch);
      diffuseColor.rgb=mix(mix(diffuseColor.rgb*.56,floorCol,.74),vec3(.32,.37,.38)*(tint*.4+.6),rockFace*.64);
    `:`
      float saltMacro=.5+.5*sin(vCircuitGround.x*.022+sin(vCircuitGround.z*.019)*1.6)*cos(vCircuitGround.z*.021);
      float crust=.92+.12*smoothstep(.2,.85,sin(vCircuitGround.x*.18)*cos(vCircuitGround.z*.18));
      float rangeMask=smoothstep(6.0,26.0,vCircuitGround.y);
      vec3 rangeCol=mix(vec3(.56,.48,.52),vec3(.74,.62,.58),smoothstep(10.0,46.0,vCircuitGround.y))*(.78+.28*tint);
      ${desertMaps?`
        vec3 saltCol=mix(vec3(.84,.80,.78),vec3(.98,.94,.90),smoothstep(.22,.78,tint));
        float brine=smoothstep(.56,.88,saltMacro);
        vec3 flatCol=mix(saltCol*crust,vec3(.92,.85,.82),brine*.28);
        diffuseColor.rgb=mix(flatCol,rangeCol,rangeMask);
      `:`
        diffuseColor.rgb=mix(diffuseColor.rgb*mix(.92,1.08,saltMacro)*crust,rangeCol,rangeMask);
      `}
    `;
    const extraDecl=alpineRock?'uniform sampler2D uAlpineRock;\n':'';
    const saltSpecular=track.id==='desert'?`
      #include <lights_fragment_end>
      vec3 saltV=normalize(cameraPosition-vCircuitGround);
      float saltFresnel=pow(1.0-max(dot(normalize(vCircuitNormal),saltV),0.0),3.2);
      float saltPool=smoothstep(.45,.86,.5+.5*sin(vCircuitGround.x*.018+cos(vCircuitGround.z*.016)*1.7));
      reflectedLight.indirectSpecular+=vec3(.24,.20,.18)*saltFresnel*(.16+saltPool*.38);
    `:`#include <lights_fragment_end>`;
    shader.fragmentShader=`uniform vec3 uHazeColor;\n${extraDecl}varying vec3 vCircuitGround; varying vec3 vCircuitNormal;\n`+shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 weights=pow(abs(normalize(vCircuitNormal)),vec3(4.));
      weights/=max(.001,weights.x+weights.y+weights.z);
      vec3 photograph=texture2D(map,vCircuitGround.zy*.14).rgb*weights.x
        +texture2D(map,vCircuitGround.xz*.14).rgb*weights.y
        +texture2D(map,vCircuitGround.xy*.14).rgb*weights.z;
      photograph=mix(photograph,texture2D(map,vCircuitGround.xz*.019).rgb,.26);
      float tint=dot(photograph,vec3(.2126,.7152,.0722));
      diffuseColor.rgb *= .59+.72*tint;
      ${terrain}
    `).replace('#include <lights_fragment_end>',saltSpecular).replace('#include <fog_fragment>',`
      #include <fog_fragment>
      float aerialDist=smoothstep(135.,860.,length(cameraPosition-vCircuitGround));
      float aerialElev=1.-smoothstep(24.,210.,vCircuitGround.y)*.28;
      gl_FragColor.rgb=mix(gl_FragColor.rgb,uHazeColor,clamp(aerialDist*aerialElev*.44,0.,.48));
    `);
  };
  material.customProgramCacheKey=()=>`apex-ground-v5-${track.id}-${forestMaps?1:0}-${alpineSnow?1:0}-${canyonMaps?1:0}-${desertMaps?1:0}`;
  const ground=spatialMesh(grid,material,false,340);
  ground.name='terrain';
  return {ground,groundHeight};
}

export function addRouteFeatures(scene:THREE.Scene,track:Track,driveTrack:Track,night:boolean){
  const wedge=new THREE.MeshStandardMaterial({color:night?'#37596a':'#7b6751',roughness:.65,metalness:.3});
  const stripe=new THREE.MeshStandardMaterial({color:'#e1ac55',roughness:.75});
  const stripeShape=new THREE.BoxGeometry(1,.02,.25);
  const stripeTransforms:THREE.Matrix4[]=[];
  for(const ramp of driveTrack.ramps){
    const mesh=new THREE.Mesh(rampGeometry(driveTrack,ramp),wedge);
    mesh.receiveShadow=true;mesh.castShadow=true;mesh.name='jump-ramp';scene.add(mesh);
    const center=(ramp.left+ramp.right)/2;
    for(const offset of [1,4,7,10,ramp.length-1]){
      const distance=driveTrack.length*ramp.fraction+offset,s=driveTrack.sample(distance);
      const pos=s.position.clone().addScaledVector(s.right,center);
      pos.y+=rampHeight(driveTrack,distance,center,ramp)+.025;
      const rot=new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.asin(s.tangent.y)-Math.atan(ramp.rise/ramp.length),s.yaw,0,'YXZ'));
      stripeTransforms.push(new THREE.Matrix4().compose(pos,rot,new THREE.Vector3(ramp.right-ramp.left-.3,1,1)));
    }
  }
  if(stripeTransforms.length){
    const bars=new THREE.InstancedMesh(stripeShape,stripe,stripeTransforms.length);
    stripeTransforms.forEach((m,i)=>bars.setMatrixAt(i,m));
    bars.computeBoundingSphere();
    scene.add(bars);
  }else{stripeShape.dispose();stripe.dispose();}
  const padMaterial=new THREE.MeshStandardMaterial({color:'#27615b',emissive:'#225d46',emissiveIntensity:1.1,roughness:.48});
  const arrowMaterial=new THREE.MeshBasicMaterial({color:'#9ee8b8',side:THREE.DoubleSide});
  for(const pad of driveTrack.boostPads){
    const start=driveTrack.length*pad.fraction;
    const mesh=strip(driveTrack,start,start+pad.length,10,()=>[pad.left,pad.right],.051,padMaterial);
    mesh.name='boost-pad';scene.add(mesh);
    const arrows:number[]=[];
    const middle=(pad.left+pad.right)/2,span=(pad.right-pad.left)*.36;
    const vertex=(progress:number,lateral:number)=>{
      const sample=driveTrack.sample(progress),point=sample.position.addScaledVector(sample.right,lateral);
      arrows.push(point.x,point.y+.057,point.z);
    };
    for(const t of [.23,.50,.77]){
      const at=start+pad.length*t;
      for(const side of [-1,1]){
        vertex(at+1.1,middle);vertex(at-.7,middle+side*span);vertex(at-1.2,middle+side*span);
        vertex(at+1.1,middle);vertex(at-1.2,middle+side*span);vertex(at+.45,middle);
      }
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(arrows,3));
    scene.add(new THREE.Mesh(geometry,arrowMaterial));
  }
  if(!track.shortcut)return;
  const fork=track.shortcut;
  const start=fork.start*track.length,end=fork.end*track.length;
  const edge=fork.side*track.width/2;
  const bounds=(d:number)=>[edge,edge+fork.side*track.divider(d)].sort((a,b)=>a-b);
  const railMaterial=new THREE.MeshStandardMaterial({color:'#adb1a8',roughness:.78,metalness:.35,side:THREE.DoubleSide});
  const deckMaterial=new THREE.MeshStandardMaterial({color:'#624e3b',roughness:.9,side:THREE.DoubleSide});
  // The raised divider follows the same active interval as the two collision lanes.
  const split=start+(end-start)*.28,merge=start+(end-start)*.72;
  const top=strip(track,split,merge,42,bounds,GUARDRAIL_HEIGHT,railMaterial);
  top.name='shortcut-rail';scene.add(top);
  for(const side of [0,1]){
    const rail=strip(track,split,merge,42,dist=>[bounds(dist)[side],bounds(dist)[side]],GUARDRAIL_HEIGHT,railMaterial,0);
    rail.name='shortcut-rail-face';scene.add(rail);
  }
  const laneMaterial=new THREE.MeshBasicMaterial({color:'#e2b269',side:THREE.DoubleSide});
  for(const [from,to] of [[start,split],[merge,end]]){
    scene.add(strip(track,from,to,24,d=>[track.shortcutLane(d)-.055,track.shortcutLane(d)+.055],.045,laneMaterial));
  }
  scene.add(strip(track,split,merge,28,bounds,.04,deckMaterial));
  const entry=driveTrack.shortcut!.start*driveTrack.length;
  const sign=signTexture('SHORTCUT','#f6c66d',driveTrack.shortcut!.side>0?'KEEP RIGHT':'KEEP LEFT');
  const signMat=new THREE.MeshStandardMaterial({map:sign,emissiveMap:sign,emissive:'#ddd0ac',emissiveIntensity:night?.56:.2,side:THREE.DoubleSide});
  const sample=driveTrack.sample(entry-16),board=new THREE.Mesh(new THREE.PlaneGeometry(4.4,1.35),signMat);
  board.position.copy(sample.position).addScaledVector(sample.right,driveTrack.shortcut!.side*(track.width/2+1.7));
  board.position.y+=2.3;board.rotation.y=sample.yaw+Math.PI;scene.add(board);
  const postGeometry=new THREE.BoxGeometry(.09,3.2,.09);
  for(const side of [-1,1]){
    const post=new THREE.Mesh(postGeometry,railMaterial);
    post.position.copy(board.position).addScaledVector(sample.right,side*1.7);
    post.position.y-=1.73;post.rotation.y=sample.yaw;scene.add(post);
  }
}

function strip(track:Track,from:number,to:number,steps:number,bounds:(distance:number)=>number[],height:number,material:THREE.Material,low=height){
  const positions:number[]=[],indices:number[]=[];
  for(let i=0;i<=steps;i++){
    const distance=THREE.MathUtils.lerp(from,to,i/steps),sample=track.sample(distance),[left,right]=bounds(distance);
    for(const [side,level] of [[left,height],[right,low]]){
      const point=sample.position.clone().addScaledVector(sample.right,side);
      positions.push(point.x,point.y+level,point.z);
    }
    if(i<steps){const a=i*2;indices.push(a,a+1,a+2,a+2,a+1,a+3);}
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();
  const mesh=new THREE.Mesh(geometry,material);
  mesh.receiveShadow=true;
  return mesh;
}
