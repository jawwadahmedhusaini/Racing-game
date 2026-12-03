import {expect,test} from '@playwright/test';

test('remapping, launch cues, analog controller and tilt reach the race',async({page})=>{
  test.setTimeout(240_000);
  await page.setViewportSize({width:820,height:490});
  await page.addInitScript(()=>{
    localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,selected:'orion-r',owned:['orion-r'],
      settings:{quality:'low',adaptiveResolution:false,music:0,engine:0,effects:0}}));
    Object.defineProperty(navigator,'getGamepads',{value:()=>{
      const mock=(window as any).mockPad as {axis:number;RT:number}|undefined;
      return mock?[{connected:true,mapping:'standard',axes:[mock.axis],buttons:
        Array.from({length:17},(_,i)=>({pressed:i===7&&mock.RT>.5,value:i===7?mock.RT:0}))}]:[];
    }});
    if(!window.DeviceOrientationEvent)Object.defineProperty(window,'DeviceOrientationEvent',{value:Event});
    Object.defineProperty(window.DeviceOrientationEvent,'requestPermission',{value:async()=> 'granted'});
    (window as any).mockTilt={beta:0,gamma:0};
    setInterval(()=>{
      const {beta,gamma}=(window as any).mockTilt;
      const event=new Event('deviceorientation');
      Object.defineProperties(event,{beta:{value:beta},gamma:{value:gamma}});
      window.dispatchEvent(event);
    },80);
  });
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const state=()=>page.evaluate(()=>(window as any).__apex.state());
  const step=(seconds:number,input:object|null={})=>page.evaluate(
    ({seconds,input})=>(window as any).__apex.advance(seconds,input),{seconds,input},
  );
  const tilt=(beta:number,gamma:number)=>page.evaluate(({beta,gamma})=>{
    (window as any).mockTilt={beta,gamma};
    const event=new Event('deviceorientation');
    Object.defineProperties(event,{beta:{value:beta},gamma:{value:gamma}});
    window.dispatchEvent(event);
  },{beta,gamma});

  await page.goto('/drive.html');
  await expect(page.locator('.loading')).toHaveCount(0,{timeout:90_000});
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'View controls'}).click();
  await page.getByRole('combobox',{name:'Accelerate',exact:true}).selectOption('KeyI');
  await expect(page.locator('#binding-status')).toContainText('saved');
  await page.getByLabel('Steering assist').selectOption('stable');
  await page.getByRole('button',{name:'Calibrate tilt'}).click();
  await tilt(0,0);
  await expect(page.locator('#tilt-status')).toHaveText('TILT CALIBRATED');
  await page.getByRole('button',{name:'Close controls'}).click();
  await page.getByRole('button',{name:'Race Neon Harbor sprint'}).click();
  await expect(page.locator('#countdown')).toBeVisible({timeout:120_000});
  await page.evaluate(()=>(window as any).__apex.useManualClock());
  await page.keyboard.down('w');
  expect((await state()).input.manualThrottle).toBe(0);
  await page.keyboard.up('w');
  await page.keyboard.down('i');
  expect((await state()).input.manualThrottle).toBe(1);
  await page.keyboard.up('i');

  await page.evaluate(()=>{(window as any).mockPad={axis:0,RT:0};});
  await page.evaluate(()=>{(window as any).mockPad={axis:.65,RT:.55};});
  await expect.poll(async()=>(await state()).input.manualThrottle).toBeCloseTo(.55);
  const analog=(await state()).input.steer;
  expect(analog).toBeGreaterThan(.2);expect(analog).toBeLessThan(.8);
  await page.evaluate(()=>{delete (window as any).mockPad;});
  await expect.poll(async()=>(await state()).input.manualThrottle).toBe(0);
  await tilt(19,19);
  expect(Math.abs((await state()).input.steer)).toBeGreaterThan(.2);
  await tilt(0,0);
  expect((await state()).input.steer).toBe(0);

  expect((await state()).status).toBe('countdown');
  await step((await state()).countdown-.45);
  await expect(page.locator('#launch-hint')).toHaveText('ACCELERATE NOW');
  await page.keyboard.down('i');await step(.62,null);await page.keyboard.up('i');
  await expect(page.locator('#race-notice')).toHaveText('PERFECT START');
  await step(3.5,{throttle:1});
  await step(.62,{throttle:1,nitro:true});
  await expect(page.locator('#nitro-label')).toHaveText('TAP AGAIN');
  await expect(page.locator('#nitro-timing')).toBeVisible();
  await step(.025,{throttle:1});
  await step(.02,{throttle:1,nitro:true});
  await expect(page.locator('#nitro-label')).toHaveText('PERFECT NITRO');
  await page.screenshot({path:'artifacts/phase2-perfect-nitro.png',animations:'disabled'});
  const save=await page.evaluate(()=>JSON.parse(localStorage.getItem('apex-rush-save-v1')!));
  expect(save.settings.bindings.throttle).toBe('KeyI');
  expect(save.settings.steeringAssist).toBe('stable');
  expect(errors).toEqual([]);
});
