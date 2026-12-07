// Run after a production build: node scripts/audit-asset-delivery.mjs dist [report.json]
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {extname,join} from 'node:path';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

const [dist='dist',reportPath] = process.argv.slice(2);
const {assets}=JSON.parse(readFileSync(join(dist,'licenses/asset-delivery.json')));
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
await MeshoptDecoder.ready;
const sizes={source:{},delivered:{}};
const record=(kind,file,bytes)=>{const ext=extname(file);sizes[kind][ext]=(sizes[kind][ext]??0)+bytes;};
function measureAudio(path) {
  const data=execFileSync('ffmpeg',['-nostdin','-v','error','-i',path,'-ar','48000','-c:a','pcm_f32le','-f','f32le','-'],{maxBuffer:40_000_000});
  const pcm=new Float32Array(data.buffer,data.byteOffset,data.length/4);
  let sum=0,peak=0;
  for (const value of pcm) {sum+=value*value;peak=Math.max(peak,Math.abs(value));}
  return {samples:pcm.length,rmsDb:10*Math.log10(sum/pcm.length),peak};
}
function rig(root) {
  return root.listNodes().map(n=>[n.getName(),n.getMatrix(),n.listChildren().map(c=>c.getName()),n.getMesh()?.getName()]);
}
const modelFiles=[],textures=[],audio=[];
for (const {source,outputs} of assets) {
  const src=join('public',source.file);
  record('source',source.file,source.bytes);
  if (!outputs.some(output=>output.file===source.file)) assert(!existsSync(join(dist,source.file)));
  const input=readFileSync(src);
  assert.equal(input.length,source.bytes);
  assert.equal(createHash('sha256').update(input).digest('hex'),source.sha256);
  const sourceAudio=source.file.includes('/audio/')?measureAudio(src):null;
  for (const output of outputs) {
    const path=join(dist,output.file);
    const bytes=readFileSync(path);
    assert.equal(bytes.length,output.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),output.sha256);
    record('delivered',output.file,output.bytes);
    if (output.file.endsWith('.glb')) {
      const sourceRoot=(await io.read(src)).getRoot(),root=(await io.read(path)).getRoot();
      assert.deepEqual(rig(root),rig(sourceRoot),output.file);
      const materials=r=>r.listMeshes().flatMap(m=>m.listPrimitives().map(p=>[p.getMaterial()?.getName(),p.getIndices()?.getCount(),p.getAttribute('POSITION').getCount()]));
      assert.deepEqual(materials(root),materials(sourceRoot),output.file);
      assert(root.listExtensionsRequired().some(e=>e.extensionName==='EXT_meshopt_compression'));
      modelFiles.push({file:output.file,sourceBytes:source.bytes,bytes:bytes.length});
    } else if (output.file.endsWith('.ktx2')) {
      assert.equal(bytes.subarray(0,12).toString('hex'),'ab4b5458203230bb0d0a1a0a');
      const width=bytes.readUInt32LE(20),height=bytes.readUInt32LE(24),levels=bytes.readUInt32LE(40);
      assert(Math.max(width,height)<=1024);
      assert.equal(levels,1+Math.floor(Math.log2(Math.max(width,height))));
      const descriptor=bytes.readUInt32LE(48),colorModel=bytes[descriptor+12],transfer=bytes[descriptor+14];
      assert.equal(colorModel,output.file.includes('normal')?166:163);
      assert.equal(transfer,output.file.includes('color')?2:1);
      textures.push({file:output.file,width,height,levels,bytes:bytes.length,model:colorModel===166?'UASTC':'ETC1S'});
    } else if (sourceAudio) {
      const measured=measureAudio(path);
      const delta=measured.rmsDb-sourceAudio.rmsDb;
      assert(Math.abs(delta)<1.0,`${output.file} RMS delta ${delta}`);
      assert(Math.abs(measured.samples-sourceAudio.samples)<=192,`${output.file} changed decoded sample duration`);
      audio.push({file:output.file,rmsDeltaDb:Number(delta.toFixed(3)),peak:Number(measured.peak.toFixed(4)),bytes:bytes.length});
    }
  }
}
assert.equal(textures.length,9);
const result={sizes,modelFiles,textures,audio};
if (reportPath) writeFileSync(reportPath,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(sizes,null,2));
