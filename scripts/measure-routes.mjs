import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const {values} = parseArgs({options:{high:{type:'boolean'},output:{type:'string'},track:{type:'string',multiple:true}}});
const output = values.output ? resolve(values.output) : join(root, 'artifacts/phase4-route-performance.json');
const rtt = 40;
const bandwidth = 2_500_000;
const frameCount = 12;
const warmupFrames = 4;
const routes = [
  {track:'alpine', landmark:'Snowshed', distanceMeters:1225},
  {track:'canyon', landmark:'Stone arch', distanceMeters:970},
  {track:'forest', landmark:'Covered bridge', distanceMeters:1244},
  {track:'desert', landmark:'Observatory', distanceMeters:1542},
];
const selectedRoutes=values.track?routes.filter(route=>values.track.includes(route.track)):routes;
if(!selectedRoutes.length||values.track?.some(id=>!routes.some(route=>route.track===id)))throw new Error('Choose alpine, canyon, forest or desert.');
const profiles = [{quality:'low', viewport:{width:851, height:393}, deviceScaleFactor:2.75, isMobile:true, hasTouch:true}];
if (values.high) profiles.push({quality:'high', viewport:{width:1920, height:1080}, deviceScaleFactor:1, isMobile:false, hasTouch:false});
const executablePath = process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browserOptions = {headless:true, executablePath, args:['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info']};
const app = await createServer({
  root, logLevel:'error', define:{__APEX_BENCHMARK__:true},
  server:{host:'127.0.0.1', port:5186, strictPort:false, watch:null},
});

function summarize(samples) {
  const ordered = [...samples].sort((a, b) => a - b);
  const value = rank => Math.round(ordered[Math.ceil(ordered.length * rank) - 1] * 1000) / 1000;
  return {p50:value(.5), p95:value(.95), min:value(1 / ordered.length), max:value(1)};
}

async function appLoads(page) {
  await page.waitForFunction(() => {
    const state = window.__apex?.state();
    return state?.screen === 'racing' && !state.preparing && state.loadMetrics.totalMs > 0 && state.loadMetrics !== window.__previousMeasureLoad;
  }, null, {timeout:120_000});
  return page.evaluate(() => {
    const state = window.__apex.state();
    const resources = performance.getEntriesByType('resource').filter(entry => entry.startTime >= window.__routeLoadStart);
    const assets = resources.filter(entry => new URL(entry.name).pathname.includes('/assets/'));
    const transfer = list => list.reduce((sum, entry) => sum + entry.transferSize, 0);
    return {
      appPreparationMs:Math.round(state.loadMetrics.totalMs),
      actionToReadyMs:Math.round(performance.now() - window.__routeLoadStart),
      resourceCount:resources.length, transferBytes:transfer(resources),
      assetCount:assets.length, assetTransferBytes:transfer(assets),
      assetBodyBytes:assets.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      stages:state.loadMetrics.stages,
    };
  });
}

