import {describe,expect,it} from 'vitest';
import {Track} from '../src/game/track';
import {TRACKS} from '../src/game/content';

it('offers six physical circuits',()=>expect(TRACKS).toHaveLength(6));

describe.each(['coast','city'] as const)('%s direction',id=>{
  it('starts at the same line and visits the same road in reverse',()=>{
    const forward=new Track(id),reverse=new Track(id,true);
    expect(reverse.length).toBe(forward.length);
    for(const distance of [0,19.3,260.1,640.4,reverse.length-.25,reverse.length+210.1]){
      const opposite=forward.sample(-distance),actual=reverse.sample(distance);
      expect(actual.position.distanceTo(opposite.position)).toBeLessThan(1e-8);
      expect(actual.tangent.dot(opposite.tangent)).toBeCloseTo(-1,10);
      expect(actual.right.dot(opposite.right)).toBeCloseTo(-1,10);
      expect(actual.curvature).toBeCloseTo(-opposite.curvature,9);
    }
  });
});

it('offers two drivable lanes separated by a divider on an authored shortcut',()=>{
  const track=new Track('alpine');
  const shortcut=track.shortcut!;
  const middle=track.length*(shortcut.start+shortcut.end)/2;
  const main=track.laneBounds(middle, false),cut=track.laneBounds(middle,true);
  expect(main.right-main.left).toBeCloseTo(track.width);
  expect(cut.right-cut.left).toBeGreaterThan(5);
  expect(shortcut.side===1?cut.left-main.right:main.left-cut.right).toBeGreaterThan(0);
  expect(track.roadBounds(0)).toEqual({left:-9,right:9});
});

it('uses the same physical fork in both directions',()=>{
  const f=new Track('canyon'),r=new Track('canyon',true);
  const progress=(f.shortcut!.start*.44+f.shortcut!.end*.56)*f.length;
  const lane=f.shortcutLane(progress);
  const a=f.sample(progress),b=r.sample(f.length-progress);
  expect(r.shortcutLane(f.length-progress)).toBeCloseTo(-lane,8);
  expect(a.position.addScaledVector(a.right,lane).distanceTo(
    b.position.addScaledVector(b.right,r.shortcutLane(f.length-progress)))).toBeLessThan(1e-7);
});

it('adds grip changes as a selected rainstorm builds',()=>{
  const dry=new Track('desert'),rain=new Track('desert',true,'rain'),blackpine=new Track('forest');
  expect(dry.surfaceGrip(20)).toBe(1);
  expect(rain.surfaceGrip(0)).toBeLessThan(1);
  expect(rain.surfaceGrip(8)).toBeLessThan(rain.surfaceGrip(0));
  expect(rain.surfaceGrip(14)).toBeCloseTo(.93,12);
  expect(blackpine.surfaceGrip(0)).toBeCloseTo(.93,12);
});
