import {expect, it} from 'vitest';
import {canonicalRaceState} from '../scripts/perf/race-state';
import {historicalCars as CARS} from '../src/game/content';
import {MAX_REPLAY_TICKS, RaceReplayPlayer, RaceReplayRecorder, REPLAY_RATE_HZ, type RaceReplay} from '../src/game/replay';
import {NO_INPUT, RaceSimulation, type Controls, type RaceOptions} from '../src/game/simulation';
import {Track} from '../src/game/track';

function createRecording(overrides: Partial<RaceOptions> = {}) {
  const options: RaceOptions = {
    car: CARS.find(car => car.id === 'orion-r')!, track: new Track('city'), mode: 'time',
    difficulty: 'rookie', upgrade: 2, ...overrides,
  };
  const race = new RaceSimulation(options);
  return {options, race, recorder: new RaceReplayRecorder(race, options)};
}

it('replays a seeded race with exact fixed-step controls and recovery timing from JSON', () => {
  const {options, race, recorder} = createRecording({
    car: CARS.find(car => car.id === 'stratos')!,
    track: new Track('city', true, 'rain'), mode: 'career', difficulty: 'pro', laps: 3, seed: 799, finishField: true,
    upgradeStages: {speed: 2, acceleration: 1, handling: 3, nitro: 4},
  });
  const expected = new Map<number, string>();
  const watched = new Set([0, 119, 120, 121, 211, 359, 360, 361, 525, 749, 750]);
  const active: Controls = {throttle: .847351, manualThrottle: .847351, brake: 0, steer: 0, drift: false,
    nitro: false, recoverReverse: false, steeringAssist: 'stable'};
  for (let tick = 0; tick <= 750; tick++) {
    if (tick === 0 || tick === 120 || tick === 525 || tick === 750) recorder.recover();
    if (tick === 360) { recorder.recover(); recorder.recover(); }
    if (watched.has(tick)) expected.set(tick, canonicalRaceState(race));
    if (tick === 750) break;
    if (tick < 186) recorder.step(NO_INPUT);
    else {
      active.steer = race.steeringFor(race.player, 1.5);
      active.drift = tick === 331 || tick > 400 && tick < 440;
      active.nitro = tick > 451 && tick < 515;
      recorder.step(tick > 650 && tick < 670 ? {...active, brake: .612, recoverReverse: true} : active);
    }
  }
  const replay = recorder.finish()!;
  expect(replay.options).toEqual({...options, track: {id: 'city', reverse: true, weather: 'rain'}});
  expect(replay.recoveries).toEqual([{tick: 0, count: 1}, {tick: 120, count: 1}, {tick: 360, count: 2},
    {tick: 525, count: 1}, {tick: 750, count: 1}]);
  expect(replay.inputs[0]).toEqual({untilTick: 186, controls: NO_INPUT});
  expect(replay.inputs[1].controls).toMatchObject({throttle: .847351, manualThrottle: .847351,
    recoverReverse: false, steeringAssist: 'stable'});
  expect(replay.inputs.some(run => run.controls.brake === .612 && run.controls.recoverReverse)).toBe(true);

  // A serialized tape has to reconstruct the race from controls instead of live checkpoints.
  const serialized: RaceReplay = JSON.parse(JSON.stringify(replay));
  const rebuilt = new RaceReplayPlayer(serialized);
  for (const [tick, state] of expected) {
    const ticks = tick - rebuilt.tick;
    expect(rebuilt.advance(ticks)).toBe(ticks);
    expect(canonicalRaceState(rebuilt.race), `tick ${tick}`).toBe(state);
  }
  expect(rebuilt.race.player.speed).toBe(race.player.speed);
  expect(rebuilt.race.recoveries).toBe(6);

  // Scrub in both directions, land on a checkpoint recovery, then continue playback.
  const live = new RaceReplayPlayer(replay, race.track);
  const displayRace = live.race;
  for (const tick of [749, 120, 361, 121, 750, 0, 525, 359, 211]) {
    expect(live.seekTick(tick)).toBe(tick);
    expect(rebuilt.seek(tick / REPLAY_RATE_HZ)).toBe(tick);
    expect(live.race).toBe(displayRace);
    expect(canonicalRaceState(live.race), `live tick ${tick}`).toBe(expected.get(tick));
    expect(canonicalRaceState(rebuilt.race), `loaded tick ${tick}`).toBe(expected.get(tick));
  }
  for (const player of [live, rebuilt]) {
    expect(player.seekTick(-10)).toBe(0);
    expect(player.seek(player.duration + 100)).toBe(replay.tickCount);
    expect(player.advance()).toBe(0);
    expect(player.seek(Number.NaN)).toBe(replay.tickCount);
  }
});

it('reconstructs a completed race with the legacy numeric upgrade and excludes post-finish inputs', () => {
  const {race, recorder} = createRecording({track: new Track('coast', false, 'dusk'), upgrade: 4});
  while (race.status !== 'finished' && race.elapsed < 180) {
    recorder.step({...NO_INPUT, throttle: 1, steer: race.steeringFor(race.player)});
  }
  expect(race.status).toBe('finished');
  recorder.recover();
  recorder.step({...NO_INPUT, brake: 1});
  const replay = recorder.finish()!;
  expect(replay.options.upgrade).toBe(4);
  expect(replay.options.upgradeStages).toBeUndefined();
  expect(replay.recoveries).toEqual([]);
  expect(replay.inputs.at(-1)!.controls.brake).toBe(0);
  const player = new RaceReplayPlayer(JSON.parse(JSON.stringify(replay)));
  player.seek(player.duration);
  expect(player.race.status).toBe('finished');
  expect(canonicalRaceState(player.race)).toBe(canonicalRaceState(race));
});

it('detects an overflow or discarded recording and still runs the live simulation', () => {
  const {race, recorder} = createRecording();
  for (let tick = 0; tick < MAX_REPLAY_TICKS; tick++) recorder.step(NO_INPUT);
  expect(recorder.dropped).toBe(false);
  const elapsed = race.elapsed;
  recorder.step(NO_INPUT);
  recorder.recover();
  expect(race.elapsed).toBeGreaterThan(elapsed);
  expect(race.recoveries).toBe(1);
  expect(recorder.dropped).toBe(true);
  expect(recorder.finish()).toBeNull();

  const discarded = createRecording();
  discarded.recorder.step(NO_INPUT);
  discarded.recorder.invalidate();
  expect(discarded.recorder.dropped).toBe(true);
  expect(discarded.recorder.finish()).toBeNull();
});

it('detects unsupported versions, gaps and mismatched courses before playback', () => {
  const {recorder} = createRecording();
  recorder.step(NO_INPUT);
  const replay = recorder.finish()!;
  expect(() => new RaceReplayPlayer({...replay, rateHz: 30 as 60})).toThrow('Unsupported race replay');
  expect(() => new RaceReplayPlayer({...replay, tickCount: 2})).toThrow('Incomplete race replay input');
  expect(() => new RaceReplayPlayer(replay, new Track('city', true))).toThrow('Replay course does not match');
});
