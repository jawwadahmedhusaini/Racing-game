import {chromium,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
const url=process.env.GAME_URL ?? 'http://127.0.0.1:5431/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const results=[];
try{
 for(const [id,name] of [['veneno','LAMBORGHINI VENENO'],['cavallo-575','FERRARI 575 GTC']]){
  const page=await browser.newPage({viewport:{width:640,height:400}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(id=>localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,selected:id,owned:[id],settings:{quality:'low',reducedMotion:true}})),id);
  await page.goto(new URL('drive.html',url).href);
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible({timeout:90000});
  await expect(page.locator('.loading')).toHaveCount(0,{timeout:90000});
  await page.screenshot({path:'artifacts/release40-'+id+'-garage.png'});
  await page.getByRole('button',{name:'Test drive',exact:true}).click();
  await expect(page.locator('#speed')).toBeVisible({timeout:150000});
  await page.keyboard.down('w');
  await expect.poll(async()=>Number(await page.locator('#speed').textContent()),{timeout:120000}).toBeGreaterThan(20);
  await page.keyboard.up('w');await page.screenshot({path:'artifacts/release40-'+id+'-race.png'});
  expect(errors).toEqual([]);results.push({id,name,garage:true,pitLoopAcceleration:true,errors});
  await page.close();
 }
 await writeFile('artifacts/release40-personal-cars.json',JSON.stringify(results,null,2));
}finally{await browser.close();}
