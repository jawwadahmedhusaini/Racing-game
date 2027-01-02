import * as THREE from 'three';
import {spatialInstances,spatialMesh} from './batching';
import {hasSurface,random,tiled} from './materials';
import type {RoadSpace} from './road-space';
import type {Track} from './track';

export interface RouteTheme {
  fog:string;
  fogDensity:number;
  sky:string;
  horizon:string;
  ambientSky:string;
  ambientGround:string;
  sun:string;
  sunIntensity:number;
  ground:string;
  groundDark:string;
  groundLight:string;
}

const themes = {
  alpine: {
    fog:'#9db8cb',fogDensity:.00118,sky:'#598ab8',horizon:'#bdd8e5',
    ambientSky:'#c1dcff',ambientGround:'#7e91a7',sun:'#f6ebdf',sunIntensity:2.05,
    ground:'#95a7ac',groundDark:'#657682',groundLight:'#e2eaf0',
  },
  canyon: {
    fog:'#d9aa88',fogDensity:.00098,sky:'#719dc0',horizon:'#e5b699',
    ambientSky:'#e9d2bc',ambientGround:'#984f39',sun:'#ffd8a9',sunIntensity:2.20,
    ground:'#b37353',groundDark:'#824b39',groundLight:'#d49b70',
  },
  forest: {
    fog:'#899f9b',fogDensity:.00118,sky:'#658e9e',horizon:'#bac9b0',
    ambientSky:'#b9dadd',ambientGround:'#4c5740',sun:'#ffe2ad',sunIntensity:1.95,
    ground:'#647150',groundDark:'#404d3e',groundLight:'#868667',
  },
  desert: {
    fog:'#c6a6a5',fogDensity:.00084,sky:'#746c98',horizon:'#f1bd9b',
    ambientSky:'#d0cef2',ambientGround:'#a395a4',sun:'#ffba86',sunIntensity:2.05,
    ground:'#c9bdba',groundDark:'#958b9c',groundLight:'#e2d7ce',
  },
} satisfies Record<string,RouteTheme>;

export function routeTheme(id:string):RouteTheme|undefined {
  return Object.hasOwn(themes,id)?themes[id as keyof typeof themes]:undefined;
}

type Surface = 'solid'|'metal'|'glass'|'lamp';
type Primitive = 'box'|'round'|'drum'|'rock'|'cone'|'spruce'|'dome'|'dish';
type XYZ = [number,number,number];
type GroundHeight = (x:number,z:number)=>number;
type Frame = {base:THREE.Vector3;yaw:number};
type Instances = {shape:Primitive;surface:Surface;matrices:THREE.Matrix4[];colors:THREE.Color[];cast:boolean};

const up=new THREE.Vector3(0,1,0);
const stone=['#b47f5d','#9a6347','#be8863','#96593e','#c7926c'];
const slate=['#52606b','#73838b','#606e7c','#88959c'];
const pine=['#cadad2','#e0eee0','#f1e9dd','#dbeae8','#e1e4ea'];
const umber='#584132';
const paleWood='#9f7451';
const snow='#dce8eb';
const signal='#c48442';
const steel='#46535c';

function local(frame:Frame,x:number,y:number,z:number) {
  return new THREE.Vector3(x,y,z).applyAxisAngle(up,frame.yaw).add(frame.base);
}

function geometry(shape:Primitive):THREE.BufferGeometry {
  switch(shape) {
    case 'box': return new THREE.BoxGeometry();
    case 'round': return new THREE.CylinderGeometry(.5,.5,1,20);
    case 'drum': return new THREE.CylinderGeometry(.43,.5,1,12);
    case 'cone': return new THREE.CylinderGeometry(.27,.5,1,12);
    case 'dome': return new THREE.SphereGeometry(.5,28,12,0,Math.PI*2,0,Math.PI/2);
    case 'dish': return new THREE.LatheGeometry([
      new THREE.Vector2(.001,0),new THREE.Vector2(.12,.009),new THREE.Vector2(.23,.032),
      new THREE.Vector2(.34,.072),new THREE.Vector2(.44,.118),new THREE.Vector2(.5,.16),
      new THREE.Vector2(.496,.179),new THREE.Vector2(.30,.072),new THREE.Vector2(.001,.018),
    ],24);
    case 'rock': {
      const base=new THREE.CylinderGeometry(.32,.56,1,14,6).toNonIndexed();
      const points=base.attributes.position;
      for(let i=0;i<points.count;i++){
        const x=points.getX(i),y=points.getY(i),z=points.getZ(i);
        const angle=Math.atan2(x,z);
        const ridge=1+.20*Math.sin(angle*3+.4)+.13*Math.cos(angle*5-.8)+.07*Math.sin(angle*7+1.2);
        const strata=1+.09*Math.sin(y*15.5+angle*.8)+.06*Math.cos(y*8.5-angle*2.0);
        const crown=y>.34?1-(y-.34)*1.15:1;
        const factor=ridge*strata*Math.max(.42,crown);
        const ledgeY=y>.44?y+(x-z)*.06-.03*Math.hypot(x,z):y+(x-z)*.09;
        points.setXYZ(i,x*factor+(y+.5)*.05,ledgeY,z*factor+y*.07);
      }
      base.computeVertexNormals();
      return base;
    }
    case 'spruce': return spruceGeometry();
  }
}

