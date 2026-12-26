import {spawn} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const port = Number(process.env.GATE_PORT ?? 5178);
const base = process.env.GAME_URL ?? `http://127.0.0.1:${port}/`;
const outputDir = process.env.GATE_OUTPUT ?? 'artifacts/v5-gates/baseline-v4';
const quality = process.env.GATE_QUALITY ?? 'high';
const carId = process.env.GATE_CAR ?? 'veneno';
const executablePath = process.env.CHROMIUM_PATH ?? '/usr/bin/google-chrome';
const requestedScenes = process.env.GATE_SCENES
  ? new Set(process.env.GATE_SCENES.split(',').map(item => item.trim()).filter(Boolean))
  : null;
const want = name => !requestedScenes || requestedScenes.has(name);

async function waitForServer(url, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch { /* Server is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw new Error(`Timed out waiting for dev server at ${url}`);
}

async function startServerIfNeeded() {
  if (process.env.GAME_URL) return null;
  const child = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    stdio: 'pipe',
  });
  let logs = '';
  child.stderr.on('data', chunk => { logs += chunk.toString(); });
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  try {
    await waitForServer(new URL('drive.html', base).href);
    return child;
  } catch (error) {
    child.kill('SIGTERM');
    throw new Error(`${error.message}\n${logs}`);
  }
}

async function settleFrames(page, frames = 3) {
  await page.evaluate(async count => {
    for (let index = 0; index < count; index++) {
      await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
    }
  }, frames);
}

async function readTelemetry(page) {
  return page.evaluate(() => {
    const state = window.__apex?.state();
    if (!state) return null;
    return {
      screen: state.screen,
      quality: state.quality,
      viewedCar: state.viewedCar,
      course: state.course,
      drawCalls: state.drawCalls,
      triangles: state.triangles,
      geometries: state.geometries,
      textures: state.textures,
      pixelRatio: state.pixelRatio,
      post: state.speedLook?.post ?? null,
    };
  });
}

async function startTrack(page, track) {
  await page.goto(new URL(`drive.html?track=${track}`, base).href, {waitUntil: 'domcontentloaded'});
  await page.locator('.loading').waitFor({state: 'detached', timeout: 120_000});
  await page.getByRole('button', {name: 'START YOUR ENGINE', exact: true}).click({timeout: 120_000});
  await page.locator('#speed').waitFor({state: 'visible', timeout: 180_000});
  await page.evaluate(() => window.__apex?.useManualClock());
  await settleFrames(page, 3);
}

async function hidePauseOverlay(page) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'RESUME RACE'}).waitFor({state: 'visible', timeout: 30_000});
  await page.locator('#modal').evaluate(element => { element.style.visibility = 'hidden'; });
  await settleFrames(page, 2);
}

await mkdir(outputDir, {recursive: true});
const server = await startServerIfNeeded();
const browser = await chromium.launch({
  executablePath,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const report = {
  generatedAt: new Date().toISOString(),
  quality,
  carId,
  viewport: {width: 1280, height: 720},
  errors: [],
  shots: {},
};

try {
  const page = await browser.newPage({viewport: {width: 1280, height: 720}});
  page.on('pageerror', error => report.errors.push(error.message));
  await page.addInitScript(({selected, preset}) => {
    localStorage.setItem('apex-rush-save-v1', JSON.stringify({
      version: 1,
      selected,
      owned: [selected],
      settings: {
        quality: preset,
        adaptiveResolution: false,
        reducedMotion: false,
        engine: 0,
        music: 0,
        effects: 0,
      },
    }));
  }, {selected: carId, preset: quality});

  if (want('garage')) {
    await page.goto(new URL('drive.html', base).href, {waitUntil: 'domcontentloaded'});
    await page.locator('.loading').waitFor({state: 'detached', timeout: 120_000});
    await page.evaluate(() => document.fonts.ready);
    await settleFrames(page, 4);
    const file = `${outputDir}/01-garage-hero.png`;
    await page.screenshot({path: file});
    report.shots['01-garage-hero'] = {file, ...(await readTelemetry(page))};
  }

  if (want('harbor-grid') || want('harbor-underpass') || want('harbor-waterfront') || want('harbor-nitro')) {
    await startTrack(page, 'city');
    if (want('harbor-grid')) {
      await hidePauseOverlay(page);
      const file = `${outputDir}/02-harbor-grid.png`;
      await page.screenshot({path: file});
      report.shots['02-harbor-grid'] = {file, ...(await readTelemetry(page))};
      await page.locator('#modal').evaluate(element => { element.style.visibility = ''; });
      await page.getByRole('button', {name: 'RESUME RACE'}).click();
      await settleFrames(page, 2);
    }
    if (want('harbor-underpass')) {
      await page.evaluate(() => { window.__apex?.viewAt(1172); });
      await settleFrames(page, 3);
      const file = `${outputDir}/03-harbor-underpass.png`;
      await page.screenshot({path: file});
      report.shots['03-harbor-underpass'] = {file, ...(await readTelemetry(page))};
    }
    if (want('harbor-waterfront')) {
      await page.evaluate(() => { window.__apex?.viewAt(2615); });
      await settleFrames(page, 3);
      const file = `${outputDir}/04-harbor-waterfront.png`;
      await page.screenshot({path: file});
      report.shots['04-harbor-waterfront'] = {file, ...(await readTelemetry(page))};
    }
    if (want('harbor-nitro')) {
      await page.evaluate(() => {
        window.__apex?.advance(4.8, {throttle: 1}, 'race');
        window.__apex?.advance(1.5, {throttle: 1, nitro: true}, 'race');
      });
      await settleFrames(page, 2);
      const file = `${outputDir}/07-harbor-nitro.png`;
      await page.screenshot({path: file});
      report.shots['07-harbor-nitro'] = {file, ...(await readTelemetry(page))};
    }
  }

  if (want('coast-grid')) {
    await startTrack(page, 'coast');
    await hidePauseOverlay(page);
    const file = `${outputDir}/05-coast-grid.png`;
    await page.screenshot({path: file});
    report.shots['05-coast-grid'] = {file, ...(await readTelemetry(page))};
  }

  if (want('canyon-grid')) {
    await startTrack(page, 'canyon');
    await hidePauseOverlay(page);
    const file = `${outputDir}/06-canyon-grid.png`;
    await page.screenshot({path: file});
    report.shots['06-canyon-grid'] = {file, ...(await readTelemetry(page))};
  }

  if (requestedScenes?.has('alpine-grid')) {
    await startTrack(page, 'alpine');
    await hidePauseOverlay(page);
    const file = `${outputDir}/08-alpine-grid.png`;
    await page.screenshot({path: file});
    report.shots['08-alpine-grid'] = {file, ...(await readTelemetry(page))};
  }

  if (requestedScenes?.has('forest-grid')) {
    await startTrack(page, 'forest');
    await hidePauseOverlay(page);
    const file = `${outputDir}/09-forest-grid.png`;
    await page.screenshot({path: file});
    report.shots['09-forest-grid'] = {file, ...(await readTelemetry(page))};
  }

  if (requestedScenes?.has('desert-grid')) {
    await startTrack(page, 'desert');
    await hidePauseOverlay(page);
    const file = `${outputDir}/10-desert-grid.png`;
    await page.screenshot({path: file});
    report.shots['10-desert-grid'] = {file, ...(await readTelemetry(page))};
  }

  await writeFile(`${outputDir}/metrics.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server?.kill('SIGTERM');
}
process.exit(report.errors.length ? 1 : 0);
