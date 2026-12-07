import {CARS,historicalCars,courseKeys,type CarSpec,type CourseKey,type RaceMode,type TrackId} from './content';
import {careerEvents,clearedEvents,eventAvailable,starsForFinish,totalStars,type CareerFinish,type EventStars} from './career';
import {seededUnit} from './rivals';

const dayMs=86_400_000;
const maximumCounter=100_000_000;
const carIds=new Set(historicalCars.map(car=>car.id));
const courses=new Set<string>(courseKeys);
const asFields=(value:unknown):Record<string,unknown>=>
  value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
function count(value:unknown,maximum=maximumCounter){
  return typeof value==='number'&&Number.isFinite(value)?Math.min(maximum,Math.max(0,Math.floor(value))):0;
}

export const driverColors=[
  {id:'apex',name:'Apex Orange',tone:'#ff966c',cost:0},
  {id:'aqua',name:'Glacier Aqua',tone:'#77ddd6',cost:8},
  {id:'gold',name:'Studio Gold',tone:'#efd08a',cost:12},
  {id:'violet',name:'Violet Grid',tone:'#d4b6ff',cost:16},
  {id:'white',name:'Chalk White',tone:'#f6f0e4',cost:20},
] as const;
type ColorId=typeof driverColors[number]['id'];

const metrics=['finishes','podiums','clean','drift','takedowns','jumps'] as const;
type Metric=typeof metrics[number];
type Totals=Record<Metric,number>;
const blankTotals=():Totals=>({finishes:0,podiums:0,clean:0,drift:0,takedowns:0,jumps:0});
export interface BestLap {millis:number;car:string;course:CourseKey}
interface Period {key:number;values:Totals;awarded:string[]}
export interface Progression {
  eventStars:EventStars;
  eventBestTimes:Record<string,number>;
  experience:number;
  tokens:number;
  mastery:Record<string,number>;
  totals:Totals;
  day:Period;
  week:Period;
  streak:number;
  lastStreakDay:number;
  achievements:string[];
  colors:ColorId[];
  color:ColorId;
  bestLaps:BestLap[];
}
function period(key=-1):Period{return {key,values:blankTotals(),awarded:[]};}
export function freshProgression():Progression{
  return {eventStars:{},eventBestTimes:{},experience:0,tokens:0,mastery:{},totals:blankTotals(),
    day:period(),week:period(),streak:0,lastStreakDay:-1,
    achievements:[],colors:['apex'],color:'apex',bestLaps:[]};
}

interface GoalDefinition {id:string;name:string;metric:Metric;target:number;tokens:number}
const daily:readonly GoalDefinition[]=[
  {id:'do-two',name:'Complete two races',metric:'finishes',target:2,tokens:2},
  {id:'podium',name:'Earn a podium',metric:'podiums',target:1,tokens:2},
  {id:'clean',name:'Finish a clean race',metric:'clean',target:1,tokens:2},
  {id:'drift',name:'Bank 700 drift points',metric:'drift',target:700,tokens:2},
  {id:'jump',name:'Complete two jumps',metric:'jumps',target:2,tokens:2},
  {id:'takedown',name:'Score one takedown',metric:'takedowns',target:1,tokens:2},
];
const weekly:readonly GoalDefinition[]=[
  {id:'do-eight',name:'Complete eight races',metric:'finishes',target:8,tokens:6},
  {id:'podiums',name:'Earn four podiums',metric:'podiums',target:4,tokens:6},
  {id:'clean',name:'Finish five clean races',metric:'clean',target:5,tokens:6},
  {id:'drift',name:'Bank 4,000 drift points',metric:'drift',target:4000,tokens:6},
  {id:'jump',name:'Complete ten jumps',metric:'jumps',target:10,tokens:6},
  {id:'takedown',name:'Score five takedowns',metric:'takedowns',target:5,tokens:6},
];
export const achievements=[
  {id:'first-clear',name:'First Flag',detail:'Complete a race.',target:1,metric:'finishes',tokens:2},
  {id:'podium-five',name:'On the Podium',detail:'Earn five podiums.',target:5,metric:'podiums',tokens:4},
  {id:'clean-ten',name:'Clean Hands',detail:'Finish ten clean races.',target:10,metric:'clean',tokens:4},
  {id:'drift-5000',name:'Sideways',detail:'Bank 5,000 drift points.',target:5000,metric:'drift',tokens:5},
  {id:'flight-ten',name:'Frequent Flyer',detail:'Complete ten jumps.',target:10,metric:'jumps',tokens:5},
  {id:'rival-five',name:'Trading Paint',detail:'Score five takedowns.',target:5,metric:'takedowns',tokens:5},
  {id:'stars-60',name:'Championship Driver',detail:'Earn 60 career stars.',target:60,metric:'stars',tokens:8},
  {id:'all-events',name:'Apex Master',detail:'Clear all 40 career events.',target:40,metric:'events',tokens:10},
] as const;
export function achievementValue(progress:Progression,metric:typeof achievements[number]['metric']){
  if(metric==='stars')return totalStars(progress.eventStars);
  if(metric==='events')return clearedEvents(progress.eventStars);
  return progress.totals[metric];
}

