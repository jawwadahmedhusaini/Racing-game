import type {Difficulty,RaceMode,TrackId} from './content';
import type {Driver} from './simulation';

export const rivals=[
  {id:'kova',name:'M. KOVA',avatar:'MK',color:'#f79d52',car:'vanta',style:'Late braker',line:-.30,corner:1.02,pace:1.008,aggression:.68,drift:.32,reserve:28},
  {id:'santos',name:'J. SANTOS',avatar:'JS',color:'#72c7ee',car:'spectre',style:'Clean racer',line:.28,corner:1.01,pace:1.012,aggression:.10,drift:.08,reserve:37},
  {id:'wolff',name:'R. WOLFF',avatar:'RW',color:'#dbc4fc',car:'stratos',style:'Blocker',line:-.17,corner:.99,pace:.998,aggression:.89,drift:.20,reserve:36},
  {id:'rivera',name:'A. RIVERA',avatar:'AR',color:'#ff997d',car:'solstice',style:'Drift specialist',line:.14,corner:1.00,pace:.999,aggression:.40,drift:.95,reserve:24},
  {id:'mori',name:'K. MORI',avatar:'KM',color:'#9bd5b6',car:'bmw-m3',style:'Nitro specialist',line:-.21,corner:.98,pace:1.005,aggression:.43,drift:.16,reserve:49},
  {id:'costa',name:'L. COSTA',avatar:'LC',color:'#f2d47f',car:'lf-gt',style:'Opportunist',line:.23,corner:1.015,pace:1.002,aggression:.77,drift:.30,reserve:31},
  {id:'chen',name:'S. CHEN',avatar:'SC',color:'#92aef0',car:'orion-r',style:'Fast starter',line:.06,corner:1.008,pace:1.009,aggression:.57,drift:.41,reserve:30},
  {id:'dakar',name:'N. DAKAR',avatar:'ND',color:'#dd98b3',car:'cavallo-575',style:'Risk taker',line:-.26,corner:1.027,pace:.989,aggression:.99,drift:.72,reserve:20},
] as const;

export type Rival = typeof rivals[number];
export type RivalIntent='racing'|'passing'|'defending'|'attacking'|'drifting'|'recovering';

export const rivalDifficulty={
  rookie:{decision:.11,risk:.42,mistake:.16,assist:.037,sprint:.551,quick:.77},
  pro:{decision:.085,risk:.76,mistake:.10,assist:.024,sprint:.626,quick:.87},
  expert:{decision:.06,risk:1,mistake:.052,assist:.013,sprint:.711,quick:.97},
} satisfies Record<Difficulty,Record<string,number>>;

export function seededUnit(seed:number){
  let n=seed|0;
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}

export function rivalLineup(mode:RaceMode,track:TrackId,seed=0,boss?:Rival['id']):Rival[]{
  if(mode==='time'||mode==='drift')return [];
  if(mode==='duel')return [rivals.find(rival=>rival.id===boss)??rivals[track==='coast'?0:2]];
  if(!seed&&track==='city')return rivals.slice(0,6);
  const start=(Math.abs(seed|0)+(track==='coast'?2:0))%rivals.length;
  return Array.from({length:6},(_,i)=>rivals[(start+i)%rivals.length]);
}

const limit=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));

export function paceAssist(gap:number,playerSpeed:number,difficulty:Difficulty){
  if(playerSpeed<20||Math.abs(gap)>=180)return 1;
  const locality=limit((180-Math.abs(gap))/70,0,1);
  return 1+limit(gap/44,-1,1)*locality*rivalDifficulty[difficulty].assist;
}

export function createRivalState(launchDelay:number){
  return {lane:0,speedLimit:Infinity,bend:0,targetSpeed:0,refreshAt:0,
    mistakeWindow:-1,mistakeUntil:0,attackUntil:0,attackAfter:0,focus:-1,
    motionAt:0,motionDistance:0,reverseUntil:0,reverseAfter:0,
    intent:'racing' as RivalIntent,launchDelay};
}
export type RivalState=ReturnType<typeof createRivalState>;

export function chooseRivalBoost(d:Driver,s:RivalState,rival:Rival,difficulty:Difficulty,clear:boolean){
  if(!clear||d.speed<38||d.nitro<5||s.intent==='recovering')return false;
  const age=d.handling.boostAge;
  const perfect=rival.style==='Nitro specialist'||difficulty!=='rookie';
  if(perfect&&age>=.56&&age<.73)return false;
  if(perfect&&age>=.73&&age<.94&&!d.boostPrevious)return true;
  if(d.boost>0)return true;
  return d.nitro>rival.reserve;
}
