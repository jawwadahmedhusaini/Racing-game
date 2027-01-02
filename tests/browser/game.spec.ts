import {openVehicles,openTune,closeTune} from './garage-controls';
import {test,expect,type Page} from '@playwright/test';
const raceReady=(page:Page)=>page.waitForFunction(()=>!(window as any).__apex.state().preparing,null,{timeout:90000});
const state=async(page:Page)=>{await raceReady(page);return page.evaluate(()=>(window as any).__apex.state());};
const advance=async(page:Page,seconds:number,input:Record<string,number|boolean>={},center:boolean|'race'=false)=>{await raceReady(page);return page.evaluate(({seconds,input,center})=>(window as any).__apex.advance(seconds,input,center),{seconds,input,center});};
async function boot(page:Page){
  await page.addInitScript(()=>{if(!localStorage.getItem('apex-rush-save-v1'))localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,settings:{adaptiveResolution:false,quality:'low',difficulty:'rookie',music:0,engine:0,effects:0}}));});
  await page.goto('/drive.html');await expect(page.getByRole('button',{name:'RACE',exact:true})).toBeVisible();await expect(page.locator('.loading')).toHaveCount(0,{timeout:60000});
}
async function start(page:Page){await page.getByRole('button',{name:'RACE',exact:true}).click();await page.getByRole('button',{name:'START YOUR ENGINE'}).click();await expect(page.locator('#countdown')).toBeVisible({timeout:90000});}
const pose=(page:Page)=>page.evaluate(()=>(window as any).__apex.pose());
function assertDirection(before:any,after:any,direction:number){
  const across=after.position.reduce((sum:number,x:number,i:number)=>sum+(x-before.position[i])*before.cameraRight[i],0);
  const yaw=Math.atan2(Math.sin(after.worldYaw-before.worldYaw),Math.cos(after.worldYaw-before.worldYaw));
  expect(across*direction).toBeGreaterThan(.2);
  expect(yaw*direction).toBeLessThan(-.1);
  expect(after.frontWheelYaw*direction).toBeLessThan(0);
}

test('WASD and arrow steering turn toward the correct side of the actual chase camera; forward cannot auto-turn',async({page})=>{
  await boot(page);await page.getByRole('button',{name:'RACE',exact:true}).click();await page.locator('[data-action="mode"][data-value="time"]').click();await page.getByRole('button',{name:'START YOUR ENGINE'}).click();await advance(page,7,{throttle:1},true);
  for(const [key,direction] of [['a',-1],['d',1],['ArrowLeft',-1],['ArrowRight',1]] as const){
    await page.keyboard.press('r');await advance(page,0);const before=await pose(page);
    await page.keyboard.down('w');await page.keyboard.down(key);await page.evaluate(()=>(window as any).__apex.advance(.65,null));const after=await pose(page);await page.keyboard.up(key);await page.keyboard.up('w');
    assertDirection(before,after,direction);
  }
  await page.keyboard.press('r');await advance(page,0);const before=await pose(page);
  await page.keyboard.down('w');await page.evaluate(()=>(window as any).__apex.advance(1.2,null));await page.keyboard.up('w');const after=await pose(page);
  expect(Math.abs(Math.atan2(Math.sin(after.worldYaw-before.worldYaw),Math.cos(after.worldYaw-before.worldYaw)))).toBeLessThan(.001);
  expect(Math.abs(after.roadYaw-before.roadYaw)).toBeGreaterThan(.02);
});