export function utcPeriods(now=Date.now()){
  const day=Math.floor(now/dayMs);
  return {day,week:Math.floor((day+3)/7)};
}
export function refreshChallenges(progress:Progression,now=Date.now()){
  const {day,week}=utcPeriods(now);
  if(day>progress.day.key)progress.day=period(day);
  if(week>progress.week.key)progress.week=period(week);
}
function goalsFor(kind:'day'|'week',key:number):GoalDefinition[]{
  const pool=kind==='day'?daily:weekly;
  const others=pool.slice(1).sort((a,b)=>
    seededUnit(key*53+pool.indexOf(a)*19)-seededUnit(key*53+pool.indexOf(b)*19));
  return [pool[0],...others.slice(0,kind==='day'?2:1)];
}
export function challenges(progress:Progression,kind:'day'|'week'){
  const entry=progress[kind];
  return goalsFor(kind,entry.key).map(goal=>({
    ...goal,value:Math.min(goal.target,entry.values[goal.metric]),completed:entry.awarded.includes(goal.id),
  }));
}
export function driverLevel(experience:number){
  const level=Math.floor(Math.sqrt(experience/160))+1;
  return {level,floor:(level-1)**2*160,next:level**2*160};
}
export const masteryLevel=(experience:number)=>Math.min(10,1+Math.floor(Math.sqrt(experience/90)));
export function careerCarUnlocked(spec:CarSpec,progress:Progression){
  const requirement=spec.careerUnlock;
  return !requirement||(clearedEvents(progress.eventStars)>=requirement.events&&totalStars(progress.eventStars)>=requirement.stars);
}
export function useDriverColor(progress:Progression,id:string){
  const color=driverColors.find(entry=>entry.id===id);
  if(!color)return false;
  if(!progress.colors.includes(color.id)){
    if(progress.tokens<color.cost)return false;
    progress.tokens-=color.cost;
    progress.colors.push(color.id);
  }
  progress.color=color.id;
  return true;
}

interface RatedRace extends CareerFinish {
  course:CourseKey;track:TrackId;car:string;mode:RaceMode;
  rivals:number;bestLap:number|null;recoveries:number;
}
export interface ProgressAward {
  experience:number;
  tokens:number;
  careerCredits:number;
  earnedStars:number;
  bestStars:number;
  newBest:boolean;
  messages:string[];
}
export function recordProgress(progress:Progression,race:RatedRace,careerIndex:number|null,now=Date.now()):ProgressAward{
  const award:ProgressAward={experience:0,tokens:0,careerCredits:0,earnedStars:0,bestStars:0,newBest:false,messages:[]};
  const previouslyAvailable=new Set(CARS.filter(car=>car.careerUnlock&&careerCarUnlocked(car,progress)));
  if(careerIndex!==null&&eventAvailable(careerIndex,progress.eventStars)){
    const event=careerEvents[careerIndex];
    const previous=progress.eventStars[event.id]??0;
    award.earnedStars=starsForFinish(event,race);
    award.bestStars=Math.max(previous,award.earnedStars);
    if(race.finished&&race.recoveries===0&&Number.isFinite(race.time)&&race.time>=1&&race.time<=1800
      &&race.time<(progress.eventBestTimes[event.id]??Infinity)){
      progress.eventBestTimes[event.id]=race.time;
      award.newBest=true;
    }
    if(award.bestStars>previous){
      progress.eventStars[event.id]=award.bestStars;
      award.careerCredits=previous?250*(award.bestStars-previous):event.reward+250*(award.bestStars-1);
    }
  }
  if(race.finished){
    const gain:Totals={finishes:1,podiums:Number(race.rivals>0&&race.position<=3),
      clean:Number(race.clean===0),drift:count(race.drift,12_000),takedowns:count(race.takedowns,20),jumps:count(race.jumps,30)};
    const before=driverLevel(progress.experience).level;
    award.experience=55+gain.podiums*20+gain.clean*15+(careerIndex!==null?35:0)+
      Math.min(25,Math.floor(gain.drift/100)+gain.takedowns*5+gain.jumps*2);
    progress.experience=count(progress.experience+award.experience);
    if(driverLevel(progress.experience).level>before)award.messages.push(`Driver level ${driverLevel(progress.experience).level}`);
    progress.mastery[race.car]=count((progress.mastery[race.car]??0)+Math.round(award.experience*.75));
    for(const key of metrics)progress.totals[key]=count(progress.totals[key]+gain[key]);
    refreshChallenges(progress,now);
    const keys=utcPeriods(now);
    for(const label of ['day','week'] as const){
      const current=progress[label];
      if(current.key!==keys[label])continue;
      for(const key of metrics)current.values[key]=count(current.values[key]+gain[key]);
      for(const goal of challenges(progress,label)){
        if(goal.completed||goal.value<goal.target)continue;
        current.awarded.push(goal.id);
        award.tokens+=goal.tokens;
        award.messages.push(goal.name);
      }
    }
    if(progress.day.key===keys.day&&progress.day.awarded.length&&keys.day>progress.lastStreakDay){
      progress.streak=keys.day===progress.lastStreakDay+1?progress.streak+1:1;
      progress.lastStreakDay=keys.day;
      award.tokens+=Math.min(progress.streak,5);
      if(progress.streak>1)award.messages.push(`${progress.streak}-day streak`);
    }
    if(race.bestLap!==null&&race.recoveries===0){
      const millis=Math.round(race.bestLap*1000);
      const existing=progress.bestLaps.find(lap=>lap.car===race.car&&lap.course===race.course);
      if(millis>=1000&&millis<=900_000&&(!existing||millis<existing.millis)){
        if(existing)existing.millis=millis;
        else progress.bestLaps.push({course:race.course,car:race.car,millis});
      }
    }
  }
  for(const achievement of achievements){
    if(progress.achievements.includes(achievement.id)||achievementValue(progress,achievement.metric)<achievement.target)continue;
    progress.achievements.push(achievement.id);
    award.tokens+=achievement.tokens;
    award.messages.push(achievement.name);
  }
  for(const car of CARS){
    if(car.careerUnlock&&!previouslyAvailable.has(car)&&careerCarUnlocked(car,progress))award.messages.push(`${car.name} unlocked`);
  }
  progress.tokens=count(progress.tokens+award.tokens);
  return award;
}