function spruceGeometry(){
  const positions:number[]=[],colors:number[]=[],uvs:number[]=[],segments=12;
  const green=new THREE.Color('#395c48'),tipGreen=new THREE.Color('#5a8062'),bark=new THREE.Color(umber);
  const cylinder=new THREE.CylinderGeometry(.026,.065,.44,8);
  const trunk=cylinder.toNonIndexed().translate(0,.20,0),trunkPoints=trunk.attributes.position;
  cylinder.dispose();
  for(let i=0;i<trunkPoints.count;i++){
    positions.push(trunkPoints.getX(i),trunkPoints.getY(i),trunkPoints.getZ(i));
    colors.push(bark.r,bark.g,bark.b);
    uvs.push(.5,.5);
  }
  trunk.dispose();
  // 7 layered drooping conifer bough tiers with star-serrated branch tips & UV-mapped foliage texture.
  for(let layer=0;layer<7;layer++){
    const frac=layer/6;
    const spread=.54*(1-frac*.78),bottom=.13+frac*.68,top=bottom+.22*(1-frac*.26);
    const droop=.055*(1-frac*.65);
    const tierCol=green.clone().lerp(tipGreen,frac*.55);
    for(let i=0;i<segments;i++){
      const phase=layer*.41;
      const a=(i/segments)*Math.PI*2+phase,b=((i+1)/segments)*Math.PI*2+phase;
      const mid=(a+b)*.5;
      const rA=spread*(i%2===0?1:.74),rB=spread*(i%2===0?.74:1),rMid=spread*1.08;
      const yA=bottom-droop*(i%2===0?1:.35),yB=bottom-droop*(i%2===0?.35:1),yMid=bottom-droop*1.15;
      const shade=.78+(i%3)*.11;
      // Upper sculpted bough face split across serrated tip (rMid) for rich evergreen silhouette
      positions.push(
        rA*Math.cos(a),yA,rA*Math.sin(a),
        0,top,0,
        rMid*Math.cos(mid),yMid,rMid*Math.sin(mid),
      );
      uvs.push(0,0, .5,1, 1,0);
      for(const f of [.78,1.06,.92])colors.push(tierCol.r*f*shade,tierCol.g*f*shade,tierCol.b*f*shade);
      positions.push(
        rMid*Math.cos(mid),yMid,rMid*Math.sin(mid),
        0,top,0,
        rB*Math.cos(b),yB,rB*Math.sin(b),
      );
      uvs.push(0,0, .5,1, 1,0);
      for(const f of [.92,1.06,.78])colors.push(tierCol.r*f*shade,tierCol.g*f*shade,tierCol.b*f*shade);
      // Shaded underside bough card for volumetric fullness from low chase-cam angles
      positions.push(
        rB*Math.cos(b),yB,rB*Math.sin(b),
        0,bottom+.04,0,
        rA*Math.cos(a),yA,rA*Math.sin(a),
      );
      uvs.push(1,0, .5,.5, 0,0);
      for(const f of [.46,.38,.44])colors.push(tierCol.r*f*shade,tierCol.g*f*shade,tierCol.b*f*shade);
    }
  }
  const foliage=new THREE.BufferGeometry();
  foliage.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  foliage.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  foliage.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  foliage.computeVertexNormals();
  return foliage;
}

class RouteArt {
  private readonly batches=new Map<string,Instances>();
  group=new THREE.Group();

  constructor(readonly track:Track,readonly space:RoadSpace,readonly ground:GroundHeight){
    this.group.name=`${track.id}-scenery`;
  }

  part(frame:Frame,shape:Primitive,color:string,point:XYZ,size:XYZ,surface:Surface='solid',tilt:XYZ=[0,0,0],cast=true){
    const direction=new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt[0],frame.yaw+tilt[1],tilt[2],'YXZ'));
    this.put(shape,surface,local(frame,...point),new THREE.Vector3(...size),direction,color,cast);
  }

  beam(frame:Frame,a:XYZ,b:XYZ,width:number,color:string,surface:Surface='solid',cast=true){
    const start=local(frame,...a),end=local(frame,...b),span=end.clone().sub(start);
    const direction=new THREE.Quaternion().setFromUnitVectors(up,span.clone().normalize());
    this.put('box',surface,start.lerp(end,.5),new THREE.Vector3(width,span.length(),width),direction,color,cast);
  }

  private put(shape:Primitive,surface:Surface,position:THREE.Vector3,size:THREE.Vector3,direction:THREE.Quaternion,color:string,cast:boolean){
    const key=`${shape}/${surface}/${cast}`;
    let batch=this.batches.get(key);
    if(!batch){batch={shape,surface,matrices:[],colors:[],cast};this.batches.set(key,batch);}
    batch.matrices.push(new THREE.Matrix4().compose(position,direction,size));
    batch.colors.push(new THREE.Color(color));
  }

  road(fraction:number):Frame {
    const {position,yaw}=this.track.sample(fraction*this.track.length);
    return {base:position,yaw};
  }

  site(kind:string,fraction:number,side:number,offset:number,radius:number):Frame|undefined {
    for(const along of [0,.009,-.009,.019,-.019])for(const lateral of [side,-side])for(const extra of [0,10,24]){
      const frame=this.road(fraction+along),p=local(frame,lateral*(offset+extra),0,0);
      if(!this.space.reserve(kind,p.x,p.z,radius))continue;
      p.y=this.ground(p.x,p.z);
      return {base:p,yaw:frame.yaw};
    }
  }

  finish(scene:THREE.Scene){
    const shapes=new Map<Primitive,THREE.BufferGeometry>();
    const materials=new Map<string,THREE.Material>();
    const id=this.track.id;
    const rockDiff=id==='canyon'&&hasSurface('../biomes/canyon-sandstone-diff.webp')?'../biomes/canyon-sandstone-diff.webp'
      :(id==='alpine'||id==='forest')&&hasSurface('../biomes/alpine-rock-diff.webp')?'../biomes/alpine-rock-diff.webp'
      :id==='desert'&&hasSurface('../biomes/salt-crust-diff.webp')?'../biomes/salt-crust-diff.webp':undefined;
    const rockNorm=id==='canyon'&&hasSurface('../biomes/canyon-sandstone-norm.webp')?'../biomes/canyon-sandstone-norm.webp'
      :(id==='alpine'||id==='forest')&&hasSurface('../biomes/alpine-rock-norm.webp')?'../biomes/alpine-rock-norm.webp'
      :hasSurface('ground-normal.png')?'ground-normal.png':undefined;
    for(const {shape,surface,matrices,colors,cast} of this.batches.values()){
      const key=`${surface}/${shape==='spruce'?'spruce':shape==='rock'?'rock':'base'}`;
      let material=materials.get(key),model=shapes.get(shape);
      if(!model){model=geometry(shape);shapes.set(shape,model);}
      if(!material){
        switch(surface){
          case 'solid': material=shape==='rock'
            ?new THREE.MeshStandardMaterial({
              roughness:.92,
              ...(rockDiff?{map:tiled(rockDiff,2)}:{ }),
              ...(rockNorm?{normalMap:tiled(rockNorm,2),normalScale:new THREE.Vector2(.75,.75)}:{ }),
            })
            :shape==='spruce'
              ?new THREE.MeshStandardMaterial({
                roughness:.84,
                vertexColors:true,
                ...(hasSurface('foliage-color.png')?{map:tiled('foliage-color.png',2)}:{}),
                ...(hasSurface('foliage-normal.png')?{normalMap:tiled('foliage-normal.png',2),normalScale:new THREE.Vector2(.65,.65)}:{}),
              })
              :new THREE.MeshStandardMaterial({roughness:.88});
            break;
          case 'metal': material=new THREE.MeshStandardMaterial({roughness:.46,metalness:.48});break;
          case 'glass': material=new THREE.MeshStandardMaterial({roughness:.29,metalness:.45,emissive:'#18252f',emissiveIntensity:.36});break;
          case 'lamp': material=new THREE.MeshBasicMaterial();break;
        }
        materials.set(key,material);
      }
      const group=spatialInstances(model,material,matrices,cast,colors,280);
      group.name=`${shape}-${surface}`;
      this.group.add(group);
    }
    scene.add(this.group);
  }
}

