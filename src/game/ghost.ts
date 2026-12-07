import {historicalCars,type CourseKey} from './content';
import type {RaceSimulation} from './simulation';

export const ghostChoices=['personal','developer','off'] as const;
export type GhostChoice=typeof ghostChoices[number];
type GhostFrame=[ms:number,centimeters:number,lateral:number,milliradians:number,height:number];
export interface GhostLap {version:1;track:CourseKey;car:string;duration:number;frames:GhostFrame[]}
export interface GhostPose {distance:number;lateral:number;heading:number;height:number}

const maxMs=180_000;
const maxFrames=1802;
const ranges=[[-50000,800000],[-3000,3000],[-3143,3143],[-20,3600]] as const;

export function readGhost(value:unknown,track:CourseKey):GhostLap|null{
  if(!value||typeof value!=='object')return null;
  const ghost=value as Partial<GhostLap>;
  const {car,duration,frames}=ghost;
  if(ghost.version!==1||ghost.track!==track||!historicalCars.some(spec=>spec.id===car)||
     typeof duration!=='number'||!Number.isInteger(duration)||duration<=0||duration>maxMs||
     !Array.isArray(frames)||frames.length<2||frames.length>maxFrames)return null;
  let previous=-1;
  for(const frame of frames){
    if(!Array.isArray(frame)||frame.length!==5||!frame.every(Number.isInteger))return null;
    const [ms,...values]=frame;
    if(ms<=previous||ms>duration||!values.every((v,i)=>v>=ranges[i][0]&&v<=ranges[i][1]))return null;
    previous=ms;
  }
  if(frames[0][0]!==0||previous!==duration)return null;
  return {version:1,track,car:car!,duration,frames};
}

export function ghostAt(lap:GhostLap,seconds:number):GhostPose|null{
  const time=seconds*1000;
  if(!Number.isFinite(time)||time<0||time>lap.duration)return null;
  const frames=lap.frames;
  let left=0,right=frames.length-1;
  while(right-left>1){
    const middle=(left+right)>>>1;
    if(frames[middle][0]<=time)left=middle;
    else right=middle;
  }
  const a=frames[left],b=frames[right],t=(time-a[0])/(b[0]-a[0]);
  const lerp=(i:number)=>(a[i]+(b[i]-a[i])*t)/100;
  const difference=(b[3]-a[3])/1000;
  const angle=Math.atan2(Math.sin(difference),Math.cos(difference));
  return {distance:lerp(1),lateral:lerp(2),heading:a[3]/1000+angle*t,height:lerp(4)};
}

export function ghostDelta(lap:GhostLap,distance:number,time:number):number|null{
  // A ghost may brake, back up or hit a rail. Compare the first crossing.
  for(let i=1;i<lap.frames.length;i++){
    const a=lap.frames[i-1],b=lap.frames[i];
    const target=distance*100;
    if(target<a[1]||target>b[1]||b[1]<=a[1])continue;
    return time-(a[0]+(b[0]-a[0])*(target-a[1])/(b[1]-a[1]))/1000;
  }
  return null;
}

export class GhostRecorder {
  private readonly frames:GhostFrame[];
  private nextSample=100;

  constructor(race:RaceSimulation){this.frames=[this.sample(race,0,race.player.distance)];}

  private sample(race:RaceSimulation,time:number,distance:number):GhostFrame{
    const d=race.player;
    return [time,Math.round(distance*100),Math.round(d.lateral*100),Math.round(d.heading*1000),
      Math.round((d.airborne+d.rampLift)*100)];
  }

  observe(race:RaceSimulation){
    const now=Math.round(race.elapsed*1000);
    if(race.status!=='racing'||now<this.nextSample||now>=maxMs||race.recoveries)return;
    this.frames.push(this.sample(race,now,race.player.distance));
    this.nextSample+=100;
  }

  finish(race:RaceSimulation):GhostLap|null{
    const time=race.player.finishTime;
    if(race.mode!=='time'||time===null||race.recoveries||race.player.distance<race.track.length)return null;
    const duration=Math.round(time*1000);
    if(duration>maxMs)return null;
    const last=this.sample(race,duration,race.track.length);
    const frames=this.frames.filter(frame=>frame[0]<duration);
    frames.push(last);
    return readGhost({version:1,track:race.track.course,car:race.player.spec.id,duration,frames},race.track.course);
  }
}