function readTotals(raw:unknown){
  const fields=asFields(raw);
  const totals=blankTotals();
  for(const key of metrics)totals[key]=count(fields[key]);
  return totals;
}
function readPeriod(raw:unknown,kind:'day'|'week'){
  const fields=asFields(raw);
  if(typeof fields.key!=='number'||!Number.isInteger(fields.key)||fields.key<0||fields.key>maximumCounter)return period();
  const awarded=Array.isArray(fields.awarded)?fields.awarded:[];
  return {key:fields.key,values:readTotals(fields.values),
    awarded:goalsFor(kind,fields.key).filter(goal=>awarded.includes(goal.id)).map(goal=>goal.id)};
}
export function readProgression(raw:unknown,legacyCompleted=0,legacyStars=0):Progression{
  const data=asFields(raw);
  const result=freshProgression();
  if(!data.eventStars){
    let extras=Math.max(0,legacyStars-legacyCompleted);
    for(const event of careerEvents.slice(0,Math.min(4,legacyCompleted))){
      const stars=Math.min(2,extras);
      result.eventStars[event.id]=1+stars;
      extras-=stars;
    }
    return result;
  }
  const stars=asFields(data.eventStars);
  const times=asFields(data.eventBestTimes);
  for(const event of careerEvents){
    const value=count(stars[event.id],3);
    if(value)result.eventStars[event.id]=value;
    const seconds=times[event.id];
    if(typeof seconds==='number'&&seconds>=1&&seconds<=1800)result.eventBestTimes[event.id]=seconds;
  }
  result.experience=count(data.experience);
  result.tokens=count(data.tokens);
  const mastery=asFields(data.mastery);
  for(const id of carIds){
    const value=count(mastery[id]);
    if(value)result.mastery[id]=value;
  }
  result.totals=readTotals(data.totals);
  result.day=readPeriod(data.day,'day');
  result.week=readPeriod(data.week,'week');
  result.lastStreakDay=typeof data.lastStreakDay==='number'&&Number.isInteger(data.lastStreakDay)&&
    data.lastStreakDay>=0&&data.lastStreakDay<=maximumCounter?data.lastStreakDay:-1;
  result.streak=result.lastStreakDay<0?0:count(data.streak,100_000);
  const earned=data.achievements;
  if(Array.isArray(earned))result.achievements=achievements.filter(item=>earned.includes(item.id)).map(item=>item.id);
  const colors=data.colors;
  if(Array.isArray(colors))result.colors=driverColors.filter(item=>item.id==='apex'||colors.includes(item.id)).map(item=>item.id);
  result.color=result.colors.find(id=>id===data.color)??'apex';
  const laps=new Map<string,BestLap>();
  for(const item of Array.isArray(data.bestLaps)?data.bestLaps.slice(0,2500):[]){
    const {car,course,millis}=asFields(item);
    if(typeof car!=='string'||!carIds.has(car)||typeof course!=='string'||!courses.has(course)||
      typeof millis!=='number'||!Number.isInteger(millis)||millis<1000||millis>900_000)continue;
    const id=course+'/'+car;
    if((laps.get(id)?.millis??Infinity)>millis)laps.set(id,{car,course:course as CourseKey,millis});
  }
  result.bestLaps=[...laps.values()];
  return result;
}
