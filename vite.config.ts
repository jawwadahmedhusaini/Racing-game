import {copyFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {defineConfig} from 'vite';
import optimizedAssets from './scripts/optimized-assets.ts';
import offlineBuild from './scripts/build-offline.ts';

const retiredModels = ['bmw-m3', 'argent', 'peregrine', 'rill', 'sirocco', 'ember', 'tempest', 'solstice-gt', 'orion-r'];

function modelFiles(id: string) {
  const card = id === 'solstice-gt' ? 'solstice' : id;
  return [`assets/${id}.glb`, `assets/${id}-lod.glb`, `assets/garage/${card}.webp`];
}

export default defineConfig(({mode}) => {
  const publicPreview = mode === 'public-preview';
  return {
    define: {__APEX_BENCHMARK__: false, __APEX_PUBLIC_PREVIEW__: publicPreview},
    plugins: [{
      name: 'apex-release-roster',
      writeBundle({dir}: {dir?:string}) {
        if (!dir) throw new Error('Public preview requires a build directory.');
        const files = [...retiredModels.flatMap(modelFiles), 'assets/garage/vanta.webp'];
        files.push('licenses/bmw-m3.json','licenses/orion-r.json');
        for (const file of files) rmSync(resolve(dir, file), {force: true});
        copyFileSync('src/ui/credits.json', resolve(dir, 'licenses/credits.json'));
        copyFileSync('src/ui/private-credits.json', resolve(dir, 'licenses/private-credits.json'));
      },
    }, optimizedAssets(), offlineBuild()],
    server: {host: '0.0.0.0', port: 5173, watch:{ignored:['**/dist*/**']}},
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        input: {title: 'index.html', drive: 'drive.html'},
        output: {manualChunks: id => id.includes('/three/') ? 'three' : undefined},
      },
    },
  };
});