test('real keyboard controls, pause, boost, complete race, rewards and replay',async({page})=>{
  test.setTimeout(300_000);
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await boot(page);await openTune(page);await page.getByRole('button',{name:'Paint blue'}).click();await closeTune(page);await start(page);await advance(page,4);
  await page.keyboard.down('w');await expect.poll(async()=>(await state(page)).player.speed).toBeGreaterThan(3);await page.keyboard.up('w');
  await advance(page,4,{throttle:1},true);await page.keyboard.down('d');expect((await state(page)).input.steer).toBe(1);await page.evaluate(()=>(window as any).__apex.advance(.1,null));expect((await state(page)).player.steer).toBe(1);await page.keyboard.up('d');
  await page.keyboard.press('Escape');await expect(page.getByText('PAUSED.',{exact:true})).toBeVisible();const before=(await state(page)).elapsed;await advance(page,5,{throttle:1});expect((await state(page)).elapsed).toBe(before);
  await page.evaluate(async()=>{for(let i=0;i<12;i++)await new Promise(requestAnimationFrame);});
  const pausedPose=await pose(page);expect(pausedPose.cameraDistance).toBeGreaterThan(6);expect(pausedPose.cameraDistance).toBeLessThan(12);
  await page.getByRole('button',{name:'RESUME RACE'}).click();
  await advance(page,.2,{throttle:1,nitro:true},true);expect((await state(page)).player.boost).toBeGreaterThan(0);await page.screenshot({path:'artifacts/boost.png'});
  await page.keyboard.press('r');expect(Math.abs((await state(page)).player.lateral)).toBeLessThan(.5);
  await advance(page,120,{throttle:1,nitro:true},true);await expect(page.getByText('FINAL STANDINGS')).toBeVisible();expect((await state(page)).status).toBe('finished');expect((await state(page)).credits).toBeGreaterThan(2500);await page.screenshot({path:'artifacts/results.png'});
  const credits=(await state(page)).credits;await advance(page,10,{throttle:1},true);expect((await state(page)).credits).toBe(credits);
  await page.getByRole('button',{name:'RACE AGAIN'}).click();expect((await state(page)).status).toBe('countdown');expect((await state(page)).player.speed).toBe(0);
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'QUIT TO GARAGE'}).click();await page.reload();await expect(page.locator('.loading')).toHaveCount(0,{timeout:60000});await openTune(page);await expect(page.getByRole('button',{name:'Paint blue'})).toHaveAttribute('aria-pressed','true');await closeTune(page);expect((await state(page)).credits).toBe(credits);expect(errors).toEqual([]);
});

test('career unlock, exact car selection, upgrades and persistent settings',async({page})=>{
  test.setTimeout(300_000);
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);
  await page.getByRole('button',{name:'CAREER',exact:true}).click();await expect(page.locator('[data-action="event"][data-value="1"]')).toBeDisabled();await page.locator('[data-action="event"][data-value="0"]').click();await advance(page,130,{throttle:1,nitro:true},'race');if((await state(page)).credits<6000){
    await page.getByRole('button',{name:'RACE AGAIN'}).click();await advance(page,130,{throttle:1,nitro:true},'race');
  }expect((await state(page)).credits).toBeGreaterThanOrEqual(6000);await expect(page.getByText('ROUND TARGETS')).toBeVisible();
  await page.getByRole('button',{name:'BACK TO GARAGE'}).click();await openVehicles(page);await page.getByRole('button',{name:'View SPECTRE S'}).click();await expect.poll(async()=>(await state(page)).selected).toBe('spectre');
  await page.getByRole('button',{name:'RACE',exact:true}).click();await page.locator('[data-action="track"][data-value="city"]').click();await page.locator('[data-action="mode"][data-value="time"]').click();await page.getByRole('button',{name:'START YOUR ENGINE'}).click();expect((await state(page)).player.spec).toBe('spectre');await advance(page,90,{throttle:1,nitro:true},true);await expect(page.getByText('FINAL STANDINGS')).toBeVisible();await page.getByRole('button',{name:'RACE AGAIN'}).click();await advance(page,90,{throttle:1,nitro:true},true);await page.getByRole('button',{name:'BACK TO GARAGE'}).click();await openTune(page);await page.getByRole('button',{name:'Performance',exact:true}).click();await page.getByRole('button',{name:/Install top speed stage 1/}).click();await expect(page.getByRole('img',{name:'Stage 1 of 5'})).toBeVisible();await closeTune(page);
  await page.getByRole('button',{name:'CAREER',exact:true}).click();await expect(page.locator('[data-action="event"][data-value="1"]')).toBeEnabled();await page.getByRole('button',{name:'GARAGE',exact:true}).click();
  await page.getByRole('button',{name:'Settings',exact:true}).click();await page.locator('#difficulty').selectOption('pro');await page.locator('#autoAccelerate').check();await page.getByRole('button',{name:'Close settings'}).click();await page.reload();await page.getByRole('button',{name:'Settings',exact:true}).click();await expect(page.locator('#difficulty')).toHaveValue('pro');await expect(page.locator('#autoAccelerate')).toBeChecked();expect(errors).toEqual([]);
});