async function run(browser, origin, profile, route) {
  const {quality, ...contextProfile} = profile;
  const context = await browser.newContext(contextProfile);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    await page.addInitScript(() => performance.setResourceTimingBufferSize(1500));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if(message.type() === 'error') errors.push(message.text());});
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline:false, latency:rtt, downloadThroughput:bandwidth, uploadThroughput:bandwidth,
    });
    const navigationStart = performance.now();
    await page.goto(`${origin}/drive.html?track=${route.track}&profile=${quality}`, {waitUntil:'domcontentloaded', timeout:120_000});
    const start = page.locator('[data-action=start]');
    await start.waitFor({timeout:120_000});
    await page.waitForFunction(()=>window.__apex?.state().screen==='race-select'&&!document.querySelector('.loading'),null,{timeout:120_000});
    const selectorReadyMs = Math.round(performance.now() - navigationStart);
    await start.evaluate(button => {window.__routeLoadStart = performance.now(); button.click();});
    const cold = await appLoads(page).catch(async error=>{
      const state=await page.evaluate(()=>window.__apex?.state()).catch(()=>undefined);
      throw new Error(`${route.track} failed to prepare at ${state?.loadMetrics?.stages?.at(-1)?.label??state?.screen??'startup'}. ${errors.join(' ')} ${error.message}`);
    });
    console.log(`${quality} ${route.track} cold preparation complete`);

    const sample = await page.evaluate(async ({distanceMeters, warmupFrames, frameCount}) => {
      const api = window.__apex;
      api.useManualClock();
      api.viewAt(distanceMeters);
      const frame = () => new Promise(done => requestAnimationFrame(done));
      for (let i = 0; i < warmupFrames; i++) await frame();
      let last = await frame();
      const intervals = [], drawCalls = [], triangles = [];
      for (let i = 0; i < frameCount; i++) {
        const now = await frame();
        const state = api.state();
        intervals.push(now - last);
        drawCalls.push(state.drawCalls);
        triangles.push(state.triangles);
        last = now;
      }
      const state = api.state();
      const gl = document.querySelector('canvas').getContext('webgl2');
      const adapter = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        course:state.course, quality:state.quality, opponents:state.opponents, sceneryCount:state.sceneryCount,
        gpu:gl.getParameter(adapter ? adapter.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        width:gl.drawingBufferWidth, height:gl.drawingBufferHeight, pixelRatio:state.pixelRatio,
        actualDistanceMeters:state.player.distance, geometries:state.geometries, textures:state.textures,
        jsHeapBytes:performance.memory?.usedJSHeapSize ?? null, intervals, drawCalls, triangles,
      };
    }, {...route, warmupFrames, frameCount});
    if (sample.quality !== quality || sample.course !== route.track || sample.actualDistanceMeters !== route.distanceMeters || !/SwiftShader/i.test(sample.gpu)) {
      throw new Error(`Unexpected render state for ${route.track} ${quality}.`);
    }
    await page.keyboard.press('Escape');
    const restart = page.locator('[data-action=restart]');
    await restart.waitFor({timeout:10_000});
    await restart.evaluate(button => {
      window.__routeLoadStart = performance.now();
      window.__previousMeasureLoad = window.__apex.state().loadMetrics;
      button.click();
    });
    const warm = await appLoads(page);
    if (errors.length) throw new Error(`${route.track}: ${errors.join(', ')}`);
    const {intervals, drawCalls, triangles, ...detail} = sample;
    return {
      ...route, selectorReadyMs, cold, warm, frames:intervals.length, ...detail,
      frameMs:summarize(intervals), drawCalls:summarize(drawCalls), triangles:summarize(triangles), rawFrameMs:intervals,
    };
  } finally {
    await context.close();
  }
}

try {
  await app.listen();
  const origin = app.resolvedUrls.local[0].replace(/\/$/, '');
  const browser = await chromium.launch(browserOptions);
  try {
    // Prime the Vite module transform cache in a disposable browser context.
    const primer = await browser.newPage();
    await primer.goto(`${origin}/drive.html?track=alpine&profile=low`);
    await primer.locator('[data-action=start]').waitFor({timeout:120_000});
    await primer.close();
    console.log('Primed the Vite development modules.');
    const report = {
      browser:browser.version(),
      runtime:'Vite development build without HMR, benchmark settings enabled, stock seven-car Quick Race',
      network:{rttMs:rtt, downloadBytesPerSecond:bandwidth, uploadBytesPerSecond:bandwidth},
      limitations:'One run per route and profile. Cold uses a fresh browser context against a primed Vite server. Warm is an in-page race restart. Frame timing samples stationary landmark views with a fixed simulation clock, so it omits active driving and does not represent hardware-GPU performance.',
      profiles, frameCount, warmupFrames, results:[], errors:[],
    };
    await mkdir(dirname(output), {recursive:true});
    for (const profile of profiles) for (const route of selectedRoutes) {
      try{
        const result = await run(browser, origin, profile, route);
        report.results.push(result);
        console.log(`${profile.quality} ${route.track} · ${result.cold.appPreparationMs} ms cold · ${result.warm.appPreparationMs} ms warm · ${result.frameMs.p50} ms median frame · ${result.drawCalls.max} draw calls`);
      }catch(error){
        report.errors.push({quality:profile.quality,track:route.track,message:error.message});
        console.error(error);
      }
      await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    }
    console.log(`Report written to ${output}`);
    if(report.errors.length)process.exitCode=1;
  } finally {
    await browser.close();
  }
} finally {
  await app.close();
}
