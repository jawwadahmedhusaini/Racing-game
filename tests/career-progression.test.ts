import {describe,expect,it} from 'vitest';
import {historicalCars as CARS} from '../src/game/content';
import {bossOf,careerEvents,careerStage,eventAvailable,nextCareerEvent,seasonAvailable,seasons,starsForFinish,totalStars} from '../src/game/career';
import {achievements,careerCarUnlocked,challenges,driverLevel,freshProgression,readProgression,recordProgress,refreshChallenges,useDriverColor,utcPeriods} from '../src/game/progression';
import {parseSave,canDriveCar,freshSave} from '../src/game/storage';
import {localRacingServices} from '../src/game/racing-services';
import {RaceSimulation,NO_INPUT} from '../src/game/simulation';
import {RaceReplayPlayer,RaceReplayRecorder} from '../src/game/replay';
import {Track} from '../src/game/track';

const firstDay=Date.UTC(2026,11,5);
const dayMs=86_400_000;
const finish={finished:true,course:'coast',track:'coast',car:'orion-r',mode:'career',position:1,time:41,
  drift:1050,takedowns:2,jumps:2,clean:0,bestLap:40,recoveries:0,rivals:6} as const;

describe('career board',()=>{
  it('defines five complete seasons on six circuits, ending in distinct rival showdowns',()=>{
    expect(seasons).toHaveLength(5);
    expect(seasons.every(season=>season.events.length===8)).toBe(true);
    expect(new Set(careerEvents.map(event=>event.id)).size).toBe(40);
    expect(new Set(careerEvents.map(event=>event.track)).size).toBe(6);
    expect(new Set(seasons.map(season=>bossOf(season.events[7])?.id)).size).toBe(5);
    expect(seasons.every(season=>season.events[7].boss)).toBe(true);
  });

  it('requires every previous clear and the stated stars before entering a season',()=>{
    const stars=Object.fromEntries(seasons[0].events.map(event=>[event.id,1]));
    expect(eventAvailable(0,{})).toBe(true);
    expect(eventAvailable(1,{})).toBe(false);
    expect(eventAvailable(.5,stars)).toBe(false);
    expect(seasonAvailable(1,stars)).toBe(false);
    expect(nextCareerEvent(stars)).toBe(-1);
    expect(careerStage(stars)).toBe(0);
    for(const event of seasons[0].events.slice(0,5))stars[event.id]=2;
    expect(seasonAvailable(1,stars)).toBe(true);
    expect(nextCareerEvent(stars)).toBe(8);
    expect(eventAvailable(9,stars)).toBe(false);
    expect(careerStage(stars)).toBe(1);
  });

  it('awards improvements once and rejects scoring an unavailable round',()=>{
    const progress=freshProgression();
    const locked=recordProgress(progress,finish,3,firstDay);
    expect(locked.careerCredits).toBe(0);
    expect(progress.eventStars).toEqual({});
    const bronze=recordProgress(progress,{...finish,position:5},0,firstDay);
    expect(bronze).toMatchObject({careerCredits:1500,earnedStars:1,bestStars:1});
    const gold=recordProgress(progress,finish,0,firstDay);
    expect(gold).toMatchObject({careerCredits:500,earnedStars:3,bestStars:3});
    const again=recordProgress(progress,{...finish,position:6},0,firstDay);
    expect(again).toMatchObject({careerCredits:0,earnedStars:0,bestStars:3});
    expect(totalStars(progress.eventStars)).toBe(3);
    expect(progress.eventBestTimes['first-light']).toBe(finish.time);
    expect(starsForFinish(careerEvents.find(event=>event.mode==='elimination')!,{...finish,finished:false,position:4})).toBe(1);
    expect(starsForFinish(careerEvents[7],{...finish,position:2,finished:false})).toBe(0);
    expect(starsForFinish(careerEvents[7],{...finish,position:2})).toBe(1);
  });

  it('runs the authored rival and stores the rival in the replay',()=>{
    const event=careerEvents[15],car=CARS.find(item=>item.id==='orion-r')!;
    const options={car,track:new Track(event.track,event.reverse,event.weather),mode:event.mode,
      difficulty:'rookie' as const,upgrade:0,laps:event.laps,boss:event.boss};
    const sim=new RaceSimulation(options);
    expect(sim.drivers).toHaveLength(2);
    expect(sim.drivers[1].rival?.id).toBe('mori');
    const recording=new RaceReplayRecorder(sim,options);
    for(let i=0;i<240;i++)recording.step(NO_INPUT);
    const replay=new RaceReplayPlayer(recording.finish()!);
    expect(replay.race.drivers[1].rival?.id).toBe('mori');
  });
});