test('city elimination completes and camera stays operational across camera modes',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);await page.getByRole('button',{name:'RACE',exact:true}).click();await page.locator('[data-action="track"][data-value="city"]').click();await page.locator('[data-action="mode"][data-value="elimination"]').click();await page.getByRole('button',{name:'START YOUR ENGINE'}).click();
  await advance(page,8,{throttle:1},true);await page.keyboard.press('c');await page.keyboard.press('c');await page.keyboard.press('c');await page.screenshot({path:'artifacts/city-verified.png'});await advance(page,100);await expect(page.getByText('FINAL STANDINGS')).toBeVisible();expect((await state(page)).player.eliminated).toBe(true);expect(errors).toEqual([]);
});

test('mobile layout and touch input work without overflowing the viewport',async({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:1});const page=await context.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'artifacts/mobile-garage.png'});
  await page.getByRole('button',{name:'RACE',exact:true}).click();await page.locator('[data-action="mode"][data-value="time"]').click();await page.getByRole('button',{name:'START YOUR ENGINE'}).click();await advance(page,4);await expect(page.getByRole('button',{name:'Accelerate',exact:true})).toBeVisible();
  const box=(await page.getByRole('button',{name:'Accelerate',exact:true}).boundingBox())!;const cdp=await context.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});await expect.poll(async()=>(await state(page)).player.speed).toBeGreaterThan(0);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  // Independent fingers may share one action; releasing one must not release the other.
  const ax=box.x+box.width/2,ay=box.y+box.height/2;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:ax-6,y:ay,id:1},{x:ax+6,y:ay,id:2}]});
  expect((await state(page)).input.throttle).toBe(1);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:ax+6,y:ay,id:2}]});expect((await state(page)).input.throttle).toBe(1);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});expect((await state(page)).input.throttle).toBe(0);
  await advance(page,3,{throttle:1},true);
  for(const [name,direction] of [['Steer left',-1],['Steer right',1]] as const){
    await page.keyboard.press('r');await advance(page,1,{throttle:1},true);expect((await state(page)).player.speed).toBeGreaterThan(15);const before=await pose(page),control=(await page.getByRole('button',{name,exact:true}).boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:control.x+control.width/2,y:control.y+control.height/2}]});await page.evaluate(()=>(window as any).__apex.advance(.65,null));const after=await pose(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});assertDirection(before,after,direction);
    expect((await state(page)).input.steer).toBe(0);
  }
  await page.getByRole('button',{name:'Recover car',exact:true}).tap();expect(Math.abs((await state(page)).player.lateral)).toBeLessThan(.1);
  const brake=(await page.getByRole('button',{name:'Brake and reverse',exact:true}).boundingBox())!;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:brake.x+brake.width/2,y:brake.y+brake.height/2}]});await page.evaluate(()=>(window as any).__apex.advance(4,null));expect((await state(page)).player.speed).toBeLessThan(0);await expect(page.locator('#gear')).toHaveText('R');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});expect((await state(page)).input.brake).toBe(0);
  await page.screenshot({path:'artifacts/mobile-race.png'});await page.getByRole('button',{name:'Pause race'}).tap();await expect(page.getByRole('button',{name:'RESUME RACE'})).toBeVisible();expect(errors).toEqual([]);await context.close();
});