export function addRouteScenery(scene:THREE.Scene,track:Track,roadSpace:RoadSpace,groundHeight:GroundHeight){
  const art=new RouteArt(track,roadSpace,groundHeight);
  switch(String(track.id)){
    case 'alpine': alpine(art);break;
    case 'canyon': canyon(art);break;
    case 'forest': forest(art);break;
    case 'desert': desert(art);break;
    default: return;
  }
  art.finish(scene);
}

function roof(art:RouteArt,frame:Frame,width:number,depth:number,eaves:number,rise:number,color:string,thickness=.26){
  const angle=Math.atan2(rise,width/2),slope=Math.hypot(width/2,rise);
  for(const side of [-1,1]){
    art.part(frame,'box',color,[side*width/4,eaves+rise/2,0],[slope+.17,thickness,depth],'solid',[0,0,-side*angle]);
    art.part(frame,'box',color,[side*width/2,eaves,0],[.22,.28,depth+.25]);
  }
  art.part(frame,'box',color,[0,eaves+rise+.07,0],[.29,.23,depth+.2]);
}

function cabin(art:RouteArt,frame:Frame,width:number,depth:number,wall:string,roofColor:string){
  art.part(frame,'box',slate[1],[0,-.24,0],[width+.4,1.5,depth+.45]);
  art.part(frame,'box',wall,[0,2.16,0],[width,4.3,depth]);
  roof(art,frame,width+1.15,depth+1.2,4.34,1.75,roofColor);
  for(const side of [-1,1]){
    art.part(frame,'box',paleWood,[side*(width/2+.02),.53,0],[.11,.17,depth]);
    art.part(frame,'box',paleWood,[side*(width/2+.02),3.75,0],[.11,.2,depth]);
    for(const z of [-depth*.28,0,depth*.28]){
      art.part(frame,'box',paleWood,[side*(width/2+.035),2.46,z],[.14,1.38,1.5]);
      art.part(frame,'box','#2d515e',[side*(width/2+.12),2.48,z],[.05,1.15,1.27],'glass');
    }
  }
  for(const end of [-1,1]){
    art.part(frame,'box',umber,[0,1.39,end*(depth/2+.04)],[1.52,2.78,.1]);
    art.part(frame,'box',paleWood,[0,3.28,end*(depth/2+.04)],[width-.3,.15,.1]);
    art.beam(frame,[-width*.48,4.2,end*depth/2],[0,5.85,end*depth/2],.2,paleWood);
    art.beam(frame,[0,5.85,end*depth/2],[width*.48,4.2,end*depth/2],.2,paleWood);
  }
  art.part(frame,'box',slate[0],[width*.27,5.58,depth*.24],[.85,2.8,.78]);
  art.part(frame,'box',steel,[width*.27,7,depth*.24],[1.05,.22,.98],'metal');
}

