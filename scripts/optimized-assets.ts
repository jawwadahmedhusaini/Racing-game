import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {extname, join, resolve} from 'node:path';
import {promisify} from 'node:util';
import {NodeIO, type Accessor} from '@gltf-transform/core';
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions';
import {MeshoptEncoder} from 'meshoptimizer/encoder';
import type {Plugin} from 'vite';

const run = promisify(execFile);
const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
type Measurement = {file:string;bytes:number;sha256:string};
type Delivery = {source:Measurement;outputs:Measurement[]};

export async function encodeModel(bytes: Uint8Array<ArrayBuffer>) {
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder});
  const doc = await io.readBinary(bytes);
  // Keep float attributes for runtime geometry transforms. A common power-of-two
  // grid removes low-order noise without changing pivot, accessor or mesh layout.
  const seen = new Set<Accessor>();
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    for (const [semantic, bits] of Object.entries({POSITION:18, NORMAL:13, TEXCOORD_0:16})) {
      const accessor = prim.getAttribute(semantic);
      if (!accessor || seen.has(accessor)) continue;
      seen.add(accessor);
      const values = accessor.getArray();
      if (!(values instanceof Float32Array)) continue;
      let max = 0;
      for (const value of values) max = Math.max(max, Math.abs(value));
      if (!max) continue;
      const scale = 2 ** (bits - Math.ceil(Math.log2(max)));
      for (let i=0; i<values.length; i++) values[i] = Math.round(values[i] * scale) / scale;
    }
  }
  doc.createExtension(EXTMeshoptCompression).setRequired(true);
  return io.writeBinary(doc);
}

// Caps include rectangular atlas proportions. All chains continue down to 1x1.
const surfaces: Record<string,[number, number]> = {
  'ground-color.png':[1024,1024], 'ground-normal.png':[1024,1024], 'ground-rough.png':[512,512],
  'grass-color.png':[1024,1024], 'water-normal.png':[256,256], 'foliage-color.png':[1024,1024],
  'foliage-normal.png':[1024,1024], 'bark-color.jpg':[256,1024], 'bark-normal.png':[256,1024],
};
const ffmpeg = (args:string[]) => run('ffmpeg', ['-nostdin','-v','error','-y','-threads','1',...args], {maxBuffer:4_000_000});

