import {expect,it} from 'vitest';
import {postTiers,speedLook} from '../src/game/speed-look';

it('keeps low direct and reserves contact AO and bloom for the top tiers',()=>{
  expect(postTiers.low).toEqual({compose:false,ao:0,bloom:false});
  expect(postTiers.medium).toEqual({compose:true,ao:0,bloom:false});
  expect(postTiers.high.ao).toBeLessThan(postTiers.ultra.ao);
  expect(postTiers.high.bloom).toBe(true);
});

it('keeps peripheral blur off near the start and while the player is reversing or paused',()=>{
  expect(speedLook(10,0,0,false,true).motion).toBe(0);
  expect(speedLook(-20,2,0,false,true).motion).toBe(0);
  expect(speedLook(100,2,1,false,false).motion).toBe(0);
});

it('caps the shockwave and completely suppresses transient shader effects with reduced motion',()=>{
  expect(speedLook(100,2,2,false,true)).toEqual({motion:1,boost:1,slip:1});
  expect(speedLook(70,1,-2,false,true).slip).toBe(-1);
  expect(speedLook(100,2,1,true,true)).toEqual({motion:0,boost:0,slip:0});
});
