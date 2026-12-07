import {chromium,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const p=await b.newPage({viewport:{width:960,height:540}});
 await p.addInitScript(()=>{if(!localStorage.getItem('apex-rush-save-v1'))localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,selected:'veneno',owned:['veneno'],settings:{quality:'low',reducedMotion:true,adaptiveResolution:false,engine:0,effects:0,music:0}}));});
 await p.goto('http://127.0.0.1:5460/drive.html?track=city');
 await p.getByRole('button',{name:'START YOUR ENGINE'}).click({timeout:120000});
 await expect(p.locator('#speed')).toBeVisible({timeout:150000});
 const data=await p.evaluate(()=>window.__apex.coverFrame(360,-3.3));
 await writeFile('artifacts/release40-harbor-cover.png',Buffer.from(data.split(',')[1],'base64'));
 await p.goto('http://127.0.0.1:5460/drive.html?track=coast');
 await p.getByRole('button',{name:'START YOUR ENGINE'}).click({timeout:120000});
 await expect(p.locator('#speed')).toBeVisible({timeout:150000});
 await p.evaluate(()=>{window.__apex.useManualClock();window.__apex.viewAt(650);document.querySelector('#ui').style.visibility='hidden';});
 await p.screenshot({path:'artifacts/release40-coast-cover.png'});
}finally{await b.close();}
