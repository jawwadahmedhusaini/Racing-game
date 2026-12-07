import { chromium, expect } from '@playwright/test';
import { writeFile, readFile } from 'node:fs/promises';

const version=JSON.parse(await readFile('package.json','utf8')).version;
const gameUrl=process.env.GAME_URL || 'http://127.0.0.1:8000';
const gameOrigin=new URL(gameUrl).origin;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const report = { date: new Date().toISOString(), production: true, errors: [], layouts: [], failedRequests: [], externalRequests: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route(/^https?:/,route=>{
    if(new URL(route.request().url()).origin===gameOrigin)return route.continue();
    report.externalRequests.push(route.request().url());
    return route.abort();
  });
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || /PCFSoftShadowMap has been removed/.test(m.text())) report.errors.push(m.text()); });
  page.on('response', response => { if (response.status() >= 400) report.failedRequests.push({ url: response.url(), status: response.status() }); });
  await page.addInitScript(() => localStorage.setItem('apex-rush-save-v1', JSON.stringify({ version: 1, settings: { adaptiveResolution:false, quality: 'low', engine: 0, music: 0, effects: 0 } })));
  await page.goto(gameUrl);
  await expect(page.getByRole('heading',{name:'Neon Harbor',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Garage',exact:true}).click();
  const release = await page.request.get(new URL('version.json',page.url()).href);
  expect(release.status()).toBe(200);expect((await release.json()).version).toBe(version);
  report.version=version;
  await expect(page.locator('.loading')).toHaveCount(0, { timeout: 60000 });
  expect(await page.evaluate(() => '__apex' in window || '__apexPerf' in window)).toBe(false);
  report.testApiAbsent = true;
  for (const [width, height] of [[1280, 800], [1600, 900], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => {
      const stage = document.querySelector('.pit-stage').getBoundingClientRect();
      const race = document.querySelector('.pit-primary').getBoundingClientRect();
      return {width:innerWidth,height:innerHeight,overflow:document.body.scrollWidth>innerWidth,
        visible:race.bottom<=innerHeight && race.right<=innerWidth && stage.width===innerWidth};
    });
    report.layouts.push(layout);
    expect(layout.overflow).toBe(false);
    expect(layout.visible).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button',{name:'Vehicles',exact:true}).click();
  await page.getByRole('button',{name:'View 575 GTC'}).click();
  await expect(page.getByRole('heading',{name:'FERRARI 575 GTC'})).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('apex-rush-save-v1')).credits)).toBe(2500);
  report.cavalloSelectedWithoutCharge=true;
  for(const file of ['assets/veneno.glb','assets/veneno-lod.glb','assets/garage/veneno.webp','assets/audio/v8f-9.opus','licenses/audio.json','licenses/veneno.json','assets/cavallo-575.glb','assets/cavallo-575-lod.glb','licenses/cavallo-575.json','licenses/LAL-1.3.txt']){const response=await page.request.get(new URL(file,page.url()).href);expect(response.status()).toBe(200);}
  report.venenoAndAudioAssets=true;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#quality').selectOption('ultra');
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.screenshot({ path: 'artifacts/ultra-garage.png' });
  report.ultraRendered = true;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#quality').selectOption('low');
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.setViewportSize({ width: 960, height: 600 });
  await page.getByRole('button', { name: 'Race Neon Harbor sprint' }).click();
  await page.waitForSelector('#countdown',{timeout:90000});
  await page.keyboard.down('w');
  await expect.poll(async () => Number(await page.locator('#speed').innerText()), { timeout: 120000 }).toBeGreaterThan(20);
  report.keyboardAcceleration = true;
  await page.keyboard.down('Shift');
  await expect(page.locator('#nitro-bar')).toHaveClass(/boosting/, { timeout: 20000 });
  report.nitro = true;
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  const camera=page.getByRole('button',{name:'Change camera'});
  for(const name of ['Close chase','Far chase','Bonnet','Cockpit','Chase']){
    await page.keyboard.press('c');
    await expect(camera).toHaveAttribute('title',`Camera: ${name}`);
  }
  report.allRaceCameras=true;
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'RESUME RACE' })).toBeVisible();
  report.pause = true;
  await page.getByRole('button', { name: 'RESUME RACE' }).click();
  await expect(page.getByRole('button', { name: 'Pause race' })).toBeVisible();
  report.resume = true;
  await page.keyboard.down('s');
  await expect(page.locator('#gear')).toHaveText('R',{timeout:120000});
  expect(Number(await page.locator('#speed').innerText())).toBeGreaterThanOrEqual(0);
  await page.keyboard.up('s');report.reverse=true;
  await page.screenshot({ path: 'artifacts/production-race.png' });
  expect(report.errors).toEqual([]);
  expect(report.failedRequests).toEqual([]);
  expect(report.externalRequests).toEqual([]);
  report.passed = true;
} finally {
  await browser.close();
  await writeFile('artifacts/production-smoke.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
