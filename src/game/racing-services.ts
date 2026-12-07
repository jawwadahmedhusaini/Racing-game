import {historicalCars,type CourseKey} from './content';
import type {GhostLap} from './ghost';
import type {BestLap} from './progression';
import type {SaveData} from './storage';

export interface LeaderboardQuery {course:CourseKey;className:string}
export interface RacingServices {
  leaderboard(query:LeaderboardQuery):BestLap[];
  personalGhost(course:CourseKey):GhostLap|undefined;
  exportProgress():string;
}

export function localRacingServices(save:SaveData):RacingServices{
  return {
    leaderboard:({course,className})=>save.progression.bestLaps.filter(lap=>
      lap.course===course&&(className==='all'||historicalCars.find(car=>car.id===lap.car)?.class===className))
      .sort((a,b)=>a.millis-b.millis||a.car.localeCompare(b.car)),
    personalGhost:course=>save.ghosts[course],
    exportProgress:()=>JSON.stringify(save),
  };
}
