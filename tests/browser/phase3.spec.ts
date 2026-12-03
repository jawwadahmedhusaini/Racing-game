import {expect,test,type Page} from '@playwright/test';

const enableRaceProbe=async(page:Page)=>{
  await page.waitForFunction(()=>!(window as any).__apex.state().preparing&&(window as any).__apex.state().screen==='racing',null,{timeout:90_000});
  await page.evaluate(()=>(window as any).__apex.useManualClock());
};
const raceStatus=(page:Page)=>page.evaluate(()=>(window as any).__apex.state());

test.beforeEach(async({page})=>{
  page.setDefaultTimeout(35_000);
  await page.setViewportSize({width:820,height:470});
  await page.addInitScript(()=>{
    if(!localStorage.getItem('apex-rush-save-v1'))localStorage.setItem('apex-rush-save-v1',JSON.stringify({
      version:1,selected:'orion-r',owned:['orion-r'],settings:{quality:'low',adaptiveResolution:false,reducedMotion:true,engine:0,music:0,effects:0},
    }));
  });
});

test('Time Attack shows the developer ghost, saves a lap and loads the personal ghost on retry',async({page})=>{
  test.setTimeout(270_000);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/drive.html?track=city');
  await page.getByRole('button',{name:'TIME ATTACK',exact:true}).click();
  await expect(page.getByLabel('Ghost')).toHaveValue('personal');
  await page.getByRole('button',{name:'START YOUR ENGINE'}).click();
  await enableRaceProbe(page);
  await expect.poll(async()=>(await raceStatus(page)).ghost,{timeout:35_000}).toBe('DEVELOPER GHOST');
  expect((await raceStatus(page)).opponents).toBe(0);
  await page.evaluate(()=>(window as any).__apex.advance(8,{},'race'));
  await expect(page.locator('#ghost-gap')).toContainText('DEVELOPER GHOST');
  await page.screenshot({path:'artifacts/phase3-ghost.png'});
  await page.evaluate(()=>(window as any).__apex.advance(140,{},'race'));
  await expect(page.getByText('BEST LAP',{exact:true})).toBeVisible();
  const save=await page.evaluate(()=>JSON.parse(localStorage.getItem('apex-rush-save-v1')!));
  expect(save.ghosts.city.duration).toBeGreaterThan(30_000);
  expect(save.ghosts.city.frames.length).toBeGreaterThan(300);
  await page.getByRole('button',{name:'RACE AGAIN'}).click();
  await enableRaceProbe(page);
  await expect.poll(async()=>(await raceStatus(page)).ghost,{timeout:35_000}).toBe('PERSONAL GHOST');
  expect(errors).toEqual([]);
});

test('race selection opens drift medals, a duel and Takedown Rush with the correct rules',async({page})=>{
  test.setTimeout(270_000);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/drive.html?track=city');
  await page.getByRole('button',{name:'DRIFT ATTACK',exact:true}).click();
  await page.getByRole('button',{name:'START YOUR ENGINE'}).click();
  await enableRaceProbe(page);
  await expect(page.locator('#race-objective')).toContainText('650');
  expect((await raceStatus(page)).opponents).toBe(0);
  await page.evaluate(()=>(window as any).__apex.advance(163,{},'race'));
  await expect(page.getByRole('heading',{name:'MEDAL TARGETS'})).toBeVisible();
  await expect(page.getByText('EVENT SCORE',{exact:true})).toBeVisible();

  await page.getByRole('button',{name:'BACK TO GARAGE'}).click();
  await page.getByRole('button',{name:'RACE',exact:true}).click();
  await page.locator('[data-action="track"][data-value="city"]').click();
  await page.getByRole('button',{name:'HEAD-TO-HEAD',exact:true}).click();
  await page.getByRole('button',{name:'START YOUR ENGINE'}).click();
  await enableRaceProbe(page);
  expect((await raceStatus(page)).opponents).toBe(1);
  await expect(page.locator('#race-subtext')).toContainText('R. WOLFF');
  await page.evaluate(()=>(window as any).__apex.advance(150,{},'race'));
  await expect(page.getByRole('heading',{name:'FINAL STANDINGS'})).toBeVisible();
  await expect(page.getByText('Blocker',{exact:false})).toBeVisible();
  await page.screenshot({path:'artifacts/phase3-duel.png'});

  await page.getByRole('button',{name:'BACK TO GARAGE'}).click();
  await page.getByRole('button',{name:'RACE',exact:true}).click();
  await page.locator('[data-action="track"][data-value="city"]').click();
  await page.getByRole('button',{name:'TAKEDOWN RUSH',exact:true}).click();
  await page.getByRole('button',{name:'START YOUR ENGINE'}).click();
  await enableRaceProbe(page);
  expect((await raceStatus(page)).opponents).toBe(6);
  await expect(page.locator('#race-objective')).toContainText('RIVALS / 1');
  expect(errors).toEqual([]);
});
