import {expect,it} from 'vitest';
import {crossedRampLip,rampContact,rampGeometry,rampHeight,rampSurface,rampSupport,surfaceTilt} from '../src/game/ramp';
import {Track} from '../src/game/track';

const track=new Track('coast');
const steep={fraction:.8,length:8.5,rise:2.55,left:-7,right:-3};
const seam={fraction:(track.length-3)/track.length,length:8,rise:1.6,left:2,right:6};
const authored=Object.assign(new Track('coast'),{ramps:[steep,seam]});
const shape={length:2,width:1};

it('finds support and tilt on the authored slope beneath the car footprint',()=>{
  const pose={distance:track.length*.8+4,lateral:-2.5,heading:0};
  expect(rampSurface(authored,pose,shape)).toMatchObject({ramp:steep,index:0});
  expect(rampSupport(authored,pose,shape)).toBeCloseTo(1.25,10);
  expect(surfaceTilt(0,0,steep).pitch).toBeCloseTo(-Math.atan(.3),10);
  expect(rampHeight(authored,pose.distance,pose.lateral)).toBe(0);
});

it('supports the authored ramp across the finish seam and keeps its back solid',()=>{
  const pose={distance:track.length+2,lateral:4,heading:0};
  expect(rampSurface(authored,pose,shape)).toMatchObject({ramp:seam,index:1});
  expect(rampHeight(authored,pose.distance,pose.lateral)).toBeCloseTo(1.05,10);
  expect(rampContact(authored,{...pose,distance:track.length+6},shape,0)?.z).toBeCloseTo(1.0001,10);
});

it('identifies a forward lip crossing across the seam with the ramp entry lap',()=>{
  expect(crossedRampLip(authored,track.length+4,track.length+6,seam)).toEqual({distance:track.length+5,lap:0});
  expect(crossedRampLip(authored,track.length+6,track.length+4,seam)).toBeNull();
  expect(crossedRampLip(authored,track.length+4,track.length+6,steep)).toBeNull();
});

it('builds vertices at the full fractional length of an authored ramp',()=>{
  const geometry=rampGeometry(authored,steep),positions=geometry.getAttribute('position');
  const end=authored.sample(track.length*.8+8.5);
  const left=end.position.clone().addScaledVector(end.right,-7);
  expect(positions.getX(positions.count-4)).toBeCloseTo(left.x,4);
  expect(positions.getY(positions.count-4)).toBeCloseTo(left.y+2.6,4);
  expect(positions.getZ(positions.count-4)).toBeCloseTo(left.z,4);
  geometry.dispose();
});
