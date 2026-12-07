import {chromium, expect} from '@playwright/test';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const url = new URL(process.env.GAME_URL ?? 'http://127.0.0.1:5381/Racing-game/preview/');
const {version} = JSON.parse(await readFile('package.json', 'utf8'));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

try {
  const page = await browser.newPage({viewport: {width: 640, height: 400}});
  const errors = [];
  const requests = new Set();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => { if (request.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(request.url()); });
  page.on('response', response => {
    const path = new URL(response.url());
    if (response.status() >= 400) errors.push(`${response.status()} ${path.pathname}`);
    if (path.origin === url.origin) requests.add(path.pathname);
  });
  await page.addInitScript(() => {
    if (localStorage.getItem('apex-rush-save-v1')) return;
    localStorage.setItem('apex-rush-save-v1', JSON.stringify({
      version: 1, selected: 'orion-cup', owned: ['orion-r', 'orion-cup', 'cavallo-575'],
      credits: 10000, upgrades: {'orion-r': 2}, paints: {'cavallo-575': '#453390'},
      bestTimes: {'city-v8-sprint': 70},
      settings: {quality: 'low', adaptiveResolution: false, reducedMotion: true, music: 0, engine: 0, effects: 0},
    }));
  });

  await page.goto(url.href);
  expect((await (await page.request.get(new URL('version.json', url).href)).json()).version).toBe(version);
  await page.getByRole('link', {name: 'Garage', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'LAMBORGHINI VENENO'})).toBeVisible({timeout: 90000});
  await expect(page.locator('.loading')).toHaveCount(0, {timeout: 90000});
  expect(await page.evaluate(() => '__apex' in window)).toBe(false);
  await page.getByRole('button', {name: 'Vehicles', exact: true}).click();
  await expect(page.locator('.pit-car')).toHaveCount(6);
  await expect(page.getByText('5 / 6 available')).toBeVisible();
  await page.getByRole('button', {name: 'View LF GT'}).click();
  await expect(page.getByRole('heading', {name: 'MASTERLIFE LF GT'})).toBeVisible({timeout: 90000});
  const save = await page.evaluate(() => JSON.parse(localStorage.getItem('apex-rush-save-v1')));
  expect(save).toMatchObject({
    version: 2, selected: 'lf-gt', credits: 15400, upgrades: {'orion-r': 2},
    paints: {'cavallo-575': '#453390'}, bestTimes: {'city-v8-sprint': 70},
  });

  await page.getByRole('button',{name:'CAREER',exact:true}).click();
  await expect(page.locator('.champ-seasons button')).toHaveCount(5);
  await expect(page.getByRole('button',{name:'Start First Light'})).toBeEnabled();
  await page.getByRole('button',{name:'GARAGE',exact:true}).click();

  for (const file of ['assets/bmw-m3.glb', 'assets/orion-r.glb', 'assets/orion-r-lod.glb', 'assets/garage/orion-r.webp']) {
    expect((await page.request.get(new URL(file, url).href)).status(), file).toBe(404);
  }
  for (const file of ['assets/cavallo-575.glb','assets/cavallo-575-lod.glb','assets/veneno.glb','assets/veneno-lod.glb','licenses/veneno.json','licenses/cavallo-575.json','licenses/LAL-1.3.txt']) {
    expect((await page.request.get(new URL(file,url).href)).status(),file).toBe(200);
  }
  await page.getByRole('button', {name: 'Race Neon Harbor sprint'}).click();
  await expect(page.locator('#lap')).toHaveText('LAP 1 / 1', {timeout: 120000});
  await page.keyboard.down('w');
  await expect.poll(async () => Number(await page.locator('#speed').textContent()), {timeout: 120000}).toBeGreaterThan(12);
  await page.keyboard.up('w');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', {name: 'RESUME RACE'})).toBeVisible();

  for (const path of ['assets/veneno.glb', 'assets/lf-gt.glb', 'assets/lf-gt-lod.glb']) {
    expect(requests.has(new URL(path, url).pathname), path).toBe(true);
  }
  expect([...requests].filter(path => path.includes('/assets/') && !path.startsWith(url.pathname))).toEqual([]);
  expect(errors).toEqual([]);

  if (process.env.CAPTURE_DIRECTORY) {
    await mkdir(process.env.CAPTURE_DIRECTORY, {recursive: true});
    await page.locator('#ui').evaluate(element => { element.style.visibility = 'hidden'; });
    await page.screenshot({path: resolve(process.env.CAPTURE_DIRECTORY, 'harbor.png')});
    await page.goto(new URL('drive.html?track=coast', url).href);
    await expect(page.getByRole('button', {name: 'START YOUR ENGINE'})).toBeVisible({timeout: 90000});
    await page.getByRole('button', {name: 'START YOUR ENGINE'}).click();
    await expect(page.locator('#lap')).toHaveText('LAP 1 / 2', {timeout: 120000});
    await page.locator('#ui').evaluate(element => { element.style.visibility = 'hidden'; });
    await page.screenshot({path: resolve(process.env.CAPTURE_DIRECTORY, 'coast.png')});
  }

  await writeFile('artifacts/public-preview-smoke.json', JSON.stringify({
    version, route: url.pathname, roster: 6, legacySaveMigrated: true, careerSeasons: 5,
    directAssetPaths: true, keyboardAcceleration: true, pause: true, errors,
  }, null, 2) + '\n');
  console.log(`Verified ${version} on ${url.pathname}, including legacy saves, the curated garage and keyboard racing.`);
} finally {
  await browser.close();
}