export default function optimizedAssets(): Plugin {
  let root = '';
  return {
    name:'apex-optimized-assets',
    apply:'build',
    configResolved(config) { root = config.root; },
    writeBundle:{sequential:true, async handler({dir}) {
      if (!dir) throw new Error('Asset optimization requires a build directory.');
      const out = resolve(root, dir);
      const cache = resolve(root, 'node_modules/.cache/apex-asset-delivery');
      await mkdir(cache, {recursive:true});
      const temp = await mkdtemp(join(cache,'build-'));
      try {
        let basis = process.env.BASISU_BIN;
        if (!basis) {
          if (process.arch !== 'x64' || !['linux','win32'].includes(process.platform)) {
            throw new Error('Set BASISU_BIN to a native Basis Universal compressor (1.16.4 or compatible).');
          }
          const executable = process.platform === 'win32' ? 'basisu.exe' : 'basisu';
          basis = join(temp, executable);
          await copyFile(join(root,'node_modules/basis_universal/bin',executable), basis);
          await chmod(basis, 0o755);
        }
        const versions = await Promise.all([run('ffmpeg',['-version']),run(basis,['-version'])]);
        const recipe = digest(Buffer.concat([
          await readFile(join(root,'scripts/optimized-assets.ts')), await readFile(join(root,'package-lock.json')),
          Buffer.from(versions.map(result=>result.stdout).join('\n')),
        ]));
        const delivered:Delivery[] = [];
        async function convert(file:string, suffixes:string[], generate:(src:string, path:(suffix:string)=>string)=>Promise<void>) {
          const src = join(out,file);
          const input = await readFile(src);
          const sha256 = digest(input);
          const key = digest([file,sha256,recipe].join('\n'));
          const path = (suffix:string) => join(temp, key+suffix);
          const cached = (suffix:string) => join(cache,key+suffix);
          const stem = file.slice(0,-extname(file).length);
          let outputs:Measurement[] = [];
          const publish = async () => {
            outputs = [];
            for (const suffix of suffixes) {
              const bytes = await readFile(cached(suffix));
              const output = stem+suffix;
              await writeFile(join(out,output),bytes);
              outputs.push({file:output,bytes:bytes.length,sha256:digest(bytes)});
            }
          };
          try { await publish(); }
          catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            await generate(src,path);
            // Every published cache file is complete, including during concurrent builds.
            for (const suffix of suffixes) await rename(path(suffix), cached(suffix));
            await publish();
          }
          if (!outputs.some(output=>output.file===file)) await rm(src);
          delivered.push({source:{file,bytes:input.length,sha256},outputs});
        }
        for (const name of (await readdir(join(out,'assets'))).filter(name=>name.endsWith('.glb')).sort()) {
          await convert('assets/'+name, ['.glb'], async (src,path)=>{
            await writeFile(path('.glb'), await encodeModel(new Uint8Array(await readFile(src))));
          });
        }
        for (const [name,[width,height]] of Object.entries(surfaces)) {
          const normal = name.includes('normal');
          const alpha = name === 'foliage-color.png';
          await convert('assets/surfaces/'+name, ['.ktx2','.webp'], async (src,path)=>{
            const format = alpha ? 'rgba' : 'rgb24';
            await ffmpeg(['-i',src,'-vf',`scale=${width}:${height}:flags=lanczos,format=${format}`,'-threads','1',path('.png')]);
            const options = normal ? ['-uastc','-uastc_level','2','-normal_map','-mip_renorm'] :
              name.includes('rough') ? ['-linear','-q','180'] : ['-q','180'];
            await run(basis!, ['-ktx2','-mipmap','-y_flip','-max_threads','2',...options,
              '-file',path('.png'),'-output_file',path('.ktx2')]);
            await ffmpeg(['-i',path('.png'),'-c:v','libwebp',...(normal || name.includes('rough') ? ['-lossless','1'] : ['-quality','85']),
              '-threads','1',path('.webp')]);
          });
        }
        for (const name of (await readdir(join(out,'assets/audio'))).filter(name=>/\.(ogg|wav)$/.test(name)).sort()) {
          const music = name.endsWith('.ogg');
          await convert('assets/audio/'+name, ['.opus','.mp3'], async (src,path)=>{
            // Decode to PCM first so Ogg granule positions do not shift the loop endpoints.
            const {stdout} = await run('ffprobe',['-v','error','-select_streams','a:0',
              '-show_entries','stream=channels','-of','csv=p=0',src]);
            const channels = stdout.trim();
            await ffmpeg(['-i',src,'-ar','48000','-f','f32le',path('.pcm')]);
            await ffmpeg(['-f','f32le','-ar','48000','-ac',channels,'-i',path('.pcm'),
              '-map_metadata','-1','-c:a','libopus','-b:a',music?'58k':'64k','-vbr','on',
              '-fflags','+bitexact',path('.opus')]);
            await ffmpeg(['-i',src,'-map_metadata','-1','-c:a','libmp3lame','-q:a',music?'5':'3',path('.mp3')]);
          });
        }
        await mkdir(join(out,'assets/basis'), {recursive:true});
        await copyFile(join(root,'node_modules/meshoptimizer/meshopt_decoder_reference.js'),join(out,'assets/basis/meshopt-reference.js'));
        await writeFile(join(out,'licenses/asset-delivery.json'),JSON.stringify({version:1,assets:delivered},null,2)+'\n');
      } finally { await rm(temp, {recursive:true,force:true}); }
    }},
  };
}
