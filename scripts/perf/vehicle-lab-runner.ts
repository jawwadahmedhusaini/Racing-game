import { CARS, type CarSpec, type Difficulty, type RaceMode, type TrackId } from '../../src/game/content';
import { emptyStages, garageStats, type UpgradeStages } from '../../src/game/garage-tuning';
import { referenceControl } from '../../src/game/rival-controller';
import { NO_INPUT, RaceSimulation, type Controls } from '../../src/game/simulation';
import { createTestDrive, testDriveCourse } from '../../src/game/test-drive';
import { Track } from '../../src/game/track';

const hz = 60;
const dt = 1 / hz;
const lapLimit = 140;
const gridLimit = 155;
const rounding = (value: number) => Math.round(value * 1000) / 1000;
const seconds = (value: number | null) => value === null ? null : rounding(value);
const classes = ['D', 'C', 'B', 'A', 'S'];
const level3: UpgradeStages = {speed:3, acceleration:3, handling:3, nitro:3};
const factory: UpgradeStages = {...emptyStages};
const tracks = new Map<TrackId, Track>();
const getTrack = (id: TrackId) => {
  let track = tracks.get(id);
  if (!track) {
    track = new Track(id);
    tracks.set(id, track);
  }
  return track;
};
const practiceTrack = createTestDrive();
const relevantCourse: Record<string, {id: TrackId; reverse?: boolean}> = {
  rill:{id:'canyon'}, sirocco:{id:'alpine', reverse:true}, ember:{id:'alpine'}, argent:{id:'forest'},
  tempest:{id:'city'}, peregrine:{id:'desert'}, vanta:{id:'canyon'}, spectre:{id:'desert'},
  stratos:{id:'alpine'}, solstice:{id:'alpine'}, 'bmw-m3':{id:'city'}, 'lf-gt':{id:'desert'},
  'orion-r':{id:'canyon'}, 'cavallo-575':{id:'desert'},
};
const classWindows: Record<string, Record<string, [number, number]>> = {
  coast:{D:[42,55], C:[37,50], B:[35,48], A:[34,46], S:[33,45]},
  desert:{D:[59,78], C:[53,70], B:[50,66], A:[48,64], S:[46,62]},
  [testDriveCourse]:{D:[18,28], C:[16,25], B:[15,24], A:[15,24], S:[14,23]},
};

function referenceInput(race: RaceSimulation, pace: number) {
  if (race.status === 'countdown') return {...NO_INPUT, throttle:Number(race.countdown < .46)};
  return referenceControl(race, race.player, pace);
}

function timedLap(car: CarSpec, track: Track, label: string, pace: number, band: [number, number]) {
  const race = new RaceSimulation({track, car, mode:'time', difficulty:'pro', upgrade:0});
  let maxLateral = 0;
  for (let tick = 0; tick < lapLimit * hz && race.player.finishTime === null; tick++) {
    race.step(dt, referenceInput(race, pace));
    maxLateral = Math.max(maxLateral, Math.abs(race.player.lateral));
  }
  const time = seconds(race.player.finishTime);
  const impacts = race.player.impactSerial;
  return {course:label, runtimeCourse:track.course, meters:rounding(track.length), pace, bandSeconds:band,
    seconds:time, peakSpeedKmh:rounding(race.bestSpeed), maxLateralMeters:rounding(maxLateral), impacts,
    passed:time !== null && time >= band[0] && time <= band[1] && impacts === 0};
}

function rollingStart(car: CarSpec, speed: number, upgradeStages?: UpgradeStages, upgrade=0) {
  const race = new RaceSimulation({track:getTrack('desert'), car, mode:'time', difficulty:'pro', upgrade, upgradeStages});
  race.status = 'racing';
  race.player.distance = 70;
  race.player.lateral = 0;
  race.player.speed = speed;
  return race;
}

