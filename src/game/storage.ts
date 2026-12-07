import {CARS,historicalCars,playableSuccessor,STARTER_CAR_ID,PIT_FEATURED_CAR_ID,courseKeys,type CourseKey,type Quality,type Difficulty} from './content';
import {ghostChoices,readGhost,type GhostChoice,type GhostLap} from './ghost';
import {inspectVersionedSave} from './save-migrations';
import {readBindings,steeringPresets,type DriveBindings,type SteeringAssist} from './drive-controls';
import {emptyStages,upgradeStats,readUpgradeStages,upgradePrice,type UpgradeStages,type UpgradeStat} from './garage-tuning';
import {readLivery,type Livery} from './livery';
import {careerCarUnlocked,freshProgression,readProgression,type Progression} from './progression';
import {totalStars} from './career';
export interface SaveData {version:2;retiredCarsCredited?:boolean;retiredOrionCredited?:boolean;progression:Progression;credits:number;owned:string[];selected:string;paints:Record<string,string>;upgrades:Record<string,number>;upgradeStages:Partial<Record<string,UpgradeStages>>;liveries:Partial<Record<string,Livery>>;career:number;stars:number;races:number;wins:number;bestTimes:Record<string,number>;bestScores:Record<string,number>;ghosts:Partial<Record<CourseKey,GhostLap>>;settings:{quality:Quality;difficulty:Difficulty;music:number;engine:number;effects:number;autoAccelerate:boolean;adaptiveResolution:boolean;showPerformance:boolean;batterySaver:boolean;localDiagnostics:boolean;reducedMotion:boolean; bindings:DriveBindings; steeringSensitivity:number; steeringAssist:SteeringAssist; haptics:boolean;ghost:GhostChoice;};}
export const SAVE_KEY='apex-rush-save-v1';
const KEY=SAVE_KEY;let loadedRaw:string|null=null,readOnlySave=false;
export const freshSave=():SaveData=>({version:2,retiredCarsCredited:true,retiredOrionCredited:true,progression:freshProgression(),credits:2500,owned:[STARTER_CAR_ID],selected:STARTER_CAR_ID,paints:{},upgrades:{},upgradeStages:{},liveries:{},career:0,stars:0,races:0,wins:0,bestTimes:{},bestScores:{},ghosts:{},settings:{quality:'high',difficulty:'rookie',music:.15,engine:.5,effects:.55,autoAccelerate:false,adaptiveResolution:true,showPerformance:false,batterySaver:false,localDiagnostics:false,reducedMotion:false,bindings:{},steeringSensitivity:1,steeringAssist:'balanced',haptics:true,ghost:'personal'}});
const fields=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'?value as Record<string,unknown>:{};
const qualities=['low','medium','high','ultra'] as const;
const difficulties=['rookie','pro','expert'] as const;
const validCourses=new Set<string>(courseKeys);
const migrate={1:(previous:Readonly<Record<string,unknown>>)=>({...previous,version:2})};
export function parseSave(raw:string|null,openGarage=false):SaveData {
  const base=freshSave();
  if(openGarage)base.selected=PIT_FEATURED_CAR_ID;
  const inspection=inspectVersionedSave(raw,base.version,migrate);
  if(inspection.status!=='ready')return base;
  const data=inspection.data;
  for(const key of ['credits','career','stars','races','wins'] as const){
    const value=data[key];
    if(typeof value==='number'&&Number.isFinite(value)&&value>=0)base[key]=Math.floor(Math.min(value,key==='career'?4:1e8));
  }
  base.progression=readProgression(data.progression,base.career,base.stars);
  base.stars=Math.max(base.stars,totalStars(base.progression.eventStars));
  const owned:unknown[]=Array.isArray(data.owned)?data.owned:[];
  const legacy=!owned.includes(STARTER_CAR_ID);
  const valid=new Set(historicalCars.map(car=>car.id));
  // Old saves always owned the free Vanta, even when ownership was left implicit.
  base.owned=[...new Set([...(legacy?['vanta']:[]),...owned.filter((id):id is string=>typeof id==='string'&&valid.has(id)),STARTER_CAR_ID])];
  const selected=typeof data.selected==='string'?playableSuccessor(data.selected):STARTER_CAR_ID;
  base.selected=canDriveCar(base,selected,openGarage)?selected:STARTER_CAR_ID;
  const paints=fields(data.paints),upgrades=fields(data.upgrades),stages=fields(data.upgradeStages),liveries=fields(data.liveries);
  for(const car of historicalCars){
    const id=car.id,paint=paints[id],legacyStage=upgrades[id],parts=readUpgradeStages(stages[id]),livery=readLivery(liveries[id]);
    if(typeof paint==='string'&&/^#[0-9a-f]{6}$/i.test(paint))base.paints[id]=paint;
    if(typeof legacyStage==='number'&&Number.isInteger(legacyStage)&&legacyStage>=0&&legacyStage<=3)base.upgrades[id]=legacyStage;
    if(parts)base.upgradeStages[id]=parts;
    if(livery)base.liveries[id]=livery;
    const newlyRetired = (id==='orion-r'||id==='orion-cup') && data.retiredOrionCredited!==true;
    if((data.retiredCarsCredited!==true||newlyRetired)&&!CARS.some(active=>active.id===id)){
      if(base.owned.includes(id)&&id!=='vanta')base.credits+=car.price;
      const level=base.upgrades[id]??0;
      base.credits+=900*level*(level+1);
      if(parts)for(const stat of upgradeStats){
        for(let stage=0;stage<parts[stat];stage++)base.credits+=upgradePrice(stat,stage);
      }
    }
  }
  base.retiredCarsCredited=true;
  for(const [key,value] of Object.entries(fields(data.bestTimes))){
    const record=/^(.+)-v(?:10|11|12)-(time|quick|career|elimination|sprint|duel)$/.exec(key);
    const legacyKey=/^(coast|city)-((?:v[23456789])-)?(time|quick|career|elimination)$/.test(key)||/^city-v[89]-sprint$/.test(key);
    const validRecord=record&&validCourses.has(record[1])&&(record[2]!=='sprint'||record[1]==='city'||record[1].startsWith('city-'));
    if((legacyKey||validRecord)&&typeof value==='number'&&Number.isFinite(value)&&value>0)base.bestTimes[key]=value;
  }
  for(const [key,value] of Object.entries(fields(data.bestScores))){
    const course=/^(.+)-(?:drift|takedown)$/.exec(key)?.[1];
    if(course&&validCourses.has(course)&&typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=100_000)base.bestScores[key]=value;
  }
  const ghosts=fields(data.ghosts);
  for(const track of courseKeys){
    const lap=readGhost(ghosts[track],track);
    if(lap)base.ghosts[track]=lap;
  }
  const settings=fields(data.settings);
  base.settings.ghost=ghostChoices.find(choice=>choice===settings.ghost)??base.settings.ghost;
  base.settings.quality=qualities.find(quality=>quality===settings.quality)??base.settings.quality;
  base.settings.difficulty=difficulties.find(difficulty=>difficulty===settings.difficulty)??base.settings.difficulty;
  for(const k of ['music','engine','effects'] as const){
    const value=settings[k];
    if(typeof value==='number'&&Number.isFinite(value))base.settings[k]=Math.max(0,Math.min(1,value));
  }
  for(const k of ['autoAccelerate','adaptiveResolution','showPerformance','batterySaver','localDiagnostics','reducedMotion','haptics'] as const){
    const value=settings[k];
    if(typeof value==='boolean')base.settings[k]=value;
  }
  base.settings.bindings=readBindings(settings.bindings);
  base.settings.steeringAssist=steeringPresets.find(preset=>preset===settings.steeringAssist)??base.settings.steeringAssist;
  if(typeof settings.steeringSensitivity==='number'&&Number.isFinite(settings.steeringSensitivity)){
    base.settings.steeringSensitivity=Math.max(.65,Math.min(1.4,settings.steeringSensitivity));
  }
  return base;
}
export function canDriveCar(data:SaveData,id:string,openGarage=false){
  const car=CARS.find(candidate=>candidate.id===id);
  return !!car&&careerCarUnlocked(car,data.progression)&&(openGarage||car.price===0||data.owned.includes(id)||!!car.careerUnlock);
}
export function loadSave(openGarage=false){
  try{
    loadedRaw=localStorage.getItem(KEY);
    readOnlySave=inspectVersionedSave(loadedRaw,2,migrate).status==='future';
    return parseSave(loadedRaw,openGarage);
  }catch{readOnlySave=false;return parseSave(null,openGarage);}
}
export function saveProgress(data:SaveData){try{if(readOnlySave)return 'unavailable' as const;if(localStorage.getItem(KEY)!==loadedRaw)return 'conflict' as const;const raw=JSON.stringify(data);localStorage.setItem(KEY,raw);loadedRaw=raw;return 'saved' as const;}catch{return 'unavailable' as const;}}
export function buyCar(data:SaveData,id:string){const car=CARS.find(c=>c.id===id);if(!car||car.careerUnlock||data.owned.includes(id)||data.credits<car.price)return false;data.credits-=car.price;data.owned.push(id);data.selected=id;return true;}
export function upgradeCar(data:SaveData,id:string,openGarage=false){const level=data.upgrades[id]??0,cost=(level+1)*1800;if(!canDriveCar(data,id,openGarage)||level>=3||data.credits<cost)return false;data.credits-=cost;data.upgrades[id]=level+1;return true;}
export function upgradeVehicleStat(data:SaveData,id:string,stat:UpgradeStat,openGarage=false){
  const stage=data.upgradeStages[id]??emptyStages;
  const price=upgradePrice(stat,stage[stat]);
  if(!price||!canDriveCar(data,id,openGarage)||data.credits<price)return false;
  data.upgradeStages[id]={...stage,[stat]:stage[stat]+1};
  data.credits-=price;
  return true;
}
