import {expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {garageStats,readUpgradeStages,upgradePrice} from '../src/game/garage-tuning';

it('covers fourteen open cars and two career editions in five classes',()=>{
  expect(CARS).toHaveLength(16);
  expect(CARS.filter(car=>car.careerUnlock)).toHaveLength(2);
  expect(new Set(CARS.map(car=>car.class))).toEqual(new Set(['D','C','B','A','S']));
  const extra=CARS.slice(8);
  expect(new Set(extra.map(car=>car.asset)).size).toBe(6);
  expect(extra.every(car=>car.dynamics)).toBe(true);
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
