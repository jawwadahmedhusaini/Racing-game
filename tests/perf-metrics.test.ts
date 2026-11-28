import {expect,it} from 'vitest';
import {summarize,transferStats} from '../scripts/perf/metrics';

it('uses nearest-rank frame percentiles and drops malformed samples',()=>{
  const times=[22,18,16,55,20,17,NaN,-1];
  expect(summarize(times)).toEqual({count:6,mean:24.667,p50:18,p95:55,p99:55,max:55});
  expect(summarize([])).toBeNull();
  expect(times.slice(0,3)).toEqual([22,18,16]);
});

it('separates cached body bytes from observed transfer and accounts for navigation',()=>{
  const rows=[
    {name:'http://localhost/index.html',transferSize:800,encodedBodySize:500,decodedBodySize:1500},
    {name:'http://localhost/assets/model.glb',transferSize:0,encodedBodySize:2048,decodedBodySize:4096},
    {name:'http://localhost/assets/score.ogg',transferSize:1500,encodedBodySize:1200,decodedBodySize:1200},
  ];
  expect(transferStats(rows)).toMatchObject({count:3,transferBytes:2300,encodedBodyBytes:3748,decodedBodyBytes:6796,cachedEntries:1});
});

it('enforces the measured Harbor draw-call ceilings by tier',async()=>{
  const {drawCallBudget}=await import('../scripts/perf/budgets');
  expect(drawCallBudget('low',450)).toEqual({max:450,passed:true});
  expect(drawCallBudget('medium',551)).toEqual({max:550,passed:false});
  expect(drawCallBudget('high',708)).toEqual({max:750,passed:true});
  expect(drawCallBudget('ultra',900)).toBeNull();
});