test('brake overrides auto acceleration, pause locks recovery, and quality changes preserve the race',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await boot(page);await page.getByRole('button',{name:'Settings',exact:true}).click();await page.locator('#autoAccelerate').check();await page.getByRole('button',{name:'Close settings'}).click();
  await start(page);await advance(page,7,{throttle:1},true);await page.keyboard.down('s');await page.keyboard.down('Shift');
  expect((await state(page)).input).toMatchObject({throttle:0,brake:1,nitro:false});const speed=(await state(page)).player.speed;
  await page.evaluate(()=>(window as any).__apex.advance(.5,null));expect((await state(page)).player.speed).toBeLessThan(speed-12);await page.keyboard.up('s');await page.keyboard.up('Shift');
  await advance(page,.2,{throttle:1,steer:1});await page.keyboard.press('Escape');const paused=await state(page);
  await page.keyboard.press('r');await page.keyboard.press('c');expect((await state(page)).player).toEqual(paused.player);expect((await state(page)).cameraMode).toBe(paused.cameraMode);
  await page.getByRole('button',{name:'SETTINGS',exact:true}).click();await page.locator('#quality').selectOption('medium');
  expect((await state(page)).player).toEqual(paused.player);expect((await state(page)).quality).toBe('medium');
  await page.keyboard.press('Escape');await expect(page.getByText('PAUSED.',{exact:true})).toBeVisible();expect((await state(page)).paused).toBe(true);
  await page.keyboard.press('Escape');expect((await state(page)).paused).toBe(false);await page.keyboard.press('r');expect((await state(page)).player.heading).toBeCloseTo(0,1);
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'SETTINGS',exact:true}).click();await page.locator('#quality').selectOption('low');expect((await state(page)).quality).toBe('low');expect(errors).toEqual([]);
});

test('rapid car browsing and repeated restarts release resources; graphics settings and blur remain safe',async({page})=>{
  test.setTimeout(300_000); // Four complete restarts and thirteen mesh rebuilds under software WebGL.
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);
  const bounds:number[][]=[];
  for(const name of ['V12 APEX','SPECTRE S','STRATOS R']){await openVehicles(page);await page.getByRole('button',{name:`View ${name}`}).click();await expect.poll(async()=>(await state(page)).viewedCar).toBe(name);bounds.push((await state(page)).carBounds);}
  expect(bounds[0][0]).toBeLessThan(2.38);expect(bounds[2][0]).toBeLessThan(2.48);expect(bounds[1][2]).toBeGreaterThan(bounds[2][2]);expect(bounds[0]).not.toEqual(bounds[2]);
  await openVehicles(page);
  await page.evaluate(()=>{for(let i=0;i<12;i++)(document.querySelector(`[data-action="car"][data-value="${i%2}"]`) as HTMLElement).click();(document.querySelector('[data-action="car"][data-value="0"]') as HTMLElement).click();});
  await expect(page.getByRole('heading',{name:'VALKYRIE V12 APEX'})).toBeVisible();
  await start(page);await advance(page,5);const samples:any[]=[];
  for(let i=0;i<4;i++){
    await page.keyboard.press('Escape');await page.getByRole('button',{name:'RESTART RACE',exact:true}).click();
    await page.evaluate(async()=>{for(let f=0;f<2;f++)await new Promise(requestAnimationFrame);});samples.push(await state(page));
  }
  expect(samples.at(-1).geometries).toBeLessThanOrEqual(samples[1].geometries+2);expect(samples.at(-1).textures).toBeLessThanOrEqual(samples[1].textures+2);
  await page.keyboard.down('w');await page.evaluate(()=>window.dispatchEvent(new Event('blur')));expect((await state(page)).paused).toBe(true);expect((await state(page)).input.throttle).toBe(0);await page.keyboard.up('w');
  await page.getByRole('button',{name:'SETTINGS',exact:true}).click();await page.locator('#quality').selectOption('medium');expect((await state(page)).invalidCarShadows).toBe(0);
  await page.locator('#adaptiveResolution').check();await page.locator('#showPerformance').check();await expect(page.getByLabel('Rendering performance')).toBeVisible();await expect(page.getByLabel('Rendering performance')).toContainText('AUTO');
  await page.locator('#adaptiveResolution').uncheck();expect((await state(page)).adaptiveScale).toBe(1);
  await page.getByRole('button',{name:'Close settings'}).click();await page.getByRole('button',{name:'QUIT TO GARAGE'}).click();await page.reload();await expect(page.locator('.loading')).toHaveCount(0,{timeout:60000});await expect(page.getByLabel('Rendering performance')).toBeVisible();expect(errors).toEqual([]);
});

