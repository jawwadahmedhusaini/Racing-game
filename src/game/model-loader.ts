import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {publicUrl} from './urls';

let configured:Promise<GLTFLoader>|undefined;
async function createLoader() {
  const loader = new GLTFLoader();
  if (!import.meta.env.PROD) return loader;
  try {
    const {MeshoptDecoder} = await import('three/addons/libs/meshopt_decoder.module.js');
    if (MeshoptDecoder.supported) {
      await MeshoptDecoder.ready;
      return loader.setMeshoptDecoder(MeshoptDecoder);
    }
  } catch { /* A restrictive WASM policy can still permit regular JavaScript modules. */ }
  const path = publicUrl('assets/basis/meshopt-reference.js');
  const {MeshoptDecoder} = await import(/* @vite-ignore */ path);
  return loader.setMeshoptDecoder(MeshoptDecoder);
}
export async function loadModel(url:string) {
  configured ??= createLoader().catch(error => { configured = undefined; throw error; });
  return (await configured).loadAsync(url);
}
