import {expect, test, type Page} from '@playwright/test';

// Wait for each press and release to be read by the actual polling loop.
type TestPad = Window & { accessPad: number; padRead?: () => void };
async function pressPad(page:Page, index:number) {
  await page.evaluate(async index => {
    const pad = window as unknown as TestPad;
    for (const state of [index, -1]) {
      pad.accessPad = state;
      await new Promise<void>(resolve => { pad.padRead = resolve; });
    }
  },index);
}

test.use({viewport:{width:640,height:400}});
test('controller and keyboard operate menus and persist translated accessibility settings', async({page}) => {
  await page.addInitScript(() => {
    const controls = window as unknown as TestPad;
    controls.accessPad=-1;
    Object.defineProperty(navigator,'getGamepads',{value:()=>{
      const pressed = controls.accessPad;
      const acknowledge = controls.padRead;
      controls.padRead = undefined;
      acknowledge?.();
      return [{mapping:'standard', connected:true, axes:[0,0],
        buttons:Array.from({length:17},(_,index)=>({pressed:pressed===index,value:Number(pressed===index)}))}];
    }});
    if(!localStorage.getItem('apex-rush-save-v1'))localStorage.setItem('apex-rush-save-v1',JSON.stringify({
      version:1, settings:{quality:'low',engine:0,music:0,effects:0}}));
  });
  await page.goto('/');
  await expect(page.getByRole('button',{name:'How to play'})).toBeVisible();
  await page.locator(".wordmark").focus();
  for(let i=0;i<3;i++)await pressPad(page,13);
  await expect(page.locator('#help')).toBeFocused();
  await pressPad(page,0);
  await expect(page.getByRole('dialog')).toBeVisible();
  await pressPad(page,1);
  await expect(page.locator('#help')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.title-settings')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modal')).toBeVisible({timeout:90000});
  await expect(page.locator('.loading')).toHaveCount(0,{timeout:90000});
  await expect(page.locator('#modal button').first()).toBeFocused();
  await pressPad(page,13);
  await expect(page.locator('#language')).toBeFocused();
  await pressPad(page,15);
  await expect(page.locator('html')).toHaveAttribute('lang','es');
  await expect(page.getByRole('heading',{name:'Ajustes.'})).toBeVisible();
  await pressPad(page,13);
  await expect(page.locator('#textScale')).toBeFocused();
  await pressPad(page,15);
  await expect(page.locator('html')).toHaveAttribute('data-text-scale','115');
  await pressPad(page,15);
  await expect(page.locator('html')).toHaveAttribute('data-text-scale','130');
  await pressPad(page,13);await pressPad(page,0);
  await expect(page.locator('#reducedFlashing')).toBeChecked();
  await pressPad(page,13);await pressPad(page,0);
  await expect(page.locator('#colorblind')).toBeChecked();
  await pressPad(page,13);await pressPad(page,0);
  await expect(page.locator('#captions')).toBeChecked();
  await pressPad(page,1);
  await expect(page.locator('#modal')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Vehículos',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.locator('#captions')).toBeChecked({timeout:90000});
  await page.locator('#language').selectOption('pt');
  await expect(page.getByRole('heading',{name:'Configurações.'})).toBeVisible();
  await page.getByRole('button',{name:'Fechar configurações'}).click();
  await page.getByRole('button',{name:'Corrida',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Escolha um circuito'})).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Como jogar'})).toBeVisible();
});