function roadShed(art:RouteArt,fraction:number,timber:boolean){
  const kind=timber?'covered-bridge-post':'snow-shed-post';
  const zPositions=timber?[-15,-7.5,0,7.5,15]:[-20,-10,0,10,20];
  const depth=zPositions.at(-1)!*2+3;
  const radius=timber?1.12:1.45;
  for(const along of [0,.006,-.006,.014,-.014])for(const halfWidth of [13,15.5,18.5,22,26]){
    const target=fraction+along,frame=art.road(target);
    const posts=zPositions.flatMap(z=>[-halfWidth,halfWidth].map(x=>({x,z,p:local(frame,x,0,z)})));
    if(!posts.every(({p})=>art.space.clear(p.x,p.z,radius)))continue;
    const highRoad=Math.max(...zPositions.map(z=>art.track.sample(target*art.track.length+z).position.y));
    const eaves=highRoad-frame.base.y+(timber?10.3:11.9);
    const main=timber?'#6d4832':'#526470',trim=timber?'#b08055':'#b3c0c4';
    for(const {x,z,p} of posts){
      art.space.reserve(kind,p.x,p.z,radius);
      const base=art.ground(p.x,p.z)-frame.base.y-1;
      art.part(frame,'box',timber?'#777b75':'#7a868e',[x,base+.8,z],[radius*1.35,1.6,radius*1.4]);
      art.beam(frame,[x,base+1.08,z],[x,eaves+.19,z],timber?.62:.88,main);
      art.part(frame,'box',trim,[x,eaves-.38,z],[radius*1.18,.45,radius*1.25]);
    }
    const roofWidth=halfWidth*2+2.5,rise=timber?6:3;
    roof(art,frame,roofWidth,depth,eaves,rise,timber?'#474642':snow,timber?.5:.68);
    for(const z of zPositions){
      art.beam(frame,[-halfWidth,eaves-.64,z],[halfWidth,eaves-.64,z],.46,main);
      art.beam(frame,[0,eaves-.66,z],[0,eaves+rise-.26,z],.33,trim);
      for(const side of [-1,1]){
        art.beam(frame,[side*halfWidth,eaves-2.7,z],[side*(halfWidth-2.2),eaves-.4,z],.24,trim);
        art.beam(frame,[side*halfWidth,eaves-.41,z],[0,eaves+rise-.27,z],.34,main);
        if(timber)art.beam(frame,[side*halfWidth,eaves-.63,z],[side*halfWidth*.54,eaves+rise*.43,z],.3,trim);
      }
    }
    for(const side of [-1,1]){
      if(timber){
        for(const y of [eaves-3.2,eaves-4.9])art.part(frame,'box',main,[side*(halfWidth+.06),y,0],[.34,.22,depth-2]);
        for(let i=0;i<zPositions.length-1;i++){
          const a=zPositions[i],b=zPositions[i+1];
          art.beam(frame,[side*halfWidth,eaves-4.9,a],[side*halfWidth,eaves-1.9,b],.21,trim);
          art.beam(frame,[side*halfWidth,eaves-1.9,a],[side*halfWidth,eaves-4.9,b],.21,trim);
        }
      }else{
        art.part(frame,'box',main,[side*(halfWidth+.22),eaves-.29,0],[.77,.55,depth+.3],'metal');
        for(let z=-depth/2;z<depth/2;z+=2.75){
          const angle=Math.atan2(rise,roofWidth/2);
          art.part(frame,'box','#77939f',[side*roofWidth/4,eaves+rise/2+.37,z],[Math.hypot(roofWidth/2,rise),.10,.12],'metal',[0,0,-side*angle]);
        }
      }
    }
    for(const z of [-depth/2+.35,depth/2-.35]){
      art.part(frame,'box',timber?trim:signal,[0,eaves-.97,z],[6.1,.21,.38]);
      for(const x of [-2.5,0,2.5])art.part(frame,'box','#ffe3af',[x,eaves-1.12,z],[.4,.12,.29],'lamp',undefined,false);
    }
    return;
  }
}

function roadsideRocks(art:RouteArt,colors:string[],seed:number,spacing:number){
  const rng=random(seed);
  for(let distance=24;distance<art.track.length;distance+=spacing){
    const frame=art.road(distance/art.track.length);
    for(const side of [-1,1]){
      const width=1.8+rng()*4.7,height=1.2+rng()*3.2,depth=1.5+rng()*3.8;
      const p=local(frame,side*(18+rng()*15),0,(rng()-.5)*13);
      if(!art.space.place('roadside-rock',p.x,p.z,Math.hypot(width,depth)*.68))continue;
      p.y=art.ground(p.x,p.z)+height*.32;
      art.part({base:p,yaw:frame.yaw},'rock',colors[Math.floor(rng()*colors.length)],[0,0,0],[width,height,depth],'solid',[0,rng()*Math.PI*2,0],false);
    }
  }
}

function retainingWall(art:RouteArt,fraction:number,side:number,count:number){
  for(let i=0;i<count;i++){
    const distance=fraction*art.track.length+(i-(count-1)/2)*6.6,frame=art.road(distance/art.track.length);
    for(const offset of [16,22,28]){
      const p=local(frame,side*offset,0,0);
      if(!art.space.reserve('alpine-retaining-wall',p.x,p.z,3.6))continue;
      const ground=art.ground(p.x,p.z),height=Math.max(4.5,frame.base.y+3.8-ground);
      const wall={base:p.setY(ground-.65),yaw:frame.yaw};
      art.part(wall,'box',slate[i%slate.length],[0,height/2,0],[2.15,height,6.4]);
      art.part(wall,'box',snow,[0,height+.19,0],[2.42,.38,6.43]);
      for(let y=1.2;y<height;y+=1.15)art.part(wall,'box',slate[0],[-side*1.098,y,0],[.07,.055,6.36]);
      art.part(wall,'box','#c48542',[-side*1.1,Math.max(1.05,frame.base.y-ground+.5),0],[.07,.21,5.9]);
      break;
    }
  }
}

