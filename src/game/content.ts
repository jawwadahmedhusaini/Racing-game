import {garageCars} from './garage-cars';

declare const __APEX_PUBLIC_PREVIEW__: boolean;
export const PUBLIC_PREVIEW = typeof __APEX_PUBLIC_PREVIEW__ !== 'undefined' && __APEX_PUBLIC_PREVIEW__;

export interface CarSpec {
  id: string; name: string; maker: string; class: string; tagline: string;
  color: string; topSpeed: number; acceleration: number; handling: number;
  careerUnlock?: {events: number; stars: number};
  dynamics?: {yaw:number;response:number;grip:number;braking:number;drive:number;drift:number};
  nitro: number; price: number; asset?: string; collision?: {halfWidth:number;halfLength:number}; exhaust?: [number,number,number]; suspension?: {wheelRadius:number;travel:number}; shape: 'wedge' | 'flow' | 'track' | 'grandtourer';
}

// Preview access stays separate from purchases recorded in player saves.
export const OPEN_GARAGE = true;

export const STARTER_CAR_ID = 'orion-r';
export const PIT_FEATURED_CAR_ID = STARTER_CAR_ID;

const cars: CarSpec[] = [
  { id: 'vanta', name: 'VANTA GT', maker: 'AUREL', class: 'A', tagline: 'Precision, without compromise.', color: '#ff552b', topSpeed: 322, acceleration: 88, handling: 91, nitro: 82, price: 1800, shape: 'wedge' },
  { id: 'spectre', name: 'SPECTRE S', maker: 'NOVARA', class: 'S', tagline: 'A long nose. A low horizon.', color: '#b8dce0', topSpeed: 356, acceleration: 93, handling: 83, nitro: 94, price: 6000, shape: 'flow' },
  { id: 'stratos', name: 'STRATOS R', maker: 'KAIROS', class: 'S', tagline: 'Wide stance. Built for the apex.', color: '#e7f069', topSpeed: 338, acceleration: 96, handling: 98, nitro: 88, price: 10000, shape: 'track' },
  { id: 'solstice', name: 'SOLSTICE GT', maker: 'VELORA', class: 'A', tagline: 'Long bonnet. Open horizon.', color: '#287c86', topSpeed: 328, acceleration: 90, handling: 94, nitro: 87, price: 2500, shape: 'grandtourer' },
  { id: 'bmw-m3', name: 'M3 GTR', maker: 'BMW', class: 'A', tagline: 'A community-built touring racer. V8 character.', color: '#a8bdce', topSpeed: 312, acceleration: 87, handling: 96, nitro: 85, price: 2200, shape: 'grandtourer' },
  { id: 'lf-gt', name: 'LF GT', maker: 'MASTERLIFE', class: 'S', tagline: 'Sculpted bodywork. A soaring V12 voice.', color: '#d93424', topSpeed: 348, acceleration: 94, handling: 88, nitro: 92, price: 4500, shape: 'grandtourer', asset: 'lf-gt', collision: {halfWidth:1.1,halfLength:2.6}, exhaust: [.55,.29,-2.12] },
  { id: STARTER_CAR_ID, name: 'ORION R', maker: 'AUREL', class: 'S',
    tagline: 'Low canopy, sculpted haunches and a high-revving V12.', color: '#d8b27d',
    topSpeed: 350, acceleration: 93, handling: 96, nitro: 90, price: 0, shape: 'grandtourer',
    asset: 'orion-r', collision: {halfWidth:1.14,halfLength:2.58}, exhaust: [.29,.355,-2.52],
    suspension: {wheelRadius:.38,travel:.062} },
  { id: 'cavallo-575', name: '575 GTC', maker: 'CAVALLO', class: 'A',
    tagline: 'A front-engined V12 endurance racer.', color: '#b4172c',
    topSpeed: 324, acceleration: 89, handling: 94, nitro: 86, price: 3800,
    shape: 'grandtourer', asset: 'cavallo-575', collision: {halfWidth:1.04,halfLength:2.44},
    exhaust: [.93,.148,-.49], suspension: {wheelRadius:.337,travel:.045} },
  {id:'veneno', name:'VENENO', maker:'LAMBORGHINI', class:'S', tagline:'A mid-engine V12 with quick launches and high-speed grip.',
    color:'#a8acaf', topSpeed:355, acceleration:98, handling:94, nitro:92, price:0,
    shape:'track', asset:'veneno', collision:{halfWidth:1.12,halfLength:2.51},
    exhaust:[.29,.47,-2.34], suspension:{wheelRadius:.343,travel:.05}},
  ...garageCars,
  {...garageCars[1],id:'sirocco-cup',name:'SIROCCO CUP',class:'C',color:'#df6542',price:0,
    tagline:'Cup trim with shorter gearing and a quicker turn-in.',topSpeed:252,acceleration:74,handling:94,
    careerUnlock:{events:16,stars:30}},
  {...garageCars[4],id:'tempest-works',name:'TEMPEST WORKS',class:'A',color:'#8dcad8',price:0,
    tagline:'Works trim prepared for wet-weather championship rounds.',topSpeed:315,acceleration:91,handling:100,
    careerUnlock:{events:32,stars:64}},
];

