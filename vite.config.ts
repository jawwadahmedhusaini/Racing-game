import {copyFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {defineConfig} from 'vite';
import optimizedAssets from './scripts/optimized-assets.ts';
import offlineBuild from './scripts/build-offline.ts';

const retiredModels = ['bmw-m3', 'argent', 'peregrine', 'rill', 'sirocco', 'ember', 'tempest', 'solstice-gt'];
const privateModels = ['veneno', 'cavallo-575'];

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
        if (publicPreview) files.push(...privateModels.flatMap(modelFiles),
          'licenses/bmw-m3.json', 'licenses/cavallo-575.json', 'licenses/veneno.json',
          'licenses/private-credits.json', 'licenses/LAL-1.3.txt');
        for (const file of files) rmSync(resolve(dir, file), {force: true});
        copyFileSync('src/ui/credits.json', resolve(dir, 'licenses/credits.json'));
        if (!publicPreview) copyFileSync('src/ui/private-credits.json', resolve(dir, 'licenses/private-credits.json'));
      },
    }, optimizedAssets(), offlineBuild()],
    server: {host: '0.0.0.0', port: 5173},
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
