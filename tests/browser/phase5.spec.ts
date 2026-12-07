import {readFile, writeFile} from 'node:fs/promises';
import {expect, test, type Page} from '@playwright/test';
import {closeTune, openTune, openVehicles} from './garage-controls';

test.use({viewport: {width: 960, height: 600}, actionTimeout: 30000});

const saveKey = 'apex-rush-save-v1';
const readSave = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), saveKey);
const state = (page: Page) => page.evaluate(() => (window as any).__apex.state());

async function boot(page: Page) {
  await page.addInitScript(key => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      version: 1, credits: 12000, selected: 'orion-r', upgrades: {'orion-r': 2},
      settings: {quality: 'low', reducedMotion: true, adaptiveResolution: false, difficulty: 'rookie', music: 0, engine: 0, effects: 0},
    }));
  }, saveKey);
  await page.goto('/drive.html');
  await expect(page.locator('.loading')).toHaveCount(0, {timeout: 90000});
  await expect(page.getByRole('button', {name: 'Vehicles', exact: true})).toBeVisible();
  await page.evaluate(() => (window as any).__apex.useManualClock());
}

async function selectCar(page: Page, name: string, id: string) {
  const started = performance.now();
  await page.getByRole('button', {name: `View ${name}`, exact: true}).click();
  await expect.poll(async () => {
    const current = await state(page);
    return !current.vehicleLoading && current.selected === id;
  }, {timeout: 60000}).toBe(true);
  return Math.round(performance.now() - started);
}

async function drive(page: Page, seconds: number) {
  await expect(page.locator('#countdown')).toBeVisible({timeout: 90000});
  await page.evaluate(duration => (window as any).__apex.advance(duration, {throttle: 1}, 'race'), seconds);
}

test('migrates the garage, installs a part, persists a livery and completes a reward-free test drive', async ({page}) => {
  test.setTimeout(300000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await boot(page);
  await openVehicles(page);
  await page.getByRole('button', {name: 'Class S', exact: true}).click();
  await expect(page.locator('.pit-roster [data-action="car"]')).toHaveCount(8);
  const cold = await selectCar(page, 'SPECTRE S', 'spectre');
  await openVehicles(page);
  await selectCar(page, 'STRATOS R', 'stratos');
  await openVehicles(page);
  const warm = await selectCar(page, 'SPECTRE S', 'spectre');
  await openVehicles(page);
  await page.getByLabel('Compare to').selectOption('stratos');
  await expect(page.getByRole('table', {name: 'Vehicle performance comparison'})).toBeVisible();
  await page.getByRole('button', {name: 'Close vehicles'}).click();
  await openTune(page);
  await page.getByLabel('Finish', {exact: true}).selectOption('matte');
  await page.getByLabel('Stripe', {exact: true}).selectOption('double');
  await page.getByLabel('Wheels', {exact: true}).selectOption('#937044');
  await page.getByLabel('Decal', {exact: true}).selectOption('roundel');
  await page.getByRole('button', {name: 'Performance', exact: true}).click();
  await page.getByRole('button', {name: /Install top speed stage 1/}).click();
  await expect(page.getByRole('img', {name: 'Stage 1 of 5'})).toBeVisible();
  const saved = await readSave(page);
  expect(saved.version).toBe(2);
  expect(saved.upgrades['orion-r']).toBe(2);
  expect(saved.upgradeStages.spectre.speed).toBe(1);
  expect(saved.credits).toBe(11100);
  await expect(page.locator('[data-credits]')).toHaveText('11,100');
  expect(saved.liveries.spectre).toMatchObject({finish: 'matte', stripe: 'double', decal: 'roundel'});
  await closeTune(page);
  await page.screenshot({path: 'artifacts/phase5-garage.png'});
  await page.getByRole('button', {name: 'Photo mode', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Photo mode'})).toBeVisible();
  await page.getByLabel('Depth of field', {exact: true}).fill('45');
  await page.locator('[data-setting="filter"]').selectOption({index: 1});
  const downloaded = page.waitForEvent('download', {timeout: 60000});
  await page.getByRole('button', {name: 'Save PNG'}).click();
  const download = await downloaded;
  const png = await readFile((await download.path())!);
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(png.readUInt32BE(16)).toBeGreaterThan(500);
  await writeFile('artifacts/phase5-photo.png', png);
  await page.getByRole('button', {name: 'Exit', exact: true}).click();
  await page.getByRole('button', {name: 'Test drive', exact: true}).click();
  await drive(page, 90);
  await expect(page.getByRole('heading', {name: 'Lap complete'})).toBeVisible();
  const practice = await state(page);
  expect(practice.practice).toBe(true);
  expect(practice.opponents).toBe(0);
  expect(practice.credits).toBe(saved.credits);
  expect(await readSave(page)).toEqual(saved);
  await page.getByRole('button', {name: 'BACK TO GARAGE'}).click();
  await page.reload();
  await openTune(page);
  await expect(page.getByLabel('Finish', {exact: true})).toHaveValue('matte');
  await expect(page.getByLabel('Stripe', {exact: true})).toHaveValue('double');
  expect(errors).toEqual([]);
  await writeFile('artifacts/phase5-garage-timing.json', JSON.stringify({
    browser: 'Chromium / SwiftShader', viewport: page.viewportSize(),
    method: 'Wall time from requesting the Playwright click to the saved selection and completed garage model swap, including browser automation scheduling.',
    spectreColdMs: cold, spectreWarmMs: warm,
    photo: {width: png.readUInt32BE(16), height: png.readUInt32BE(20), bytes: png.length},
  }, null, 2) + '\n');
});

test('replays a completed timed race, seeks backward and restores results and saved credits', async ({page}) => {
  test.setTimeout(300000);
  await boot(page);
  await page.getByRole('button', {name: 'RACE', exact: true}).click();
  await page.locator('[data-action="mode"][data-value="time"]').click();
  await page.getByRole('button', {name: 'START YOUR ENGINE'}).click();
  await drive(page, 125);
  await expect(page.getByText('FINAL STANDINGS')).toBeVisible();
  const saved = await readSave(page);
  await page.getByRole('button', {name: 'WATCH REPLAY'}).click();
  await expect(page.getByRole('heading', {name: 'Race replay'})).toBeVisible();
  const paused = page.getByRole('button', {name: 'Pause replay'});
  if (await paused.isVisible()) await paused.click();
  const timeline = page.locator('[data-replay-position]');
  await timeline.fill('18');
  await expect(timeline).toHaveValue('18');
  await timeline.fill('9');
  await expect(timeline).toHaveValue('9');
  await page.locator('[data-replay-speed]').selectOption('0.5');
  await page.getByRole('button', {name: 'Free', exact: true}).click();
  await page.getByRole('button', {name: 'Exit', exact: true}).click();
  await expect(page.getByText('FINAL STANDINGS')).toBeVisible();
  expect(await readSave(page)).toEqual(saved);
});
