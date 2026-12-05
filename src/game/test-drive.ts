import {Track,type AuthoredLayout} from './track';

const layout:AuthoredLayout={
  points:[[0,3,-104],[0,3,45],[-22,5,124],[-91,8,147],[-160,7,102],[-168,5,10],[-139,3,-78],[-76,3,-151],[-21,3,-151]],
  tension:.5,setPieces:[],
  ramps:[{fraction:.62,length:14,rise:1.3,left:2.5,right:7.4}],
  boostPads:[{fraction:.34,length:13,left:-7.8,right:-2.8,charge:20}],
};

export const testDriveCourse='pit-loop';
export function createTestDrive(){return new Track('desert',false,'day',layout,true);}
