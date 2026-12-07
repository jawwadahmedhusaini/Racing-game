import { parentPort, workerData } from 'node:worker_threads';
import { CARS, STARTER_CAR_ID, trackIds, type Difficulty } from '../../src/game/content';
import { referenceControl } from '../../src/game/rival-controller';
import { NO_INPUT, RaceSimulation } from '../../src/game/simulation';
import { Track } from '../../src/game/track';

const hz = 60;
const raceLimit = 215;
const trialLimit = 150;
const racePace = .68;
const difficulties: Difficulty[] = ['rookie', 'pro', 'expert'];
const seeds = [1, 17, 42];
const paces = [.55, .65, .75, .85];
const branchSpeeds = [25, 35, 43];
const referenceCars = ['lf-gt', 'stratos', STARTER_CAR_ID, 'spectre'].map(id => CARS.find(spec => spec.id === id)!);
const playerCar = CARS.find(spec => spec.id === STARTER_CAR_ID)!;
const round = (number: number) => Math.round(number * 1000) / 1000;
const elapsed = (time: number | null) => time === null ? null : round(time);

function referenceInput(race: RaceSimulation, pace: number) {
  if (race.status === 'countdown') return {...NO_INPUT, throttle:Number(race.countdown < .46)};
  return referenceControl(race, race.player, pace);
}

function runTwoLapRaces(track: Track) {
  const races = difficulties.flatMap(difficulty => seeds.flatMap(seed => [false, true].map(drivingPlayer => {
    const race = new RaceSimulation({track, car:playerCar, mode:'quick', difficulty, seed, upgrade:0, laps:2, finishField:true});
    const rivals = race.drivers.slice(1);
    const shortcutUsers = new Set<number>();
    for (let tick = 0; tick < raceLimit * hz && rivals.some(driver => driver.finishTime === null); tick++) {
      const control = drivingPlayer && race.player.finishTime === null ? referenceInput(race, racePace) : NO_INPUT;
      race.step(1 / hz, control);
      for (const driver of rivals) if (race.onShortcut(driver)) shortcutUsers.add(driver.id);
    }
    return {
      difficulty, seed, drivingPlayer, playerFinishSeconds:elapsed(race.player.finishTime),
      rivalFinishSeconds:rivals.map(driver => elapsed(driver.finishTime)),
      rivalShortcutUsers:[...shortcutUsers].sort((a, b) => a - b),
      didNotFinish:rivals.filter(driver => driver.finishTime === null).map(driver => ({
        driverId:driver.id, rival:driver.rival?.id, lap:driver.lap, distanceMeters:round(driver.distance),
      })),
    };
  })));
  const finishTimes = races.flatMap(race => race.rivalFinishSeconds).filter(time => time !== null);
  return {
    races, rivalFinishes:finishTimes.length,
    finishRangeSeconds:finishTimes.length ? [Math.min(...finishTimes), Math.max(...finishTimes)] : null,
  };
}

function runTimeAttacks(track: Track) {
  const measurements = referenceCars.flatMap(car => paces.map(pace => {
    const race = new RaceSimulation({track, car, mode:'time', difficulty:'pro', upgrade:0});
    let maxLateral = 0;
    for (let tick = 0; tick < trialLimit * hz && race.player.finishTime === null; tick++) {
      race.step(1 / hz, referenceInput(race, pace));
      maxLateral = Math.max(maxLateral, Math.abs(race.player.lateral));
    }
    return {car:car.id, carClass:car.class, pace, seconds:elapsed(race.player.finishTime), maxLateralMeters:round(maxLateral)};
  }));
  const classTargets = ['A', 'S'].flatMap(carClass => paces.map(pace => {
    const times = measurements.filter(lap => lap.carClass === carClass && lap.pace === pace).map(lap => lap.seconds);
    return {carClass, pace, targetSeconds:times.every(time => time !== null) ? Math.ceil(Math.max(...times)) : null};
  }));
  return {measurements, classTargets};
}

function runShortcut(track: Track) {
  const fork = track.shortcut;
  if (!fork) return [];
  const {side} = fork;
  const start = fork.start * track.length;
  const end = fork.end * track.length;
  function drive(targetSpeed: number, branch: boolean) {
    const race = new RaceSimulation({track, car:playerCar, mode:'time', difficulty:'pro', upgrade:0});
    const driver = race.player;
    race.status = 'racing';
    driver.distance = start - 21;
    driver.lateral = branch ? side * 2 : 0;
    driver.speed = targetSpeed;
    let engaged = false;
    for (let tick = 0; tick < 18 * hz && driver.distance < end + 18; tick++) {
      const lane = branch ? track.shortcutLane(driver.distance + targetSpeed * .25) : 0;
      race.step(1 / hz, {
        ...NO_INPUT, steer:race.steeringFor(driver, lane), steeringAssist:'stable',
        throttle:driver.speed < targetSpeed ? 1 : .04, brake:driver.speed > targetSpeed + 1 ? .5 : 0,
      });
      engaged ||= race.onShortcut(driver);
    }
    return {seconds:round(race.elapsed), complete:driver.distance >= end + 18, engaged, impacts:driver.impactSerial};
  }
  return branchSpeeds.map(speedMetersPerSecond => {
    const centerline = drive(speedMetersPerSecond, false);
    const shortcut = drive(speedMetersPerSecond, true);
    return {
      speedMetersPerSecond, centerline, shortcut,
      savedSeconds:centerline.complete && shortcut.complete ? round(centerline.seconds - shortcut.seconds) : null,
    };
  });
}

const {workerIndex, workerCount} = workerData as {workerIndex: number; workerCount: number};
const courses = trackIds.flatMap(id => [false, true].map(reverse => ({id, reverse})));
for (let courseIndex = workerIndex; courseIndex < courses.length; courseIndex += workerCount) {
  const {id, reverse} = courses[courseIndex];
  const track = new Track(id, reverse);
  parentPort?.postMessage({
    courseIndex, course:track.course, lengthMeters:round(track.length),
    setup:{hz, raceLimit, trialLimit, racePace, difficulties, seeds, paces, branchSpeeds},
    twoLap:runTwoLapRaces(track), timeAttack:runTimeAttacks(track), shortcuts:runShortcut(track),
  });
}
