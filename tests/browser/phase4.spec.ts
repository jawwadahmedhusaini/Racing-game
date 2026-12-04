import {expect,test} from '@playwright/test';

test('runs Glacier Pass reverse, loads its ghost, and preserves the race choice',async({page})=>{
  test.setTimeout(270_000);
  await page.setViewportSize({width:844,height:390});
  await page.addInitScript(()=>{
    if(!localStorage.getItem('apex-rush-save-v1'))localStorage.setItem('apex-rush-save-v1',JSON.stringify({
      version:1,selected:'orion-r',owned:['orion-r'],settings:{quality:'low',adaptiveResolution:false,reducedMotion:true,engine:0,music:0,effects:0},
    }));
  });
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',entry=>{if(entry.type()==='error')errors.push(entry.text());});
  await page.goto('/drive.html?track=alpine');
  await expect(page.locator('.track-card')).toHaveCount(6);
  await page.getByLabel('Direction').selectOption('reverse');
  await page.getByLabel('Conditions').selectOption('night');
  await page.getByRole('button',{name:'TIME ATTACK',exact:true}).click();
  await expect(page.getByLabel('Direction')).toHaveValue('reverse');
  await expect(page.getByLabel('Conditions')).toHaveValue('night');
  await page.getByLabel('Conditions').selectOption('default');
  await page.getByRole('button',{name:'START YOUR ENGINE'}).click();
  await expect(page.getByRole('region',{name:'Preparing race'})).toContainText('Reverse');
  await page.waitForFunction(()=>!(window as any).__apex.state().preparing&&(window as any).__apex.state().screen==='racing',null,{timeout:120_000});
  await page.evaluate(()=>(window as any).__apex.useManualClock());
  expect(await page.evaluate(()=>(window as any).__apex.state().course)).toBe('alpine-reverse');
  await expect(page.locator('#minimap .map-shortcut')).toBeAttached();
  await expect(page.locator('#ghost-gap')).toContainText('DEVELOPER GHOST',{timeout:45_000});
  await page.evaluate(()=>(window as any).__apex.advance(145,{},'race'));
  await expect(page.getByText('BEST LAP',{exact:true})).toBeVisible();
  const save=await page.evaluate(()=>JSON.parse(localStorage.getItem('apex-rush-save-v1')!));
  expect(save.bestTimes['alpine-reverse-v11-time']).toBeGreaterThan(30);
  expect(save.ghosts['alpine-reverse'].frames.length).toBeGreaterThan(300);
  await page.goto('/drive.html?view=continue');
  await expect(page.locator('.track-card.alpine.active')).toBeVisible();
  await expect(page.getByLabel('Direction')).toHaveValue('reverse');
  await expect(page.getByLabel('Conditions')).toHaveValue('default');
  expect(errors).toEqual([]);
});

test('route editor previews validated JSON in the development build',async({page})=>{
  test.setTimeout(100_000);
  await page.goto('/drive.html?track-editor=1');
  const editor=page.getByRole('dialog',{name:'Circuit editor'});
  await expect(editor).toBeVisible({timeout:45_000});
  await expect(editor.getByRole('img',{name:'Circuit preview'}).locator('circle')).toHaveCount(9);
  await editor.getByLabel('Direction').selectOption('reverse');
  await editor.getByRole('textbox',{name:'Circuit layout JSON'}).fill('{"points":[]}');
  await editor.getByRole('button',{name:'Update preview'}).click();
  await expect(editor.getByRole('status')).toContainText('control points');
  await expect(editor.getByRole('button',{name:'Download JSON'})).toBeDisabled();
  await editor.getByLabel('Template').selectOption('desert');
  await expect(editor.getByRole('status')).toContainText('3.51 km');
  await expect(editor.getByRole('button',{name:'Download JSON'})).toBeEnabled();
});
