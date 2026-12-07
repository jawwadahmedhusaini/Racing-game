import {expect,it} from 'vitest';
import {inspectVersionedSave,type Migration} from '../src/game/save-migrations';
import {parseSave} from '../src/game/storage';

const original = '{"version":1,"credits":1200,"owned":["vanta"],"selected":"vanta","upgrades":{"vanta":2},"bestTimes":{"coast-quick":145,"coast-v7-time":81,"city-v8-sprint":70}}';
const steps = {
  1:old=>({...old,version:2,mastery:{}}),
  2:old=>({...old,version:3,revision:0}),
} satisfies Record<number,Migration>;

it('walks migrations in sequence and retains version-one progress and source text',()=>{
  const result=inspectVersionedSave(original,3,steps);
  expect(result).toMatchObject({status:'ready',sourceVersion:1,raw:original,data:{
    version:3,credits:1200,owned:['vanta'],selected:'vanta',upgrades:{vanta:2},
    bestTimes:{'coast-quick':145,'coast-v7-time':81,'city-v8-sprint':70},mastery:{},revision:0,
  }});
  expect(parseSave(original,true)).toMatchObject({version:2,credits:6600,selected:'orion-r',owned:['vanta','orion-r']});
});

it('returns the untouched source on missing, failing, or wrong-version migrations',()=>{
  const broken:Record<number,Migration>[]=[{}, {1:()=>{throw new Error('unreadable');}}, {1:old=>({...old,version:3})}];
  for(const migration of broken){
    expect(inspectVersionedSave(original,2,migration)).toMatchObject({status:'unsupported',raw:original});
  }
});

it('distinguishes missing, invalid, and future-version saves for recovery tools',()=>{
  expect(inspectVersionedSave(null,1)).toEqual({status:'missing',raw:null});
  for(const raw of ['{', 'null', '[]', '{"version":"1"}', '{"version":-1}']){
    expect(inspectVersionedSave(raw,1)).toEqual({status:'corrupt',raw});
  }
  const raw='{"version":99,"credits":4200}';
  expect(inspectVersionedSave(raw,1)).toEqual({status:'future',raw,sourceVersion:99});
  expect(parseSave(raw,true)).toMatchObject({version:2,selected:'orion-r'});
});
