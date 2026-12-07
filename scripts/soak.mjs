import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// Serve a stable development checkout for the duration. Only development builds expose the AI driver.
const [origin='http://127.0.0.1:5173', output='/tmp/apex-rush-soak.json', minutes='30'] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({viewport:{width:640,height:360},hasTouch:true});
const cdp = await page.context().newCDPSession(page);
const report = {
  browser:browser.version(), renderer:'ANGLE SwiftShader', viewport:'640 × 360', quality:'low',
  course:'desert', mode:'time', durationMinutes:Number(minutes), started:null, elapsedSeconds:0,
  finishes:0, restarts:0, samples:[], errors:[], completed:false,
};
const save = () => writeFileSync(output,JSON.stringify(report,null,2)+'\n');
page.on('pageerror', error => {report.errors.push(error.name+' '+error.message); save();});
page.on('crash', () => {report.errors.push('Renderer crashed'); save();});
try {
  await page.addInitScript(() => localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:2,settings:{quality:'low',music:0,engine:0,effects:0,reducedMotion:true}})));
  await page.goto(new URL('/drive.html?track=desert',origin).href);
  await page.waitForFunction(() => window.__apex?.state().screen==='race-select',null,{timeout:120000});
  await page.locator('[data-action=mode][data-value=time]').evaluate(button=>button.click());
  await page.locator('[data-action=start]').evaluate(button=>button.click());
  const waitRace = () => page.waitForFunction(()=>window.__apex?.state().screen==='racing'&&!window.__apex.state().preparing,null,{timeout:180000});
  await waitRace();
  await page.evaluate(()=>window.__apex.useManualClock());
  const start=Date.now(); report.started=new Date(start).toISOString(); save();
  let lastSample=-Infinity;
  while(Date.now()-start < Number(minutes)*60000){
    if(Date.now()-lastSample>=30000){
      const heap=await cdp.send('Runtime.getHeapUsage');
      const stats=await page.evaluate(()=>{
        const {textures,geometries,worldCount,vehicleCache,drawCalls,triangles,screen,adaptiveScale}=window.__apex.state();
        return {textures,geometries,worldCount,vehicleCache,drawCalls,triangles,screen,adaptiveScale};
      });
      report.elapsedSeconds=Math.floor((Date.now()-start)/1000);
      report.samples.push({seconds:report.elapsedSeconds,finishes:report.finishes,usedJsHeapBytes:heap.usedSize,...stats}); save();
      lastSample=Date.now();
    }
    const state=await page.evaluate(()=>{
      window.__apex.advance(5,{},'race');
      return window.__apex.state().screen;
    });
    if(state==='results'){
      report.finishes++; save();
      await page.locator('[data-action=replay]').evaluate(button=>button.click());
      await waitRace(); report.restarts++; save();
    }
    await delay(1500);
  }
  report.elapsedSeconds=Math.floor((Date.now()-start)/1000);
  report.completed=report.finishes>0&&report.restarts>0&&!report.errors.length;
  if(!report.completed)process.exitCode=1;
} catch(error){report.errors.push(String(error));process.exitCode=1;}
finally{save();await browser.close();}
