import {chromium,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';

const baseline=process.env.BASELINE_URL??'http://127.0.0.1:5340/';
const candidate=process.env.CANDIDATE_URL??'http://127.0.0.1:5341/';
const output=process.env.CAPTURE_DIRECTORY??'artifacts/phase1-captures';
const side=process.env.CAPTURE_SIDE;
if(side&&side!=='baseline'&&side!=='phase1')throw new Error('CAPTURE_SIDE must be baseline or phase1.');
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
await mkdir(output,{recursive:true});
try {
  for(const [name,url] of [['baseline',baseline],['phase1',candidate]]){
    if(side&&name!==side)continue;
    const page=await browser.newPage({viewport:{width:1100,height:650},deviceScaleFactor:1});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.addInitScript(()=>localStorage.setItem('apex-rush-save-v1',JSON.stringify({
      version:1,selected:'orion-r',owned:['orion-r'],
      settings:{quality:'high',adaptiveResolution:false,music:0,engine:0,effects:0},
    })));
    await page.goto(new URL('drive.html',url).href);
    await expect(page.locator('.loading')).toHaveCount(0,{timeout:90_000});
    await page.getByRole('button',{name:'Race Neon Harbor sprint'}).click();
    await expect(page.locator('#countdown')).toBeVisible({timeout:120_000});

    if(name==='phase1'&&process.env.CAPTURE_VIEWS!=='0'){
      await page.screenshot({path:`${output}/phase1-grid.png`});
      await page.evaluate(()=>{
        window.__apex.useManualClock();
        window.__apex.advance(10,{throttle:1},true);
        window.__apex.advance(1.5,{throttle:1,nitro:true},true);
      });
      for(const mode of ['chase','close','far','bonnet','cockpit']){
        await page.screenshot({path:`${output}/phase1-${mode}.png`});
        await page.keyboard.press('c');
      }
      await expect(page.getByRole('button',{name:'Change camera'})).toHaveAttribute('title','Camera: Chase');
    }
    for(const [location,distance] of [['dock',420],['freight',790],['underpass',1192],['waterfront',2610]]){
      const image=await page.evaluate(at=>window.__apex.coverFrame(at,-2.3),distance);
      await writeFile(`${output}/${name}-${location}.png`,Buffer.from(image.split(',')[1],'base64'));
    }
    expect(errors).toEqual([]);
    await page.close();
    console.log(`Captured ${name} with no browser errors.`);
  }
} finally {
  await browser.close();
}
