import {expect,it} from 'vitest';
import {calibratedTilt,gamepadSteering,readBindings} from '../src/game/drive-controls';
import {parseSave} from '../src/game/storage';

it('gives a centered stick a dead zone and retains full steering in either direction',()=>{
  expect(gamepadSteering(.1)).toBe(0);
  expect(gamepadSteering(-.1)).toBe(0);
  expect(gamepadSteering(.55)).toBeGreaterThan(.1);
  expect(gamepadSteering(.55)).toBeLessThan(.55);
  expect(gamepadSteering(-1)).toBe(-1);
  expect(gamepadSteering(1)).toBe(1);
});
it('reconciles key overrides with the default bindings and excludes browser shortcuts',()=>{
  expect(readBindings({throttle:'KeyI',brake:'KeyI',left:'ArrowDown',nitro:'F5',drift:'Escape'})).toEqual({throttle:'KeyI'});
  expect(parseSave(JSON.stringify({version:1,settings:{bindings:{camera:'KeyP'},steeringSensitivity:7,steeringAssist:'unknown',haptics:false}})).settings)
    .toMatchObject({bindings:{camera:'KeyP'},steeringSensitivity:1.4,steeringAssist:'balanced',haptics:false});
});
it('uses the screen axis and calibration offset for tilt',()=>{
  expect(calibratedTilt({beta:0,gamma:14},0,.1)).toBeGreaterThan(0);
  expect(calibratedTilt({beta:14,gamma:0},90,.1)).toBeGreaterThan(0);
  expect(calibratedTilt({beta:14,gamma:0},270,-.1)).toBeLessThan(0);
  expect(calibratedTilt({beta:5,gamma:0},90,Math.sin(5*Math.PI/180))).toBe(0);
});
