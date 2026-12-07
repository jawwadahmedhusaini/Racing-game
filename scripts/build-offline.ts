import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import type {Plugin} from 'vite';

function filesIn(directory: string, prefix = ''): string[] {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = prefix + entry.name;
    return entry.isDirectory() ? filesIn(join(directory, entry.name), path + '/') : [path];
  });
}

export default function offlineBuild(): Plugin {
  let base = '/';
  return {
    name: 'apex-offline-build',
    apply: (_config, env) => env.command === 'build' && env.mode !== 'benchmark',
    configResolved(config) { base = config.base; },
    writeBundle: {
      order: 'post',
      sequential: true,
      handler({dir}) {
        if (!dir) throw new Error('Offline packaging requires a build directory.');
        const read = (path: string) => readFileSync(join(dir, path));
        const shell = new Set(['index.html', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png', 'icon-512.png']);
        const html = read('index.html').toString();
        const root = new URL(base, 'https://build.invalid/');
        for (const [tag] of html.matchAll(/<(?:script|link|img)\b[^>]+>/g)) {
          const value = tag.match(/(?:src|href)="([^"]+)"/)?.[1];
          if (!value) continue;
          const url = new URL(value, root);
          if (url.href.startsWith(root.href)) shell.add(url.href.slice(root.href.length));
        }
        const files = filesIn(dir).filter(path => path !== 'sw.js').sort().map(path => {
          const bytes = read(path);
          const integrity = 'sha256-' + createHash('sha256').update(bytes).digest('base64');
          return {path, bytes: bytes.length, integrity, shell: shell.has(path) || path.endsWith('.woff2')};
        });
        const template = readFileSync(resolve('scripts/offline-worker.js'), 'utf8');
        const revision = createHash('sha256').update(template).update(JSON.stringify(files)).digest('hex').slice(0, 20);
        writeFileSync(join(dir, 'sw.js'), template
          .replace('/* build revision */ null', JSON.stringify(revision))
          .replace('/* build inventory */ []', JSON.stringify(files)));
      },
    },
  };
}
