import {describe, expect, it} from 'vitest';
import {readPreferences} from '../src/platform/access-preferences';
import {RaceCaptions} from '../src/platform/access-captions';
import {gamepadCommand} from '../src/platform/access-menu';
import {catalogs, translate} from '../src/platform/i18n';

describe('accessibility settings', () => {
  it('validates saved choices and ignores malformed values', () => {
    expect(readPreferences({language:'es', textScale:'130', captions:true, reducedFlashing:'true'})).toEqual({
      language:'es', textScale:'130', captions:true, reducedFlashing:false, colorblind:false,
    });
    expect(readPreferences(null)).toEqual(readPreferences({language:'uk', textScale:300}));
  });

  it('translates dynamic race labels and preserves formatting and unknown proper names', () => {
    for (const locale of ['es','pt'] as const) {
      expect(Object.keys(catalogs[locale]).sort()).toEqual(Object.keys(catalogs.en).sort());
      for (const [key, text] of Object.entries(catalogs[locale])) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(text.match(/\{\w+\}/g)?.sort()).toEqual(key.match(/\{\w+\}/g)?.sort());
      }
    }
    expect(translate(' LAP 1 / 2 ', 'es')).toBe(' VUELTA 1 / 2 ');
    expect(translate('One lap · Forward · Set your best time', 'pt')).toBe('Uma volta · Normal · Faça seu melhor tempo');
    expect(translate('Neon Harbor', 'pt')).toBe('Neon Harbor');
  });

  it('shows edge-triggered event captions and expires each caption', () => {
    const captions = new RaceCaptions();
    const state = {countdown:3, boost:0, lap:1, impact:0};
    expect(captions.update(false,state,0)).toBe('');
    expect(captions.update(true,{...state,countdown:2},500)).toBe('Countdown tone 2');
    state.countdown=0;
    expect(captions.update(true,state,1000)).toBe('Start signal');
    expect(captions.update(true,{...state,boost:1},1500)).toBe('Boost engaged');
    expect(captions.update(true,{...state,impact:1},1800)).toBe('Impact');
    expect(captions.update(true,{...state,impact:1},4500)).toBe('');
    expect(captions.update(true,{...state,lap:2},5000)).toBe('Lap 2');
  });

  it('reads a standard D-pad and ignores a resting stick', () => {
    const pad = {buttons: Array.from({length:17},()=>({pressed:false,touched:false,value:0})), axes:[.11,-.2]};
    expect(gamepadCommand(pad)).toBeUndefined();
    pad.axes[0]=-.8;
    expect(gamepadCommand(pad)).toBe('left');
    pad.buttons[13].pressed=true;
    expect(gamepadCommand(pad)).toBe('next');
    pad.buttons[0].pressed=true;
    expect(gamepadCommand(pad)).toBe('activate');
  });
});
