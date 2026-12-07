import {chromium,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const p=await b.newPage({viewport:{width:640,height:400}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{if(!localStorage.getItem('apex-rush-save-v1'))localStorage.setItem('apex-rush-save-v1',JSON.stringify({version:1,selected:'veneno',owned:['veneno'],settings:{quality:'low',reducedMotion:true,adaptiveResolution:false,engine:0,effects:0,music:0}}));});
 await p.goto('http://127.0.0.1:5460/drive.html?track=forest');
 await p.getByRole('button',{name:'START YOUR ENGINE',exact:true}).click({timeout:120000});
 await expect(p.locator('#speed')).toBeVisible({timeout:150000});
 await p.evaluate(()=>{window.__apex.useManualClock();window.__apex.advance(4);});
 const state=await p.evaluate(()=>window.__apex.state());
 expect(state.grid).not.toContain('orion-r');expect(state.grid).not.toContain('orion-cup');
 expect(state.drawCalls).toBeLessThanOrEqual(450);
 await p.screenshot({path:'artifacts/release40-forest.png'});
 expect(errors).toEqual([]);
 await writeFile('artifacts/release40-forest-browser.json',JSON.stringify({grid:state.grid,drawCalls:state.drawCalls,triangles:state.triangles,textureCount:state.textures,errors},null,2));
}finally{await b.close();}
