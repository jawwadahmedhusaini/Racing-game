import {readFile} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {afterEach,expect,it,vi} from 'vitest';
import {encodeModel} from '../scripts/optimized-assets';
import {decodeTrackAudio} from '../src/game/audio';

it('round-trips a race mesh through the shipped decoder with its original rig and material assignments',async()=>{
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
  const bytes = new Uint8Array(await readFile('public/assets/orion-r-lod.glb'));
  const output = await encodeModel(bytes);
  expect(output.length).toBeLessThan(bytes.length);
  const source = (await io.readBinary(bytes)).getRoot();
  const decoded = (await io.readBinary(output)).getRoot();
  expect(decoded.listExtensionsRequired().map(ext=>ext.extensionName)).toContain('EXT_meshopt_compression');
  const rig = (root:typeof source) => root.listNodes().map(node=>[node.getName(),node.getMatrix(),node.getMesh()?.getName(),node.listChildren().map(n=>n.getName())]);
  expect(rig(decoded)).toEqual(rig(source));
  const parts = (root:typeof source) => root.listMeshes().flatMap(mesh=>mesh.listPrimitives());
  const authored=parts(source), packed=parts(decoded);
  expect(packed).toHaveLength(authored.length);
  let maxError=0;
  for (const [i,primitive] of packed.entries()) {
    const original=authored[i];
    expect(primitive.getMaterial()?.getName()).toBe(original.getMaterial()?.getName());
    expect(primitive.getIndices()?.getCount()).toBe(original.getIndices()?.getCount());
    const actual=primitive.getAttribute('POSITION')!.getArray()!;
    const expected=original.getAttribute('POSITION')!.getArray()!;
    expect(actual.length).toBe(expected.length);
    for (let j=0;j<actual.length;j++) maxError=Math.max(maxError,Math.abs(expected[j]-actual[j]));
  }
  expect(maxError).toBeLessThan(.00002);
});

afterEach(()=>vi.unstubAllGlobals());
it.each([
  {advertised:'probably',fails:false,expected:['opus']},
  {advertised:'probably',fails:true,expected:['opus','mp3']},
  {advertised:'',fails:false,expected:['mp3']},
])('selects a decodable sample when Opus support is $advertised and decoding fails = $fails',async({advertised,fails,expected})=>{
  vi.stubGlobal('document',{createElement:()=>({canPlayType:()=>advertised})});
  const extensions:string[]=[];
  vi.stubGlobal('fetch',async(url:string)=>{
    extensions.push(url.split('.').at(-1)!);
    return new Response(new Uint8Array([1]));
  });
  const decodeAudioData=vi.fn().mockResolvedValue('decoded');
  if (fails) decodeAudioData.mockRejectedValueOnce(new Error('Unsupported'));
  await expect(decodeTrackAudio({decodeAudioData} as unknown as AudioContext,'impact-light','wav',true)).resolves.toBe('decoded');
  expect(extensions).toEqual(expected);
});
