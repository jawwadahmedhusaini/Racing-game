// The production build replaces these values after all public-preview pruning.
const revision = /* build revision */ null;
const inventory = /* build inventory */ [];
const scope = self.registration.scope;
const prefix = 'apex-rush-offline/' + encodeURIComponent(scope) + '/';
const shellName = prefix + revision + '/shell';
const packName = prefix + revision + '/game';
const marker = new URL('./.apex-offline-ready', scope).href;
const entries = new Map(inventory.map(file => [new URL(file.path, scope).href, file]));
const totalBytes = inventory.reduce((sum, file) => sum + file.bytes, 0);
let download;

async function fetchFile(url, file) {
  const response = await fetch(url, {cache: 'reload', credentials: 'same-origin', integrity: file.integrity});
  if (!response.ok || response.redirected) throw new Error('Unavailable file ' + file.path);
  return response;
}

async function complete(name) {
  return Boolean(await caches.match(marker, {cacheName: name}));
}

// An existing installation can reuse unchanged bytes while the next release
// is staged. Its cache stays available to every client controlled by its worker.
async function previousPack() {
  for (const name of await caches.keys()) {
    if (name === packName || !name.startsWith(prefix) || !name.endsWith('/game')) continue;
    const record = await caches.match(marker, {cacheName: name});
    if (record) return {name, digests: await record.json()};
  }
}

async function fill(cache, shellOnly, previous, progress) {
  let bytes = 0;
  const digests = {};
  for (const [url, file] of entries) {
    if (shellOnly && !file.shell) continue;
    // The shell already contains these files for this revision.
    if (shellOnly || !file.shell) {
      let response;
      if (previous?.digests[file.path] === file.integrity) {
        response = await caches.match(url, {cacheName: previous.name});
      }
      await cache.put(url, response || await fetchFile(url, file));
      digests[file.path] = file.integrity;
    }
    bytes += file.bytes;
    progress?.(bytes);
  }
  if (!shellOnly) await cache.put(marker, new Response(JSON.stringify(digests)));
}

async function stagePack(previous, progress) {
  if (await complete(packName)) return;
  try {
    await fill(await caches.open(packName), false, previous, progress);
  } catch (error) {
    await caches.delete(packName);
    throw error;
  }
}

function serialize(task) {
  return self.navigator.locks ? self.navigator.locks.request(prefix, task) : task();
}

self.addEventListener('install', event => {
  event.waitUntil(serialize(async () => {
    const previous = await previousPack();
    try {
      await fill(await caches.open(shellName), true, previous);
      if (previous) await stagePack(previous);
    } catch (error) {
      await caches.delete(shellName);
      throw error;
    }
  }));
  // Keep the default waiting lifecycle, including when another tab is racing.
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== shellName && name !== packName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const port = event.ports[0];
  if (!port || !event.source?.url?.startsWith(scope)) return;
  event.waitUntil((async () => {
    try {
      if (event.data === 'download') {
        if (!download) {
          download = serialize(async () => {
            if (self.registration.waiting || self.registration.installing) {
              throw new Error('Close all game windows to finish the update, then reopen the game to download.');
            }
            await stagePack(undefined, bytes => port.postMessage({bytes, totalBytes}));
          }).finally(() => { download = undefined; });
        }
        await download;
      }
      port.postMessage({ready: await complete(packName), totalBytes, revision});
    } catch (error) {
      port.postMessage({error: error.message.startsWith('Close all') ? error.message :
        'Download interrupted. Check your connection and free storage, then try again.'});
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    if (url.href.split('?')[0] === scope) url.pathname += 'index.html';
    url.search = '';
  }
  const file = entries.get(url.href);
  if (!file) return;
  event.respondWith((async () => {
    const cached = await caches.match(url.href, {cacheName: file.shell ? shellName : packName});
    if (cached) return cached;
    try {
      return await fetch(request);
    } catch (error) {
      if (request.mode === 'navigate' && file.path === 'drive.html') {
        return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>APEX RUSH offline</title><h1>Download the game first</h1><p>When you are online, choose Install &amp; offline on the title screen to save every circuit and car.</p><a href="./">Return to title</a></html>', {status: 503, headers: {'Content-Type': 'text/html; charset=utf-8'}});
      }
      throw error;
    }
  })());
});
