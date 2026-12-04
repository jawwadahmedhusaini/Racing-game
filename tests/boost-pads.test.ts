import {expect,it} from 'vitest';
import {boostPadCrossings,trackFeatureOffset} from '../src/game/track-features';

const pad={fraction:.5,length:2,left:-3,right:-1,charge:16};
const track={length:100,boostPads:[pad]};
const pose=(distance:number,lateral=-2)=>({distance,lateral});

it('captures a forward entry skipped over within one step',()=>{
  expect(boostPadCrossings(track,pose(49),pose(53))).toEqual([{pad,index:0,lap:0}]);
});

it('uses the interpolated lateral position at the pad entrance',()=>{
  expect(boostPadCrossings(track,pose(49,-4),pose(51,0))).toHaveLength(1);
  expect(boostPadCrossings(track,pose(49,2),pose(51,-2))).toEqual([]);
});

it('ignores reverse travel and subsequent movement within the pad',()=>{
  expect(boostPadCrossings(track,pose(51),pose(49))).toEqual([]);
  expect(boostPadCrossings(track,pose(50),pose(51))).toEqual([]);
  expect(boostPadCrossings(track,pose(50),pose(50))).toEqual([]);
});

it('identifies an exact entry at the finish seam as part of the next lap',()=>{
  const seam={...pad,fraction:0};
  expect(boostPadCrossings({length:100,boostPads:[pad,seam]},pose(99),pose(100))).toEqual([{pad:seam,index:1,lap:1}]);
  expect(trackFeatureOffset(track,seam,99)).toBe(-1);
  expect(trackFeatureOffset(track,seam,101)).toBe(1);
});
