import {careerEvents,eventAvailable,seasonAvailable,seasons,starsForFinish,totalStars} from '../../src/game/career';
import {CARS,courseKey} from '../../src/game/content';
import {careerCarUnlocked,freshProgression,recordProgress} from '../../src/game/progression';
import {raceCredits} from '../../src/game/race-rules';
import {referenceControl} from '../../src/game/rival-controller';
import {RaceSimulation} from '../../src/game/simulation';
import {Track} from '../../src/game/track';

const car=CARS.find(item=>item.id==='orion-r')!;
const hz=60;
const tracks=new Map<string,Track>();
const seedTime=Date.UTC(2026,11,5);
const menuSeconds=30;
const editions=CARS.filter(item=>item.careerUnlock);

function run(index:number,pace:number,seed:number){
  const event=careerEvents[index],key=courseKey(event.track,event.reverse,event.weather);
  const track=tracks.get(key)??new Track(event.track,event.reverse,event.weather);
  tracks.set(key,track);
  const race=new RaceSimulation({car,track,mode:event.mode,laps:event.laps,boss:event.boss,difficulty:'rookie',upgrade:0,seed});
  for(let tick=0;tick<240*hz&&race.status!=='finished';tick++)race.step(1/hz,referenceControl(race,race.player,pace));
  const finish={course:key,track:track.id,car:car.id,mode:event.mode,rivals:race.drivers.length-1,
    finished:race.status==='finished'&&race.player.finishTime!==null&&!race.player.eliminated,
    position:race.resultPosition,time:race.player.finishTime??race.elapsed,drift:race.player.handling.driftScore,
    takedowns:race.player.handling.takedowns,jumps:race.player.jumpTotal,clean:race.player.impactSerial+race.recoveries,
    bestLap:race.bestLap,recoveries:race.recoveries};
  return {finish,reward:raceCredits(event.mode,finish.position,race.player.eliminated,race.challenge?.stars),stars:starsForFinish(event,finish),gameSeconds:race.elapsed+3.5,
    rival:race.drivers.find(driver=>driver.rival?.id===event.boss)?.rival?.id};
}

const allRounds=careerEvents.map((event,index)=>{
  const race=run(index,.87,27+index);
  return {id:event.id,track:event.track,mode:event.mode,rival:race.rival,stars:race.stars,
    time:Number(race.finish.time.toFixed(2)),position:race.finish.position,finished:race.finish.finished,impacts:race.finish.clean};
});

function campaign(label:string,pace:number){
  const progress=freshProgression();
  const rounds:{id:string;stars:number;time:number;minutes:number}[]=[];
  const unlocks:{car:string;minutes:number;events:number;stars:number}[]=[];
  let gameSeconds=0,credits=2500,raceCount=0,seasonTwoSeconds=0;
  for(const [index,event] of careerEvents.entries()){
    if(!eventAvailable(index,progress.eventStars)){
      const season=Math.floor(index/8);
      if(index%8!==0||season===0)break;
      const start=(season-1)*8;
      // A casual second pass improves the previous season's weakest results.
      const replay=careerEvents.slice(start,index).map((item,offset)=>({index:start+offset,stars:progress.eventStars[item.id]??0}))
        .sort((a,b)=>a.stars-b.stars);
      for(const next of replay){
        play(next.index,Math.min(.98,pace+.11));
        if(seasonAvailable(season,progress.eventStars))break;
      }
      if(!eventAvailable(index,progress.eventStars))break;
    }
    for(let attempt=0;attempt<3;attempt++){
      play(index,Math.min(.98,pace+attempt*.055));
      if(progress.eventStars[event.id])break;
    }
    if(!progress.eventStars[event.id])break;
    if(!seasonTwoSeconds&&seasonAvailable(1,progress.eventStars))seasonTwoSeconds=gameSeconds;
  }
  return {label,pace,raceCount,roundsCleared:Object.keys(progress.eventStars).length,
    seasonTwoMinutes:seasonTwoSeconds?Number((seasonTwoSeconds/60).toFixed(2)):null,
    minutes:Number((gameSeconds/60).toFixed(2)),starTotal:totalStars(progress.eventStars),
    credits,tokens:progress.tokens,unlocks,rounds};

  function play(index:number,currentPace:number){
    const trial=run(index,currentPace,++raceCount);
    const result=recordProgress(progress,trial.finish,index,seedTime+1000*gameSeconds);
    credits+=result.careerCredits+trial.reward;
    gameSeconds+=trial.gameSeconds+menuSeconds;
    rounds.push({id:careerEvents[index].id,stars:trial.stars,time:Number(trial.gameSeconds.toFixed(2)),minutes:Number((gameSeconds/60).toFixed(2))});
    for(const edition of editions){
      if(careerCarUnlocked(edition,progress)&&!unlocks.some(item=>item.car===edition.id)){
        unlocks.push({car:edition.id,minutes:Number((gameSeconds/60).toFixed(2)),
          events:Object.keys(progress.eventStars).length,stars:totalStars(progress.eventStars)});
      }
    }
  }
}

const campaigns=[campaign('Casual',.83),campaign('Confident',.92)];
const casual=campaigns[0];
const within=(value:number|null,min:number,max:number)=>value!==null&&value>=min&&value<=max;
const validation={
  allRoundsClear:campaigns.every(result=>result.roundsCleared===careerEvents.length),
  seasonTwo:within(casual.seasonTwoMinutes,8,15),
  firstCar:within(casual.unlocks[0]?.minutes??null,25,40),
  secondCarInterval:within(casual.unlocks.length>1?casual.unlocks[1].minutes-casual.unlocks[0].minutes:null,25,40),
};

console.log(JSON.stringify({
  method:'60 Hz Rookie simulation with authored circuit conditions, stock Orion R, traffic-aware scripted steering and 30 assumed seconds per round for menus.',
  limitations:'The pilot does not attempt deliberate drift chains or takedowns. Menu and retry behavior are modeled. Hardware and human playtime are unmeasured.',
  allRounds,campaigns,validation,passed:Object.values(validation).every(Boolean),
  seasons:seasons.map(season=>({name:season.name,gate:season.starsRequired,rounds:season.events.length})),
},null,2));
