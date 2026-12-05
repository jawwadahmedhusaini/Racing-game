import {readFile} from 'node:fs/promises';
import {expect,test,type Page} from '@playwright/test';
import {careerEvents} from '../../src/game/career';
import {openVehicles} from './garage-controls';

test.use({viewport:{width:1040,height:650},actionTimeout:30000});
const key='apex-rush-save-v1';
const save=(page:Page)=>page.evaluate(storageKey=>JSON.parse(localStorage.getItem(storageKey)!),key);

async function boot(page:Page,extra:Record<string,unknown>={}){
  await page.addInitScript(({key,extra})=>{
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({
      version:1,credits:2500,selected:'orion-r',owned:['orion-r'],bestTimes:{'coast-v8-career':195},
      settings:{quality:'low',difficulty:'rookie',reducedMotion:true,adaptiveResolution:false,engine:0,effects:0,music:0},...extra,
    }));
  },{key,extra});
  await page.goto('/drive.html?view=career');
  await expect(page.locator('.loading')).toHaveCount(0,{timeout:90000});
  await expect(page.getByRole('heading',{name:'Career',exact:true})).toBeVisible();
  await page.evaluate(()=>(window as any).__apex.useManualClock());
}

async function finishRound(page:Page,seconds:number){
  await expect(page.locator('#countdown')).toBeVisible({timeout:120000});
  await page.evaluate(time=>(window as any).__apex.advance(time,{throttle:1,nitro:true},'race'),seconds);
  await expect(page.getByRole('heading',{name:'ROUND TARGETS'})).toBeVisible();
}

test('clears the first round, saves new career and lap records, and exports progress',async({page})=>{
  test.setTimeout(240000);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await boot(page);
  await expect(page.locator('.champ-seasons button')).toHaveCount(5);
  await expect(page.locator('.champ-event')).toHaveCount(8);
  await expect(page.getByRole('button',{name:'Midnight Club locked'})).toBeDisabled();
  await page.getByRole('button',{name:/After hours/}).click();
  await expect(page.getByText(/Requires all rounds and 13 stars/)).toBeVisible();
  await page.getByRole('button',{name:/Street licence/}).click();
  await page.screenshot({path:'artifacts/phase6-career.png',animations:'disabled'});
  await page.getByRole('button',{name:'Start First Light'}).click();
  await finishRound(page,140);
  const completed=await save(page);
  expect(completed.version).toBe(2);
  expect(completed.progression.eventStars['first-light']).toBeGreaterThan(0);
  expect(completed.bestTimes['coast-v8-career']).toBe(195);
  expect(completed.progression.eventBestTimes['first-light']).toBeLessThan(195);
  expect(completed.progression.experience).toBeGreaterThan(0);
  expect(completed.credits).toBeGreaterThan(4000);
  await page.getByRole('button',{name:'CAREER',exact:true}).click();
  await expect(page.getByRole('button',{name:'Start Midnight Club'})).toBeEnabled();
  await page.getByRole('button',{name:'Challenges',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Daily',exact:true})).toBeVisible();
  await expect(page.getByRole('progressbar',{name:'Complete two races'})).toHaveAttribute('value','1');
  await page.getByRole('button',{name:'Records',exact:true}).click();
  await expect(page.getByRole('table')).toContainText('ORION R');
  await page.getByLabel('Class',{exact:true}).selectOption('D');
  await expect(page.getByText('No recorded laps for these filters.')).toBeVisible();
  await page.getByRole('button',{name:'Driver',exact:true}).click();
  await expect(page.getByText('First Flag')).toBeVisible();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export progress',exact:true}).click();
  const download=await pending;
  expect(JSON.parse(await readFile((await download.path())!,'utf8')).progression.eventStars).toEqual(completed.progression.eventStars);
  await page.reload();
  await expect(page.getByRole('button',{name:'Start Midnight Club'})).toBeEnabled();
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('.champ-layout')).toBeVisible();
  expect(await page.locator('.champ-layout').evaluate(layout=>layout.scrollWidth<=layout.clientWidth)).toBe(true);
  await page.screenshot({path:'artifacts/phase6-mobile-career.png',animations:'disabled'});
  expect(errors).toEqual([]);
});

test('runs the named season boss and unlocks the first career edition',async({page})=>{
  test.setTimeout(240000);
  const eventStars=Object.fromEntries(careerEvents.slice(0,15).map(event=>[event.id,2]));
  await boot(page,{version:2,credits:6000,career:4,stars:30,progression:{eventStars,tokens:20}});
  await expect(page.getByRole('button',{name:'Start Overboost'})).toBeEnabled();
  await page.getByRole('button',{name:'Driver',exact:true}).click();
  await page.getByRole('button',{name:/Studio Gold/}).click();
  const before=await save(page);
  expect(before.progression.tokens).toBe(8);
  expect(before.credits).toBe(6000);
  await page.getByRole('button',{name:'Seasons',exact:true}).click();
  await page.getByRole('button',{name:'Start Overboost'}).click();
  await expect(page.locator('.briefing-rival')).toContainText('K. MORI');
  await expect(page.locator('#countdown')).toBeVisible({timeout:120000});
  await expect(page.locator('#race-subtext')).toContainText('K. MORI');
  await finishRound(page,160);
  await expect(page.getByText('SIROCCO CUP unlocked',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'NEXT ROUND'})).toBeVisible();
  await page.getByRole('button',{name:'BACK TO GARAGE'}).click();
  await openVehicles(page);
  await expect(page.getByText('15 / 16 available')).toBeVisible();
  await page.getByRole('button',{name:'View SIROCCO CUP',exact:true}).click();
  await expect(page.getByRole('heading',{name:'NOVARA SIROCCO CUP'})).toBeVisible({timeout:90000});
  await expect(page.getByRole('button',{name:'Test drive',exact:true})).toBeEnabled();
  expect((await save(page)).selected).toBe('sirocco-cup');
});
