import {expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {garageStats,readUpgradeStages,upgradePrice} from '../src/game/garage-tuning';

it('offers four curated cars, two career trims and the two free offline imports',()=>{
  expect(CARS.map(car=>car.id)).toEqual(['orion-r','lf-gt','spectre','stratos','orion-cup','lf-works','cavallo-575','veneno']);
  expect(CARS.every(car=>car.class==='S')).toBe(true);
  expect(CARS.filter(car=>car.careerUnlock).map(car=>car.asset)).toEqual(['orion-r','lf-gt']);
  expect(CARS.slice(-2).every(car=>car.price===0)).toBe(true);
});

it('previews only the purchased stat and preserves legacy acceleration',()=>{
  const car=CARS[0],base=garageStats(car,2);
  const next=garageStats(car,2,{speed:1,acceleration:0,handling:0,nitro:0});
  expect(next.topSpeed).toBeGreaterThan(base.topSpeed);
  expect(next.pr).toBeGreaterThan(base.pr);
  for(const stat of ['acceleration','handling','nitro'] as const)expect(next[stat]).toBe(base[stat]);
  expect(garageStats(car).topSpeed*1.048).toBeCloseTo(base.topSpeed,8);
});

it('normalizes purchased stat levels and prices only available stages',()=>{
  expect(readUpgradeStages({speed:3,acceleration:8,handling:2.5,nitro:0})).toEqual({speed:3,acceleration:0,handling:0,nitro:0});
  expect(readUpgradeStages({speed:0})).toBeUndefined();
  expect(upgradePrice('speed',4)).toBeGreaterThan(upgradePrice('speed',0));
  expect(upgradePrice('handling',5)).toBe(0);
});