test('a second tab cannot overwrite progress and can take over after the first tab closes',async({context,page})=>{
  await boot(page);await openTune(page);await page.getByRole('button',{name:'Paint blue'}).click();await closeTune(page);const second=await context.newPage();await second.goto('/drive.html');
  await expect(second.getByRole('heading',{name:'The game is open in another tab'})).toBeVisible();expect(await second.locator('#game-canvas').count()).toBe(0);
  await page.close();await second.getByRole('button',{name:'RELOAD GAME'}).click();await expect(second.locator('.loading')).toHaveCount(0,{timeout:60000});await openTune(second);await expect(second.getByRole('button',{name:'Paint blue'})).toHaveAttribute('aria-pressed','true');await closeTune(second);
});

test('blocked storage and a failed audio graph do not stop driving',async({page})=>{
  await page.addInitScript(()=>{
    const Original=window.AudioContext;
    window.AudioContext=class extends Original{createGain():GainNode{throw new Error('Injected audio device failure');}};
    Storage.prototype.setItem=function(){throw new DOMException('Storage blocked','SecurityError');};
  });
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/drive.html');await expect(page.locator('.loading')).toHaveCount(0,{timeout:60000});
  await page.getByRole('button',{name:'Settings',exact:true}).click();await page.locator('#quality').selectOption('low');await page.getByRole('button',{name:'Close settings'}).click();
  await openTune(page);await page.getByRole('button',{name:'Paint blue'}).click();await closeTune(page);await expect(page.getByText('Progress is not saving — browser storage is unavailable.')).toBeVisible();await start(page);await advance(page,7,{throttle:1},true);expect((await state(page)).player.speed).toBeGreaterThan(20);expect(errors).toEqual([]);
});

test('asset download failure offers retry and context loss gives a usable reload action',async({page})=>{
  await page.route('**/assets/veneno.glb',route=>route.abort());await page.goto('/drive.html');await expect(page.getByRole('heading',{name:'Game files could not load'})).toBeVisible();
  await page.unroute('**/assets/veneno.glb');await Promise.all([page.waitForEvent('domcontentloaded'),page.getByRole('button',{name:'RELOAD GAME'}).click()]);await expect(page.getByRole('button',{name:'RACE',exact:true})).toBeVisible({timeout:60000});await expect(page.locator('.loading')).toHaveCount(0,{timeout:60000});
  await page.evaluate(()=>{const canvas=document.querySelector<HTMLCanvasElement>('#game-canvas')!;canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();});
  await expect(page.getByRole('heading',{name:'Graphics interrupted'})).toBeVisible();await Promise.all([page.waitForEvent('domcontentloaded'),page.getByRole('button',{name:'RELOAD GAME'}).click()]);await expect(page.getByRole('button',{name:'RACE',exact:true})).toBeVisible({timeout:60000});await expect(page.locator('.loading')).toHaveCount(0,{timeout:60000});await expect(page.getByRole('button',{name:'RACE',exact:true})).toBeVisible();
});


test('race preparation paints immediately, can be cancelled mid-build, ignores duplicate starts and keeps the countdown frozen',async({page})=>{
  test.setTimeout(240_000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);await page.getByRole('button',{name:'RACE',exact:true}).click();
  for(const stage of ['Sculpting the landscape…','Preparing car 3 of ']){
    await page.evaluate(stage=>{
      const observer=new MutationObserver(()=>{if(document.getElementById('race-load-stage')?.textContent?.startsWith(stage)){observer.disconnect();(document.querySelector('[data-action="cancel-load"]') as HTMLButtonElement).click();}});observer.observe(document.getElementById('ui')!,{subtree:true,childList:true,characterData:true});
      (document.querySelector('[data-action="start"]') as HTMLButtonElement).click();
    },stage);
    await expect(page.getByRole('button',{name:'START YOUR ENGINE'})).toBeVisible({timeout:90000});expect((await state(page)).screen).toBe('race-select');expect((await state(page)).player).toBeNull();expect((await state(page)).credits).toBe(2500);
  }
  const immediate=await page.evaluate(()=>{
    const start=performance.now(),button=document.querySelector('[data-action="start"]') as HTMLButtonElement;button.click();button.click();
    return {elapsed:performance.now()-start,screen:(window as any).__apex.state().screen,loading:!!document.querySelector('[aria-label="Preparing race"]')};
  });expect(immediate.screen).toBe('preparing');expect(immediate.loading).toBe(true);expect(immediate.elapsed).toBeLessThan(250);
  await raceReady(page);const loaded=await state(page);expect(loaded.status).toBe('countdown');expect(loaded.elapsed).toBe(0);expect(loaded.player.speed).toBe(0);expect(loaded.credits).toBe(2500);
  const audit=await page.evaluate(()=>(window as any).__apex.auditRoad());expect(audit.violations).toEqual([]);expect(audit.samples).toBeGreaterThan(3000);expect(audit.placements).toBeGreaterThan(100);expect(errors).toEqual([]);
});