function runPracticeFeatures(car: CarSpec) {
  const pad = practiceTrack.boostPads[0];
  const ramp = practiceTrack.ramps[0];
  if (!pad || !ramp) return {pad:null, ramp:null, passed:false};
  const startBefore = (feature: {fraction:number; left:number; right:number}, speed: number) => {
    const race = new RaceSimulation({track:practiceTrack, car, mode:'time', difficulty:'pro', upgrade:0});
    const start = feature.fraction * practiceTrack.length;
    const lane = (feature.left + feature.right) / 2;
    Object.assign(race.player, {distance:start - 12, lateral:lane, speed, nitro:35});
    race.status = 'racing';
    return {race, start, lane};
  };
  const padRun = startBefore(pad, 25);
  for (let tick = 0; tick < 120 && padRun.race.player.distance < padRun.start + pad.length + 5; tick++) {
    const {race, lane} = padRun;
    race.step(dt, {...NO_INPUT, throttle:.2, steer:race.steeringFor(race.player, lane)});
  }
  const collected = padRun.race.player.nitro >= 35 + pad.charge;

  const rampRun = startBefore(ramp, 32);
  let peakHeight = 0;
  for (let tick = 0; tick < 180 && !rampRun.race.player.landingSerial; tick++) {
    const {race, lane} = rampRun;
    race.step(dt, {...NO_INPUT, throttle:.25, steer:race.steeringFor(race.player, lane)});
    peakHeight = Math.max(peakHeight, race.player.airborne);
  }
  const jumped = rampRun.race.player.jumpTotal === 1;
  const landed = rampRun.race.player.landingSerial === 1;
  const cleanLanding = landed && rampRun.race.player.nitro >= 47;
  return {pad:{collected, nominalCharge:pad.charge, nitroAfter:rounding(padRun.race.player.nitro)},
    ramp:{jumped, landed, cleanLanding, peakHeightMeters:rounding(peakHeight), outcome:rampRun.race.lastEvent},
    passed:collected && jumped && cleanLanding && peakHeight > ramp.rise};
}

function runFixed(race: RaceSimulation, frames: number, inputs: Partial<Controls>) {
  const control = {...NO_INPUT, ...inputs};
  for (let frame = 0; frame < frames; frame++) race.step(dt, control);
}

function launch(car: CarSpec, parts?: UpgradeStages, legacy=0) {
  const race = rollingStart(car, 0, parts, legacy);
  const control = {...NO_INPUT, throttle:1};
  while (race.elapsed < 4 && race.player.speed * 3.6 < 100) race.step(dt, control);
  return race.player.speed * 3.6 >= 100 ? rounding(race.elapsed) : null;
}

function braking(car: CarSpec) {
  const race = rollingStart(car, 40);
  const initial = race.player.distance;
  const control = {...NO_INPUT, brake:1};
  while (race.elapsed < 3 && race.player.speed > .05) race.step(dt, control);
  return {fromKmh:144, seconds:rounding(race.elapsed), distanceMeters:rounding(race.player.distance - initial),
    stopped:race.player.speed <= .05, impacts:race.player.impactSerial};
}

function cornerResponse(car: CarSpec, parts?: UpgradeStages) {
  const race = rollingStart(car, 30, parts);
  runFixed(race, 15, {steer:.45});
  return {yawRateRadPerSecond:rounding(Math.abs(race.player.yawVelocity)), lateralMeters:rounding(race.player.lateral)};
}

function rollingSpeed(car: CarSpec, parts?: UpgradeStages, legacy=0) {
  const race = rollingStart(car, .94 * car.topSpeed / 3.6, parts, legacy);
  runFixed(race, 180, {throttle:1});
  return rounding(race.player.speed * 3.6);
}

function boostedSpeed(car: CarSpec, parts?: UpgradeStages) {
  const race = rollingStart(car, 35, parts);
  runFixed(race, 60, {throttle:1, nitro:true});
  return {speedKmh:rounding(race.player.speed * 3.6), spent:rounding(65 - race.player.nitro)};
}

