import {describe,expect,it} from 'vitest';
import {CARS} from '../src/game/content';
import {DrivingSchool,lessons,suggestedDifficulty,type Lesson} from '../src/game/driving-school';
import {NO_INPUT,type Controls} from '../src/game/simulation';
import {createTestDrive} from '../src/game/test-drive';

const track=createTestDrive();
function exercise(lesson:Lesson,car=CARS[0]){
  const school=new DrivingSchool({car,track,mode:'time',difficulty:'rookie',upgrade:0});
  while(school.lesson!==lesson)school.next();
  return school;
}
function drive(school:DrivingSchool,seconds:number,input:Partial<Controls>){
  for(let t=0;t<seconds;t+=1/60)school.step(1/60,{...NO_INPUT,...input});
}

describe('Pit Loop driving school',()=>{
  it('requires the real maneuver before advancing each checkpoint',()=>{
    const school=exercise('steer');
    drive(school,9,{nitro:true,brake:1});
    expect(school.phase).toBe('ready');
    drive(school,1.5,{throttle:1});
    drive(school,.55,{throttle:1,steer:1});
    expect(school.firstTarget).toBe(true);
    drive(school,1.5,{throttle:1,steer:-1});
    expect(school.phase).toBe('passed');
    school.next();
    drive(school,1.3,{throttle:1});
    expect(school.firstTarget).toBe(true);
    expect(school.phase).toBe('driving');
    drive(school,1,{brake:1});
    expect(school.phase).toBe('passed');
    school.next();
    drive(school,2,{throttle:1,drift:true});
    expect(school.phase).toBe('driving');
    drive(school,.6,{throttle:1,drift:true,steer:-1});
    expect(school.phase).toBe('passed');
    school.next();
    drive(school,.15,{throttle:1,nitro:true});
    expect(school.phase).toBe('driving');
    drive(school,1.7,{throttle:1,nitro:true});
    expect(school.phase).toBe('passed');
    school.next();
    drive(school,3,{throttle:1});
    expect(school.race.player.jumpTotal).toBe(1);
    expect(school.race.player.landingSerial).toBe(1);
    expect(school.passed.size).toBe(5);
    school.next();
    expect(school.phase).toBe('summary');
  });

  it('stages a reachable clean landing for every selectable car',()=>{
    for(const car of CARS){
      const school=exercise('jump',car);
      drive(school,3,{throttle:1});
      expect(school.phase,car.id).toBe('passed');
    }
  });

  it('offers another attempt and keeps skipped lessons out of the result',()=>{
    const school=exercise('drift');
    drive(school,.1,{throttle:1});
    drive(school,10,{});
    expect(school.hint).toBe(true);
    drive(school,36,{});
    expect(school.phase).toBe('retry');
    school.reset();
    expect(school.race.elapsed).toBe(0);
    expect(school.phase).toBe('ready');
    expect(school.hint).toBe(false);
    while(school.phase!=='summary')school.next();
    expect(school.passed.size).toBe(0);
    expect(lessons).toHaveLength(5);
  });

  it('recommends one difficulty step using early competitive results',()=>{
    expect(suggestedDifficulty(2,2,1,6,'rookie')).toBe('pro');
    expect(suggestedDifficulty(3,3,1,6,'pro')).toBe('expert');
    expect(suggestedDifficulty(3,0,6,6,'expert')).toBe('pro');
    expect(suggestedDifficulty(4,0,6,6,'pro')).toBe('rookie');
    expect(suggestedDifficulty(1,1,1,6,'rookie')).toBeNull();
    expect(suggestedDifficulty(2,2,1,1,'rookie')).toBeNull();
    expect(suggestedDifficulty(5,0,6,6,'pro')).toBeNull();
  });
});
