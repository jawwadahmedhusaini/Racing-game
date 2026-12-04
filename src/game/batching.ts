import * as THREE from 'three';

const worldBounds = new THREE.Box3();

class SpatialInstances extends THREE.InstancedMesh {
  override intersectsFrustum(frustum: THREE.Frustum | THREE.FrustumArray) {
    return frustum.intersectsBox(worldBounds.copy(this.boundingBox!).applyMatrix4(this.matrixWorld)) && super.intersectsFrustum(frustum);
  }
}

class SpatialMesh extends THREE.Mesh {
  override intersectsFrustum(frustum: THREE.Frustum | THREE.FrustumArray) {
    return frustum.intersectsBox(worldBounds.copy(this.geometry.boundingBox!).applyMatrix4(this.matrixWorld)) && super.intersectsFrustum(frustum);
  }
}

/** Opaque solid colors can share a material without losing their surface response. */
export class VertexSurfaceMaterial extends THREE.MeshStandardMaterial {
  constructor(parameters?: THREE.MeshStandardMaterialParameters) {
    super({vertexColors: true, ...parameters, metalness: 1, roughness: 1});
  }

  override onBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms) {
    shader.vertexShader = `attribute vec2 surfaceFactors; varying vec2 vSurfaceFactors;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvSurfaceFactors = surfaceFactors;',
    );
    shader.fragmentShader = `varying vec2 vSurfaceFactors;\n${shader.fragmentShader}`
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vSurfaceFactors.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vSurfaceFactors.y;');
  }
}

export function addVertexSurface(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial) {
  const count = geometry.attributes.position.count;
  const colors = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
  const factors = new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2);
  for (let index = 0; index < count; index++) {
    colors.setXYZ(index, material.color.r, material.color.g, material.color.b);
    factors.setXY(index, material.roughness, material.metalness);
  }
  geometry.setAttribute('color', colors);
  geometry.setAttribute('surfaceFactors', factors);
}

/** Keep static geometry in local cells so the GPU never draws an entire circuit for one visible object. */
export function spatialInstances(geometry:THREE.BufferGeometry,material:THREE.Material,transforms:THREE.Matrix4[],cast=false,colors?:THREE.Color[],cellSize=100,surfaceFactors?:THREE.Vector2[]){
  const group=new THREE.Group(),cells=new Map<string,number[]>();
  transforms.forEach((m,i)=>{const e=m.elements,key=`${Math.floor(e[12]/cellSize)},${Math.floor(e[14]/cellSize)}`;const cell=cells.get(key)??[];cell.push(i);cells.set(key,cell);});
  for(const indices of cells.values()){
    const mesh=new SpatialInstances(surfaceFactors?geometry.clone():geometry,material,indices.length);
    if(surfaceFactors){
      const factors=new THREE.InstancedBufferAttribute(new Float32Array(indices.length*2),2);
      indices.forEach((source,index)=>factors.setXY(index,surfaceFactors[source].x,surfaceFactors[source].y));
      mesh.geometry.setAttribute('surfaceFactors',factors);
    }
    indices.forEach((source,i)=>{mesh.setMatrixAt(i,transforms[source]);if(colors)mesh.setColorAt(i,colors[source]);});
    mesh.castShadow=cast;mesh.receiveShadow=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();group.add(mesh);
  }
  if(surfaceFactors)geometry.dispose();
  return group;
}

/** Preserve normals and texture coordinates across cell seams. The input geometry is consumed. */
export function spatialMesh(geometry:THREE.BufferGeometry,material:THREE.Material,cast=false,cellSize=150){
  const source=geometry.index?geometry.toNonIndexed():geometry,positions=source.attributes.position;
  const cells=new Map<string,number[]>(),group=new THREE.Group();
  for(let i=0;i<positions.count;i+=3){
    const x=(positions.getX(i)+positions.getX(i+1)+positions.getX(i+2))/3,z=(positions.getZ(i)+positions.getZ(i+1)+positions.getZ(i+2))/3;
    const key=`${Math.floor(x/cellSize)},${Math.floor(z/cellSize)}`,cell=cells.get(key)??[];cell.push(i,i+1,i+2);cells.set(key,cell);
  }
  for(const indices of cells.values()){
    const geo=new THREE.BufferGeometry();
    for(const [name,attribute] of Object.entries(source.attributes)){
      const values=new Float32Array(indices.length*attribute.itemSize);
      indices.forEach((index,i)=>{for(let j=0;j<attribute.itemSize;j++)values[i*attribute.itemSize+j]=attribute.getComponent(index,j);});
      geo.setAttribute(name,new THREE.BufferAttribute(values,attribute.itemSize));
    }
    geo.computeBoundingBox();geo.computeBoundingSphere();const mesh=new SpatialMesh(geo,material);mesh.castShadow=cast;mesh.receiveShadow=true;group.add(mesh);
  }
  if(source!==geometry)source.dispose();geometry.dispose();return group;
}