function vehicleBench(car: CarSpec) {
  const factoryBrakes = braking(car);
  const stages = [0, 1, 2, 3, 4, 5].map(stage => ({stage,
    rollingSpeedKmh:rollingSpeed(car, {...factory, speed:stage}),
    launchZeroTo100:launch(car, {...factory, acceleration:stage}),
    corner:cornerResponse(car, {...factory, handling:stage}),
    boost:boostedSpeed(car, {...factory, nitro:stage}),
    combinedRating:garageStats(car, 0, {speed:stage, acceleration:stage, handling:stage, nitro:stage}).pr,
  }));
  const legacy = {
    stages:2, topSpeedKmh:rollingSpeed(car, factory, 2), launchZeroTo100:launch(car, factory, 2),
    combinedTopSpeedKmh:rollingSpeed(car, level3, 2), combinedLaunchZeroTo100:launch(car, level3, 2),
  };
  const base = stages[0];
  const increasing = (select: (row: typeof base) => number) => stages.slice(1).every((row, i) => select(row) > select(stages[i]));
  const passing = {
    braking:factoryBrakes.stopped && !factoryBrakes.impacts && factoryBrakes.distanceMeters >= 13 && factoryBrakes.distanceMeters <= 23,
    speed:increasing(row => row.rollingSpeedKmh),
    acceleration:stages.every(row => row.launchZeroTo100 !== null) && increasing(row => -(row.launchZeroTo100 ?? 0)),
    handling:increasing(row => row.corner.yawRateRadPerSecond),
    nitro:increasing(row => row.boost.speedKmh) && increasing(row => -row.boost.spent),
    rating:stages.slice(1).every((row, i) => row.combinedRating >= stages[i].combinedRating) && stages.at(-1)!.combinedRating > base.combinedRating,
    legacyStacking:legacy.topSpeedKmh > base.rollingSpeedKmh && legacy.combinedTopSpeedKmh > legacy.topSpeedKmh &&
      legacy.launchZeroTo100 !== null && base.launchZeroTo100 !== null && legacy.launchZeroTo100 < base.launchZeroTo100 &&
      legacy.combinedLaunchZeroTo100 !== null && legacy.combinedLaunchZeroTo100 < legacy.launchZeroTo100,
  };
  return {factoryBrakes, stages, legacy, passing};
}

interface GridCase {
  track: TrackId; mode: RaceMode; difficulty: Difficulty; pace: number | null; seed: number; stages: UpgradeStages;
}
const grids: GridCase[] = [
  {track:'city', mode:'sprint', difficulty:'expert', pace:.76, seed:42, stages:factory},
  {track:'canyon', mode:'quick', difficulty:'pro', pace:.72, seed:17, stages:level3},
  {track:'coast', mode:'quick', difficulty:'rookie', pace:null, seed:1, stages:factory},
];

function runGrid(car: CarSpec, test: GridCase) {
  const {track, mode, difficulty, pace, seed, stages} = test;
  const race = new RaceSimulation({track:getTrack(track), car, mode, difficulty, seed, upgrade:0,
    upgradeStages:stages, laps:1, finishField:true});
  const rivals = race.drivers.slice(1);
  const ratings = rivals.map(driver => garageStats(driver.spec).pr);
  const playerRating = garageStats(car, 0, stages).pr;
  const sameClass = rivals.every(driver => driver.spec.class === car.class);
  const order = [...new Set(ratings)].map(rating => Math.abs(playerRating - rating));
  const nearestFirst = order.every((gap, index) => index === 0 || gap >= order[index - 1]);
  for (let tick = 0; tick < gridLimit * hz; tick++) {
    const everyoneDone = rivals.every(driver => driver.finishTime !== null) && (pace === null || race.player.finishTime !== null);
    if (everyoneDone) break;
    const input = pace !== null && race.player.finishTime === null ? referenceInput(race, pace) : NO_INPUT;
    race.step(dt, input);
  }
  return {course:race.track.course, mode, difficulty, seed, pace, stages, elapsed:seconds(race.elapsed), playerRating, sameClass, nearestFirst,
    playerTime:seconds(race.player.finishTime), playerRank:race.resultPosition, status:race.status,
    rivals:rivals.map((driver, i) => ({id:driver.rival?.id, car:driver.spec.id, pr:ratings[i],
      finishSeconds:seconds(driver.finishTime), meters:rounding(driver.distance), impacts:driver.impactSerial})),
    passed:rivals.length === 6 && sameClass && nearestFirst && rivals.every(driver => driver.finishTime !== null) &&
      (pace === null ? race.status === 'racing' : race.player.finishTime !== null && race.status === 'finished')};
}

