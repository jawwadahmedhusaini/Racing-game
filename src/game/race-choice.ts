import {HARBOR_SPRINT,canRaceModeOnTrack,isTrackId,isRaceWeather,raceFormats,type RaceMode,type TrackId,type RaceWeather} from './content';

export type RaceChoice = {track: TrackId; mode: Exclude<RaceMode,'career'>;reverse?:boolean;weather?:RaceWeather};
const key = 'apex-rush-last-race';
export const featuredRace: RaceChoice = {track:HARBOR_SPRINT.track,mode:HARBOR_SPRINT.mode};

function isRaceChoice(value: unknown): value is RaceChoice {
  if (!value || typeof value !== 'object') return false;
  const {track,mode,reverse,weather} = value as Partial<RaceChoice>;
  return isTrackId(track) && (reverse===undefined||typeof reverse==='boolean') && (weather===undefined||isRaceWeather(weather)) &&
    !!mode && raceFormats.includes(mode) &&
    canRaceModeOnTrack(mode, track);
}

export function readRaceChoice(): RaceChoice | null {
  try {
    const choice = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (isRaceChoice(choice)) return {track:choice.track,mode:choice.mode,
      ...(choice.reverse?{reverse:true}:{}),...(choice.weather&&choice.weather!=='default'?{weather:choice.weather}:{})};
  } catch {
    // Private browsing or cleared storage should still allow a first race.
  }
  return null;
}

export function rememberRaceChoice(choice: RaceChoice) {
  if (!isRaceChoice(choice)) return;
  try { localStorage.setItem(key, JSON.stringify(choice)); } catch { /* Optional preference. */ }
}
