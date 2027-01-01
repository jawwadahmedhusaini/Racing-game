import {CARS,type CarSpec} from './content';
import {rivalLineup,type Rival} from './rivals';
import type {RaceMode,TrackId} from './content';

export const upgradeStats=['speed','acceleration','handling','nitro'] as const;
export type UpgradeStat=typeof upgradeStats[number];
export type UpgradeStages=Record<UpgradeStat,number>;
export const upgradeStageLimit=5;
export const emptyStages:Readonly<UpgradeStages>={speed:0,acceleration:0,handling:0,nitro:0};

export function readUpgradeStages(value:unknown):UpgradeStages|undefined {
  if(value===null||typeof value!=='object')return;
  const raw=value as Partial<UpgradeStages>;
  const result={...emptyStages};
  for(const stat of upgradeStats){
    const level=raw[stat];
    if(typeof level==='number'&&Number.isInteger(level)&&level>0&&level<=upgradeStageLimit)result[stat]=level;
  }
  if(upgradeStats.some(stat=>result[stat]>0))return result;
}

export function upgradePrice(stat:UpgradeStat,stage:number){
  if(!Number.isInteger(stage)||stage<0||stage>=upgradeStageLimit)return 0;
  return {speed:900,acceleration:850,handling:750,nitro:800}[stat]+stage*575;
}

export const partMultiplier=(stat:UpgradeStat,stage:number)=>1+stage*{speed:.013,acceleration:.035,handling:.018,nitro:.027}[stat];
const classFloor:Record<string,number>={D:245,C:405,B:550,A:690,S:835};

export function garageStats(car:CarSpec,legacy=0,stages:Readonly<UpgradeStages>=emptyStages){
  const topSpeed=car.topSpeed*(1+legacy*.024)*partMultiplier('speed',stages.speed);
  const acceleration=car.acceleration*(1+legacy*.06)*partMultiplier('acceleration',stages.acceleration);
  const handling=car.handling*partMultiplier('handling',stages.handling);
  const nitro=car.nitro*partMultiplier('nitro',stages.nitro);
  const pr=Math.min(999,Math.round((classFloor[car.class]??690)+(topSpeed-205)*.27+(acceleration-55)*1.02+(handling-80)*.87+(nitro-65)*.48));
  return {topSpeed,acceleration,handling,nitro,pr};
}

const profiles:Record<string,readonly [string,string]>={
  rill:['Quick turn-in and strong front grip','Technical, medium-speed bends'],
  sirocco:['Light roadster with progressive oversteer','Linked corners and downhill runs'],
  ember:['Rear-drive rotation and confident trail braking','Tight corners and drift events'],
  argent:['Stable all-wheel-drive launches','Rain races and steady high speed'],
  tempest:['Responsive chassis with quick grip recovery','Uneven roads and chicanes'],
  peregrine:['Low-slung grip and strong brakes','Fast circuits with late apexes'],
  vanta:['Direct steering with balanced power','Mixed circuits'],
  spectre:['High terminal speed and longer steering transitions','Fast straights'],
  stratos:['Wide stance with fast steering','Technical circuits'],
  solstice:['Stable under power with a broad bonnet','Climbs and sweepers'],
  'bmw-m3':['Consistent braking and road placement','Sprints and technical circuits'],
  'lf-gt':['Long-bonnet gran turismo with strong boost','Long, sweeping circuits'],
  'orion-r':['High-revving V12 with precise control','Mixed circuits and sprints'],
  'sirocco-cup':['Responsive club racer with short gearing','Medium-speed technical courses'],
  'tempest-works':['Works chassis tuned for grip recovery','Wet chicanes and broken pavement'],
  'cavallo-575':['Planted front-engine V12 GT1 with long sweeping slides','Late braking and broad corners'],
  veneno:['AWD hypercar aero with razor high-speed stability','Fast street circuits and coastal sweepers'],
  'porsche-992-gt3':['Surgical trail-braking and highest GT3 cornering downforce','Technical hairpins and alpine descents'],
  'ferrari-296-gt3':['Crisp mid-engine rotation with explosive apex exit boost','Chicanes and linked drift corners'],
  'terzo-millennio':['Quad-motor AWD torque vectoring with instant electric launch','Rain circuits and high-speed sprints'],
  'ford-mustang-gt3':['Wide, playful V8 rear-drive slides with thunderous exit surge','Drift events and wide canyon bends'],
  'ferrari-laferrari':['HY-KERS V12 hypercar agility with rapid weight transitions','Mixed circuits and high-speed sweepers'],
  'lamborghini-revuelto':['Tri-motor AWD HPEV launch grip that pulls straight out of slides','Wet nights, sprints and long straights'],
  'lf-works':['AWD endurance chassis tuned for wet-weather grip recovery','Rain stages and fast sweeping circuits'],
};

export function describeCar(car:CarSpec){
  const [personality,recommended]=profiles[car.id]??[car.tagline,'All circuits'];
  return {personality,recommended};
}

export function raceGrid(car:CarSpec,mode:RaceMode,track:TrackId,seed:number,legacy=0,stages?:UpgradeStages,boss?:Rival['id']){
  const lineup=rivalLineup(mode,track,seed,boss);
  if(boss||!car.dynamics&&!stages)return lineup.map(rival=>({rival,spec:CARS.find(item=>item.id===rival.car)!}));
  const target=garageStats(car,legacy,stages).pr;
  const compatible=CARS.map(spec=>({spec,delta:Math.abs(garageStats(spec).pr-target)}))
    .sort((a,b)=>a.delta-b.delta);
  const same=compatible.filter(({spec})=>spec.class===car.class);
  const pool=same.length>1?same:compatible.slice(0,3);
  return lineup.map((rival,index)=>({rival,spec:pool[index%pool.length].spec}));
}