const vehicles = CARS.map(car => {
  const role = relevantCourse[car.id];
  const relevant = role.reverse ? new Track(role.id, true) : getTrack(role.id);
  const coast = timedLap(car, getTrack('coast'), 'coast', .75, classWindows.coast[car.class]);
  const desert = timedLap(car, getTrack('desert'), 'desert', .85, classWindows.desert[car.class]);
  const practice = timedLap(car, practiceTrack, testDriveCourse, .63, classWindows[testDriveCourse][car.class]);
  const roleLap = relevant.id === 'desert' ? desert : timedLap(car, relevant, relevant.course, .72, [25,95]);
  return {id:car.id, name:car.name, carClass:car.class, stock:garageStats(car), hasAuthoredDynamics:!!car.dynamics,
    laps:{coast, desert, practice, relevant:roleLap}, practiceFeatures:runPracticeFeatures(car),
    bench:vehicleBench(car), grids:grids.map(grid => runGrid(car, grid))};
});
const classTimes = classes.map(carClass => {
  const fleet = vehicles.filter(car => car.carClass === carClass);
  const ranges = (['coast', 'desert', 'practice'] as const).map(course => {
    const laps = fleet.map(car => car.laps[course]);
    const times = laps.map(lap => lap.seconds).filter(time => time !== null).sort((a,b) => a-b);
    const middle = Math.floor(times.length / 2);
    const median = times.length % 2 ? times[middle] : (times[middle-1]+times[middle])/2;
    return {course:laps[0].course, targetSeconds:laps[0].bandSeconds,
      finished:times.length, fastestSeconds:times.at(0) ?? null,
      medianSeconds:times.length ? rounding(median) : null, slowestSeconds:times.at(-1) ?? null};
  });
  return {carClass, cars:fleet.length, ranges};
});
const classPaceOrdering = ['coast','desert'].every(course => {
  const medians = classTimes.map(group => group.ranges.find(item => item.course === course)!.medianSeconds);
  return medians.every((median, index) => median !== null && (index === 0 || median < (medians[index-1] ?? 0)));
});
const features = {
  practice:practiceTrack.practice, courseKey:practiceTrack.course, meters:rounding(practiceTrack.length),
  ramps:practiceTrack.ramps.length, boostPads:practiceTrack.boostPads.length,
};
const allGrids = vehicles.flatMap(car => car.grids);
const allRivals = allGrids.flatMap(grid => grid.rivals);
const allLaps = vehicles.flatMap(car => [...new Set(Object.values(car.laps))]);
const distinctNewChassis = new Set(vehicles.filter(car => car.hasAuthoredDynamics).map(car => {
  const baseline = car.bench.stages[0];
  return `${baseline.launchZeroTo100}:${baseline.corner.yawRateRadPerSecond}:${car.bench.factoryBrakes.distanceMeters}`;
})).size;
const allChecksPassed = allLaps.every(lap => lap.passed) && allGrids.every(grid => grid.passed) &&
  vehicles.every(car => car.practiceFeatures.passed && Object.values(car.bench.passing).every(Boolean));
const report = {
  schema:1, hz, lapLimitSeconds:lapLimit, gridLimitSeconds:gridLimit,
  method:{
    laps:'Fixed-step deterministic reference driver. Both common circuits use stock cars and class-specific acceptance windows. Every car also runs the practice loop and a course suited to its driving profile. The common Saltline lap is reused when it is also the relevant course.',
    bench:'Individual part stages are compared on Saltline’s flat straight at equal initial speeds. Sprint launches start without boost, braking starts at 144 km/h, and steering response uses the same 250 ms input.',
    grids:'All grids opt in to same-class PR matching via explicit part stages, including level zero for stock cars. The public legacy roster can still apply when no stages are supplied. Active-player simulations use finishField, and idle-player cases stop after six rival finishes without ending the player race.',
  },
  totals:{cars:vehicles.length, newChassis:vehicles.filter(car => car.hasAuthoredDynamics).length, classes:classTimes.length,
    timedLaps:allLaps.length, timedLapPasses:allLaps.filter(lap => lap.passed).length, grids:allGrids.length,
    gridPasses:allGrids.filter(grid => grid.passed).length, rivalStarts:allRivals.length,
    rivalFinishes:allRivals.filter(rival => rival.finishSeconds !== null).length,
    practiceFeaturePasses:vehicles.filter(car => car.practiceFeatures.passed).length},
  features, distinctNewChassis, classPaceOrdering, classTimes, vehicles,
  passed:allChecksPassed && distinctNewChassis === 6 && classPaceOrdering && features.practice && features.ramps > 0 && features.boostPads > 0,
};
process.stdout.write(JSON.stringify(report));
