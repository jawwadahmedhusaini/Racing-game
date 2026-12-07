// Exercise two real releases and the ZIP launcher URL without touching deployed files.
import {chromium, expect} from '@playwright/test';
import {build} from 'vite';
import {createServer} from 'node:http';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname, join} from 'node:path';

const base = '/Racing-game/preview/';
const temp = await mkdtemp(join(tmpdir(), 'apex-offline-'));
const mime = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json',
  '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2'};
let browser, server, upgraded = false, unavailable = false, interrupt = false;
const failures = [];
const report = {version: JSON.parse(await readFile('package.json', 'utf8')).version, scope: base};
try {
  for (const name of ['zip', 'first', 'next']) {
    await build({
      mode: name === 'zip' ? 'production' : 'public-preview',
      base: name === 'zip' ? '/' : base,
      build: {outDir: join(temp, name), emptyOutDir: true},
      logLevel: 'warn',
      plugins: name === 'next' ? [{name: 'offline-update-fixture', transformIndexHtml() {
        return [{tag: 'meta', attrs: {name: 'offline-update-fixture', content: 'next'}}];
      }}] : [],
    });
  }
  if (!(await readFile(join(temp, 'next/index.html'), 'utf8')).includes('name="offline-update-fixture"')) {
    throw new Error('The staged update is missing its release marker.');
  }
  server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const preview = path.startsWith(base);
    const dir = preview ? upgraded ? 'next' : 'first' : 'zip';
    const file = path.slice(preview ? base.length : 1) || 'index.html';
    if (unavailable || interrupt && file === 'assets/vegetation.json') {
      failures.push(file);
      res.writeHead(503).end();
      return;
    }
    try {
      const bytes = await readFile(join(temp, dir, file));
      res.writeHead(200, {'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
      res.end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  const context = await browser.newContext({viewport:{width:640,height:400}});
  await context.addInitScript(() => {
    if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return;
    if (!localStorage.getItem('apex-rush-save-v1')) localStorage.setItem('apex-rush-save-v1', JSON.stringify({
      version:1, settings:{quality:'low', reducedMotion:true, adaptiveResolution:false, music:0, effects:0, engine:0},
    }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  const errors = [];
  context.on('page', p => p.on('pageerror', error => errors.push(error.message)));
  page.on('pageerror', error => errors.push(error.message));
  const panel = p => p.getByRole('button', {name:'Install & offline',exact:true}).click();
  const ready = p => expect(p.getByText('Ready to race offline.')).toBeVisible({timeout:120000});
  const controlled = async (p, scope) => {
    await p.waitForFunction(expected => navigator.serviceWorker.controller?.scriptURL === expected, origin + scope + 'sw.js');
  };
  const revision = p => p.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const channel = new MessageChannel();
    const reply = new Promise(resolve => { channel.port1.onmessage = e => resolve(e.data.revision); });
    reg.active.postMessage('status', [channel.port2]);
    return reply;
  });

  console.log('Opening ZIP launcher root');
  await page.goto(origin);
  await controlled(page, '/');
  await panel(page);
  await expect(page.getByRole('button',{name:'Download game'})).toBeEnabled();
  const zipCaches = await page.evaluate(() => caches.keys());
  expect(zipCaches.length).toBeGreaterThan(0);
  report.zipRootRegistered = true;

  console.log('Opening Pages preview');
  await page.goto(origin + base);
  await controlled(page, base);
  const manifestURL = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await context.request.get(new URL(manifestURL, origin + base).href)).json();
  expect(new URL(manifest.start_url, origin + base).pathname).toBe(base);
  expect(new URL(manifest.scope, origin + base).pathname).toBe(base);
  const cachedURLs = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async name =>
    (await (await caches.open(name)).keys()).map(request => request.url)))).flat());
  expect(cachedURLs.some(path => path.endsWith('.glb'))).toBe(false);
  report.modelsCachedBeforeOptIn = 0;
  await panel(page);
  console.log('Checking interrupted download');
  interrupt = true;
  await page.getByRole('button',{name:'Download game'}).click();
  await expect(page.getByText(/Download interrupted/)).toBeVisible({timeout:120000});
  expect(failures).toContain('assets/vegetation.json');
  console.log('Retrying full download');
  interrupt = false;
  await page.getByRole('button',{name:'Download game'}).click();
  await ready(page);
  report.interruptedDownloadRetried = true;
  const firstRevision = await revision(page);
  await context.setOffline(true);
  unavailable = true;
  const failedAssets = () => failures.filter(file => file !== 'sw.js');
  const failureCount = failedAssets().length;
  console.log('Launching offline race');
  await page.reload();
  await page.getByRole('link',{name:'Garage',exact:true}).click();
  await page.getByRole('button',{name:'Test drive',exact:true}).click();
  await expect(page.locator('#lap')).toHaveText('LAP 1 / 1', {timeout:120000});
  await page.keyboard.down('w');
  await expect.poll(async () => Number(await page.locator('#speed').textContent()), {timeout:120000}).toBeGreaterThan(12);
  await page.keyboard.up('w');
  expect(failedAssets().slice(failureCount)).toEqual([]);
  report.offlineRaceDriven = true;
  await context.setOffline(false);
  unavailable = false;
  console.log('Serving update during race');
  upgraded = true;
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting)),
    {timeout:90000}).toBe(true);
  expect(await revision(page)).toBe(firstRevision);
  await expect(page.locator('#lap')).toHaveText('LAP 1 / 1');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'SETTINGS',exact:true}).click();
  await panel(page);
  await expect(page.locator('#platform-update')).toBeVisible();
  report.updateWaitedDuringRace = true;

  // Keep the origin open outside the registration to inspect activation without
  // introducing another controlled client that would keep the old worker alive.
  console.log('Closing previous release');
  const root = await context.newPage();
  await root.goto(origin);
  await page.close();
  await expect.poll(() => root.evaluate(async ({scope, previous}) => {
    const reg = await navigator.serviceWorker.getRegistration(scope);
    const cacheNames = await caches.keys();
    return reg?.active?.state === 'activated' && !reg.waiting &&
      !cacheNames.some(name => name.includes(previous));
  }, {scope: origin + base, previous: firstRevision}), {timeout:90000}).toBe(true);
  const fresh = await context.newPage();
  await fresh.goto(origin + base + '?release=next');
  await controlled(fresh, base);
  await expect.poll(() => revision(fresh), {timeout:60000}).not.toBe(firstRevision);
  await context.setOffline(true);
  unavailable = true;
  console.log('Opening updated game offline');
  await fresh.goto(origin + base + '?release=next-offline');
  await expect(fresh.locator('meta[name="offline-update-fixture"]')).toHaveAttribute('content', 'next');
  await panel(fresh);
  await ready(fresh);
  const nextRevision = await revision(fresh);
  expect(nextRevision).not.toBe(firstRevision);
  const names = await fresh.evaluate(() => caches.keys());
  expect(names).toEqual(expect.arrayContaining(zipCaches));
  expect(names.some(name => name.includes(firstRevision))).toBe(false);
  expect(errors).toEqual([]);
  report.previousRevision = firstRevision;
  report.updatedRevision = nextRevision;
  report.updatedOfflineDownloadReady = true;
  report.zipCachesPreserved = true;
  report.browser = browser.version();
  await writeFile('artifacts/phase7-offline-browser.json', JSON.stringify(report, null, 2) + '\n');
  console.log(report);
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(temp, {recursive:true, force:true});
}
