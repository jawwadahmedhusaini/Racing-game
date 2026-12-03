import {MathUtils} from 'three';
import type {Quality} from './content';

export const postTiers:Record<Quality,{compose:boolean;ao:number;bloom:boolean}>={
  low:{compose:false,ao:0,bloom:false},
  medium:{compose:true,ao:0,bloom:false},
  high:{compose:true,ao:.42,bloom:true},
  ultra:{compose:true,ao:.64,bloom:true},
};

export type SpeedLook={motion:number;boost:number;slip:number};

export function speedLook(speed:number,nitro:number,slip:number,reducedMotion:boolean,active:boolean):SpeedLook {
  if(reducedMotion||!active||speed<=0)return {motion:0,boost:0,slip:0};
  const boost=nitro===2?1:nitro===3?.7:nitro===1?.48:0;
  return {motion:MathUtils.clamp(MathUtils.smoothstep(speed,26,96)+boost*.28,0,1),boost,slip:MathUtils.clamp(slip,-1,1)};
}
