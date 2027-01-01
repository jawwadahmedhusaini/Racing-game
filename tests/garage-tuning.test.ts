import {expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {garageStats,readUpgradeStages,upgradePrice} from '../src/game/garage-tuning';

it('offers eight open S-class cars and the remaining career edition',()=>{
  expect(CARS.map(car=>car.id)).toEqual(['veneno','porsche-992-gt3','ferrari-296-gt3','terzo-millennio','ford-mustang-gt3','ferrari-laferrari','lamborghini-revuelto','cavallo-575','lf-gt','spectre','stratos','lf-works']);
  expect(CARS.every(car=>car.class==='S')).toBe(true);
  expect(CARS.filter(car=>car.careerUnlock).map(car=>car.asset)).toEqual(['lf-gt']);
  expect(CARS.slice(0,5).every(car=>car.price===0)).toBe(true);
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