test('reverse works with real keys, auto acceleration, a positive speed display and safe forward recovery; city scenery clears the road',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);await page.getByRole('button',{name:'Settings',exact:true}).click();await page.locator('#autoAccelerate').check();await page.getByRole('button',{name:'Close settings'}).click();
  await page.getByRole('button',{name:'RACE',exact:true}).click();await page.locator('[data-action="track"][data-value="city"]').click();await page.locator('[data-action="mode"][data-value="time"]').click();await page.getByRole('button',{name:'START YOUR ENGINE'}).click();await advance(page,4);
  await page.keyboard.down('ArrowDown');await page.keyboard.down('Shift');await page.evaluate(()=>(window as any).__apex.advance(2,null));
  expect((await state(page)).player.speed).toBeLessThan(-5);expect((await state(page)).player.boost).toBe(0);await expect(page.locator('#gear')).toHaveText('R');expect(Number(await page.locator('#speed').textContent())).toBeGreaterThan(0);
  await page.keyboard.up('ArrowDown');await page.keyboard.up('Shift');await page.keyboard.down('w');await page.evaluate(()=>(window as any).__apex.advance(1,null));await page.keyboard.up('w');expect((await state(page)).player.speed).toBeGreaterThan(5);await expect(page.locator('#gear')).not.toHaveText('R');
  const audit=await page.evaluate(()=>(window as any).__apex.auditRoad());expect(audit.violations).toEqual([]);expect(audit.placements).toBeGreaterThan(100);expect(errors).toEqual([]);
});

test('LF GT selection, paint, six opponents and reduced-motion preference survive racing and reload',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);
 await openVehicles(page);await page.getByRole('button',{name:'View LF GT'}).click();await expect.poll(async()=>(await state(page)).selected).toBe('lf-gt');expect((await state(page)).credits).toBe(2500);
 await page.setViewportSize({width:390,height:844});
 await openVehicles(page);await expect(page.getByRole('button',{name:'View LF GT'})).toHaveAttribute('aria-pressed','true');await page.getByRole('button',{name:'Close vehicles'}).click();
 await page.screenshot({path:'artifacts/lf-gt-mobile.png'});await page.setViewportSize({width:1280,height:800});
 await openTune(page);await page.getByRole('button',{name:'Paint blue'}).click();await closeTune(page);await page.getByRole('button',{name:'Settings',exact:true}).click();await page.locator('#reducedMotion').check();await page.getByRole('button',{name:'Close settings'}).click();
 await start(page);let s=await state(page);expect(s.player.spec).toBe('lf-gt');expect(s.opponents).toBe(6);expect(s.reducedMotion).toBe(true);
 await advance(page,7,{throttle:1},true);await page.keyboard.press('Escape');await page.getByRole('button',{name:'SETTINGS',exact:true}).click();await page.locator('#quality').selectOption('medium');await page.getByRole('button',{name:'Close settings'}).click();await page.getByRole('button',{name:'RESUME RACE'}).click();
 await advance(page,120,{throttle:1,nitro:true},true);await expect(page.getByText('FINAL STANDINGS')).toBeVisible();await page.getByRole('button',{name:'BACK TO GARAGE'}).click();await page.reload();await expect(page.locator('.loading')).toHaveCount(0,{timeout:60000});
 expect((await state(page)).selected).toBe('lf-gt');await openTune(page);await expect(page.getByRole('button',{name:'Paint blue'})).toHaveAttribute('aria-pressed','true');await closeTune(page);await page.getByRole('button',{name:'Settings',exact:true}).click();await expect(page.locator('#reducedMotion')).toBeChecked();expect(errors).toEqual([]);
});

