import {expect,it} from 'vitest';
import * as THREE from 'three';
import {addVertexSurface,spatialInstances,spatialMesh,VertexSurfaceMaterial} from '../src/game/batching';

it('rejects a spatial batch when its enclosing sphere clips the frame but its geometry does not',()=>{
  const geometry=new THREE.BoxGeometry(2,2,50);
  const material=new THREE.MeshStandardMaterial();
  const batch=spatialInstances(geometry,material,[new THREE.Matrix4()],true).children[0] as THREE.InstancedMesh;
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,1,100);
  camera.position.set(10,0,35);
  camera.updateMatrixWorld();
  const frustum=new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));

  expect(frustum.intersectsSphere(batch.boundingSphere!)).toBe(true);
  expect(batch.intersectsFrustum(frustum)).toBe(false);

  batch.position.x=10;
  batch.updateMatrixWorld();
  expect(batch.intersectsFrustum(frustum)).toBe(true);
  expect(batch.castShadow).toBe(true);
  batch.dispose();geometry.dispose();material.dispose();
});

it('retains the surface color and PBR factors when splitting merged meshes into cells',()=>{
  const source=new THREE.MeshStandardMaterial({color:new THREE.Color(.2,.75,1.5),roughness:.45,metalness:.7});
  const geometry=new THREE.PlaneGeometry(5,5,4,4).rotateX(-Math.PI/2);
  const material=new VertexSurfaceMaterial();
  addVertexSurface(geometry,source);
  const meshes=spatialMesh(geometry,material,true,2.5).children as THREE.Mesh[];

  expect(meshes).toHaveLength(4);
  for(const mesh of meshes){
    const {color,surfaceFactors,position}=mesh.geometry.attributes;
    expect(color.count).toBe(position.count);
    expect(color.getY(0)).toBeCloseTo(.75);
    expect(color.getZ(0)).toBeCloseTo(1.5);
    expect(surfaceFactors.getX(0)).toBeCloseTo(.45);
    expect(surfaceFactors.getY(0)).toBeCloseTo(.7);
    expect(mesh.geometry.boundingBox?.isEmpty()).toBe(false);
    mesh.geometry.dispose();
  }
  source.dispose();material.dispose();
});

it('assigns each instanced finish to its transform when matrices populate different cells',()=>{
  const geometry=new THREE.BoxGeometry();
  const material=new VertexSurfaceMaterial({vertexColors:false});
  const colors=[new THREE.Color('#ff5533'),new THREE.Color('#3355ff'),new THREE.Color('#ffcc44')];
  const factors=[new THREE.Vector2(.2,.4),new THREE.Vector2(.6,.5),new THREE.Vector2(.8,.3)];
  const matrices=[0,110,20].map(x=>new THREE.Matrix4().makeTranslation(x,0,0));
  const [first,second]=spatialInstances(geometry,material,matrices,true,colors,100,factors).children as THREE.InstancedMesh[];

  expect(first.count).toBe(2);
  expect(second.count).toBe(1);
  expect(first.geometry.attributes.surfaceFactors.getY(1)).toBeCloseTo(.3);
  expect(second.geometry.attributes.surfaceFactors.getX(0)).toBeCloseTo(.6);
  const color=new THREE.Color();
  first.getColorAt(1,color);
  expect(color.g).toBeCloseTo(colors[2].g);
  for(const mesh of [first,second]){mesh.geometry.dispose();mesh.dispose();}
  material.dispose();
});