function quarry(art:RouteArt,frame:Frame){
  const girder='#536069',conveyor='#3a464e',accent='#7d664f';
  art.part(frame,'box','#6a747c',[0,-.45,0],[21,1.45,28]);
  cabin(art,{base:local(frame,-6,0,4),yaw:frame.yaw},6.5,9.5,'#756354','#4d5c66');
  for(const x of [-3,3]){
    for(const [z,y] of [[-13,6],[0,13],[12,20]]){
      art.beam(frame,[x,0,z],[x*.72,y,z],.53,girder,'metal');
      art.beam(frame,[-x*.83,0,z-2.3],[x*.72,y,z],.27,girder,'metal');
      art.part(frame,'box',steel,[x,1.1,z],[1.5,2.2,1.7]);
    }
    art.beam(frame,[x,6,-13],[x*.72,20,12],.62,girder,'metal');
    art.beam(frame,[x,7.4,-13],[x*.72,21.4,12],.28,girder,'metal');
    for(let i=0;i<6;i++){
      const z=-13+i*4.15,y=6+i*2.33;
      art.beam(frame,[x,y,z],[x,y+3.55,z+4.15],.18,girder,'metal');
      art.beam(frame,[x,y+1.45,z],[x,y+2.2,z+4.15],.18,girder,'metal');
    }
  }
  art.part(frame,'box',conveyor,[0,13.28,-.5],[4.8,.65,28.55],'metal',[-Math.atan2(14,25),0,0]);
  art.part(frame,'cone',steel,[0,19.55,12],[6.7,4,6.4],'metal',[Math.PI,0,0]);
  art.part(frame,'box',accent,[0,22,12],[7.2,2.6,7.2],'metal');
  for(const side of [-1,1])art.part(frame,'box','#182c3b',[side*3.62,22.35,12],[.06,1.05,5.7],'glass');
  for(let i=0;i<5;i++)art.part(frame,'rock',slate[i%4],[4+Math.sin(i*3)*2,1.2,13-i*2.2],[4.8,3.2,5],'solid',[0,i*1.7,0]);
}

function alpine(art:RouteArt){
  const [quarryAt=.145,shedAt=.386,overlookAt=.54]=art.track.setPieces;
  roadShed(art,shedAt,false);
  const pit=art.site('alpine-quarry',quarryAt,-1,44,19);
  if(pit)quarry(art,pit);
  const overlook=art.site('alpine-overlook',overlookAt,1,30,11);
  if(overlook)cabin(art,overlook,10,13,'#8a6751',snow);
  const trailhead=art.site('alpine-trailhead',.027,1,25,9);
  if(trailhead)cabin(art,trailhead,8,11,'#695f51',snow);
  retainingWall(art,.036,-1,10);
  retainingWall(art,quarryAt-.018,1,8);
  retainingWall(art,overlookAt,-1,13);
  // Snow-dusted alpine conifers along Glacier Pass slopes.
  const pineRng=random(6142);
  for(let d=14;d<art.track.length;d+=24){
    const frame=art.road(d/art.track.length);
    for(const side of [-1,1]){
      const p=local(frame,side*(21+pineRng()*26),0,(pineRng()-.5)*14);
      const h=8+pineRng()*10,width=h*(.31+pineRng()*.08);
      if(art.space.place('alpine-pine',p.x,p.z,width*.56)){
        const y=art.ground(p.x,p.z);
        art.part({base:new THREE.Vector3(p.x,y-.18,p.z),yaw:pineRng()*Math.PI*2},'spruce',pineRng()>.4?'#d5e6e6':'#b8d0cf',[0,0,0],[width,h,width],'solid',undefined,false);
      }
    }
  }
  roadsideRocks(art,[...slate,snow],93,44);
}

