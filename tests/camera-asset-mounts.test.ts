import {readFileSync} from 'node:fs';
import {Box3, MathUtils, Mesh, Raycaster, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {expect, it} from 'vitest';
import {bonnetMount, cockpitMount} from '../src/game/camera-mounts';
import {CARS} from '../src/game/content';
import {vehicleAssetKey} from '../src/game/car';
import {reshapeGeometry} from '../src/game/vehicle-shape';

async function loadGeometry(file: string) {
  const original = readFileSync(`public/assets/${file}`);
  const jsonEnd = 20 + original.readUInt32LE(12);
  const json = JSON.parse(original.toString('utf8', 20, jsonEnd));
  // Preserve material identity and culling while omitting browser-only image decoding.
  json.materials = json.materials.map(({name, doubleSided}: {name: string; doubleSided?: boolean}) => ({name, doubleSided}));
  const text = JSON.stringify(json);
  const padded = text.padEnd(Math.ceil(text.length / 4) * 4);
  const bytes = Buffer.concat([original.subarray(0, 20), Buffer.from(padded), original.subarray(jsonEnd)]);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded.length, 12);
  const {scene} = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.updateMatrixWorld(true);
  return scene;
}

const stratos = CARS.find(car => car.id === 'stratos')!;

for (const file of [vehicleAssetKey(stratos), vehicleAssetKey(stratos, true)]) {
  it(`keeps the Stratos mounted-camera horizon clear in ${file}`, async () => {
    const scene = await loadGeometry(file);
    const parts: Mesh[] = [];
    let paint: Mesh['material'];
    const seenPaint = new Set<Mesh['material']>();
    scene.traverse(source => {
      if (!(source instanceof Mesh) || Array.isArray(source.material)) return;
      const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld);
      reshapeGeometry(geometry, stratos.shape);
      const part = new Mesh(geometry, source.material);
      part.name = source.name;
      parts.push(part);
      // The runtime car dimensions come from the final paint material's merged shell.
      if (source.material.name.startsWith('Paint 1') && !seenPaint.has(source.material)) {
        paint = source.material;
        seenPaint.add(paint);
      }
    });
    const shell = new Box3();
    for (const part of parts.filter(part => part.material === paint)) shell.expandByObject(part, true);
    const dimensions = shell.getSize(new Vector3());
    const views = [
      {name: 'bonnet', eye: bonnetMount(stratos.id, dimensions), fov: 60, parts},
      {name: 'cockpit', eye: cockpitMount(stratos.id), fov: 55,
        parts: parts.filter(part => !Array.isArray(part.material) && part.material.name !== 'Glass')},
    ];
    for (const view of views) {
      const eye = new Vector3(...view.eye);
      const halfHeight = Math.tan(MathUtils.degToRad(view.fov / 2));
      for (const x of [-.5, 0, .5]) {
        for (const y of [0, .08]) {
          const direction = new Vector3(x * halfHeight * 16 / 9, y * halfHeight, 1).normalize();
          const hits = new Raycaster(eye, direction, .1, 5).intersectObjects(view.parts, false);
          expect(hits.map(hit => hit.object.name), `${view.name} horizon at (${x}, ${y})`).toEqual([]);
        }
      }
    }
  });
}
