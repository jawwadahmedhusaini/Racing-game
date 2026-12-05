import {HARBOR_SPRINT,type RaceMode} from './content';

interface ChallengeRules {
  unit:string;
  medals:readonly [number,number,number];
  deadline:number;
}
interface FormatRules {
  name:string;
  label:string;
  description:string;
  objective:string;
  challenge?:ChallengeRules;
}
export const formatRules:Record<RaceMode,FormatRules>={
  sprint:{name:HARBOR_SPRINT.name,label:'Sprint',description:'One lap against six rivals.',objective:'Finish ahead of six rivals'},
  quick:{name:'Quick Race',label:'Quick race',description:'Two laps against six rivals.',objective:'Finish ahead of six rivals'},
  time:{name:'Time Attack',label:'Time attack',description:'One lap against a developer or personal-best ghost.',objective:'Set your best time'},
  drift:{name:'Drift Attack',label:'Drift attack',description:'Link drifts and cross the line before time runs out.',objective:'Bank 650 drift points for bronze',challenge:{unit:'PTS',medals:[650,1150,1700],deadline:155}},
  takedown:{name:'Takedown Rush',label:'Takedown rush',description:'Wreck different rivals. Reach the finish to bank your score.',objective:'Take down a rival and finish',challenge:{unit:'RIVALS',medals:[1,2,3],deadline:145}},
  duel:{name:'Head-to-Head',label:'Head-to-head',description:'One lap against a featured rival.',objective:'Beat the featured rival'},
  elimination:{name:'Eliminator',label:'Eliminator',description:'Last place is cut after 28 seconds, then every 22 seconds.',objective:'Stay ahead of elimination'},
  career:{name:'Career Event',label:'Career event',description:'Finish to advance your career.',objective:'Meet the event finish target'},
};
export function medalCount(format:FormatRules,score:number){
  return format.challenge?.medals.filter(goal=>score>=goal).length??0;
}

export function raceCredits(mode:RaceMode,position:number,eliminated:boolean,medal?:number){
  if(medal!==undefined)return [0,550,1000,1600][medal]??0;
  if(eliminated)return Math.max(200,900-position*90);
  if(mode==='time')return 1100;
  return [2200,1700,1400,1100,900,750][position-1]??750;
}