function naturalArch(art:RouteArt,fraction:number){
  for(const offset of [0,.009,-.009,.017,-.017])for(const width of [27,33,40]){
    const target=fraction+offset,frame=art.road(target);
    const feet=[local(frame,-width,0,0),local(frame,width,0,0)];
    const radius=10.5;
    if(!feet.every(p=>art.space.clear(p.x,p.z,radius)))continue;
    const y=feet.map(p=>art.ground(p.x,p.z)-frame.base.y);
    feet.forEach((p,i)=>{
      art.space.reserve('sandstone-arch-foot',p.x,p.z,radius);
      const x=i===0?-width:width,h=Math.max(5,5.5-y[i]);
      for(let layer=0;layer<5;layer++){
        const scale=1-layer*.084;
        art.part(frame,'rock',stone[layer],[x,y[i]+h*(layer+.37)/5,0],[14.5*scale,h/4.1,13.6*scale],'solid',[0,.24*layer,0]);
      }
    });
    const segments=21,bands=5,position:number[]=[],color:number[]=[],uvs:number[]=[],rng=random(573);
    const jitter=Array.from({length:segments+1},()=>rng()-.5);
    const point=(i:number,t:number,side:number)=>{
      const angle=Math.PI*i/segments,sin=Math.sin(angle),cos=-Math.cos(angle);
      const x=cos*(width-3+t*7.5)+jitter[i]*1.85;
      const base=THREE.MathUtils.lerp(Math.max(y[0]+3,2),Math.max(y[1]+3,2),i/segments);
      const height=base+sin*(20+t*(7.3+2.3*Math.sin(angle*3.2)))+jitter[i]*2+t*1.4;
      const z=side*(3.8+sin*.9+(t-.5)*1.7)+1.95*Math.sin(angle*3.7)+jitter[i]*1.65;
      return local(frame,x,height,z);
    };
    const face=(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3,d:THREE.Vector3,tint:string,shade:number,u0:number,u1:number,v0:number,v1:number)=>{
      const v=new THREE.Color(tint).multiplyScalar(shade);
      const coords:[THREE.Vector3,number,number][]=[[a,u0,v0],[b,u1,v0],[c,u1,v1],[a,u0,v0],[c,u1,v1],[d,u0,v1]];
      for(const [p,uu,vv] of coords){position.push(p.x,p.y,p.z);color.push(v.r,v.g,v.b);uvs.push(uu,vv);}
    };
    for(let i=0;i<segments;i++){
      const u0=i/segments*6,u1=(i+1)/segments*6;
      for(let band=0;band<bands;band++){
        const lo=band/bands,hi=(band+1)/bands;
        for(const side of [-1,1])face(point(i,lo,side),point(i+1,lo,side),point(i+1,hi,side),point(i,hi,side),stone[band],.88+rng()*.20,u0,u1,lo*2.5,hi*2.5);
      }
      face(point(i,0,-1),point(i,0,1),point(i+1,0,1),point(i+1,0,-1),stone[1],.74,u0,u1,0,1.5);
      face(point(i,1,-1),point(i,1,1),point(i+1,1,1),point(i+1,1,-1),stone[4],1.04,u0,u1,0,1.5);
    }
    const arch=new THREE.BufferGeometry();
    arch.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
    arch.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
    arch.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    arch.computeVertexNormals();
    const archMat=new THREE.MeshStandardMaterial({
      vertexColors:true,roughness:.94,side:THREE.DoubleSide,
      ...(hasSurface('../biomes/canyon-sandstone-diff.webp')?{map:tiled('../biomes/canyon-sandstone-diff.webp',1)}:{}),
      ...(hasSurface('../biomes/canyon-sandstone-norm.webp')?{normalMap:tiled('../biomes/canyon-sandstone-norm.webp',1),normalScale:new THREE.Vector2(.8,.8)}:{}),
    });
    const group=spatialMesh(arch,archMat,true,280);
    group.name='sandstone-arch';
    art.group.add(group);
    return;
  }
}

function mesa(art:RouteArt,frame:Frame,width:number,height:number,depth:number){
  // Natural Monument Valley butte: wide sloping talus apron rising into a sheer monolithic sandstone cliff cap (no overhanging pancake rings).
  const tiers:[number,number,number,number,number,number][]=[
    [1.34,1.26,.34,0,0,0],
    [1.04,.98,.38,.35,.22,.18],
    [.86,.82,.36,.52,.30,.31],
  ];
  let y=-2.8;
  tiers.forEach(([ws,ds,hf,dx,dz,yaw],i)=>{
    const h=height*hf;
    art.part(frame,'rock',stone[(i*2)%stone.length],[dx,y+h/2,dz],[width*ws,h+1.2,depth*ds],'solid',[0,yaw,0],false);
    y+=h*.84;
  });
}

function adobe(art:RouteArt,frame:Frame){
  const adobe='#b88260',plaster='#cfb090',rafter='#62463a',shadow='#4b3b34',teal='#436362';
  const rooms=[[-5,0,-7,8,5.7,9],[-3,0,3,12,7.2,11],[4,0,8,8,4.2,8],[-4,7.1,2,6,4.2,6]];
  art.part(frame,'box',stone[1],[0,-.64,1],[20,1.6,27]);
  for(const [x,y,z,w,h,d] of rooms){
    art.part(frame,'box',adobe,[x,y+h/2,z],[w,h,d]);
    art.part(frame,'box',plaster,[x,y+h,z],[w+.22,.29,d+.22]);
    for(const side of [-1,1]){
      for(let j=-d/2+.7;j<d/2-.2;j+=1.15)art.part(frame,'drum',rafter,[x+side*w/2,y+h-.62,z+j],[.19,.87,.19],'solid',[0,0,Math.PI/2]);
      for(const dz of [-.25,0,.25]){
        art.part(frame,'box',shadow,[x+side*(w/2+.04),y+h*.48,z+d*dz],[.13,.84,.70]);
        art.part(frame,'box',teal,[x+side*(w/2+.08),y+h*.39,z+d*dz],[.28,.13,.85]);
      }
    }
    art.part(frame,'box',rafter,[x,y+1.21,z-d/2-.06],[1.23,2.42,.15]);
  }
  for(const side of [-1,1])art.beam(frame,[1.8+side*.49,0,4.7],[.58+side*.49,7.6,4.7],.14,rafter);
  for(let i=1;i<14;i++)art.beam(frame,[1.31-i*.086,i*.54,4.7],[2.29-i*.086,i*.54,4.7],.11,rafter);
  art.part(frame,'drum','#a1674a',[7.2,1,0],[7.2,2.65,7.2]);
  art.part(frame,'round',plaster,[7.2,2.25,0],[7.05,.33,7.05]);
  art.part(frame,'round',shadow,[7.2,2.43,0],[1.2,.08,1.1]);
  art.part(frame,'box',rafter,[7.2,.77,-3.17],[1.1,1.55,.16]);
}