const orion = cars.find(car => car.id === STARTER_CAR_ID)!;
const lf = cars.find(car => car.id === 'lf-gt')!;
export const CARS: CarSpec[] = [
  orion, lf, ...cars.filter(car => car.id === 'spectre' || car.id === 'stratos'),
  {...orion, id:'orion-cup', name:'ORION CUP', color:'#df6542', topSpeed:354, acceleration:96,
    tagline:'Cup gearing and quicker acceleration for technical circuits.', careerUnlock:{events:16,stars:30}},
  {...lf, id:'lf-works', name:'LF WORKS', color:'#8dcad8', topSpeed:359, handling:96, price:0,
    tagline:'Endurance trim with extra grip through high-speed sweepers.', careerUnlock:{events:32,stars:64}},
  ...(!PUBLIC_PREVIEW ? [
    {...cars.find(car => car.id === 'cavallo-575')!, maker:'FERRARI', class:'S', price:0},
    cars.find(car => car.id === 'veneno')!,
  ] : []),
];

// Historical IDs remain readable in ownership, progression, lap records and ghosts.
export const historicalCars = [...cars, ...CARS.filter(car => car.careerUnlock)];
export function playableSuccessor(id:string){
  if(id === 'sirocco-cup') return 'orion-cup';
  if(id === 'tempest-works') return 'lf-works';
  return CARS.some(car => car.id === id) ? id : STARTER_CAR_ID;
}

export const PAINTS = ['#ff552b', '#b8dce0', '#e7f069', '#f2f1eb', '#7672e8', '#263645'];
export const trackIds=['coast','city','alpine','canyon','forest','desert'] as const;
export type TrackId = typeof trackIds[number];
export function isTrackId(value:unknown):value is TrackId{return trackIds.some(id=>id===value);}
export const raceWeather=['default','day','dusk','night','rain'] as const;
export type RaceWeather=typeof raceWeather[number];
export function isRaceWeather(value:unknown):value is RaceWeather{return raceWeather.some(item=>item===value);}
export type CourseKey=TrackId|`${TrackId}-reverse`|`${TrackId}-${Exclude<RaceWeather,'default'>}`|`${TrackId}-reverse-${Exclude<RaceWeather,'default'>}`;
export function courseKey(id:TrackId,reverse=false,weather:RaceWeather='default'):CourseKey{
  return `${id}${reverse?'-reverse':''}${weather==='default'?'':`-${weather}`}` as CourseKey;
}
export const courseKeys=trackIds.flatMap(id=>[false,true].flatMap(reverse=>raceWeather.map(weather=>courseKey(id,reverse,weather))));
export type RaceMode = 'quick' | 'career' | 'time' | 'elimination' | 'sprint' | 'drift' | 'takedown' | 'duel';

export const HARBOR_SPRINT = {
  track: 'city',
  mode: 'sprint',
  name: 'Neon Harbor Sprint',
  laps: 1,
  rivals: 6,
  description: 'One lap from the docks through Floodgate 01 and along the waterfront.',
} as const;

export function raceLapCount(mode: RaceMode) {
  return mode==='quick'||mode==='career'||mode==='elimination'?2:1;
}

export const raceFormats=['sprint','quick','time','drift','takedown','duel','elimination'] as const;

export function canRaceModeOnTrack(mode: RaceMode, track: TrackId) {
  return mode !== HARBOR_SPRINT.mode || track === HARBOR_SPRINT.track;
}
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Difficulty = 'rookie' | 'pro' | 'expert';

export const TRACKS = [
  { id: 'coast' as TrackId, name: 'COSTA AURELIA', subtitle: 'THE COASTAL RUN', region: 'ITALIAN RIVIERA', weather: 'GOLDEN HOUR', description: 'Cliffside sweepers. Ocean air. One more corner.', laps: 2 },
  { id: 'city' as TrackId, name: 'NEON HARBOR', subtitle: 'THE BREAKWATER RUN', region: 'PACIFIC METROPOLIS', weather: 'BLUE HOUR', description: 'Dockside launch, freight chicane and the elevated waterfront.', laps: 2 },
  { id: 'alpine' as TrackId, name: 'GLACIER PASS', subtitle: 'HIGH COUNTRY', region: 'ALPINE RANGE', weather: 'WINTER DAY', description: 'Climb past the quarry and brake before the snow galleries.', laps: 2 },
  { id: 'canyon' as TrackId, name: 'RED MESA', subtitle: 'CANYON ROAD', region: 'SOUTHWEST BADLANDS', weather: 'LATE SUN', description: 'Sandstone narrows open onto fast bends and the cliffside cut.', laps: 2 },
  { id: 'forest' as TrackId, name: 'BLACKPINE', subtitle: 'TIMBER COUNTRY', region: 'PACIFIC NORTHWEST', weather: 'RAIN', description: 'Follow the river through evergreens, old logging roads and a covered bridge.', laps: 2 },
  { id: 'desert' as TrackId, name: 'SALTLINE', subtitle: 'THE LONG STRAIGHT', region: 'SALT BASIN', weather: 'SUNSET', description: 'Build speed across the flats before turning up to the observatory.', laps: 2 },
];