test('keyboard buttons, dialog links and focus restoration work without injecting driving controls',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page);
 const settings=page.getByRole('button',{name:'Settings',exact:true});await settings.focus();await page.keyboard.press('Space');
 await expect(page.getByRole('dialog')).toBeVisible();expect((await state(page)).input.drift).toBe(false);
 await page.getByRole('button',{name:'ASSET CREDITS & LICENSES'}).click();
 await expect(page.getByRole('dialog')).toHaveAccessibleName('ASSET CREDITS.');
 await page.getByRole('button',{name:'Close credits'}).focus();await page.keyboard.press('Tab');
 await expect(page.getByRole('link',{name:'CC BY 4.0',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(settings).toBeFocused();
 await start(page);await advance(page,4);
 // Visible touch controls also accept a keyboard/switch device activation.
 await page.addStyleTag({content:'.touch-controls {display:flex !important}'});
 const go=page.getByRole('button',{name:'Accelerate',exact:true});await go.focus();await page.keyboard.down('Space');
 expect((await state(page)).input).toMatchObject({throttle:1,drift:false});await page.keyboard.up('Space');expect((await state(page)).input.throttle).toBe(0);
 await page.keyboard.down('Enter');expect((await state(page)).input.throttle).toBe(1);await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
 expect((await state(page)).input.throttle).toBe(0);await page.keyboard.up('Enter');expect(errors).toEqual([]);
});

test('Ferrari model, garage rev audition and sampled race audio work with saved selection',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/drive.html');await expect(page.locator('.loading')).toHaveCount(0,{timeout:90000});
 await openVehicles(page);await page.getByRole('button',{name:'View 575 GT-R'}).click();await expect.poll(async()=>(await state(page)).selected).toBe('cavallo-575');
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 for(const key of ['engine','effects'])await page.locator('#'+key).evaluate((input:HTMLInputElement)=>{input.value='.6';input.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.getByRole('button',{name:'Close settings'}).click();
 await expect.poll(async()=>(await state(page)).audio.samples).toBe('ready');
 // Capture the short rev in-page. Sequential remote polls can miss the whole
 // audition while software WebGL is rendering or samples are decoding.
 await openTune(page);await page.evaluate(()=>{const w=window as any;w.__revPeak=0;w.__observeRev=true;const sample=()=>{if(!w.__observeRev)return;w.__revPeak=Math.max(w.__revPeak,w.__apex.state().audio.rpm);requestAnimationFrame(sample);};requestAnimationFrame(sample);});
 await page.getByRole('button',{name:'Rev selected car'}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__revPeak)).toBeGreaterThan(1500);
 await page.evaluate(()=>(window as any).__observeRev=false);
 await page.screenshot({path:'artifacts/ferrari-garage.png'});
 await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'Rev selected car'})).toBeVisible();expect(await page.evaluate(()=>document.body.scrollWidth>innerWidth)).toBe(false);await page.screenshot({path:'artifacts/ferrari-mobile.png'});await closeTune(page);
 await page.setViewportSize({width:960,height:600});await page.getByRole('button',{name:'RACE',exact:true}).click();await page.getByRole('button',{name:'START YOUR ENGINE'}).click();await raceReady(page);await advance(page,8,{throttle:1},true);
 expect((await state(page)).player.spec).toBe('cavallo-575');expect((await state(page)).audio.samples).toBe('ready');await page.keyboard.down('w');await expect.poll(async()=>(await state(page)).audio.engineLayers).toBeGreaterThanOrEqual(10);await page.keyboard.up('w');
 await page.screenshot({path:'artifacts/ferrari-race.png'});await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'RESUME RACE'})).toBeVisible();await page.getByRole('button',{name:'QUIT TO GARAGE'}).click();
 await page.reload();await expect(page.locator('.loading')).toHaveCount(0,{timeout:90000});expect((await state(page)).selected).toBe('cavallo-575');expect(errors).toEqual([]);
});
