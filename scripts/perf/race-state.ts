import type {RaceSimulation} from '../../src/game/simulation';

export function canonicalRaceState(race:RaceSimulation){
  const {track,...state}=race;
  return JSON.stringify({...state,track:track.id},(_key,value:unknown)=>{
    if(value instanceof Map){
      return value.size?[...value].map(([driver,distance])=>[driver.id,distance]).sort((a,b)=>a[0]-b[0]):undefined;
    }
    // Engines can differ in the last bits of trig and exponential results.
    // Hash at micro-unit precision so tiny numerical differences in contact
    // resolution do not obscure changes that affect driving.
    return typeof value==='number'&&Number.isFinite(value)?Number(value.toFixed(6)):value;
  });
}
