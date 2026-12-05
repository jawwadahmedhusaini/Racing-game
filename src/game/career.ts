import {TRACKS,type RaceMode,type RaceWeather,type TrackId} from './content';
import {rivals,type Rival} from './rivals';

export type Goal = readonly [metric: 'position'|'time'|'drift'|'takedowns'|'jumps'|'clean', threshold: number];
type CareerMode = Exclude<RaceMode,'quick'|'sprint'>;
type Route = readonly [track: TrackId, reverse?: boolean, weather?: RaceWeather];
export interface CareerEvent {
  id: string;
  name: string;
  mode: CareerMode;
  track: TrackId;
  reverse: boolean;
  weather: RaceWeather;
  laps: 1|2;
  goals: readonly [Goal,Goal,Goal];
  reward: number;
  boss?: Rival['id'];
}
interface Season {
  name: string;
  heading: string;
  starsRequired: number;
  events: readonly CareerEvent[];
}

const positions = (bronze=5,silver=3,gold=1): CareerEvent['goals'] =>
  [['position',bronze],['position',silver],['position',gold]];
const times = (bronze:number,silver:number,gold:number): CareerEvent['goals'] =>
  [['time',bronze],['time',silver],['time',gold]];
const drift = (bronze:number,silver:number,gold:number): CareerEvent['goals'] =>
  [['drift',bronze],['drift',silver],['drift',gold]];
const takedowns: CareerEvent['goals'] = [['takedowns',0],['takedowns',1],['takedowns',2]];
const clean: CareerEvent['goals'] = [['clean',6],['clean',2],['clean',0]];
const jumps: CareerEvent['goals'] = [['jumps',0],['jumps',1],['jumps',2]];
const duel: CareerEvent['goals'] = [['position',2],['position',1],['clean',2]];
function event(id:string,name:string,route:Route,reward:number,goals:CareerEvent['goals'],mode:CareerMode='career',laps:1|2=2,boss?:Rival['id']):CareerEvent{
  const [track,reverse=false,weather='default']=route;
  return {id,name,track,reverse,weather,reward,goals,mode,laps,boss};
}

export const seasons: readonly Season[] = [
  {name:'Street licence',heading:'Learn the circuits and earn your first rivalry win.',starsRequired:0,events:[
    event('first-light','First Light',['coast'],1500,positions(), 'career',1),
    event('midnight-club','Midnight Club',['city'],2000,positions(5,3,1),'career',1),
    event('chasing-gold','Chasing Gold',['coast'],2500,positions(5,3,1),'career',1),
    event('city-champion','City Champion',['city'],4000,positions(4,2,1),'career',1),
    event('coast-clock','Coastal Clock',['coast',true],1500,times(114,76,54),'time',1),
    event('timber-control','Timber Control',['forest'],1700,clean,'time',1),
    event('salt-shift','Salt Shift',['desert'],1700,positions(5,3,1),'career',1),
    event('kova','Late Brake',['coast'],2600,duel,'duel',1,'kova'),
  ]},
  {name:'After hours',heading:'Night running, wet roads, and tighter targets.',starsRequired:13,events:[
    event('rain-check','Rain Check',['city',false,'rain'],1800,clean,'time',1),
    event('red-slide','Red Slide',['canyon'],1800,drift(0,380,900),'drift',1),
    event('switchback','Switchback',['alpine',true],1900,positions(5,3,1),'career',1),
    event('basin-timer','Basin Timer',['desert',true],2000,times(146,101,73),'time',1),
    event('pine-pressure','Pine Pressure',['forest',false,'night'],2100,positions(5,3,1),'elimination',2),
    event('red-line','Red Line',['canyon',true],2100,jumps),
    event('freight-rush','Freight Rush',['city',true,'night'],2300,takedowns,'takedown',1),
    event('mori','Overboost',['city',true,'rain'],3000,duel,'duel',1,'mori'),
  ]},
  {name:'Cross country',heading:'High-altitude routes and longer races across the six circuits.',starsRequired:14,events:[
    event('high-pass','High Pass',['alpine'],2100,jumps),
    event('forest-clock','Forest Clock',['forest',true,'day'],2200,times(125,86,62),'time',1),
    event('ocean-after-dark','Ocean After Dark',['coast',false,'night'],2200,positions()),
    event('dust-line','Dust Line',['canyon',false,'dusk'],2300,clean,'time',1),
    event('glacier-slide','Glacier Slide',['alpine',true,'rain'],2400,drift(0,500,1050),'drift',1),
    event('salt-rush','Salt Rush',['desert',false,'night'],2400,takedowns,'takedown',1),
    event('blackpine-cut','Blackpine Cut',['forest',true],2500,positions(5,3,1),'elimination'),
    event('rivera','Countersteer',['canyon',true],3400,duel,'duel',1,'rivera'),
  ]},
  {name:'Pro circuit',heading:'Two-lap tests of pace, consistency, and traffic control.',starsRequired:15,events:[
    event('blue-shift','Blue Shift',['city',false,'dusk'],2500,positions()),
    event('rain-window','Rain Window',['desert',true,'rain'],2500,times(142,98,68),'time',1),
    event('edge-of-grip','Edge of Grip',['coast',true,'rain'],2600,drift(0,580,1200),'drift',1),
    event('pine-contact','Pine Contact',['forest',false,'dusk'],2600,takedowns,'takedown',1),
    event('high-country','High Country',['alpine',true,'night'],2800,clean),
    event('basin-launch','Basin Launch',['desert'],2900,jumps),
    event('dock-elimination','Dock Elimination',['city',true,'rain'],3000,positions(4,2,1),'elimination'),
    event('wolff','Hold the Line',['forest',true,'rain'],3900,duel,'duel',1,'wolff'),
  ]},
  {name:'Apex masters',heading:'The final championship runs through all six circuits.',starsRequired:16,events:[
    event('coast-final','Coast Final',['coast',true,'dusk'],3000,positions(4,2,1)),
    event('harbor-final','Harbor Final',['city',true,'night'],3100,takedowns,'takedown',1),
    event('glacier-final','Glacier Final',['alpine',false,'rain'],3200,times(130,91,65),'time',1),
    event('mesa-final','Mesa Final',['canyon',true,'night'],3300,drift(0,650,1300),'drift',1),
    event('timber-final','Timber Final',['forest',false,'rain'],3400,positions(4,2,1),'elimination'),
    event('salt-final','Salt Final',['desert',true,'night'],3500,positions(4,2,1)),
    event('precision-final','Precision Final',['coast',false,'night'],3800,clean,'time',1),
    event('chen','Final Lap',['desert',false,'dusk'],5000,duel,'duel',1,'chen'),
  ]},
];
export const careerEvents = seasons.flatMap(season=>season.events);
export type EventStars = Record<string,number>;
export const bossOf = (event:CareerEvent)=>rivals.find(rival=>rival.id===event.boss);
export const trackName = (track:TrackId)=>TRACKS.find(entry=>entry.id===track)!.name;
export const eventStars = (event:CareerEvent,stars:EventStars)=>stars[event.id]??0;
export const seasonStars = (season:number,stars:EventStars)=>
  seasons[season].events.reduce((total,event)=>total+eventStars(event,stars),0);
