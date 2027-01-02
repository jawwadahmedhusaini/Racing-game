import {expect,test} from '@playwright/test';

test('Harbor camera controls, quality tiers and reduced motion stay usable',async({page})=>{
  test.setTimeout(300_000);
  await page.setViewportSize({width:900,height:540});
  await page.addInitScript(()=>{
    localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,selected:'veneno',owned:['veneno'],
      settings:{quality:'low',adaptiveResolution:false,music:0,engine:0,effects:0}}));
  });
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const state=()=>page.evaluate(()=>(window as any).__apex.state());

  await page.goto('/drive.html');
  await expect(page.locator('.loading')).toHaveCount(0,{timeout:90_000});
  await page.getByRole('button',{name:'Race Neon Harbor sprint'}).click();
  await expect(page.locator('#countdown')).toBeVisible({timeout:120_000});
  await page.evaluate(()=>{
    const api=(window as any).__apex;
    api.useManualClock();
    api.advance(12,{throttle:1,nitro:true},true);
  });
  expect((await state()).opponents).toBe(6);
  expect((await state()).speedLook.post).toBe(false);

  const camera=page.getByRole('button',{name:'Change camera'});
  const names=['Close chase','Far chase','Bonnet','Cockpit','Bumper','Chase'];
  for(const name of names){
    await page.keyboard.press('c');
    await expect(camera).toHaveAttribute('title',`Camera: ${name}`);
  }
  await camera.click();
  await expect(camera).toHaveAttribute('title','Camera: Close chase');

  for(const quality of ['medium','high','ultra','low'] as const){
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'SETTINGS',exact:true}).click();
    await page.locator('#quality').selectOption(quality);
    await page.getByRole('button',{name:'Close settings'}).click();
    await page.getByRole('button',{name:'RESUME RACE'}).click();
    await expect.poll(async()=> (await state()).speedLook.post).toBe(quality!=='low');
    await page.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);});
    expect((await state()).vfx.particleCapacity).toBe({low:224,medium:640,high:2048,ultra:2560}[quality]);
  }

  await page.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(async()=> (await state()).speedLook.motion).toBe(0);
  expect((await state()).speedLook.boost).toBe(0);
  expect((await state()).vfx.speedStreaks).toBe(0);
  await expect(page.locator('#nitro-bar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('devices without float render attachments use the direct path through garage and race',async({page})=>{
  test.setTimeout(180_000);
  await page.setViewportSize({width:700,height:420});
  await page.addInitScript(()=>{
    const getExtension=WebGL2RenderingContext.prototype.getExtension;
    Object.defineProperty(WebGL2RenderingContext.prototype,'getExtension',{value:function(this:WebGL2RenderingContext,name:string){
      if(name==='EXT_color_buffer_float'||name==='EXT_color_buffer_half_float')return null;
      return Reflect.apply(getExtension,this,[name]);
    }});
    localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,selected:'veneno',owned:['veneno'],
      settings:{quality:'high',adaptiveResolution:false,music:0,engine:0,effects:0}}));
  });
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{
    if(message.type()==='error'||message.text().includes('FRAMEBUFFER_INCOMPLETE'))errors.push(message.text());
  });
  await page.goto('/drive.html');
  await expect(page.locator('.loading')).toHaveCount(0,{timeout:90_000});
  await page.getByRole('button',{name:'Race Neon Harbor sprint'}).click();
  await expect(page.locator('#countdown')).toBeVisible({timeout:120_000});
  const state=await page.evaluate(()=>(window as any).__apex.state());
  expect(state.speedLook.post).toBe(false);
  expect(state.opponents).toBe(6);
  expect(errors).toEqual([]);
});
