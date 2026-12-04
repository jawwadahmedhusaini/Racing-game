import {parentPort,workerData} from 'node:worker_threads';
import {mkdirSync,writeFileSync} from 'node:fs';
import {CARS,trackIds,type Difficulty} from '../../src/game/content';
import {GhostRecorder} from '../../src/game/ghost';
import {referenceControl} from '../../src/game/rival-controller';
import {seededUnit} from '../../src/game/rivals';
import {RaceSimulation,NO_INPUT} from '../../src/game/simulation';
import {Track} from '../../src/game/track';

const car=CARS.find(entry=>entry.id==='orion-r')!;
const simulate=(race:RaceSimulation,tick:number,pace:number)=>{
  const input=referenceControl(race,race.player,pace);
  if(race.status==='countdown')return {...NO_INPUT,throttle:Number(race.countdown<.46&&tick>0)};
  return input;
};

function authorGhosts(){
  mkdirSync('public/assets/ghosts',{recursive:true});
  for(const id of trackIds)for(const reverse of [false,true]){
    const track=new Track(id,reverse);
    const race=new RaceSimulation({track,car,mode:'time',difficulty:'pro',upgrade:0});
    const recorder=new GhostRecorder(race);
    for(let tick=0;tick<120*60&&race.status!=='finished';tick++){
      race.step(1/60,simulate(race,tick,id==='city'?.67:.72));
      recorder.observe(race);
    }
    const ghost=recorder.finish(race);
    if(!ghost)throw new Error(`The authored ${track.course} ghost failed to finish.`);
    writeFileSync(`public/assets/ghosts/${track.course}.json`,JSON.stringify(ghost)+'\n');
    console.log(track.course,ghost.duration+' ms',ghost.frames.length+' frames');
  }
}

function runRaces({difficulty,count,paceCenter,paceSpread}:{
  difficulty:Difficulty;count:number;paceCenter:number;paceSpread:number;
}){
  const track=new Track('city');
  const results=[];
  for(let index=0;index<count;index++){
    const seed=index+1;
    const race=new RaceSimulation({track,car,mode:'sprint',difficulty,upgrade:0,seed,finishField:true});
    const pace=paceCenter+(seededUnit(seed+7141)-.5)*paceSpread;
    const progress=race.drivers.map(()=>({distance:0,lastMove:0,stall:0,maxSpeed:0,wallStoppedAt:0,wallStop:0,drift:false,perfect:false,recovering:false,attacking:false}));
    for(let tick=0;tick<135*60&&race.status!=='finished';tick++){
      race.step(1/60,race.player.finishTime===null?simulate(race,tick,pace):NO_INPUT);
      if(tick%8)continue;
      for(const d of race.drivers){
        if(d.finishTime!==null||race.elapsed<3)continue;
        const state=progress[d.id];
        state.maxSpeed=Math.max(state.maxSpeed,d.speed);
        const againstRail=Math.abs(d.lateral)>track.width*.40&&Math.abs(d.heading)>.45;
        if(againstRail&&Math.hypot(d.speed,d.sideSpeed)<.7){
          state.wallStoppedAt||=race.elapsed;
          state.wallStop=Math.max(state.wallStop,race.elapsed-state.wallStoppedAt);
        }else state.wallStoppedAt=0;
        state.drift||=Math.abs(d.drift)>.16;
        state.perfect||=d.boost===3;
        state.recovering||=d.strategy?.intent==='recovering';
        state.attacking||=d.strategy?.intent==='attacking';
        if(d.distance>state.distance+3){
          state.distance=d.distance;state.lastMove=race.elapsed;
        }
        if(state.lastMove>0)state.stall=Math.max(state.stall,race.elapsed-state.lastMove);
      }
    }
    const rivals=race.drivers.slice(1);
    const quickest=Math.min(...rivals.map(d=>d.finishTime??Infinity));
    const player=race.player.finishTime;
    const valid=player!==null&&rivals.every(d=>d.finishTime!==null&&d.distance>=track.length&&
      Number.isFinite(d.speed)&&Number.isFinite(d.distance));
    results.push({seed,pace,position:race.resultPosition,player,quickest:Number.isFinite(quickest)?quickest:null,
      valid,stall:Math.max(...progress.slice(1).map(d=>d.stall)),rivals:rivals.map(d=>({
        id:d.rival?.id,time:d.finishTime,stall:progress[d.id].stall,wallStop:progress[d.id].wallStop,maxSpeed:progress[d.id].maxSpeed,drift:progress[d.id].drift,
        perfect:progress[d.id].perfect,recovering:progress[d.id].recovering,attacking:progress[d.id].attacking,
        wrecks:d.handling.wreckSerial,takedowns:d.handling.takedowns,
        powerCeiling:d.spec.topSpeed/3.6+30*Math.max(.8,Math.min(1.15,d.spec.nitro/90)),
      }))});
  }
  parentPort?.postMessage({difficulty,track:track.id,races:results});
}

if(workerData)runRaces(workerData);
else if(process.argv.includes('--ghosts'))authorGhosts();
