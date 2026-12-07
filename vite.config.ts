import {rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {defineConfig} from 'vite';

const offlineOnlyAssets = [
  'assets/bmw-m3.glb',
  'assets/bmw-m3-lod.glb',
  'assets/garage/bmw-m3.webp',
  'licenses/bmw-m3.json',
  'assets/cavallo-575.glb',
  'assets/cavallo-575-lod.glb',
  'assets/garage/cavallo-575.webp',
  'licenses/cavallo-575.json',
  'licenses/LAL-1.3.txt',
  'licenses/veneno.json',
  ...['veneno','argent','peregrine','rill','sirocco','ember','tempest','solstice-gt'].flatMap(id => [
    `assets/${id}.glb`, `assets/${id}-lod.glb`, `assets/garage/${id === 'solstice-gt' ? 'solstice' : id}.webp`,
  ]),
  'assets/garage/vanta.webp',
];

export default defineConfig(({mode}) => {
  const publicPreview = mode === 'public-preview';
  return {
    define: {__APEX_BENCHMARK__: false, __APEX_PUBLIC_PREVIEW__: publicPreview},
    plugins: publicPreview ? [{
      name: 'apex-public-preview-assets',
      writeBundle({dir}) {
        if (!dir) throw new Error('Public preview requires a build directory.');
        for (const file of offlineOnlyAssets) rmSync(resolve(dir, file), {force: true});
      },
    }] : [],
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
