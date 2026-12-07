import {chromium,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const base=process.env.GAME_URL??'http://127.0.0.1:5450/';
const folder=process.env.AUDIT_OUTPUT??'artifacts/audit40-before';
await mkdir(folder,{recursive:true});
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={base,errors:[],steps:[]};
try{
const p=await b.newPage({viewport:{width:640,height:400}});
p.on('pageerror',e=>report.errors.push(e.message));
await p.addInitScript(()=>{if(!localStorage.getItem('apex-rush-save-v1'))localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,selected:'cavallo-575',owned:['cavallo-575'],settings:{quality:'low',adaptiveResolution:false,reducedMotion:true,engine:0,music:0,effects:0}}));});
await p.goto(base);await p.locator('.cover-art img').evaluate(img=>img.decode());await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:folder+'/01-title.png'});
await p.getByRole('link',{name:'Garage',exact:true}).click();
await expect(p.locator('.loading')).toHaveCount(0,{timeout:120000});
await p.screenshot({path:folder+'/02-garage.png'});
for(const track of (process.env.ALL_TRACKS?['city','coast','alpine','canyon','forest','desert']:['city','coast'])){
await p.goto(new URL('drive.html?track='+track,base).href);
await p.getByRole('button',{name:'START YOUR ENGINE',exact:true}).click({timeout:120000});
await expect(p.locator('#speed')).toBeVisible({timeout:150000});
await p.keyboard.press('Escape');
await expect(p.getByRole('button',{name:'RESUME RACE'})).toBeVisible();
await p.locator('#modal').evaluate(e=>e.style.visibility='hidden');
await p.screenshot({path:folder+'/'+track+'-grid.png'});
const controls=await p.locator('[data-hold]').count();report.steps.push({track,controls,grid:true});
}
await writeFile(folder+'/results.json',JSON.stringify(report,null,2));expect(report.errors).toEqual([]);
}finally{await b.close();}