function canyon(art:RouteArt){
  const [mesasAt=.24,archAt=.334,settlementAt=.715]=art.track.setPieces;
  naturalArch(art,archAt);
  const settlement=art.site('red-mesa-settlement',settlementAt,1,36,18);
  if(settlement)adobe(art,settlement);
  const entry=art.site('red-mesa-settlement',.041,-1,32,18);
  if(entry)adobe(art,entry);
  for(const f of [mesasAt-.035,mesasAt,mesasAt+.035,.409,.563,.647,.764,.852,.938]){
    for(const side of [-1,1]){
      const frame=art.site('sandstone-mesa',f,side,74,25);
      if(frame)mesa(art,frame,36,22+16*(.5+.5*Math.sin(f*38+side)),34);
    }
  }
  for(const f of [.051,.192,.263,archAt-.052,.555,.732,.959]){
    const frame=art.site('sandstone-hoodoo',f,f>.5?-1:1,28,7);
    if(!frame)continue;
    for(const [x,z,h,d] of [[-2.8,0,6.5,4.8],[2.6,2.8,4.6,3.8]]){
      art.part(frame,'rock',stone[Math.abs(Math.round(f*30))%stone.length],[x,h*.36,z],[d*1.3,h,d*1.1],'solid',[0,f*11,0],false);
    }
  }
  roadsideRocks(art,stone,179,38);
}

function timberYard(art:RouteArt,frame:Frame){
  const red='#8c583f',trim='#c89c71',bark='#70523d',logEnd='#d0a279';
  art.part(frame,'box','#5e5848',[0,-.45,0],[21,1.3,27]);
  cabin(art,{base:local(frame,4,0,3.6),yaw:frame.yaw},9.4,13,red,'#4d544f');
  roof(art,{base:local(frame,-5,0,-7),yaw:frame.yaw},9.5,12.7,4.8,2.5,'#52615d');
  for(const x of [-9,-1])for(const z of [-13,-7,-1]){
    art.part(frame,'box',umber,[x,2.35,z],[.34,4.7,.38]);
    art.part(frame,'box',trim,[x,4.62,z],[.59,.42,.58]);
  }
  for(const z of [-9,4,9]){
    const x=z===-9?-4.7:-5.7;
    for(let row=0;row<3;row++)for(let i=0;i<5-row;i++){
      const offset=(i-(4-row)/2)*.56,length=4.8+(i%3)*.42;
      const y=.32+row*.48;
      art.part(frame,'round',bark,[x+offset,y,z],[.56,length,.57],'solid',[Math.PI/2,0,0]);
      for(const end of [-1,1]){
        art.part(frame,'round',logEnd,[x+offset,y,z+end*(length/2+.014)],[.45,.045,.47],'solid',[Math.PI/2,0,0]);
        art.part(frame,'round',trim,[x+offset-.025,y-.031,z+end*(length/2+.043)],[.25,.018,.27],'solid',[Math.PI/2,0,0],false);
      }
    }
  }
  for(const x of [-9.6,-2.25])for(const z of [1.2,12.7]){
    art.part(frame,'box',umber,[x,.85,z],[.21,1.7,.22]);
    art.part(frame,'box',trim,[x,1.52,z],[.31,.21,.31]);
  }
  for(const x of [-9.6,-2.25])art.part(frame,'box',red,[x,1.03,6.95],[.12,.18,11.6]);
}

function spruce(art:RouteArt,x:number,z:number,h:number,width:number,rng:()=>number,cast:boolean){
  const y=art.ground(x,z),yaw=rng()*Math.PI*2,frame={base:new THREE.Vector3(x,y-.19,z),yaw};
  art.part(frame,'spruce',pine[Math.floor(rng()*pine.length)],[0,0,0],[width,h,width],'solid',undefined,cast);
}

function forest(art:RouteArt){
  const [millAt=.208,bridgeAt=.454,groveAt=.715]=art.track.setPieces;
  roadShed(art,bridgeAt,true);
  const timber=art.site('blackpine-timber-yard',millAt,1,37,18);
  if(timber)timberYard(art,timber);
  const lodge=art.site('blackpine-overlook',groveAt,-1,30,11);
  if(lodge)cabin(art,lodge,11,13,'#92674d','#535955');
  const entry=art.site('blackpine-sawmill',.041,-1,32,18);
  if(entry)timberYard(art,entry);

  const rng=random(9503);
  for(let d=1;d<art.track.length;d+=12.7){
    const frame=art.road(d/art.track.length);
    for(const side of [-1,1])for(let row=1;row<4;row++){
      const position=local(frame,side*(17+row*15+rng()*10),0,(rng()-.5)*11);
      const h=8+rng()*14+row*.6,width=h*(.30+rng()*.09);
      if(art.space.place('blackpine-spruce',position.x,position.z,width*.54))spruce(art,position.x,position.z,h,width,rng,row===1);
    }
  }
  for(let i=0;i<320;i++){
    const frame=art.road(rng()),p=local(frame,(25+rng()*135)*(i%2===0?1:-1),0,(rng()-.5)*55);
    const h=12+rng()*11,width=h*.42;
    if(art.space.place('blackpine-grove',p.x,p.z,width*.54))spruce(art,p.x,p.z,h,width,rng,false);
  }
  roadsideRocks(art,['#697365','#55645c','#7b806e','#765f4d'],772,62);
}

function solarField(art:RouteArt,frame:Frame){
  const glass=['#223e61','#29466d','#314a6c'],angle=.31;
  for(let row=0;row<3;row++)for(let column=0;column<4;column++){
    const x=(column-1.5)*9.25,z=(row-1)*7.6,point=local(frame,x,0,z);
    const y=art.ground(point.x,point.z)-frame.base.y;
    for(const side of [-1,1]){
      art.part(frame,'box','#727985',[x+side*2.62,y+.04,z],[.75,.38,.8],'solid',undefined,false);
      art.part(frame,'box',steel,[x+side*2.62,y+.95,z],[.19,1.9,.17],'metal',undefined,false);
    }
    art.part(frame,'box','#829199',[x,y+1.95,z],[8.25,.13,3.9],'metal',[angle,0,0],false);
    art.part(frame,'box',glass[(row+column)%3],[x,y+2.04,z],[8.08,.07,3.70],'glass',[angle,0,0],false);
    for(let i=-3;i<=3;i++)art.part(frame,'box','#92a3b4',[x+i*1.04,y+2.087,z],[.035,.023,3.7],'metal',[angle,0,0],false);
    art.part(frame,'box','#92a3b4',[x,y+2.088,z],[8.08,.023,.041],'metal',[angle,0,0],false);
  }
}