describe('offline rewards and records',()=>{
  it('generates identical UTC challenges and awards each one at most once per period',()=>{
    const one=freshProgression(),two=freshProgression();
    refreshChallenges(one,firstDay);refreshChallenges(two,firstDay+1_000);
    expect(challenges(one,'day')).toEqual(challenges(two,'day'));
    expect(challenges(one,'week')).toEqual(challenges(two,'week'));
    expect(utcPeriods(firstDay+dayMs).week).toBe(utcPeriods(firstDay).week);
    expect(utcPeriods(firstDay+2*dayMs).week).toBe(utcPeriods(firstDay).week+1);
    recordProgress(one,finish,0,firstDay);
    recordProgress(one,finish,0,firstDay);
    const dailyAwarded=[...one.day.awarded];
    const next=recordProgress(one,{...finish,jumps:0,takedowns:0,drift:0,clean:1},0,firstDay);
    expect(one.day.awarded).toEqual(dailyAwarded);
    expect(next.tokens).toBe(0);
    expect(one.streak).toBe(1);
    recordProgress(one,finish,0,firstDay+dayMs);
    recordProgress(one,finish,0,firstDay+dayMs);
    expect(one.streak).toBe(2);
    const later=[...one.day.awarded];
    recordProgress(one,finish,0,firstDay);
    expect(one.day.awarded).toEqual(later);
    expect(one.streak).toBe(2);
  });

  it('keeps tokens cosmetic and unlocks bonus editions only at the career milestones',()=>{
    const save=freshSave();
    const reward=CARS.find(car=>car.id==='lf-works')!;
    expect(canDriveCar(save,'veneno',true)).toBe(true);
    expect(canDriveCar(save,reward.id,true)).toBe(false);
    expect(useDriverColor(save.progression,'gold')).toBe(false);
    save.progression.tokens=20;
    expect(useDriverColor(save.progression,'gold')).toBe(true);
    expect(useDriverColor(save.progression,'gold')).toBe(true);
    expect(save.progression.tokens).toBe(8);
    expect(save.credits).toBe(2500);
    for(const event of careerEvents.slice(0,32))save.progression.eventStars[event.id]=2;
    expect(careerCarUnlocked(reward,save.progression)).toBe(true);
    expect(canDriveCar(save,reward.id,true)).toBe(true);
    expect(driverLevel(640).level).toBe(3);
  });

  it('migrates old progress and filters damaged new records',()=>{
    const old={version:1,career:3,stars:7,credits:5230,owned:['orion-r'],selected:'orion-r',upgrades:{'orion-r':2}};
    const save=parseSave(JSON.stringify(old),true);
    expect(save).toMatchObject({version:2,career:3,stars:7,credits:10630,upgrades:{'orion-r':2}});
    expect(totalStars(save.progression.eventStars)).toBe(7);
    expect(nextCareerEvent(save.progression.eventStars)).toBe(3);
    const malformed=readProgression({...save.progression,eventStars:{...save.progression.eventStars,bogus:3},
      tokens:-25,colors:['gold','invented'],color:'invented',lastStreakDay:-40,streak:25,
      bestLaps:[{car:'orion-r',course:'coast',millis:30000},{car:'orion-r',course:'coast',millis:28000},
        {car:'orion-r',course:'bogus',millis:25000},{car:'missing',course:'coast',millis:5000}]});
    expect(malformed).toMatchObject({tokens:0,color:'apex',colors:['apex','gold'],bestLaps:[{car:'orion-r',course:'coast',millis:28000}],streak:0});
    expect(malformed.eventStars.bogus).toBeUndefined();
    expect(achievements).toHaveLength(8);
  });

  it('stores the fastest cleanly recorded lap per route and car and filters by class',()=>{
    const save=freshSave();
    recordProgress(save.progression,finish,null,firstDay);
    recordProgress(save.progression,{...finish,bestLap:43},null,firstDay);
    recordProgress(save.progression,{...finish,bestLap:36,recoveries:1},null,firstDay);
    recordProgress(save.progression,{...finish,car:'rill',bestLap:43},null,firstDay);
    recordProgress(save.progression,{...finish,course:'coast-reverse',bestLap:39},null,firstDay);
    const services=localRacingServices(save);
    expect(services.leaderboard({course:'coast',className:'all'}).map(lap=>lap.millis)).toEqual([40000,43000]);
    expect(services.leaderboard({course:'coast',className:'D'}).map(lap=>lap.car)).toEqual(['rill']);
    expect(services.leaderboard({course:'coast-reverse',className:'D'})).toEqual([]);
    expect(JSON.parse(services.exportProgress())).toEqual(save);
  });
});