export const totalStars = (stars:EventStars)=>seasons.reduce((total,_,index)=>total+seasonStars(index,stars),0);
export const clearedEvents = (stars:EventStars)=>careerEvents.filter(event=>eventStars(event,stars)>0).length;
export function seasonAvailable(index:number,stars:EventStars){
  return !!seasons[index]&&seasons.slice(0,index).every((season,previous)=>
    season.events.every(event=>eventStars(event,stars)>0)&&seasonStars(previous,stars)>=seasons[previous+1].starsRequired);
}
export function eventAvailable(index:number,stars:EventStars){
  const event=careerEvents[index];
  const season=Math.floor(index/8);
  return !!event&&seasonAvailable(season,stars)&&(index%8===0||eventStars(careerEvents[index-1],stars)>0);
}
export function nextCareerEvent(stars:EventStars){
  return careerEvents.findIndex((event,index)=>!eventStars(event,stars)&&eventAvailable(index,stars));
}
export function careerStage(stars:EventStars){
  const next=nextCareerEvent(stars);
  return next>=0?Math.floor(next/8):seasons.reduce((stage,_,index)=>seasonAvailable(index,stars)?index:stage,0);
}
export function goalLabel([metric,target]:Goal){
  switch(metric){
    case 'position':return target===1?'Win the race':target===2?'Finish in the top two':`Finish in the top ${target}`;
    case 'time':return `Finish within ${Math.floor(target/60)}:${String(target%60).padStart(2,'0')}`;
    case 'drift':return target?`Bank ${target.toLocaleString()} drift points`:'Finish the lap';
    case 'takedowns':return target?`Take down ${target} ${target===1?'rival':'rivals'} and finish`:'Finish the race';
    case 'jumps':return target?`Complete ${target} ${target===1?'jump':'jumps'}`:'Finish the race';
    case 'clean':return target?`Finish with up to ${target} impacts or recoveries`:'Finish without an impact or recovery';
  }
}
export interface CareerFinish {
  finished:boolean; position:number; time:number; drift:number; takedowns:number; jumps:number; clean:number;
}
export function starsForFinish(event:CareerEvent,result:CareerFinish){
  if(!result.finished&&!(event.mode==='elimination'&&result.position>0))return 0;
  let stars=0;
  for(const [metric,threshold] of event.goals){
    const maximum=metric==='position'||metric==='time'||metric==='clean';
    if(maximum?result[metric]>threshold:result[metric]<threshold)break;
    stars++;
  }
  return stars;
}