function antenna(art:RouteArt,frame:Frame,h:number){
  const pale='#d4cfc8',shadow='#48525c',orange='#9c4e3e';
  const legs=[[-2.9,-2],[2.9,-2],[0,2.9]];
  for(const [x,z] of legs){
    art.part(frame,'box','#817e88',[x,.13,z],[1.32,.58,1.32]);
    art.beam(frame,[x,0,z],[x*.17,h,z*.17],.23,shadow,'metal');
  }
  const section=h/7;
  for(let level=0;level<7;level++)for(let i=0;i<3;i++){
    const [x,z]=legs[i],[tx,tz]=legs[(i+1)%3],low=1-level*.83/7,high=1-(level+1)*.83/7;
    const a:XYZ=[x*low,level*section,z*low],b:XYZ=[tx*low,level*section,tz*low];
    const c:XYZ=[x*high,(level+1)*section,z*high],d:XYZ=[tx*high,(level+1)*section,tz*high];
    art.beam(frame,a,b,.15,level%2===0?orange:pale,'metal');
    art.beam(frame,a,d,.105,shadow,'metal');
    art.beam(frame,b,c,.105,shadow,'metal');
  }
  art.part(frame,'box',shadow,[0,h+.65,0],[.12,2.9,.12],'metal');
  art.part(frame,'round','#e28864',[0,h+2.01,0],[.28,.34,.28],'lamp',undefined,false);
  for(const side of [-1,1]){
    art.beam(frame,[0,h*.77,0],[side*2,h*.77,0],.14,shadow,'metal');
    art.part(frame,'dish',pale,[side*1.67,h*.78,0],[2.15,2.15,2.15],'metal',[1.05,side*.6,0]);
  }
}

function observatory(art:RouteArt,frame:Frame){
  const panel='#c9c6c2',trim='#696b7c',dome='#e2dcdb',window='#34485e',brass='#cf9363';
  art.part(frame,'round',trim,[0,-.32,0],[18.9,2.15,18.9]);
  art.part(frame,'round',panel,[0,3.35,0],[17.2,7.3,17.2]);
  art.part(frame,'round',trim,[0,6.92,0],[18.25,.40,18.25],'metal');
  art.part(frame,'round',brass,[0,7.38,0],[17.25,.34,17.25],'metal');
  art.part(frame,'dome',dome,[0,7.51,0],[16.85,16.85,16.85],'metal');
  const r=8.43;
  for(let i=0;i<13;i++){
    const a=-1.55+i*.25;
    art.part(frame,'box',window,[0,7.51+r*Math.cos(a),r*Math.sin(a)],[2.16,.19,2.11],'metal',[a,0,0]);
    for(const side of [-1,1])art.part(frame,'box',panel,[side*1.16,7.51+(r+.13)*Math.cos(a),(r+.13)*Math.sin(a)],[.16,.20,2.1],'metal',[a,0,0]);
  }
  for(let i=0;i<12;i++){
    const t=i*Math.PI/6;
    art.part(frame,'box',window,[Math.sin(t)*8.49,4.17,Math.cos(t)*8.49],[1.83,1.12,.16],'glass',[0,t,0]);
  }
  const wing={base:local(frame,-7.7,0,8.7),yaw:frame.yaw};
  art.part(wing,'box',panel,[0,1.9,0],[9.8,3.8,11.2]);
  art.part(wing,'box',trim,[0,3.9,0],[10.15,.27,11.68],'metal');
  for(const x of [-4.92,4.92])art.part(wing,'box',window,[x,2.35,0],[.13,1.14,8.75],'glass');
  for(let i=0;i<3;i++)art.part(wing,'box',panel,[0,.14+i*.18,5.7-i*.20],[3.25,.24,.89]);
  const dish={base:local(frame,10.8,0,-9.7),yaw:frame.yaw+.72};
  art.part(dish,'round',trim,[0,2.05,0],[2.8,4.4,2.8]);
  art.part(dish,'dish',dome,[0,4.9,0],[10.2,10.2,10.2],'metal',[.68,0,0]);
  art.beam(dish,[0,4.9,0],[0,7.6,2.1],.18,trim,'metal');
  art.part(dish,'round',brass,[0,7.7,2.15],[.54,.35,.54],'metal');
}

function desert(art:RouteArt){
  const [saltAt=.31,observatoryAt=.445,sunsetAt=.705]=art.track.setPieces;
  const research=art.site('saltline-observatory',observatoryAt,1,43,21);
  if(research)observatory(art,research);
  for(const f of [.022,saltAt-.036,saltAt,sunsetAt-.03,sunsetAt+.016,.923]){
    const field=art.site('saltline-solar-field',f,f>.5?-1:1,41,22);
    if(field)solarField(art,field);
  }
  for(const [f,h,side] of [[.051,27,-1],[observatoryAt+.018,32,-1],[.601,23,1],[sunsetAt+.032,26,1],[.961,23,-1]]){
    const mast=art.site('saltline-antenna',f,side,26,6);
    if(mast)antenna(art,mast,h);
  }
  roadsideRocks(art,['#b0a3a8','#a093a0','#cbbdb6','#d9c9bc'],423,98);
}
